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

        public App(bool demo, bool autostart, string shotPath)
        {
            _demo = demo;
            _autostart = autostart;
            _shotPath = shotPath;
            ShutdownMode = ShutdownMode.OnExplicitShutdown;
            DispatcherUnhandledException += OnDispatcherUnhandledException;
        }

        protected override void OnStartup(StartupEventArgs e)
        {
            base.OnStartup(e);
            AppLog.Write("Lumen starting. demo=" + _demo + " autostart=" + _autostart);

            AppSettings settings = AppSettings.Load();
            ThemeManager.Initialize(this, settings.Theme);

            MainWindow window = new MainWindow(settings, _demo, _autostart, _shotPath);
            MainWindow = window;
            window.Show();
        }

        private void OnDispatcherUnhandledException(object sender, DispatcherUnhandledExceptionEventArgs e)
        {
            AppLog.Write("Unhandled UI exception: " + e.Exception);
            e.Handled = true;
            try
            {
                MessageBox.Show("Lumen 遇到了一个意外错误。\n\n" + e.Exception.Message,
                    "Lumen VPN", MessageBoxButton.OK, MessageBoxImage.Warning);
            }
            catch { }
        }
    }
}
