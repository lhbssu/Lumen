using System;
using System.Windows;
using System.Windows.Threading;

namespace LumenVPN
{
    public class App : Application
    {
        private readonly bool _demo;
        private readonly bool _autostart;
        private readonly string _shotPath;
        private readonly bool _singleInstance;

        public App(bool demo, bool autostart, string shotPath, bool singleInstance)
        {
            _demo = demo;
            _autostart = autostart;
            _shotPath = shotPath;
            _singleInstance = singleInstance;
            ShutdownMode = ShutdownMode.OnExplicitShutdown;
            DispatcherUnhandledException += OnDispatcherUnhandledException;
        }

        protected override void OnStartup(StartupEventArgs e)
        {
            base.OnStartup(e);
            AppSettings settings = _demo ? new AppSettings() : AppSettings.Load();
            UiLanguage.Apply(settings.Language);
            ThemeManager.Initialize(this, settings.Theme);

            MainWindow window = new MainWindow(settings, _demo, _autostart, _shotPath);
            window.Closed += (sender, eventArgs) => { if (!_singleInstance) Shutdown(); };
            MainWindow = window;
            window.Show();
        }

        private void OnDispatcherUnhandledException(object sender, DispatcherUnhandledExceptionEventArgs e)
        {
            if (_demo || MainWindow == null) return;
            AppLog.Write("Unhandled UI exception: " + e.Exception);
            e.Handled = true;
            try
            {
                MessageBox.Show(UiLanguage.Text("UnexpectedError") + "\n\n" + e.Exception.Message,
                    "Lumen VPN", MessageBoxButton.OK, MessageBoxImage.Warning);
            }
            catch { }
        }
    }
}
