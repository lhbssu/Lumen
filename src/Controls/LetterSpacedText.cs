using System;
using System.Globalization;
using System.Windows;
using System.Windows.Media;

namespace LumenVPN.Controls
{
    public class LetterSpacedText : FrameworkElement
    {
        public static readonly DependencyProperty TextProperty = DependencyProperty.Register(
            "Text", typeof(string), typeof(LetterSpacedText),
            new FrameworkPropertyMetadata(string.Empty,
                FrameworkPropertyMetadataOptions.AffectsMeasure | FrameworkPropertyMetadataOptions.AffectsRender));

        public static readonly DependencyProperty SpacingProperty = DependencyProperty.Register(
            "Spacing", typeof(double), typeof(LetterSpacedText),
            new FrameworkPropertyMetadata(1.0,
                FrameworkPropertyMetadataOptions.AffectsMeasure | FrameworkPropertyMetadataOptions.AffectsRender));

        public static readonly DependencyProperty FontFamilyProperty = DependencyProperty.Register(
            "FontFamily", typeof(FontFamily), typeof(LetterSpacedText),
            new FrameworkPropertyMetadata(new FontFamily("Segoe UI"),
                FrameworkPropertyMetadataOptions.AffectsMeasure | FrameworkPropertyMetadataOptions.AffectsRender));

        public static readonly DependencyProperty FontSizeProperty = DependencyProperty.Register(
            "FontSize", typeof(double), typeof(LetterSpacedText),
            new FrameworkPropertyMetadata(12.0,
                FrameworkPropertyMetadataOptions.AffectsMeasure | FrameworkPropertyMetadataOptions.AffectsRender));

        public static readonly DependencyProperty FontWeightProperty = DependencyProperty.Register(
            "FontWeight", typeof(FontWeight), typeof(LetterSpacedText),
            new FrameworkPropertyMetadata(FontWeights.Normal,
                FrameworkPropertyMetadataOptions.AffectsMeasure | FrameworkPropertyMetadataOptions.AffectsRender));

        public static readonly DependencyProperty ForegroundProperty = DependencyProperty.Register(
            "Foreground", typeof(Brush), typeof(LetterSpacedText),
            new FrameworkPropertyMetadata(Brushes.Black,
                FrameworkPropertyMetadataOptions.AffectsRender));

        public string Text
        {
            get { return (string)GetValue(TextProperty); }
            set { SetValue(TextProperty, value); }
        }

        public double Spacing
        {
            get { return (double)GetValue(SpacingProperty); }
            set { SetValue(SpacingProperty, value); }
        }

        public FontFamily FontFamily
        {
            get { return (FontFamily)GetValue(FontFamilyProperty); }
            set { SetValue(FontFamilyProperty, value); }
        }

        public double FontSize
        {
            get { return (double)GetValue(FontSizeProperty); }
            set { SetValue(FontSizeProperty, value); }
        }

        public FontWeight FontWeight
        {
            get { return (FontWeight)GetValue(FontWeightProperty); }
            set { SetValue(FontWeightProperty, value); }
        }

        public Brush Foreground
        {
            get { return (Brush)GetValue(ForegroundProperty); }
            set { SetValue(ForegroundProperty, value); }
        }

        protected override Size MeasureOverride(Size availableSize)
        {
            if (string.IsNullOrEmpty(Text))
                return new Size(0, 0);

            double width = 0;
            double height = 0;
            Typeface typeface = new Typeface(FontFamily, FontStyles.Normal, FontWeight, FontStretches.Normal);
            double pixelsPerDip = 1.0;
            try { pixelsPerDip = VisualTreeHelper.GetDpi(this).PixelsPerDip; }
            catch { }

            for (int i = 0; i < Text.Length; i++)
            {
                FormattedText formatted = new FormattedText(
                    Text[i].ToString(),
                    CultureInfo.CurrentUICulture,
                    FlowDirection.LeftToRight,
                    typeface,
                    FontSize,
                    Foreground,
                    pixelsPerDip);
                width += formatted.WidthIncludingTrailingWhitespace;
                if (i < Text.Length - 1) width += Spacing;
                if (formatted.Height > height) height = formatted.Height;
            }

            return new Size(Math.Ceiling(width), Math.Ceiling(height));
        }

        protected override void OnRender(DrawingContext drawingContext)
        {
            base.OnRender(drawingContext);
            if (string.IsNullOrEmpty(Text) || Foreground == null)
                return;

            Typeface typeface = new Typeface(FontFamily, FontStyles.Normal, FontWeight, FontStretches.Normal);
            double pixelsPerDip = 1.0;
            try { pixelsPerDip = VisualTreeHelper.GetDpi(this).PixelsPerDip; }
            catch { }

            double x = 0;
            for (int i = 0; i < Text.Length; i++)
            {
                FormattedText formatted = new FormattedText(
                    Text[i].ToString(),
                    CultureInfo.CurrentUICulture,
                    FlowDirection.LeftToRight,
                    typeface,
                    FontSize,
                    Foreground,
                    pixelsPerDip);
                drawingContext.DrawText(formatted, new Point(x, 0));
                x += formatted.WidthIncludingTrailingWhitespace;
                if (i < Text.Length - 1) x += Spacing;
            }
        }
    }
}
