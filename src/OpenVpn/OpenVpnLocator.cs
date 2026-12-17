using System;
using System.Collections.Generic;
using System.IO;
using Microsoft.Win32;

namespace LumenVPN.OpenVpn
{
    internal static class OpenVpnLocator
    {
        public static string FindExecutable()
        {
            string bundled = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LumenVPN", "openvpn", "bin", "openvpn.exe");
            if (File.Exists(bundled)) return bundled;
            try
            {
                using (RegistryKey key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\OpenVPN", false))
                {
                    if (key != null)
                    {
                        string path = key.GetValue("exe_path") as string;
                        if (!string.IsNullOrEmpty(path) && File.Exists(path))
                            return path;
                    }
                }
            }
            catch { }

            try
            {
                using (RegistryKey key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\OpenVPN", false))
                {
                    if (key != null)
                    {
                        string path = key.GetValue("exe_path") as string;
                        if (!string.IsNullOrEmpty(path) && File.Exists(path))
                            return path;
                    }
                }
            }
            catch { }

            string[] candidates = new string[]
            {
                @"C:\Program Files\OpenVPN\bin\openvpn.exe",
                @"C:\Program Files (x86)\OpenVPN\bin\openvpn.exe"
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i])) return candidates[i];
            }
            return null;
        }

        public static List<string> FindConfigDirectories()
        {
            List<string> dirs = new List<string>();
            AddRegistryDirectory(dirs, @"SOFTWARE\OpenVPN");
            AddRegistryDirectory(dirs, @"SOFTWARE\WOW6432Node\OpenVPN");
            AddDirectory(dirs, @"C:\Program Files\OpenVPN\config");
            AddDirectory(dirs, @"C:\Program Files (x86)\OpenVPN\config");
            return dirs;
        }

        private static void AddRegistryDirectory(List<string> dirs, string keyPath)
        {
            try
            {
                using (RegistryKey key = Registry.LocalMachine.OpenSubKey(keyPath, false))
                {
                    if (key == null) return;
                    string dir = key.GetValue("config_dir") as string;
                    AddDirectory(dirs, dir);
                }
            }
            catch { }
        }

        private static void AddDirectory(List<string> dirs, string dir)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
            for (int i = 0; i < dirs.Count; i++)
            {
                if (string.Equals(dirs[i], dir, StringComparison.OrdinalIgnoreCase))
                    return;
            }
            dirs.Add(dir);
        }
    }
}
