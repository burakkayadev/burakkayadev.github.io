// KolayKur'un gerçek penceresini 2x (192 DPI) çizen .NET başlangıç kancası (DOTNET_STARTUP_HOOKS).
// Uygulama kodu değişmez; kanca pencere açılınca isteğe bağlı aramayı uygulamanın kendi komutuyla çalıştırır,
// bekler, pencereyi RenderTargetBitmap ile 192 DPI'da PNG'ye yazar ve uygulamayı kapatır.
//   KARE_CIKTI   PNG yolu (zorunlu)      KARE_SORGU  arama metni (isteğe bağlı)
//   KARE_BEKLE   aramadan sonra ms       KARE_SEC    seçilecek sonuç sayısı (isteğe bağlı)
using System;
using System.Collections;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Windows;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;

internal class StartupHook
{
    public static void Initialize()
    {
        var cikti = Environment.GetEnvironmentVariable("KARE_CIKTI");
        if (string.IsNullOrEmpty(cikti)) return;
        var sorgu = Environment.GetEnvironmentVariable("KARE_SORGU");
        var bekle = int.TryParse(Environment.GetEnvironmentVariable("KARE_BEKLE"), out var b) ? b : 12000;
        var sayfaAdi = Environment.GetEnvironmentVariable("KARE_SAYFA");
        var sec = int.TryParse(Environment.GetEnvironmentVariable("KARE_SEC"), out var s) ? s : 0;
        var gunluk = cikti + ".log";
        void Yaz(string m) => File.AppendAllText(gunluk, DateTime.UtcNow.ToString("o") + " " + m + Environment.NewLine);
        var t = new Thread(() =>
        {
            try
            {
                Application? app = null;
                for (var i = 0; i < 1200 && (app = Application.Current) == null; i++) Thread.Sleep(100);
                if (app == null) { Yaz("Application.Current yok"); return; }
                Window? w = null;
                for (var i = 0; i < 1200; i++)
                {
                    w = app.Dispatcher.Invoke(() => app.MainWindow is { IsLoaded: true } mw ? mw : null);
                    if (w != null) break;
                    Thread.Sleep(100);
                }
                if (w == null) { Yaz("MainWindow yüklenmedi"); return; }
                Yaz("pencere hazır " + app.Dispatcher.Invoke(() => $"{w.ActualWidth}x{w.ActualHeight}"));
                Thread.Sleep(4000);
                if (!string.IsNullOrEmpty(sayfaAdi))
                {
                    app.Dispatcher.Invoke(() =>
                    {
                        var shell = w.DataContext;
                        var p = shell.GetType().GetProperty("CurrentPage")!;
                        p.SetValue(shell, Enum.Parse(p.PropertyType, sayfaAdi));
                    });
                    Yaz("sayfa: " + sayfaAdi);
                }
                if (!string.IsNullOrEmpty(sorgu))
                {
                    app.Dispatcher.Invoke(() =>
                    {
                        var sayfa = (FrameworkElement)w.FindName("searchPage");
                        var vm = sayfa.DataContext;
                        vm.GetType().GetProperty("Query")!.SetValue(vm, sorgu);
                        var komut = (ICommand)vm.GetType().GetProperty("SearchCommand")!.GetValue(vm)!;
                        komut.Execute(null);
                    });
                    Yaz("arama: " + sorgu);
                }
                Thread.Sleep(bekle);
                if (sec > 0)
                {
                    app.Dispatcher.Invoke(() =>
                    {
                        var vm = ((FrameworkElement)w.FindName("searchPage")).DataContext;
                        var sonuclar = (IEnumerable)vm.GetType().GetProperty("Results")!.GetValue(vm)!;
                        var n = 0;
                        foreach (var r in sonuclar)
                        {
                            if (n++ >= sec) break;
                            r.GetType().GetProperty("IsSelected")!.SetValue(r, true);
                        }
                        Yaz("seçilen: " + Math.Min(n, sec));
                    });
                    Thread.Sleep(1500);
                }
                app.Dispatcher.Invoke(() =>
                {
                    var arka = app.TryFindResource("ApplicationBackgroundBrush") as Brush;
                    var g = (int)Math.Round(w.ActualWidth * 2);
                    var y = (int)Math.Round(w.ActualHeight * 2);
                    var rtb = new RenderTargetBitmap(g, y, 192, 192, PixelFormats.Pbgra32);
                    var dv = new DrawingVisual();
                    using (var dc = dv.RenderOpen())
                    {
                        if (arka != null) dc.DrawRectangle(arka, null, new Rect(0, 0, w.ActualWidth, w.ActualHeight));
                        dc.DrawRectangle(new VisualBrush(w) { Stretch = Stretch.None, AlignmentX = AlignmentX.Left, AlignmentY = AlignmentY.Top }, null, new Rect(0, 0, w.ActualWidth, w.ActualHeight));
                    }
                    rtb.Render(dv);
                    var enc = new PngBitmapEncoder();
                    enc.Frames.Add(BitmapFrame.Create(rtb));
                    using (var fs = File.Create(cikti)) enc.Save(fs);
                    Yaz($"yazıldı {g}x{y} arka={(arka as SolidColorBrush)?.Color}");
                });
                Thread.Sleep(500);
                app.Dispatcher.Invoke(() => app.Shutdown(0));
            }
            catch (Exception ex) { Yaz("HATA " + ex); }
        }) { IsBackground = true, Name = "KareKancasi" };
        t.Start();
    }
}
