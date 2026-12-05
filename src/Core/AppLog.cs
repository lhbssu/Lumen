using System;
using System.IO;
using System.Text;

namespace LumenVPN
{
    internal static class AppLog
    {
        private static readonly object Gate = new object();

        public static string LogDirectory
        {
            get { return Path.Combine(AppPaths.DataDirectory, "logs"); }
        }

        public static void Write(string message)
        {
            try
            {
                lock (Gate)
                {
                    Directory.CreateDirectory(LogDirectory);
                    string path = Path.Combine(LogDirectory, "lumen.log");
                    FileInfo info = new FileInfo(path);
                    if (info.Exists && info.Length > 1024 * 1024)
                    {
                        string old = Path.Combine(LogDirectory, "lumen.old.log");
                        try { File.Delete(old); } catch { }
                        try { File.Move(path, old); } catch { }
                    }
                    string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + "  " + message + Environment.NewLine;
                    File.AppendAllText(path, line, new UTF8Encoding(false));
                }
            }
            catch
            {
                // Logging must never take the application down.
            }
        }
    }
}
