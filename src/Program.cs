using System;
using System.IO;
using System.Threading;
using System.Windows;

namespace LumenVPN
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            bool engineMode = Array.IndexOf(args, "--engine") >= 0;
            if (engineMode)
            {
                string token = GetOption(args, "--token");
                try
                {
                    OpenVpn.EngineHost.Run(token);
                }
                catch (Exception ex)
                {
                    AppLog.Write("Engine fatal: " + ex);
                }
                return;
            }

            bool demo = Array.IndexOf(args, "--demo") >= 0;
            bool autostart = Array.IndexOf(args, "--autostart") >= 0;
            string shot = GetOption(args, "--shot");

            bool ownsMutex = false;
            Mutex mutex = null;
            if (!demo && string.IsNullOrEmpty(shot))
            {
                mutex = new Mutex(true, "LumenVPN.SingleInstance", out ownsMutex);
                if (!ownsMutex)
                {
                    NativeMethods.ActivateExistingWindow("Lumen VPN");
                    return;
                }
            }

            try
            {
                System.Windows.Forms.Application.EnableVisualStyles();
                System.Windows.Forms.Application.SetCompatibleTextRenderingDefault(false);
                App app = new App(demo, autostart, shot);
                app.Run();
            }
            catch (Exception ex)
            {
                AppLog.Write("UI fatal: " + ex);
                MessageBox.Show("Lumen 无法启动。\n\n" + ex.Message, "Lumen VPN",
                    MessageBoxButton.OK, MessageBoxImage.Error);
            }
            finally
            {
                if (mutex != null)
                {
                    try { mutex.ReleaseMutex(); } catch { }
                    mutex.Dispose();
                }
            }
        }

        private static string GetOption(string[] args, string name)
        {
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase))
                    return args[i + 1];
            }
            return null;
        }
    }
}
