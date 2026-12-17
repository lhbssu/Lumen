using System;
using System.Collections.ObjectModel;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;

namespace LumenVPN
{
    public partial class MainWindow : Window
    {
        private readonly AppSettings _settings;
        private readonly bool _demo;
        private readonly ObservableCollection<OpenVpn.Profile> _profiles = new ObservableCollection<OpenVpn.Profile>();
        private readonly DispatcherTimer _timer = new DispatcherTimer();
        private Process _engine;
        private OpenVpn.Profile _active;
        private DateTime _connectedAt;
        private bool _settingsInitialized;
        private bool _trayReady;
        private long _engineStartedAt;
        private string _lastLogLine;

        public MainWindow(AppSettings settings, bool demo, bool autostart, string shotPath)
        {
            _settings = settings;
            _demo = demo;
            InitializeComponent();
            _timer.Interval = TimeSpan.FromSeconds(1);
            _timer.Tick += (s, e) => { if (_active != null) DetailDuration.Text = (DateTime.Now - _connectedAt).ToString(@"hh\:mm\:ss"); };
            SourceInitialized += (s, e) => { int corner = 2; try { NativeMethods.DwmSetWindowAttribute(new System.Windows.Interop.WindowInteropHelper(this).Handle, 33, ref corner, sizeof(int)); } catch { } };
            Loaded += (s, e) =>
            {
                ProfileList.ItemsSource = _profiles;
                ThemeManager.Changed += OnThemeChanged;
                UpdateThemeButton();
                if (_demo) LoadDemo();
            };
            EventHandler firstFrame = null;
            firstFrame = async (s, e) =>
            {
                ContentRendered -= firstFrame;
                double elapsed = (Stopwatch.GetTimestamp() - Program.StartupTimestamp) * 1000.0 / Stopwatch.Frequency;
                WriteStartupSample(elapsed);
                if (!_demo)
                {
                    await Dispatcher.InvokeAsync(InitializeTrayAndEngine, DispatcherPriority.Background);
                    await LoadProfilesAsync();
                }
                if (!string.IsNullOrEmpty(shotPath)) await CaptureAsync(shotPath);
            };
            ContentRendered += firstFrame;
        }

        private void InitializeSettingsControls()
        {
            _settingsInitialized = false;
            ChineseRadio.IsChecked = !UiLanguage.IsEnglish;
            EnglishRadio.IsChecked = UiLanguage.IsEnglish;
            LaunchAtLoginToggle.IsChecked = _settings.LaunchAtLogin;
            AutoConnectToggle.IsChecked = _settings.AutoConnect;
            MinimizeToTrayToggle.IsChecked = _settings.MinimizeToTray;
            NotificationsToggle.IsChecked = _settings.Notifications;
            ThemeSystemRadio.IsChecked = ThemeManager.Mode == ThemeManager.System;
            ThemeLightRadio.IsChecked = ThemeManager.Mode == ThemeManager.Light;
            ThemeDarkRadio.IsChecked = ThemeManager.Mode == ThemeManager.Dark;
            _settingsInitialized = true;
        }

        private void WriteStartupSample(double elapsed)
        {
            string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture) + "," + elapsed.ToString("F0", System.Globalization.CultureInfo.InvariantCulture) + Environment.NewLine;
            string file = Path.Combine(Path.GetTempPath(), "lumen-wpf-startup.csv");
            try
            {
                string header = "time,first_frame_ms" + Environment.NewLine;
                string firstLine = File.Exists(file) ? File.ReadLines(file).FirstOrDefault() : null;
                if (!string.Equals(firstLine, "time,first_frame_ms", StringComparison.Ordinal))
                    File.WriteAllText(file, header);
                File.AppendAllText(file, line);
            }
            catch { }
            AppLog.Write("Native first frame: " + elapsed.ToString("F0") + " ms");
        }

        private void LoadDemo()
        {
            _profiles.Add(new OpenVpn.Profile { Name = UiLanguage.Text("DemoProfile"), RemoteHost = "vpn.example.com", RemotePort = "1194", Protocol = "udp", Device = "tun" });
            ProfileCountText.Text = _profiles.Count.ToString("00");
            ProfileList.SelectedIndex = 0;
        }

        private async Task LoadProfilesAsync()
        {
            var profiles = await Task.Run(() => OpenVpn.ProfileStore.Discover());
            foreach (var profile in profiles) _profiles.Add(profile);
            ProfileCountText.Text = profiles.Count.ToString("00");
            if (profiles.Count > 0) ProfileList.SelectedIndex = 0;
        }

        private async Task CaptureAsync(string path)
        {
            await Dispatcher.InvokeAsync(() => { });
            await Task.Delay(500);
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path)));
            var bitmap = new System.Windows.Media.Imaging.RenderTargetBitmap((int)ActualWidth, (int)ActualHeight, 96, 96, PixelFormats.Pbgra32);
            bitmap.Render(this);
            using (var stream = File.Create(path)) { var encoder = new System.Windows.Media.Imaging.PngBitmapEncoder(); encoder.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bitmap)); encoder.Save(stream); }
            Application.Current.Shutdown();
        }

        private void UpdateThemeButton()
        {
            ThemeSunIcon.Visibility = ThemeManager.IsDark ? Visibility.Collapsed : Visibility.Visible;
            ThemeMoonIcon.Visibility = ThemeManager.IsDark ? Visibility.Visible : Visibility.Collapsed;
        }
        private void OnThemeChanged(object sender, EventArgs e) { if (IsVisible) Dispatcher.BeginInvoke(new Action(UpdateThemeButton)); }

        private void InitializeTrayAndEngine()
        {
            if (_trayReady || _demo) return;
            _trayReady = true;
            _tray = new TrayIcon();
            _tray.OpenAction = () => Dispatcher.BeginInvoke(new Action(() => { Show(); WindowState = WindowState.Normal; Activate(); }));
            _tray.ToggleConnectionAction = () => OnConnect(this, new RoutedEventArgs());
            _tray.SettingsAction = () => Dispatcher.BeginInvoke(new Action(() => { Show(); OnSettings(this, new RoutedEventArgs()); }));
            _tray.ExitAction = () => Dispatcher.BeginInvoke(new Action(() => { _closingFromTray = true; _tray.Dispose(); Application.Current.Shutdown(); }));
        }

        private void OnProfileChanged(object sender, SelectionChangedEventArgs e)
        {
            var profile = ProfileList.SelectedItem as OpenVpn.Profile;
            DetailServer.Text = profile == null ? "—" : profile.Endpoint;
            DetailProtocol.Text = profile == null ? "—" : profile.ProtocolLabel;
        }

        private async void OnConnect(object sender, RoutedEventArgs e)
        {
            if (_engine != null) { try { _engine.Kill(); } catch { } _engine = null; SetDisconnected(); return; }
            _active = ProfileList.SelectedItem as OpenVpn.Profile;
            if (_active == null) return;
            if (_demo) { HeroTitle.SetResourceReference(TextBlock.TextProperty, "UiDemo"); return; }
            SetConnecting();
            try
            {
                OpenVpn.ProfileSecurityResult security = OpenVpn.ProfileSecurityScanner.Scan(_active.FilePath);
                if (security.Dangerous)
                    throw new InvalidOperationException(string.Format(UiLanguage.Text("UnsafeProfile"), string.Join(", ", security.Directives)));
                string exe = await Task.Run(() => EnsureBundledOpenVpn());
                if (string.IsNullOrEmpty(exe)) exe = OpenVpn.OpenVpnLocator.FindExecutable();
                if (string.IsNullOrEmpty(exe)) throw new InvalidOperationException(UiLanguage.Text("MissingEngine"));
                if (_active.RequiresAuth)
                    throw new InvalidOperationException(UiLanguage.Text("UnsupportedAuth"));
                _engine = new Process { StartInfo = new ProcessStartInfo(exe, "--config \"" + _active.FilePath + "\" --verb 3 --log \"" + AppPaths.SessionLogFile + "\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = Path.GetDirectoryName(exe) }, EnableRaisingEvents = true };
                _engine.OutputDataReceived += (s, a) => Dispatcher.BeginInvoke(new Action(() => HandleOutput(a.Data)));
                _engine.ErrorDataReceived += (s, a) => Dispatcher.BeginInvoke(new Action(() => HandleOutput(a.Data)));
                _engine.Exited += (s, a) => Dispatcher.BeginInvoke(new Action(() =>
                {
                    if (_active != null && !string.IsNullOrEmpty(_lastLogLine) && _lastLogLine.IndexOf("Initialization Sequence Completed", StringComparison.OrdinalIgnoreCase) < 0)
                        MessageBox.Show(UiLanguage.Text("EngineStopped"), "Lumen VPN", MessageBoxButton.OK, MessageBoxImage.Information);
                    SetDisconnected();
                }));
                _engineStartedAt = Stopwatch.GetTimestamp();
                _engine.Start(); _engine.BeginOutputReadLine(); _engine.BeginErrorReadLine();
                if (_tray != null) _tray.SetState(VpnState.Connecting, null);
            }
            catch (Exception ex) { _active = null; SetDisconnected(); MessageBox.Show(ex.Message, "Lumen VPN", MessageBoxButton.OK, MessageBoxImage.Warning); }
            await Task.CompletedTask;
        }

        private void HandleOutput(string line)
        {
            if (string.IsNullOrEmpty(line)) return;
            _lastLogLine = line;
            if (line.IndexOf("AUTH_FAILED", StringComparison.OrdinalIgnoreCase) >= 0 || line.IndexOf("private key password", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                try { _engine.Kill(); } catch { }
                MessageBox.Show(UiLanguage.Text("UnsupportedAuth"), "Lumen VPN", MessageBoxButton.OK, MessageBoxImage.Warning);
                return;
            }
            if (line.Contains("Initialization Sequence Completed"))
            {
                _connectedAt = DateTime.Now;
                _timer.Start();
                HeroTitle.SetResourceReference(TextBlock.TextProperty, "UiConnected");
                ConnectButtonText.SetResourceReference(TextBlock.TextProperty, "UiDisconnect");
                DetailStateBadgeText.SetResourceReference(TextBlock.TextProperty, "UiOnline");
                EngineStatusText.SetResourceReference(TextBlock.TextProperty, "UiEngineConnected");
                ShieldKey.Visibility = Visibility.Collapsed;
                ShieldCheck.Visibility = Visibility.Visible;
                EngineDot.SetResourceReference(System.Windows.Shapes.Shape.FillProperty, "StatusActiveBrush");
                if (_tray != null) _tray.SetState(VpnState.Connected, null);
                AppLog.Write("OpenVPN connected in " + ((Stopwatch.GetTimestamp() - _engineStartedAt) * 1000.0 / Stopwatch.Frequency).ToString("F0") + " ms");
            }
        }

        private void SetConnecting()
        {
            HeroTitle.SetResourceReference(TextBlock.TextProperty, "UiConnecting");
            ConnectButtonText.SetResourceReference(TextBlock.TextProperty, "UiCancelConnection");
            DetailStateBadgeText.SetResourceReference(TextBlock.TextProperty, "UiConnecting");
        }

        private void SetDisconnected()
        {
            _timer.Stop();
            _active = null;
            HeroTitle.SetResourceReference(TextBlock.TextProperty, "UiDisconnected");
            ConnectButtonText.SetResourceReference(TextBlock.TextProperty, "UiConnect");
            DetailStateBadgeText.SetResourceReference(TextBlock.TextProperty, "UiIdle");
            EngineStatusText.SetResourceReference(TextBlock.TextProperty, "UiEngineIdle");
            ShieldKey.Visibility = Visibility.Visible;
            ShieldCheck.Visibility = Visibility.Collapsed;
            EngineDot.SetResourceReference(System.Windows.Shapes.Shape.FillProperty, "StatusIdleBrush");
            if (_tray != null) _tray.SetState(VpnState.Disconnected, null);
        }
        private async void OnAddProfile(object sender, RoutedEventArgs e)
        {
            var dialog = new Microsoft.Win32.OpenFileDialog { Filter = UiLanguage.Text("ProfileFilter") };
            if (dialog.ShowDialog() != true) return;

            OpenVpn.ProfileStore.Import(dialog.FileName);
            _profiles.Clear();
            await LoadProfilesAsync();
        }

        private void OnLanguageChoice(object sender, RoutedEventArgs e)
        {
            string selected = (string)((RadioButton)sender).Tag;
            if (_settings.Language == selected) return;

            _settings.Language = selected;
            UiLanguage.Apply(selected);
            if (_demo && _profiles.Count != 0) _profiles[0].Name = UiLanguage.Text("DemoProfile");
            ProfileList.Items.Refresh();
            if (_tray != null) _tray.RefreshLanguage();
            if (!_demo) _settings.Save();
        }
        private void OnTheme(object sender, RoutedEventArgs e) { _settings.Theme = ThemeManager.Toggle(); _settings.Save(); }
        private void OnThemeChoice(object sender, RoutedEventArgs e)
        {
            if (!_settingsInitialized) return;
            var selected = sender as RadioButton;
            if (selected == ThemeSystemRadio) _settings.Theme = ThemeManager.System;
            else if (selected == ThemeLightRadio) _settings.Theme = ThemeManager.Light;
            else if (selected == ThemeDarkRadio) _settings.Theme = ThemeManager.Dark;
            ThemeManager.Apply(_settings.Theme, true);
            _settings.Save();
        }
        private void OnSettings(object sender, RoutedEventArgs e)
        {
            InitializeSettingsControls();
            OverlayHost.Visibility = Visibility.Visible;
            SettingsSheet.Visibility = Visibility.Visible;
            SettingsCloseButton.Focus();
        }
        private void OnSettingsClose(object sender, RoutedEventArgs e)
        {
            SettingsSheet.Visibility = Visibility.Collapsed;
            OverlayHost.Visibility = Visibility.Collapsed;
            SettingsButton.Focus();
        }
        private void OnWindowClose(object sender, RoutedEventArgs e) { Close(); }
        private void OnMinimize(object sender, RoutedEventArgs e) { WindowState = WindowState.Minimized; }
        private void OnMaximize(object sender, RoutedEventArgs e)
        {
            WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
            MaximizeGlyph.Width = WindowState == WindowState.Maximized ? 7 : 9.5;
            MaximizeGlyph.Height = MaximizeGlyph.Width;
            MaximizeGlyph.Margin = WindowState == WindowState.Maximized ? new Thickness(2, 0, 0, 2) : new Thickness(0);
        }
        private void OnTitleDrag(object sender, MouseButtonEventArgs e) { if (e.LeftButton == MouseButtonState.Pressed) DragMove(); }
        private void OnOpenLogs(object sender, RoutedEventArgs e) { OpenVpn.ProfileStore.OpenLogsFolder(); }
        private void OnOpenProfiles(object sender, RoutedEventArgs e) { OpenVpn.ProfileStore.OpenProfilesFolder(); }
        private void OnOpenEngine(object sender, RoutedEventArgs e) { Process.Start("explorer.exe", "\"" + Path.Combine(GetBundledEngineRoot(), "bin") + "\""); }
        private void OnSettingChanged(object sender, RoutedEventArgs e)
        {
            if (!_settingsInitialized) return;
            _settings.LaunchAtLogin = LaunchAtLoginToggle.IsChecked == true; _settings.AutoConnect = AutoConnectToggle.IsChecked == true;
            _settings.MinimizeToTray = MinimizeToTrayToggle.IsChecked == true; _settings.Notifications = NotificationsToggle.IsChecked == true;
            StartupManager.SetEnabled(_settings.LaunchAtLogin); _settings.Save();
        }
        private static string EnsureBundledOpenVpn()
        {
            string root = GetBundledEngineRoot();
            string executable = Path.Combine(root, "bin", "openvpn.exe");
            if (File.Exists(executable)) return executable;
            string temp = root + ".extracting";
            try
            {
                if (Directory.Exists(temp)) Directory.Delete(temp, true);
                Directory.CreateDirectory(temp);
                using (Stream stream = ResourceLoader.Open("OpenVPN.zip"))
                using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read))
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        string target = Path.GetFullPath(Path.Combine(temp, entry.FullName));
                        string prefix = Path.GetFullPath(temp) + Path.DirectorySeparatorChar;
                        if (!target.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Invalid bundled OpenVPN path.");
                        if (entry.FullName.EndsWith("/", StringComparison.Ordinal)) Directory.CreateDirectory(target);
                        else
                        {
                            Directory.CreateDirectory(Path.GetDirectoryName(target));
                            using (Stream input = entry.Open())
                            using (Stream output = File.Create(target)) input.CopyTo(output);
                        }
                    }
                if (Directory.Exists(root)) Directory.Delete(root, true);
                Directory.CreateDirectory(Path.GetDirectoryName(root));
                Directory.Move(temp, root);
                return File.Exists(executable) ? executable : null;
            }
            catch (Exception ex)
            {
                try { if (Directory.Exists(temp)) Directory.Delete(temp, true); } catch { }
                AppLog.Write("OpenVPN extraction failed: " + ex.Message);
                return null;
            }
        }

        private static string GetBundledEngineRoot()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LumenVPN", "openvpn");
        }

        private void OnConfirmCancel(object sender, RoutedEventArgs e) { ConfirmCard.Visibility = Visibility.Collapsed; }
        private void OnConfirmAction(object sender, RoutedEventArgs e) { ConfirmCard.Visibility = Visibility.Collapsed; }
        private void OnWindowClosing(object sender, System.ComponentModel.CancelEventArgs e)
        {
            if (!_settings.MinimizeToTray || _tray == null || _closingFromTray) return;
            e.Cancel = true;
            Hide();
        }
        private TrayIcon _tray;
        private bool _closingFromTray;

        protected override void OnClosed(EventArgs e)
        {
            ThemeManager.Changed -= OnThemeChanged;
            if (_tray != null) _tray.Dispose();
            if (_engine != null) { try { _engine.Kill(); } catch { } _engine.Dispose(); }
            base.OnClosed(e);
            Application.Current.Shutdown();
        }
    }
}
