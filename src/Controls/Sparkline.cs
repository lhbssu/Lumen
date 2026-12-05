using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;

namespace LumenVPN.Controls
{
    public class Sparkline : FrameworkElement
    {
        public static readonly DependencyProperty ForegroundProperty = DependencyProperty.Register(
            "Foreground", typeof(Brush), typeof(Sparkline),
            new FrameworkPropertyMetadata(Brushes.DodgerBlue, FrameworkPropertyMetadataOptions.AffectsRender));

        public static readonly DependencyProperty FillBrushProperty = DependencyProperty.Register(
            "FillBrush", typeof(Brush), typeof(Sparkline),
            new FrameworkPropertyMetadata(Brushes.Transparent, FrameworkPropertyMetadataOptions.AffectsRender));

        private readonly List<double> _values = new List<double>();
        private const int Capacity = 58;

        public Brush Foreground
        {
            get { return (Brush)GetValue(ForegroundProperty); }
            set { SetValue(ForegroundProperty, value); }
        }

        public Brush FillBrush
        {
            get { return (Brush)GetValue(FillBrushProperty); }
            set { SetValue(FillBrushProperty, value); }
        }

        public void Push(double value)
        {
            if (double.IsNaN(value) || double.IsInfinity(value) || value < 0) value = 0;
            _values.Add(value);
            while (_values.Count > Capacity) _values.RemoveAt(0);
            InvalidateVisual();
        }

        public void Clear()
        {
            _values.Clear();
            InvalidateVisual();
        }

        protected override void OnRender(DrawingContext dc)
        {
            base.OnRender(dc);
            double width = ActualWidth;
            double height = ActualHeight;
            if (width < 2 || height < 2) return;

            Brush lineBrush = Foreground;
            if (lineBrush == null) return;

            if (_values.Count < 2)
            {
                DrawIdleLine(dc, width, height, lineBrush);
                return;
            }

            double max = 0;
            double last = 0;
            for (int i = 0; i < _values.Count; i++)
            {
                if (_values[i] > max) max = _values[i];
                last = _values[i];
            }

            if (max <= 0.0001)
            {
                DrawIdleLine(dc, width, height, lineBrush);
                return;
            }

            double top = 4;
            double bottom = height - 5;
            double usable = Math.Max(1, bottom - top);
            double step = width / (Capacity - 1);
            double startX = width - (_values.Count - 1) * step;
            if (_values.Count >= Capacity) startX = 0;

            Point[] points = new Point[_values.Count];
            for (int i = 0; i < _values.Count; i++)
            {
                double normalized = Math.Sqrt(Math.Max(0, _values[i]) / max);
                double x = startX + i * step;
                double y = bottom - normalized * usable;
                points[i] = new Point(x, y);
            }

            if (FillBrush != null && !FillBrush.Equals(Brushes.Transparent))
            {
                StreamGeometry area = new StreamGeometry();
                using (StreamGeometryContext ctx = area.Open())
                {
                    ctx.BeginFigure(new Point(points[0].X, height), true, true);
                    for (int i = 0; i < points.Length; i++)
                        ctx.LineTo(points[i], true, false);
                    ctx.LineTo(new Point(points[points.Length - 1].X, height), true, false);
                }
                area.Freeze();
                dc.DrawGeometry(FillBrush, null, area);
            }

            StreamGeometry geometry = new StreamGeometry();
            using (StreamGeometryContext ctx = geometry.Open())
            {
                ctx.BeginFigure(points[0], false, false);
                for (int i = 1; i < points.Length; i++)
                    ctx.LineTo(points[i], true, false);
            }
            geometry.Freeze();

            Pen pen = new Pen(lineBrush, 1.35);
            pen.StartLineCap = PenLineCap.Round;
            pen.EndLineCap = PenLineCap.Round;
            pen.LineJoin = PenLineJoin.Round;
            pen.Freeze();
            dc.DrawGeometry(null, pen, geometry);

            if (last > 0.0001)
            {
                Brush dotBrush = lineBrush.Clone();
                dotBrush.Freeze();
                dc.DrawEllipse(dotBrush, null, points[points.Length - 1], 2.15, 2.15);
            }
        }

        private static void DrawIdleLine(DrawingContext dc, double width, double height, Brush brush)
        {
            Brush idle = brush.Clone();
            idle.Opacity = 0.24;
            idle.Freeze();
            Pen pen = new Pen(idle, 1);
            pen.Freeze();
            dc.DrawLine(pen, new Point(0, height - 6), new Point(width, height - 6));
        }
    }
}
