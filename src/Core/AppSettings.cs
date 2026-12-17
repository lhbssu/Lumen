using System;
using System.IO;
using System.Xml.Serialization;

namespace LumenVPN
{
    [Serializable]
    public class AppSettings
    {
        public string Theme = "system";
        public string Language = "zh-CN";
        public bool LaunchAtLogin;
        public bool AutoConnect;
        public bool MinimizeToTray = true;
        public bool Notifications = true;
        public string LastProfilePath = "";
        public double WindowWidth = 1180;
        public double WindowHeight = 800;
        public bool TrayHintShown;

        public static AppSettings Load()
        {
            try
            {
                if (File.Exists(AppPaths.SettingsFile))
                {
                    XmlSerializer serializer = new XmlSerializer(typeof(AppSettings));
                    using (FileStream stream = File.OpenRead(AppPaths.SettingsFile))
                    {
                        AppSettings loaded = (AppSettings)serializer.Deserialize(stream);
                        if (loaded != null)
                            return loaded;
                    }
                }
            }
            catch (Exception ex)
            {
                AppLog.Write("Settings load failed: " + ex.Message);
            }
            return new AppSettings();
        }

        public void Save()
        {
            try
            {
                string dir = Path.GetDirectoryName(AppPaths.SettingsFile);
                Directory.CreateDirectory(dir);
                string temp = AppPaths.SettingsFile + ".tmp";
                XmlSerializer serializer = new XmlSerializer(typeof(AppSettings));
                using (FileStream stream = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    serializer.Serialize(stream, this);
                }
                if (File.Exists(AppPaths.SettingsFile))
                    File.Delete(AppPaths.SettingsFile);
                File.Move(temp, AppPaths.SettingsFile);
            }
            catch (Exception ex)
            {
                AppLog.Write("Settings save failed: " + ex.Message);
            }
        }
    }
}
