using System;
using System.IO;

namespace LumenVPN
{
    internal static class AppPaths
    {
        public static string DataDirectory
        {
            get
            {
                string dir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "LumenVPN");
                Directory.CreateDirectory(dir);
                return dir;
            }
        }

        public static string ProfilesDirectory
        {
            get
            {
                string dir = Path.Combine(DataDirectory, "profiles");
                Directory.CreateDirectory(dir);
                return dir;
            }
        }

        public static string SettingsFile
        {
            get { return Path.Combine(DataDirectory, "settings.xml"); }
        }

        public static string CredentialsFile
        {
            get { return Path.Combine(DataDirectory, "credentials.bin"); }
        }

        public static string ExecutablePath
        {
            get
            {
                try
                {
                    return System.Diagnostics.Process.GetCurrentProcess().MainModule.FileName;
                }
                catch
                {
                    return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "LumenVPN.exe");
                }
            }
        }

        public static string SessionLogFile
        {
            get
            {
                Directory.CreateDirectory(LogDirectory);
                return Path.Combine(LogDirectory, "openvpn-" + DateTime.Now.ToString("yyyyMMdd") + ".log");
            }
        }

        public static string LogDirectory
        {
            get
            {
                string dir = Path.Combine(DataDirectory, "logs");
                Directory.CreateDirectory(dir);
                return dir;
            }
        }

        public static bool IsManagedProfile(string path)
        {
            try
            {
                string root = Path.GetFullPath(ProfilesDirectory).TrimEnd('\\') + "\\";
                string full = Path.GetFullPath(path);
                return full.StartsWith(root, StringComparison.OrdinalIgnoreCase);
            }
            catch
            {
                return false;
            }
        }
    }
}
