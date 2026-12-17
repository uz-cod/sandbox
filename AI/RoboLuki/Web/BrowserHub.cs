using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using RoboLuki.Robot;

namespace RoboLuki.Web;

/// <summary>
/// WebSocket <c>/ws</c> tra la pagina e la macchinina.
/// Pagina → bridge: <c>{"t":"cmd","id":7,"cmd":{"N":3,"D1":3,"D2":120}}</c>.
/// Bridge → pagina: <c>{"t":"res","id":7,"ok":true,"value":"ok"}</c> e <c>{"t":"status","connected":true,...}</c>.
/// Quando l'ultima finestra si chiude, ferma la macchinina e (se configurato) chiude l'app.
/// </summary>
public sealed class BrowserHub
{
    private static readonly IReadOnlyDictionary<string, int> StopAll = new Dictionary<string, int> { ["N"] = 100 };

    private readonly RobotConnection _robot;
    private readonly IHostApplicationLifetime _lifetime;
    private readonly ILogger<BrowserHub> _log;
    private readonly bool _exitWhenClosed;
    private readonly List<Client> _clients = [];
    private readonly Lock _gate = new();
    private CancellationTokenSource? _exitTimer;

    public BrowserHub(RobotConnection robot, IHostApplicationLifetime lifetime, IConfiguration config, ILogger<BrowserHub> log)
    {
        _robot = robot;
        _lifetime = lifetime;
        _log = log;
        _exitWhenClosed = config.GetValue("ExitWhenBrowserClosed", true);
        _robot.ConnectionChanged += connected => _ = BroadcastAsync(StatusMessage());
    }

    public async Task HandleAsync(WebSocket socket, CancellationToken ct)
    {
        var client = new Client(socket);
        lock (_gate)
        {
            _clients.Add(client);
            _exitTimer?.Cancel();
            _exitTimer = null;
        }
        try
        {
            await client.SendAsync(StatusMessage(), ct);
            var buffer = new byte[16 * 1024];
            while (socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                using var ms = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await socket.ReceiveAsync(buffer, ct);
                    if (result.MessageType == WebSocketMessageType.Close) return;
                    ms.Write(buffer, 0, result.Count);
                } while (!result.EndOfMessage);

                _ = HandleMessageAsync(client, Encoding.UTF8.GetString(ms.ToArray()), ct);
            }
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException)
        {
            // finestra chiusa o ricaricata
        }
        finally
        {
            bool last;
            lock (_gate)
            {
                _clients.Remove(client);
                last = _clients.Count == 0;
            }
            if (last) await OnLastClientGoneAsync();
        }
    }

    private async Task HandleMessageAsync(Client client, string json, CancellationToken ct)
    {
        JsonNode? msg;
        try { msg = JsonNode.Parse(json); }
        catch (JsonException) { return; }
        if (msg?["t"]?.GetValue<string>() != "cmd") return;

        var id = msg["id"]?.GetValue<int>() ?? 0;
        var fields = new Dictionary<string, int>();
        if (msg["cmd"] is JsonObject cmd)
        {
            foreach (var (k, v) in cmd)
            {
                if (v is JsonValue jv && jv.TryGetValue<int>(out var n)) fields[k] = n;
                else if (v is JsonValue jd && jd.TryGetValue<double>(out var d)) fields[k] = (int)Math.Round(d);
            }
        }

        var res = await _robot.SendAsync(fields, ct);
        await client.SendAsync(new JsonObject
        {
            ["t"] = "res",
            ["id"] = id,
            ["ok"] = res.Ok,
            ["value"] = res.Value,
            ["error"] = res.Error,
        }, ct);
    }

    private async Task OnLastClientGoneAsync()
    {
        // Sicurezza: nessuna finestra aperta → la macchinina si ferma.
        if (_robot.IsConnected)
        {
            try { await _robot.SendAsync(StopAll); } catch { /* best effort */ }
        }
        if (!_exitWhenClosed) return;

        var cts = new CancellationTokenSource();
        lock (_gate) { _exitTimer = cts; }
        try
        {
            // Lascia il tempo a un "ricarica pagina" di ricollegarsi.
            await Task.Delay(TimeSpan.FromSeconds(8), cts.Token);
            lock (_gate) { if (_clients.Count > 0) return; }
            _log.LogInformation("Finestra chiusa: RoboLuki si chiude");
            _lifetime.StopApplication();
        }
        catch (OperationCanceledException) { }
    }

    private JsonObject StatusMessage() => new()
    {
        ["t"] = "status",
        ["connected"] = _robot.IsConnected,
        ["endpoint"] = _robot.Endpoint,
    };

    private async Task BroadcastAsync(JsonObject message)
    {
        Client[] clients;
        lock (_gate) clients = [.. _clients];
        foreach (var c in clients)
        {
            try { await c.SendAsync(message, CancellationToken.None); }
            catch { /* client in chiusura */ }
        }
    }

    private sealed class Client(WebSocket socket)
    {
        private readonly SemaphoreSlim _send = new(1, 1);

        public async Task SendAsync(JsonObject message, CancellationToken ct)
        {
            var bytes = Encoding.UTF8.GetBytes(message.ToJsonString());
            await _send.WaitAsync(ct);
            try
            {
                if (socket.State == WebSocketState.Open)
                    await socket.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
            }
            finally { _send.Release(); }
        }
    }
}
