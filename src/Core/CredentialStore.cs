using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Xml.Serialization;

namespace LumenVPN
{
    [Serializable]
    public class CredentialRecord
    {
        public string ProfilePath = "";
        public string Username = "";
        public string Password = "";
    }

    [Serializable]
    public class CredentialFile
    {
        public List<CredentialRecord> Items = new List<CredentialRecord>();
    }

    internal static class CredentialStore
    {
        private static readonly object Gate = new object();
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("LumenVPN.Credentials.v1");

        public static bool TryGet(string profilePath, out string username, out string password)
        {
            username = "";
            password = "";
            try
            {
                CredentialFile file = Read();
                if (file == null) return false;
                for (int i = 0; i < file.Items.Count; i++)
                {
                    if (string.Equals(file.Items[i].ProfilePath, profilePath, StringComparison.OrdinalIgnoreCase))
                    {
                        username = file.Items[i].Username ?? "";
                        password = file.Items[i].Password ?? "";
                        return !string.IsNullOrEmpty(username) || !string.IsNullOrEmpty(password);
                    }
                }
            }
            catch (Exception ex)
            {
                AppLog.Write("Credential read failed: " + ex.Message);
            }
            return false;
        }

        public static void Save(string profilePath, string username, string password)
        {
            try
            {
                lock (Gate)
                {
                    CredentialFile file = Read() ?? new CredentialFile();
                    file.Items.RemoveAll(delegate(CredentialRecord item)
                    {
                        return string.Equals(item.ProfilePath, profilePath, StringComparison.OrdinalIgnoreCase);
                    });
                    if (!string.IsNullOrEmpty(username) || !string.IsNullOrEmpty(password))
                    {
                        CredentialRecord record = new CredentialRecord();
                        record.ProfilePath = profilePath;
                        record.Username = username ?? "";
                        record.Password = password ?? "";
                        file.Items.Add(record);
                    }
                    Write(file);
                }
            }
            catch (Exception ex)
            {
                AppLog.Write("Credential save failed: " + ex.Message);
            }
        }

        public static void Remove(string profilePath)
        {
            try
            {
                lock (Gate)
                {
                    CredentialFile file = Read();
                    if (file == null) return;
                    file.Items.RemoveAll(delegate(CredentialRecord item)
                    {
                        return string.Equals(item.ProfilePath, profilePath, StringComparison.OrdinalIgnoreCase);
                    });
                    Write(file);
                }
            }
            catch { }
        }

        private static CredentialFile Read()
        {
            if (!File.Exists(AppPaths.CredentialsFile)) return null;
            byte[] encrypted = File.ReadAllBytes(AppPaths.CredentialsFile);
            byte[] plain = ProtectedData.Unprotect(encrypted, Entropy, DataProtectionScope.CurrentUser);
            XmlSerializer serializer = new XmlSerializer(typeof(CredentialFile));
            using (MemoryStream stream = new MemoryStream(plain))
            {
                return (CredentialFile)serializer.Deserialize(stream);
            }
        }

        private static void Write(CredentialFile file)
        {
            XmlSerializer serializer = new XmlSerializer(typeof(CredentialFile));
            using (MemoryStream stream = new MemoryStream())
            {
                serializer.Serialize(stream, file);
                byte[] plain = stream.ToArray();
                byte[] encrypted = ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser);
                File.WriteAllBytes(AppPaths.CredentialsFile, encrypted);
            }
        }
    }
}
