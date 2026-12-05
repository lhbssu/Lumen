using System;
using System.IO;
using System.Reflection;
using System.Windows.Markup;
using System.Windows.Media.Imaging;

namespace LumenVPN
{
    internal static class ResourceLoader
    {
        public static object LoadXaml(string logicalName)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(logicalName))
            {
                if (stream == null)
                    throw new InvalidOperationException("Missing resource: " + logicalName);
                return XamlReader.Load(stream);
            }
        }

        public static BitmapImage LoadBitmap(string logicalName)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(logicalName))
            {
                if (stream == null)
                    throw new InvalidOperationException("Missing resource: " + logicalName);
                BitmapImage image = new BitmapImage();
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                image.StreamSource = stream;
                image.EndInit();
                image.Freeze();
                return image;
            }
        }

        public static Stream Open(string logicalName)
        {
            Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(logicalName);
            if (stream == null)
                throw new InvalidOperationException("Missing resource: " + logicalName);
            return stream;
        }
    }
}
