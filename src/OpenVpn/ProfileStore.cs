using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;

namespace LumenVPN.OpenVpn
{
    internal static class ProfileStore
    {
        private static readonly string[] ReferencedFileDirectives = new string[]
        {
            "ca", "cert", "key", "pkcs12", "tls-auth", "tls-crypt", "tls-crypt-v2",
            "dh", "auth-user-pass", "crl-verify", "extra-certs", "secret", "pkcs11"
        };

        public static List<Profile> Discover()
        {
            List<Profile> profiles = new List<Profile>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            AddDirectory(profiles, seen, AppPaths.ProfilesDirectory, true);
            List<string> configDirs = OpenVpnLocator.FindConfigDirectories();
            for (int i = 0; i < configDirs.Count; i++)
                AddDirectory(profiles, seen, configDirs[i], false);

            profiles.Sort(delegate(Profile a, Profile b)
            {
                if (a.IsManaged != b.IsManaged) return a.IsManaged ? -1 : 1;
                return string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
            });
            return profiles;
        }

        private static void AddDirectory(List<Profile> profiles, HashSet<string> seen, string dir, bool managed)
        {
            if (!Directory.Exists(dir)) return;
            try
            {
                string[] files = Directory.GetFiles(dir, "*.ovpn", SearchOption.AllDirectories);
                for (int i = 0; i < files.Length; i++)
                {
                    string full = Path.GetFullPath(files[i]);
                    if (!seen.Add(full)) continue;
                    Profile profile = Profile.Load(full, managed || AppPaths.IsManagedProfile(full));
                    profiles.Add(profile);
                }
            }
            catch (Exception ex)
            {
                AppLog.Write("Profile discovery failed (" + dir + "): " + ex.Message);
            }
        }

        public static Profile Import(string sourcePath)
        {
            if (string.IsNullOrEmpty(sourcePath) || !File.Exists(sourcePath))
                throw new FileNotFoundException("找不到配置文件。", sourcePath);
            if (!string.Equals(Path.GetExtension(sourcePath), ".ovpn", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("请选择 .ovpn 配置文件。");

            string sourceFull = Path.GetFullPath(sourcePath);
            if (AppPaths.IsManagedProfile(sourceFull))
                return Profile.Load(sourceFull, true);

            Directory.CreateDirectory(AppPaths.ProfilesDirectory);
            string baseName = SanitizeFileName(Path.GetFileNameWithoutExtension(sourceFull));
            string destination = UniquePath(AppPaths.ProfilesDirectory, baseName, ".ovpn");
            File.Copy(sourceFull, destination, false);

            CopyReferencedFiles(sourceFull, destination);
            Profile profile = Profile.Load(destination, true);
            AppLog.Write("Imported profile: " + sourceFull + " -> " + destination);
            return profile;
        }

        public static void Remove(Profile profile)
        {
            if (profile == null) return;
            if (!AppPaths.IsManagedProfile(profile.FilePath))
                throw new InvalidOperationException("内置 OpenVPN 目录中的配置不会被删除。");
            if (File.Exists(profile.FilePath))
                File.Delete(profile.FilePath);
            CredentialStore.Remove(profile.FilePath);
            AppLog.Write("Removed profile: " + profile.FilePath);
        }

        public static void Reveal(Profile profile)
        {
            if (profile == null || !File.Exists(profile.FilePath)) return;
            try
            {
                Process.Start("explorer.exe", "/select,\"" + profile.FilePath + "\"");
            }
            catch { }
        }

        public static void OpenProfilesFolder()
        {
            try { Process.Start("explorer.exe", "\"" + AppPaths.ProfilesDirectory + "\""); }
            catch { }
        }

        public static void OpenLogsFolder()
        {
            try { Process.Start("explorer.exe", "\"" + AppPaths.LogDirectory + "\""); }
            catch { }
        }

        private static void CopyReferencedFiles(string sourceConfig, string destinationConfig)
        {
            try
            {
                string sourceDir = Path.GetDirectoryName(sourceConfig);
                string destDir = Path.GetDirectoryName(destinationConfig);
                bool inline = false;
                string[] lines = File.ReadAllLines(sourceConfig, Encoding.UTF8);
                for (int i = 0; i < lines.Length; i++)
                {
                    string line = lines[i].Trim();
                    if (line.StartsWith("<"))
                    {
                        inline = !line.StartsWith("</");
                        continue;
                    }
                    if (inline || line.Length == 0 || line[0] == '#' || line[0] == ';') continue;
                    List<string> tokens = Profile.SplitArguments(line);
                    if (tokens.Count < 2) continue;
                    string directive = tokens[0].ToLowerInvariant();
                    if (Array.IndexOf(ReferencedFileDirectives, directive) < 0) continue;

                    string reference = tokens[1];
                    if (string.IsNullOrEmpty(reference) || reference.StartsWith("<") ||
                        reference.StartsWith("[") || Path.IsPathRooted(reference))
                        continue;

                    string sourceFile = Path.GetFullPath(Path.Combine(sourceDir, reference));
                    if (!File.Exists(sourceFile)) continue;
                    string relative = reference.Replace('/', '\\').TrimStart('\\');
                    string destinationFile = Path.GetFullPath(Path.Combine(destDir, relative));
                    string destRoot = Path.GetFullPath(destDir).TrimEnd('\\') + "\\";
                    if (!destinationFile.StartsWith(destRoot, StringComparison.OrdinalIgnoreCase))
                        continue;
                    string parent = Path.GetDirectoryName(destinationFile);
                    if (!Directory.Exists(parent)) Directory.CreateDirectory(parent);
                    if (!File.Exists(destinationFile))
                        File.Copy(sourceFile, destinationFile, false);
                }
            }
            catch (Exception ex)
            {
                AppLog.Write("Referenced file copy failed: " + ex.Message);
            }
        }

        private static string UniquePath(string dir, string baseName, string extension)
        {
            string path = Path.Combine(dir, baseName + extension);
            int counter = 2;
            while (File.Exists(path))
            {
                path = Path.Combine(dir, baseName + " " + counter.ToString() + extension);
                counter++;
            }
            return path;
        }

        private static string SanitizeFileName(string name)
        {
            if (string.IsNullOrEmpty(name)) return "profile";
            char[] invalid = Path.GetInvalidFileNameChars();
            StringBuilder builder = new StringBuilder(name.Length);
            for (int i = 0; i < name.Length; i++)
            {
                char c = name[i];
                builder.Append(Array.IndexOf(invalid, c) >= 0 ? '-' : c);
            }
            string result = builder.ToString().Trim().TrimEnd('.');
            return result.Length == 0 ? "profile" : result;
        }
    }
}
