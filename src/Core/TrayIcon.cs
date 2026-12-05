using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

namespace LumenVPN
{
    internal class TrayIcon : IDisposable
    {
        private readonly NotifyIcon _notifyIcon;
        private readonly ContextMenuStrip _menu;
        private readonly ToolStripMenuItem _statusItem;
        private readonly ToolStripMenuItem _connectItem;
        private readonly Icon _icon;
        private VpnState _state = VpnState.Disconnected;

        public Action OpenAction { get; set; }
        public Action ToggleConnectionAction { get; set; }
        public Action SettingsAction { get; set; }
        public Action ExitAction { get; set; }

        public TrayIcon()
        {
            using (Stream stream = ResourceLoader.Open("LumenVPN.Resources.lumen.ico"))
            {
                using (Icon source = new Icon(stream))
                {
                    _icon = (Icon)source.Clone();
                }
            }

            _menu = new ContextMenuStrip();
            _menu.ShowImageMargin = false;
            _menu.RenderMode = ToolStripRenderMode.System;
            _menu.Font = new Font("Segoe UI", 9f);

            _statusItem = new ToolStripMenuItem("Lumen · 未连接");
            _statusItem.Enabled = false;
            _menu.Items.Add(_statusItem);
            _menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem open = new ToolStripMenuItem("打开 Lumen");
            open.Click += delegate { if (OpenAction != null) OpenAction(); };
            _menu.Items.Add(open);

            _connectItem = new ToolStripMenuItem("连接");
            _connectItem.Click += delegate { if (ToggleConnectionAction != null) ToggleConnectionAction(); };
            _menu.Items.Add(_connectItem);

            ToolStripMenuItem settings = new ToolStripMenuItem("设置");
            settings.Click += delegate { if (SettingsAction != null) SettingsAction(); };
            _menu.Items.Add(settings);

            _menu.Items.Add(new ToolStripSeparator());
            ToolStripMenuItem exit = new ToolStripMenuItem("退出 Lumen");
            exit.Click += delegate { if (ExitAction != null) ExitAction(); };
            _menu.Items.Add(exit);

            _notifyIcon = new NotifyIcon();
            _notifyIcon.Icon = _icon;
            _notifyIcon.Text = "Lumen VPN · 未连接";
            _notifyIcon.ContextMenuStrip = _menu;
            _notifyIcon.Visible = true;
            _notifyIcon.DoubleClick += delegate { if (OpenAction != null) OpenAction(); };
            _notifyIcon.BalloonTipClicked += delegate { if (OpenAction != null) OpenAction(); };
        }

        public void SetState(VpnState state, string detail)
        {
            _state = state;
            string status;
            switch (state)
            {
                case VpnState.Connected: status = "已保护"; break;
                case VpnState.Connecting: status = "正在连接"; break;
                case VpnState.Authenticating: status = "等待验证"; break;
                case VpnState.Disconnecting: status = "正在断开"; break;
                case VpnState.Error: status = "连接异常"; break;
                default: status = "未连接"; break;
            }
            _statusItem.Text = "Lumen · " + status;
            _connectItem.Text = state == VpnState.Connected ? "断开连接" : "连接";
            _connectItem.Enabled = state != VpnState.Disconnecting && state != VpnState.Connecting && state != VpnState.Authenticating;
            string tip = "Lumen VPN · " + status;
            if (tip.Length > 62) tip = tip.Substring(0, 62);
            _notifyIcon.Text = tip;
        }

        public void ShowBalloon(string title, string text)
        {
            try
            {
                _notifyIcon.BalloonTipTitle = title;
                _notifyIcon.BalloonTipText = text;
                _notifyIcon.BalloonTipIcon = ToolTipIcon.None;
                _notifyIcon.ShowBalloonTip(3200);
            }
            catch { }
        }

        public void Dispose()
        {
            try
            {
                _notifyIcon.Visible = false;
                _notifyIcon.Dispose();
                _menu.Dispose();
                _icon.Dispose();
            }
            catch { }
        }
    }
}
