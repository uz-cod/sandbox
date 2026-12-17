using System.Diagnostics;
using System.Net;
using System.Text;
using Microsoft.Extensions.Options;
using RoboLuki.Robot;

namespace RoboLuki.Web;

/// <summary>
/// Unico «spettatore» della camera dell'ESP32. Il server della camera serve un video alla volta: se una
/// connessione resta appesa (Edge non sempre chiude lo stream quando un'immagine sparisce dalla pagina)
/// la successiva non riceve mai risposta. Qui RoboLuki tiene al massimo UNA connessione verso la camera,
/// ne estrae i fotogrammi JPEG e li ridistribuisce a tutte le schermate che li chiedono.
/// La connessione si apre col primo spettatore e si chiude pochi secondi dopo l'ultimo.
/// Se lo stream non funziona prova le foto singole di <c>/capture</c>.
/// </summary>
public sealed class CameraHub(IOptions<RobotOptions> robot, IConfiguration config, ILogger<CameraHub> log) : IDisposable
{
    private const string Boundary = "roboluki-frame";
    private const int MaxFrameBytes = 1024 * 1024;
    private static readonly TimeSpan HeadersTimeout = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan FrameTimeout = TimeSpan.FromSeconds(6);
    private static readonly TimeSpan IdleStop = TimeSpan.FromSeconds(4);
    private static ReadOnlySpan<byte> Soi => [0xFF, 0xD8];
    private static ReadOnlySpan<byte> Eoi => [0xFF, 0xD9];

    private static readonly HttpClient Http = new(new SocketsHttpHandler
    {
        UseProxy = false,
        ConnectTimeout = TimeSpan.FromSeconds(3),
        PooledConnectionIdleTimeout = TimeSpan.FromSeconds(1),
    })
    { Timeout = Timeout.InfiniteTimeSpan };

    /// <summary>
    /// GET con «Connection: close». L'ESP32 ha pochissimi socket (lwIP ~10 in tutto, metà già usati dai suoi
    /// server): le connessioni che .NET tiene aperte per riusarle li esauriscono e la camera chiude subito ogni
    /// nuova richiesta («An error occurred while sending the request»). Così ogni socket si libera a fine risposta.
    /// </summary>
    private static Task<HttpResponseMessage> GetAsync(string url, HttpCompletionOption option, CancellationToken ct)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.ConnectionClose = true;
        return Http.SendAsync(req, option, ct);
    }

    private readonly Lock _gate = new();
    private TaskCompletionSource _next = NewSignal();
    private CancellationTokenSource? _run;
    private int _viewers;
    private byte[]? _frame;
    private long _frames, _frameAt;              // _frameAt: Stopwatch timestamp dell'ultimo fotogramma
    private readonly Queue<long> _recent = new(); // per gli fps
    private string? _url, _mode, _type, _head, _error, _lastGood;

    private static TaskCompletionSource NewSignal() => new(TaskCreationOptions.RunContinuationsAsynchronously);

    private string Host => robot.Value.Host;

    /// <summary>Indirizzi dello stream da provare, nell'ordine (Robot:CameraUrls, con {host}).</summary>
    public List<string> StreamCandidates()
    {
        var custom = config.GetSection("Robot:CameraUrls").Get<string[]>();
        var list = custom is { Length: > 0 }
            ? custom.Select(u => u.Replace("{host}", Host)).ToList()
            : [$"http://{Host}:81/stream", $"http://{Host}/stream"];
        var last = _lastGood;
        if (last is not null && list.Remove(last)) list.Insert(0, last);
        return list;
    }

    private string CaptureUrl => (config["Robot:CameraCaptureUrl"] ?? "http://{host}/capture").Replace("{host}", Host);

    // ------------------------------------------------------------------ spettatori

    /// <summary>Video per la pagina: multipart MJPEG con i fotogrammi ricevuti dalla camera.</summary>
    public async Task StreamAsync(HttpContext ctx)
    {
        var ct = ctx.RequestAborted;
        using var lease = Acquire();
        ctx.Response.ContentType = $"multipart/x-mixed-replace; boundary={Boundary}";
        ctx.Response.Headers.CacheControl = "no-store";
        try
        {
            await ctx.Response.Body.FlushAsync(ct);
            byte[]? frame;
            Task next;
            lock (_gate)
            {
                frame = _frame is not null && Stopwatch.GetElapsedTime(_frameAt) < TimeSpan.FromSeconds(3) ? _frame : null;
                next = _next.Task;
            }
            if (frame is not null) await WritePartAsync(ctx.Response.Body, frame, ct);
            while (!ct.IsCancellationRequested)
            {
                await next.WaitAsync(ct);
                lock (_gate) { frame = _frame; next = _next.Task; }   // sempre il più recente: chi è lento salta fotogrammi
                if (frame is not null) await WritePartAsync(ctx.Response.Body, frame, ct);
            }
        }
        catch (OperationCanceledException) { /* la pagina ha chiuso il video */ }
        catch (IOException) { /* idem */ }
    }

    private static async Task WritePartAsync(Stream body, byte[] jpeg, CancellationToken ct)
    {
        var head = Encoding.ASCII.GetBytes($"--{Boundary}\r\nContent-Type: image/jpeg\r\nContent-Length: {jpeg.Length}\r\n\r\n");
        await body.WriteAsync(head, ct);
        await body.WriteAsync(jpeg, ct);
        await body.WriteAsync("\r\n"u8.ToArray(), ct);
        await body.FlushAsync(ct);
    }

    private Lease Acquire()
    {
        lock (_gate)
        {
            _viewers++;
            if (_run is null)
            {
                var run = _run = new CancellationTokenSource();
                _ = Task.Run(() => LoopAsync(run.Token));
            }
        }
        return new Lease(this);
    }

    private void Release()
    {
        CancellationTokenSource? run;
        lock (_gate)
        {
            _viewers--;
            if (_viewers > 0) return;
            run = _run;
        }
        // Un attimo di attesa: cambiando schermata il nuovo spettatore arriva subito e la camera resta collegata.
        _ = Task.Delay(IdleStop).ContinueWith(_ =>
        {
            lock (_gate)
            {
                if (_viewers > 0 || _run != run || run is null) return;
                _run = null;
            }
            run.Cancel();
            run.Dispose();
            log.LogInformation("Camera: nessuno guarda più, connessione chiusa");
        }, TaskScheduler.Default);
    }

    private sealed class Lease(CameraHub hub) : IDisposable
    {
        private int _done;
        public void Dispose() { if (Interlocked.Exchange(ref _done, 1) == 0) hub.Release(); }
    }

    // ------------------------------------------------------------------ connessione alla camera

    private async Task LoopAsync(CancellationToken ct)
    {
        var wait = 2000;
        while (!ct.IsCancellationRequested)
        {
            var ok = false;
            foreach (var url in StreamCandidates())
            {
                if (ct.IsCancellationRequested) return;
                if (await ReadStreamAsync(url, ct)) { ok = true; break; }
            }
            if (!ok && !ct.IsCancellationRequested) ok = await PollCaptureAsync(ct);
            try { await Task.Delay(ok ? 300 : wait, ct); } catch (OperationCanceledException) { return; }
            wait = ok ? 2000 : Math.Min(wait * 2, 8000);
        }
    }

    /// <summary>Legge lo stream MJPEG e pubblica ogni JPEG trovato. Vero se è arrivato almeno un fotogramma.</summary>
    private async Task<bool> ReadStreamAsync(string url, CancellationToken ct)
    {
        long got = 0;
        try
        {
            HttpResponseMessage resp;
            using (var headers = CancellationTokenSource.CreateLinkedTokenSource(ct))
            {
                headers.CancelAfter(HeadersTimeout);
                resp = await GetAsync(url, HttpCompletionOption.ResponseHeadersRead, headers.Token);
            }
            using (resp)
            {
                if (!resp.IsSuccessStatusCode) { SetError(url, $"HTTP {(int)resp.StatusCode}"); return false; }
                var type = resp.Content.Headers.ContentType?.ToString();
                lock (_gate) { _url = url; _mode = "stream"; _type = type; _head = null; }
                log.LogInformation("Camera: collegato a {Url} ({Type})", url, type);

                await using var s = await resp.Content.ReadAsStreamAsync(ct);
                var buf = new byte[128 * 1024];
                var len = 0;
                while (true)
                {
                    if (len == buf.Length)
                    {
                        if (buf.Length >= MaxFrameBytes) len = 0;   // niente JPEG riconoscibile: si ricomincia
                        else Array.Resize(ref buf, buf.Length * 2);
                    }
                    int n;
                    using (var read = CancellationTokenSource.CreateLinkedTokenSource(ct))
                    {
                        read.CancelAfter(FrameTimeout);
                        n = await s.ReadAsync(buf.AsMemory(len), read.Token);
                    }
                    if (n == 0) { SetError(url, "la camera ha chiuso il video"); break; }
                    lock (_gate) _head ??= Printable(buf.AsSpan(len, Math.Min(n, 160)));
                    len += n;
                    len = ExtractFrames(buf, len, ref got);
                }
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
        catch (OperationCanceledException)
        {
            SetError(url, got == 0 ? "nessuna immagine ricevuta (tempo scaduto)" : "il video si è fermato");
        }
        catch (Exception ex) { SetError(url, Describe(ex)); }
        if (got > 0) _lastGood = url;
        return got > 0;
    }

    /// <summary>Cerca i JPEG completi (FFD8 … FFD9) nel buffer; restituisce i byte rimasti in fondo.</summary>
    private int ExtractFrames(byte[] buf, int len, ref long got)
    {
        var start = 0;
        int keep;
        while (true)
        {
            var soi = buf.AsSpan(start, len - start).IndexOf(Soi);
            if (soi < 0) { keep = Math.Max(start, len - 1); break; }
            soi += start;
            var eoi = buf.AsSpan(soi + 2, len - soi - 2).IndexOf(Eoi);
            if (eoi < 0) { keep = soi; break; }
            var end = soi + 2 + eoi + 2;
            Publish(buf.AsSpan(soi, end - soi).ToArray());
            got++;
            start = end;
        }
        var rest = len - keep;
        if (keep > 0 && rest > 0) Buffer.BlockCopy(buf, keep, buf, 0, rest);
        return rest;
    }

    /// <summary>Ripiego: foto singole da /capture, circa 6 al secondo.</summary>
    private async Task<bool> PollCaptureAsync(CancellationToken ct)
    {
        var url = CaptureUrl;
        long got = 0;
        var errors = 0;
        while (!ct.IsCancellationRequested && errors < 3)
        {
            try
            {
                using var one = CancellationTokenSource.CreateLinkedTokenSource(ct);
                one.CancelAfter(TimeSpan.FromSeconds(3));
                using var resp = await GetAsync(url, HttpCompletionOption.ResponseContentRead, one.Token);
                var bytes = await resp.Content.ReadAsByteArrayAsync(one.Token);
                if (!resp.IsSuccessStatusCode) throw new HttpRequestException($"HTTP {(int)resp.StatusCode}", null, resp.StatusCode);
                if (!bytes.AsSpan().StartsWith(Soi)) throw new InvalidDataException("la risposta non è una foto JPEG");
                if (got == 0)
                {
                    lock (_gate) { _url = url; _mode = "capture"; _type = resp.Content.Headers.ContentType?.ToString(); }
                    log.LogInformation("Camera: uso le foto singole di {Url}", url);
                }
                Publish(bytes);
                got++;
                errors = 0;
                await Task.Delay(150, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                errors++;
                if (got == 0) { SetError(url, Describe(ex)); break; }
            }
        }
        return got > 0;
    }

    private void Publish(byte[] jpeg)
    {
        TaskCompletionSource signal;
        lock (_gate)
        {
            _frame = jpeg;
            _frames++;
            _frameAt = Stopwatch.GetTimestamp();
            _error = null;
            _recent.Enqueue(_frameAt);
            while (_recent.Count > 0 && Stopwatch.GetElapsedTime(_recent.Peek()) > TimeSpan.FromSeconds(2)) _recent.Dequeue();
            signal = _next;
            _next = NewSignal();
        }
        signal.TrySetResult();
    }

    private void SetError(string url, string error)
    {
        bool changed;
        lock (_gate) { changed = _error != $"{url}: {error}"; _error = $"{url}: {error}"; }
        if (changed) log.LogWarning("Camera {Url}: {Error}", url, error);
    }

    // ------------------------------------------------------------------ diagnosi

    public object Status()
    {
        lock (_gate)
        {
            double? age = _frameAt == 0 ? null : Math.Round(Stopwatch.GetElapsedTime(_frameAt).TotalMilliseconds);
            while (_recent.Count > 0 && Stopwatch.GetElapsedTime(_recent.Peek()) > TimeSpan.FromSeconds(2)) _recent.Dequeue();
            return new
            {
                running = _run is not null, viewers = _viewers, url = _url, mode = _mode, type = _type,
                frames = _frames, fps = Math.Round(_recent.Count / 2.0, 1), frameAgeMs = age,
                frameBytes = _frame?.Length ?? 0, error = _error, head = _head,
            };
        }
    }

    /// <summary>Prova degli indirizzi (modalità Papà). Quello usato in questo momento dal video non si riprova:
    /// la camera ne serve uno alla volta e la prova risulterebbe falsamente «senza risposta».</summary>
    public async Task<object> TestAsync(CancellationToken ct)
    {
        string? busy;
        lock (_gate) busy = _run is not null ? _url : null;
        // Stesso host e porta del video in corso = stesso server, occupato: risponderebbe solo dopo.
        static string Authority(string u) => Uri.TryCreate(u, UriKind.Absolute, out var x) ? x.Authority : u;
        var urls = StreamCandidates().Append(CaptureUrl).Append($"http://{Host}/").Distinct()
            .Where(u => busy is null || Authority(u) != Authority(busy)).ToList();
        var results = new List<object>();
        foreach (var url in urls)
        {
            var sw = Stopwatch.StartNew();
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(TimeSpan.FromSeconds(4));
                using var resp = await GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cts.Token);
                var sample = new MemoryStream();
                try
                {
                    await using var s = await resp.Content.ReadAsStreamAsync(cts.Token);
                    var buf = new byte[4096];
                    using var read = CancellationTokenSource.CreateLinkedTokenSource(cts.Token);
                    read.CancelAfter(TimeSpan.FromSeconds(1.5));
                    while (sample.Length < 64 * 1024)
                    {
                        var n = await s.ReadAsync(buf, read.Token);
                        if (n == 0) break;
                        sample.Write(buf, 0, n);
                    }
                }
                catch (OperationCanceledException) { /* basta un assaggio */ }
                var bytes = sample.ToArray();
                results.Add(new
                {
                    url, ok = resp.IsSuccessStatusCode, status = (int)resp.StatusCode,
                    type = resp.Content.Headers.ContentType?.ToString(), bytes = bytes.Length,
                    jpeg = bytes.AsSpan().IndexOf(Soi) >= 0, head = Printable(bytes.AsSpan(0, Math.Min(bytes.Length, 120))),
                    ms = sw.ElapsedMilliseconds,
                });
            }
            catch (Exception ex)
            {
                results.Add(new { url, ok = false, status = 0, bytes = 0, ms = sw.ElapsedMilliseconds, error = Describe(ex) });
            }
        }
        var report = new { video = Status(), busy, results };
        log.LogInformation("Prova camera: {Report}", System.Text.Json.JsonSerializer.Serialize(report));
        return report;
    }

    private static string Printable(ReadOnlySpan<byte> bytes)
    {
        var sb = new StringBuilder(bytes.Length);
        foreach (var b in bytes) sb.Append(b is >= 32 and < 127 ? (char)b : b is 13 or 10 ? '¶' : '·');
        return sb.ToString();
    }

    private static string Describe(Exception ex) => ex switch
    {
        OperationCanceledException => "nessuna risposta (tempo scaduto)",
        HttpRequestException { InnerException: System.Net.Sockets.SocketException se } => $"connessione rifiutata o assente ({se.SocketErrorCode})",
        HttpRequestException { InnerException: IOException io } when io.InnerException is System.Net.Sockets.SocketException
            { SocketErrorCode: System.Net.Sockets.SocketError.ConnectionReset or System.Net.Sockets.SocketError.ConnectionAborted } or null
            => $"la camera ha chiuso subito la connessione: ha troppi collegamenti aperti (app ELEGOO sul telefono?) [{io.Message}]",
        HttpRequestException h when h.StatusCode is HttpStatusCode code => $"HTTP {(int)code}",
        _ => ex.InnerException is { } inner ? $"{ex.Message} ({inner.Message})" : ex.Message,
    };

    public void Dispose()
    {
        CancellationTokenSource? run;
        lock (_gate) { run = _run; _run = null; }
        run?.Cancel();
        _next.TrySetCanceled();
    }
}
