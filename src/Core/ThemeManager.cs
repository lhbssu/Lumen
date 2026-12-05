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

            FontFamily appFont = PickFont(
                new string[] { "SF Pro Text", "SF Pro Display", "Segoe UI Variable Text", "Segoe UI" },
                "Microsoft YaHei UI");
            FontFamily displayFont = PickFont(
                new string[] { "SF Pro Display", "Segoe UI Variable Display", "Segoe UI" },
                "Microsoft YaHei UI");
            FontFamily monoFont = PickFont(
                new string[] { "SF Mono", "Cascadia Mono", "Cascadia Code", "Consolas" },
                "Microsoft YaHei UI");

            application.Resources["AppFont"] = appFont;
            application.Resources["DisplayFont"] = displayFont;
            application.Resources["MonoFont"] = monoFont;

            ResourceDictionary controls = (ResourceDictionary)ResourceLoader.LoadXaml("LumenVPN.Resources.Controls.xaml");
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

            string resourceName = IsDark ? "LumenVPN.Resources.Dark.xaml" : "LumenVPN.Resources.Light.xaml";
            ResourceDictionary next = (ResourceDictionary)ResourceLoader.LoadXaml(resourceName);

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

        private static FontFamily PickFont(string[] preferred, string fallback)
        {
            HashSet<string> installed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                foreach (FontFamily family in Fonts.SystemFontFamilies)
                    installed.Add(family.Source);
            }
            catch { }

            string primary = null;
            for (int i = 0; i < preferred.Length; i++)
            {
                if (installed.Contains(preferred[i]))
                {
                    primary = preferred[i];
                    break;
                }
            }
            if (primary == null) primary = preferred[preferred.Length - 1];
            return new FontFamily(primary + ", " + fallback);
        }
    }
}
