using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace LumenVPN
{
    internal enum TrayMenuGlyph { Status, Window, Power, Settings, Exit }

    internal sealed class TrayMenuRenderer : ToolStripRenderer
    {
        public VpnState State { get; set; }

        private static bool Dark { get { return ThemeManager.IsDark; } }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            e.Graphics.Clear(Dark ? Color.FromArgb(32, 34, 39) : Color.FromArgb(250, 250, 252));
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            Rectangle bounds = e.ToolStrip.ClientRectangle;
            if (bounds.Width < 24 || bounds.Height < 24) return;
            bounds.Width--;
            bounds.Height--;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var outline = RoundedRectangle(bounds, 10))
            using (var pen = new Pen(Dark ? Color.FromArgb(70, 73, 82) : Color.FromArgb(211, 215, 221)))
                e.Graphics.DrawPath(pen, outline);
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            if (!e.Item.Enabled || !e.Item.Selected) return;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var path = RoundedRectangle(new Rectangle(2, 1, e.Item.Width - 4, e.Item.Height - 2), 6))
            using (var brush = new SolidBrush(Dark ? Color.FromArgb(40, 70, 105) : Color.FromArgb(225, 238, 255)))
                e.Graphics.FillPath(brush, path);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            using (var pen = new Pen(Dark ? Color.FromArgb(57, 60, 68) : Color.FromArgb(225, 227, 232)))
                e.Graphics.DrawLine(pen, 10, e.Item.Height / 2, e.Item.Width - 10, e.Item.Height / 2);
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            if (!(e.Item.Tag is TrayMenuGlyph))
            {
                base.OnRenderItemText(e);
                return;
            }

            var glyph = (TrayMenuGlyph)e.Item.Tag;
            bool enabled = e.Item.Enabled;
            Color text = enabled ? (Dark ? Color.WhiteSmoke : Color.FromArgb(26, 31, 41))
                : (Dark ? Color.FromArgb(165, 172, 185) : Color.FromArgb(94, 103, 119));
            Color icon = text;
            if (glyph == TrayMenuGlyph.Exit) text = icon = Dark ? Color.FromArgb(255, 133, 126) : Color.FromArgb(171, 44, 38);
            if (glyph == TrayMenuGlyph.Power && enabled) icon = Dark ? Color.FromArgb(118, 183, 255) : Color.FromArgb(0, 100, 208);

            float scale = e.Graphics.DpiX / 96f;
            GraphicsState graphicsState = e.Graphics.Save();
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.TranslateTransform(10 * scale, (e.Item.Height - 16 * scale) / 2);
            e.Graphics.ScaleTransform(scale, scale);
            DrawGlyph(e.Graphics, glyph, icon);
            e.Graphics.Restore(graphicsState);

            int inset = (int)(32 * scale);
            var textBounds = new Rectangle(inset, 0, e.Item.Width - inset - 8, e.Item.Height);
            TextRenderer.DrawText(e.Graphics, e.Text, e.TextFont, textBounds, text,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis);
        }

        private void DrawGlyph(Graphics graphics, TrayMenuGlyph glyph, Color color)
        {
            using (var pen = new Pen(color, 1.3f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
            {
                switch (glyph)
                {
                    case TrayMenuGlyph.Status:
                        using (var brush = new SolidBrush(StatusColor(color))) graphics.FillEllipse(brush, 5, 5, 6, 6);
                        break;
                    case TrayMenuGlyph.Window:
                        using (var outline = RoundedRectangle(new Rectangle(2, 3, 12, 10), 2)) graphics.DrawPath(pen, outline);
                        graphics.DrawLine(pen, 2, 6, 14, 6);
                        break;
                    case TrayMenuGlyph.Power:
                        graphics.DrawArc(pen, 2.5f, 3, 11, 11, -52, 284);
                        graphics.DrawLine(pen, 8, 1.5f, 8, 7.5f);
                        break;
                    case TrayMenuGlyph.Settings:
                        graphics.DrawLine(pen, 2, 5, 14, 5);
                        graphics.DrawLine(pen, 2, 11, 14, 11);
                        graphics.DrawLine(pen, 6, 3, 6, 7);
                        graphics.DrawLine(pen, 10, 9, 10, 13);
                        break;
                    case TrayMenuGlyph.Exit:
                        graphics.DrawLines(pen, new[] { new Point(7, 2), new Point(3, 2), new Point(3, 14), new Point(7, 14) });
                        graphics.DrawLine(pen, 6, 8, 14, 8);
                        graphics.DrawLines(pen, new[] { new Point(11, 5), new Point(14, 8), new Point(11, 11) });
                        break;
                }
            }
        }

        private Color StatusColor(Color idle)
        {
            switch (State)
            {
                case VpnState.Connected: return Dark ? Color.LightGreen : Color.SeaGreen;
                case VpnState.Error: return Dark ? Color.LightCoral : Color.Firebrick;
                case VpnState.Disconnected: return idle;
                default: return Dark ? Color.Khaki : Color.DarkGoldenrod;
            }
        }

        internal static GraphicsPath RoundedRectangle(Rectangle bounds, int radius)
        {
            int diameter = radius * 2;
            var path = new GraphicsPath();
            path.AddArc(bounds.Left, bounds.Top, diameter, diameter, 180, 90);
            path.AddArc(bounds.Right - diameter, bounds.Top, diameter, diameter, 270, 90);
            path.AddArc(bounds.Right - diameter, bounds.Bottom - diameter, diameter, diameter, 0, 90);
            path.AddArc(bounds.Left, bounds.Bottom - diameter, diameter, diameter, 90, 90);
            path.CloseFigure();
            return path;
        }
    }
}
