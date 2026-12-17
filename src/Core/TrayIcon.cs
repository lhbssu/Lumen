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
        private readonly ToolStripMenuItem _openItem;
        private readonly ToolStripMenuItem _settingsItem;
        private readonly ToolStripMenuItem _exitItem;
        private readonly TrayMenuRenderer _renderer = new TrayMenuRenderer();
        private readonly Icon _icon;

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
            _menu.Renderer = _renderer;
            _menu.Font = SystemFonts.MenuFont;
            _menu.Padding = new Padding(6, 7, 6, 7);
            _menu.MinimumSize = new Size(210, 0);
            _menu.SizeChanged += delegate
            {
                if (_menu.Width < 24 || _menu.Height < 24) return;
                using (var outline = TrayMenuRenderer.RoundedRectangle(_menu.ClientRectangle, 10))
                    _menu.Region = new Region(outline);
            };

            _statusItem = CreateItem(TrayMenuGlyph.Status);
            _statusItem.Enabled = false;
            _statusItem.Padding = new Padding(30, 8, 12, 8);
            _menu.Items.Add(_statusItem);
            _menu.Items.Add(new ToolStripSeparator());

            _openItem = CreateItem(TrayMenuGlyph.Window);
            _openItem.Click += delegate { if (OpenAction != null) OpenAction(); };
            _menu.Items.Add(_openItem);

            _connectItem = CreateItem(TrayMenuGlyph.Power);
            _connectItem.Click += delegate { if (ToggleConnectionAction != null) ToggleConnectionAction(); };
            _menu.Items.Add(_connectItem);

            _settingsItem = CreateItem(TrayMenuGlyph.Settings);
            _settingsItem.Click += delegate { if (SettingsAction != null) SettingsAction(); };
            _menu.Items.Add(_settingsItem);

            _menu.Items.Add(new ToolStripSeparator());
            _exitItem = CreateItem(TrayMenuGlyph.Exit);
            _exitItem.Click += delegate { if (ExitAction != null) ExitAction(); };
            _menu.Items.Add(_exitItem);

            _notifyIcon = new NotifyIcon();
            _notifyIcon.Icon = _icon;
            _notifyIcon.ContextMenuStrip = _menu;
            RefreshLanguage();
            _notifyIcon.Visible = true;
            _notifyIcon.DoubleClick += delegate { if (OpenAction != null) OpenAction(); };
            _notifyIcon.BalloonTipClicked += delegate { if (OpenAction != null) OpenAction(); };
        }

        private static ToolStripMenuItem CreateItem(TrayMenuGlyph glyph)
        {
            return new ToolStripMenuItem { Tag = glyph, Padding = new Padding(30, 5, 14, 5) };
        }

        public void RefreshLanguage()
        {
            _openItem.Text = UiLanguage.Text("OpenLumen");
            _settingsItem.Text = UiLanguage.Text("Settings");
            _exitItem.Text = UiLanguage.Text("QuitLumen");
            SetState(_renderer.State, null);
        }

        public void SetState(VpnState state, string detail)
        {
            string statusKey;
            switch (state)
            {
                case VpnState.Connected: statusKey = "Connected"; break;
                case VpnState.Connecting: statusKey = "Connecting"; break;
                case VpnState.Authenticating: statusKey = "Authenticating"; break;
                case VpnState.Disconnecting: statusKey = "Disconnecting"; break;
                case VpnState.Error: statusKey = "ConnectionError"; break;
                default: statusKey = "Disconnected"; break;
            }
            string status = UiLanguage.Text(statusKey);
            _statusItem.Text = "Lumen · " + status;
            _renderer.State = state;
            _statusItem.Invalidate();
            _connectItem.Text = UiLanguage.Text(state == VpnState.Connected ? "Disconnect" : "Connect");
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
