using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Cache;
using System.Threading;
using System.Threading.Tasks;

namespace LumenVPN
{
    internal static class SpeedTest
    {
        private const int MaxBytes = 10000000;
        private const int MaxSeconds = 10;

        public static async Task<Tuple<double, double>> MeasureAsync(CancellationToken cancellation)
        {
            using (var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellation))
            {
                deadline.CancelAfter(TimeSpan.FromSeconds(MaxSeconds));
                var request = (HttpWebRequest)WebRequest.Create("https://speed.cloudflare.com/__down?bytes=" + MaxBytes);
                request.Proxy = null;
                request.AllowAutoRedirect = false;
                request.KeepAlive = false;
                request.CachePolicy = new RequestCachePolicy(RequestCacheLevel.NoCacheNoStore);

                int received = 0;
                double latency = 0;
                var transfer = new Stopwatch();
                try
                {
                    using (deadline.Token.Register(request.Abort))
                    {
                        var responseTimer = Stopwatch.StartNew();
                        using (var response = (HttpWebResponse)await request.GetResponseAsync().ConfigureAwait(false))
                        {
                            latency = responseTimer.Elapsed.TotalMilliseconds;
                            if (response.StatusCode != HttpStatusCode.OK) throw new InvalidDataException();
                            using (var stream = response.GetResponseStream())
                            {
                                var buffer = new byte[65536];
                                transfer.Start();
                                while (received < MaxBytes)
                                {
                                    int size = Math.Min(buffer.Length, MaxBytes - received);
                                    int count = await stream.ReadAsync(buffer, 0, size, deadline.Token).ConfigureAwait(false);
                                    if (count == 0) break;
                                    received += count;
                                }
                                deadline.Token.ThrowIfCancellationRequested();
                                if (received != MaxBytes) throw new InvalidDataException();
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    var webError = ex as WebException;
                    if (webError != null && webError.Response != null) webError.Response.Close();
                    cancellation.ThrowIfCancellationRequested();
                    if (!deadline.IsCancellationRequested ||
                        !(ex is WebException || ex is IOException || ex is OperationCanceledException || ex is ObjectDisposedException)) throw;
                    if (received == 0) throw new TimeoutException();
                }
                cancellation.ThrowIfCancellationRequested();
                return Tuple.Create(latency, received * 8.0 / Math.Max(transfer.Elapsed.TotalSeconds, 0.001) / 1000000);
            }
        }
    }
}
