using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;
using Microsoft.Win32;

namespace LumenVPN
{
    internal static class ThemeManager
    {
        public const string Light = "light";
        public const string Dark = "dark";
        public const string System = "system";

        private static Application _application;
        private static ResourceDictionary _themeDictionary;
        private static string _mode = System;

        public static event EventHandler Changed;

        public static string Mode
        {
            get { return _mode; }
        }

        public static bool IsDark { get; private set; }

        public static void Initialize(Application application, string mode)
        {
            _application = application;

            FontFamily appFont = new FontFamily("SF Pro Text, SF Pro Display, Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI");
            FontFamily displayFont = new FontFamily("SF Pro Display, Segoe UI Variable Display, Segoe UI, Microsoft YaHei UI");
            FontFamily monoFont = new FontFamily("SF Mono, Cascadia Mono, Cascadia Code, Consolas, Microsoft YaHei UI");

            application.Resources["AppFont"] = appFont;
            application.Resources["DisplayFont"] = displayFont;
            application.Resources["MonoFont"] = monoFont;

            ResourceDictionary controls = LoadDictionary("Controls");
            application.Resources.MergedDictionaries.Add(controls);

            Apply(mode, false);
        }

        public static void Apply(string mode, bool notify)
        {
            if (_application == null) return;
            if (string.IsNullOrEmpty(mode)) mode = System;
            mode = mode.ToLowerInvariant();
            if (mode != Light && mode != Dark && mode != System) mode = System;

            _mode = mode;
            IsDark = mode == Dark || (mode == System && !SystemUsesLightTheme());

            ResourceDictionary next = LoadDictionary(IsDark ? "Dark" : "Light");

            if (_themeDictionary != null)
            {
                int index = _application.Resources.MergedDictionaries.IndexOf(_themeDictionary);
                if (index >= 0)
                    _application.Resources.MergedDictionaries[index] = next;
                else
                    _application.Resources.MergedDictionaries.Add(next);
            }
            else
            {
                _application.Resources.MergedDictionaries.Add(next);
            }
            _themeDictionary = next;

            if (notify && Changed != null)
                Changed(null, EventArgs.Empty);
        }

        public static string Toggle()
        {
            string next = IsDark ? Light : Dark;
            Apply(next, true);
            return next;
        }

        public static bool SystemUsesLightTheme()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(
                    @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", false))
                {
                    if (key != null)
                    {
                        object value = key.GetValue("AppsUseLightTheme");
                        if (value is int)
                            return (int)value != 0;
                    }
                }
            }
            catch { }
            return true;
        }

        private static ResourceDictionary LoadDictionary(string name)
        {
            return (ResourceDictionary)Application.LoadComponent(new Uri("/LumenVPN;component/UI/" + name + ".xaml", UriKind.Relative));
        }

    }
}
