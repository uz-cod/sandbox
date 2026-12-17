using System.Diagnostics;
using System.Net;
using Microsoft.Extensions.Options;
using RoboLuki.Robot;

namespace RoboLuki.Web;

/// <summary>
/// Fa passare il video della camera (MJPEG dell'ESP32) attraverso RoboLuki: la pagina lo chiede a localhost,
/// così Edge non blocca la richiesta verso la rete locale e ogni errore finisce nel log.
/// Prova più indirizzi perché le versioni del firmware ESP32 ELEGOO non usano tutte lo stesso.
/// </summary>
public sealed class CameraProxy(IOptions<RobotOptions> robot, IConfiguration config, ILogger<CameraProxy> log)
{
    private static readonly HttpClient Http = new(new SocketsHttpHandler
    {
        UseProxy = false,
        ConnectTimeout = TimeSpan.FromSeconds(3),
        PooledConnectionLifetime = TimeSpan.FromMinutes(1),
    })
    { Timeout = Timeout.InfiniteTimeSpan };

    private string? _lastGood;

    /// <summary>Indirizzi da provare, nell'ordine. Configurabili con Robot:CameraUrls.</summary>
    public IReadOnlyList<string> Candidates()
    {
        var host = robot.Value.Host;
        var custom = config.GetSection("Robot:CameraUrls").Get<string[]>();
        var list = custom is { Length: > 0 }
            ? custom.Select(u => u.Replace("{host}", host)).ToList()
            : [$"http://{host}:81/stream", $"http://{host}/stream", $"http://{host}:80/stream"];
        if (_lastGood is not null && list.Remove(_lastGood)) list.Insert(0, _lastGood);
        return list;
    }

    /// <summary>Inoltra lo stream al browser finché la pagina resta aperta.</summary>
    public async Task StreamAsync(HttpContext ctx)
    {
        var ct = ctx.RequestAborted;
        foreach (var url in Candidates())
        {
            HttpResponseMessage? resp = null;
            try
            {
                using var firstBytes = CancellationTokenSource.CreateLinkedTokenSource(ct);
                firstBytes.CancelAfter(TimeSpan.FromSeconds(5));
                resp = await Http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, firstBytes.Token);
                if (!resp.IsSuccessStatusCode)
                {
                    log.LogWarning("Camera {Url}: risposta HTTP {Status}", url, (int)resp.StatusCode);
                    resp.Dispose();
                    continue;
                }
                _lastGood = url;
                log.LogInformation("Camera collegata: {Url} ({Type})", url, resp.Content.Headers.ContentType);
                ctx.Response.StatusCode = 200;
                ctx.Response.ContentType = resp.Content.Headers.ContentType?.ToString() ?? "multipart/x-mixed-replace";
                ctx.Response.Headers.CacheControl = "no-store";
                await using var src = await resp.Content.ReadAsStreamAsync(ct);
                await src.CopyToAsync(ctx.Response.Body, 16 * 1024, ct);
                return;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;   // la pagina ha chiuso il video
            }
            catch (Exception ex)
            {
                if (ctx.Response.HasStarted)
                {
                    log.LogWarning("Camera {Url}: stream interrotto ({Error})", url, ex.Message);
                    return;
                }
                log.LogWarning("Camera {Url}: {Error}", url, Describe(ex));
            }
            finally
            {
                resp?.Dispose();
            }
        }
        if (!ctx.Response.HasStarted)
        {
            ctx.Response.StatusCode = StatusCodes.Status502BadGateway;
            await ctx.Response.WriteAsync("Camera non raggiungibile", CancellationToken.None);
        }
    }

    /// <summary>Diagnosi per la modalità Papà: cosa risponde ogni indirizzo.</summary>
    public async Task<IReadOnlyList<object>> TestAsync(CancellationToken ct)
    {
        var host = robot.Value.Host;
        var urls = Candidates().Append($"http://{host}/").Distinct().ToList();
        var results = new List<object>();
        foreach (var url in urls)
        {
            var sw = Stopwatch.StartNew();
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(TimeSpan.FromSeconds(4));
                using var resp = await Http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cts.Token);
                var bytes = 0;
                try
                {
                    await using var s = await resp.Content.ReadAsStreamAsync(cts.Token);
                    var buf = new byte[4096];
                    using var read = CancellationTokenSource.CreateLinkedTokenSource(cts.Token);
                    read.CancelAfter(TimeSpan.FromSeconds(1.5));
                    while (bytes < 64 * 1024)
                    {
                        var n = await s.ReadAsync(buf, read.Token);
                        if (n == 0) break;
                        bytes += n;
                    }
                }
                catch (OperationCanceledException) { /* basta un assaggio */ }
                results.Add(new { url, ok = resp.IsSuccessStatusCode, status = (int)resp.StatusCode,
                    type = resp.Content.Headers.ContentType?.ToString(), bytes, ms = sw.ElapsedMilliseconds });
            }
            catch (Exception ex)
            {
                results.Add(new { url, ok = false, status = 0, type = (string?)null, bytes = 0, ms = sw.ElapsedMilliseconds, error = Describe(ex) });
            }
        }
        log.LogInformation("Prova camera: {@Results}", results);
        return results;
    }

    private static string Describe(Exception ex) => ex switch
    {
        OperationCanceledException => "nessuna risposta (tempo scaduto)",
        HttpRequestException { InnerException: System.Net.Sockets.SocketException se } => $"connessione rifiutata o assente ({se.SocketErrorCode})",
        HttpRequestException h when h.StatusCode is HttpStatusCode code => $"HTTP {(int)code}",
        _ => ex.Message,
    };
}
