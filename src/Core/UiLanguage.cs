using System.Windows;

namespace LumenVPN
{
    internal static class UiLanguage
    {
        private static ResourceDictionary _resources;

        public static bool IsEnglish { get; private set; }

        private static readonly string[,] Labels =
        {
            { "Theme", "切换主题", "Toggle theme" },
            { "Settings", "设置", "Settings" },
            { "Minimize", "最小化", "Minimize" },
            { "Maximize", "最大化", "Maximize" },
            { "Close", "关闭", "Close" },
            { "Profiles", "配置", "Profiles" },
            { "AddProfile", "添加配置", "Add profile" },
            { "NoProfiles", "暂无配置", "No profiles" },
            { "ImportHint", "导入一个 .ovpn 文件开始", "Import an .ovpn file to get started" },
            { "Import", "导入配置", "Import profile" },
            { "ImportFormats", ".ovpn · 内联证书 · 支持拖放", ".ovpn · Inline certificates · Drag and drop" },
            { "SelectProfile", "选择配置后即可连接 VPN", "Select a profile to connect" },
            { "Disconnected", "未连接", "Disconnected" },
            { "Connected", "已连接", "Connected" },
            { "Connecting", "正在连接", "Connecting" },
            { "Disconnecting", "正在断开", "Disconnecting" },
            { "Authenticating", "等待验证", "Awaiting authentication" },
            { "ConnectionError", "连接异常", "Connection error" },
            { "Connect", "连接", "Connect" },
            { "Disconnect", "断开连接", "Disconnect" },
            { "CancelConnection", "取消连接", "Cancel connection" },
            { "KillSwitchOff", "OpenVPN · Kill Switch 未启用", "OpenVPN · Kill Switch off" },
            { "ConnectionDetails", "连接详情", "Connection details" },
            { "Idle", "待机", "Idle" },
            { "Online", "在线", "Online" },
            { "Server", "服务器", "Server" },
            { "Protocol", "协议", "Protocol" },
            { "TunnelAddress", "隧道地址", "Tunnel address" },
            { "SessionDuration", "会话时长", "Duration" },
            { "Latency", "HTTPS 响应", "HTTPS response" },
            { "SpeedTest", "VPN 测速", "Test VPN speed" },
            { "DownloadSpeed", "下载速度", "Download speed" },
            { "SpeedTestConnect", "连接 VPN 后可测速", "Connect VPN to test" },
            { "SpeedTestReady", "可开始测速", "Ready to test" },
            { "SpeedTesting", "正在测速…", "Testing speed…" },
            { "SpeedTestComplete", "测速完成", "Test complete" },
            { "SpeedTestCanceled", "测速已取消", "Test canceled" },
            { "SpeedTestTimeout", "测速超时", "Test timed out" },
            { "SpeedTestDns", "无法解析测速服务器", "Test server DNS lookup failed" },
            { "SpeedTestServer", "测速服务器响应异常", "Invalid test server response" },
            { "SpeedTestFailed", "测速连接中断或不可用", "Test connection interrupted or unavailable" },
            { "ViewLog", "查看会话日志  →", "View session log  →" },
            { "EngineIdle", "本地引擎待命", "Local engine idle" },
            { "EngineConnected", "OpenVPN 已连接", "OpenVPN connected" },
            { "Appearance", "外观", "Appearance" },
            { "SystemTheme", "跟随系统", "System" },
            { "LightTheme", "浅色", "Light" },
            { "DarkTheme", "深色", "Dark" },
            { "Language", "语言", "Language" },
            { "Startup", "启动", "Startup" },
            { "LaunchAtLogin", "开机启动", "Launch at login" },
            { "LaunchAtLoginHint", "登录 Windows 时启动 Lumen", "Start Lumen when you sign in to Windows" },
            { "AutoConnect", "自动连接", "Connect automatically" },
            { "AutoConnectHint", "启动后连接上次使用的配置", "Connect to the last used profile on startup" },
            { "Behavior", "行为", "Behavior" },
            { "KeepInTray", "驻留托盘", "Keep in system tray" },
            { "KeepInTrayHint", "关闭窗口时保持隧道运行", "Keep the tunnel running when the window closes" },
            { "Notifications", "状态通知", "Status notifications" },
            { "NotificationsHint", "连接或断开时显示系统通知", "Show notifications when connecting or disconnecting" },
            { "LocalData", "本地数据", "Local data" },
            { "OpenProfiles", "打开配置文件夹  →", "Open profiles folder  →" },
            { "OpenLogs", "打开日志文件夹  →", "Open logs folder  →" },
            { "OpenEngine", "查看 OpenVPN 引擎路径  →", "Open OpenVPN engine folder  →" },
            { "OpenVpnEngine", "OpenVPN 引擎", "OpenVPN engine" },
            { "Done", "完成", "Done" },
            { "Credentials", "需要身份验证", "Authentication required" },
            { "CredentialsHint", "此配置需要用户名与密码", "This profile requires a username and password" },
            { "RememberCredentials", "在此设备上安全记住", "Remember on this device" },
            { "CredentialStorage", "使用 Windows DPAPI 加密保存", "Encrypted with Windows DPAPI" },
            { "Cancel", "取消", "Cancel" },
            { "Continue", "继续", "Continue" },
            { "RemoveProfile", "移除配置？", "Remove profile?" },
            { "RemoveProfileHint", "配置文件将从 Lumen 的配置列表中移除。", "The profile will be removed from Lumen’s profile list." },
            { "Remove", "移除", "Remove" },
            { "DropProfile", "释放以导入配置", "Drop to import profile" },
            { "DropProfileHint", "支持 .ovpn 文件", "Supports .ovpn files" },
            { "Demo", "示例模式", "Demo mode" },
            { "DemoProfile", "示例节点", "Example profile" },
            { "OpenLumen", "打开 Lumen", "Open Lumen" },
            { "QuitLumen", "退出 Lumen", "Quit Lumen" },
            { "NoServer", "未指定服务器", "No server specified" },
            { "ProfileFilter", "OpenVPN 配置 (*.ovpn)|*.ovpn", "OpenVPN profiles (*.ovpn)|*.ovpn" },
            { "UnsafeProfile", "此配置包含预览版拒绝执行的脚本或外部组件指令：{0}。", "This profile contains scripts or external component directives blocked by the preview: {0}." },
            { "MissingEngine", "找不到 OpenVPN 引擎。", "The OpenVPN engine was not found." },
            { "UnsupportedAuth", "此预览版不支持交互式凭据。请使用 Electron 版连接此配置。", "This preview does not support interactive credentials. Use the Electron version to connect with this profile." },
            { "EngineStopped", "OpenVPN 已停止。请检查所选配置是否可用。", "OpenVPN stopped. Check the selected profile." },
            { "UnexpectedError", "Lumen 遇到了一个意外错误。", "Lumen encountered an unexpected error." }
        };

        public static void Apply(string language)
        {
            IsEnglish = language == "en";
            var resources = new ResourceDictionary();
            for (int row = 0; row < Labels.GetLength(0); row++)
                resources["Ui" + Labels[row, 0]] = Labels[row, IsEnglish ? 2 : 1];

            var dictionaries = Application.Current.Resources.MergedDictionaries;
            if (_resources == null) dictionaries.Add(resources);
            else dictionaries[dictionaries.IndexOf(_resources)] = resources;
            _resources = resources;
        }

        public static string Text(string name)
        {
            return (string)_resources["Ui" + name];
        }
    }
}
