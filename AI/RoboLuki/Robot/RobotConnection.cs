using System.Diagnostics;
using System.Net.Sockets;
using System.Text;
using System.Threading.Channels;
using Microsoft.Extensions.Options;

namespace RoboLuki.Robot;

public sealed class RobotOptions
{
    public string Host { get; set; } = "192.168.4.1";
    public int Port { get; set; } = 100;
    public int MinCommandIntervalMs { get; set; } = 60;
    public int ReplyTimeoutMs { get; set; } = 1500;
    public int ReconnectDelayMs { get; set; } = 3000;
}

/// <summary>Esito di un comando: <c>Ok</c> falso se la macchinina non è collegata o non ha risposto.</summary>
public sealed record CommandResult(bool Ok, string? Value, string? Error);

/// <summary>
/// Connessione TCP verso l'ESP32 della macchinina. I comandi passano da una coda e vengono
/// inviati uno alla volta, a distanza minima <see cref="RobotOptions.MinCommandIntervalMs"/>,
/// aspettando la risposta prima del successivo (l'UNO legge un frame per giro di loop).
/// Il <c>{Heartbeat}</c> dell'ESP32 viene rispedito subito, altrimenti chiude la connessione.
/// </summary>
public sealed class RobotConnection : BackgroundService
{
    private readonly RobotOptions _options;
    private readonly ILogger<RobotConnection> _log;
    private readonly Channel<PendingCommand> _queue = Channel.CreateUnbounded<PendingCommand>();
    private readonly SemaphoreSlim _writeLock = new(1, 1);
    private TcpClient? _client;
    private NetworkStream? _stream;
    private PendingCommand? _waiting;
    private int _nextId;
    private volatile bool _connected;

    public RobotConnection(IOptions<RobotOptions> options, ILogger<RobotConnection> log)
    {
        _options = options.Value;
        _log = log;
    }

    public bool IsConnected => _connected;
    public string Endpoint => $"{_options.Host}:{_options.Port}";

    /// <summary>Scatta quando la macchinina si collega o si scollega.</summary>
    public event Action<bool>? ConnectionChanged;

    /// <summary>Accoda un comando (es. <c>{"N":3,"D1":3,"D2":120}</c>) e ne attende la risposta.</summary>
    public Task<CommandResult> SendAsync(IReadOnlyDictionary<string, int> fields, CancellationToken ct = default)
    {
        if (!fields.TryGetValue("N", out _))
            return Task.FromResult(new CommandResult(false, null, "Manca il campo N"));
        if (!_connected)
            return Task.FromResult(new CommandResult(false, null, "Macchinina non collegata"));
        var cmd = new PendingCommand(fields, ct);
        _queue.Writer.TryWrite(cmd);
        return cmd.Completion.Task;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var client = new TcpClient { NoDelay = true };
                using (var connectCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken))
                {
                    connectCts.CancelAfter(2500);
                    await client.ConnectAsync(_options.Host, _options.Port, connectCts.Token);
                }
                _client = client;
                _stream = client.GetStream();
                SetConnected(true);
                _log.LogInformation("Collegato alla macchinina {Endpoint}", Endpoint);

                using var sessionCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                var reader = ReadLoopAsync(_stream, sessionCts.Token);
                var writer = WriteLoopAsync(sessionCts.Token);
                await Task.WhenAny(reader, writer);
                sessionCts.Cancel();
                try { await Task.WhenAll(reader, writer); } catch { /* chiusura */ }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex) when (ex is SocketException or IOException or OperationCanceledException)
            {
                _log.LogDebug("Macchinina non raggiungibile: {Message}", ex.Message);
            }
            finally
            {
                if (_connected) _log.LogInformation("Macchinina scollegata");
                SetConnected(false);
                _stream = null;
                _client = null;
                FailPending("Macchinina scollegata");
            }

            try { await Task.Delay(_options.ReconnectDelayMs, stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }

    private async Task WriteLoopAsync(CancellationToken ct)
    {
        var lastSend = Stopwatch.StartNew();
        lastSend.Restart();
        var first = true;
        await foreach (var cmd in _queue.Reader.ReadAllAsync(ct))
        {
            if (cmd.CallerToken.IsCancellationRequested)
            {
                cmd.Completion.TrySetResult(new CommandResult(false, null, "Annullato"));
                continue;
            }
            if (!first)
            {
                var wait = _options.MinCommandIntervalMs - (int)lastSend.ElapsedMilliseconds;
                if (wait > 0) await Task.Delay(wait, ct);
            }
            first = false;

            int n = cmd.Fields["N"];
            var kind = RobotProtocol.ExpectedReply(n);
            var id = (Interlocked.Increment(ref _nextId) % 10000).ToString();
            cmd.Id = id;
            cmd.Kind = kind;
            _waiting = kind == ReplyKind.None ? null : cmd;

            await WriteRawAsync(RobotProtocol.Serialize(cmd.Fields, id), ct);
            lastSend.Restart();

            if (kind == ReplyKind.None)
            {
                cmd.Completion.TrySetResult(new CommandResult(true, null, null));
                continue;
            }

            var timeout = Task.Delay(_options.ReplyTimeoutMs, ct);
            var done = await Task.WhenAny(cmd.Completion.Task, timeout);
            if (done == timeout)
            {
                _log.LogWarning("Nessuna risposta al comando N:{N} (H {Id})", n, id);
                cmd.Completion.TrySetResult(new CommandResult(false, null, "La macchinina non ha risposto"));
            }
            _waiting = null;
        }
    }

    private async Task ReadLoopAsync(NetworkStream stream, CancellationToken ct)
    {
        var buffer = new byte[1024];
        var text = new StringBuilder();
        while (!ct.IsCancellationRequested)
        {
            int read = await stream.ReadAsync(buffer, ct);
            if (read == 0) return; // connessione chiusa dall'ESP32
            text.Append(Encoding.ASCII.GetString(buffer, 0, read));
            foreach (var frame in RobotProtocol.ExtractFrames(text))
            {
                if (frame == RobotProtocol.Heartbeat)
                {
                    await WriteRawAsync(RobotProtocol.Heartbeat, ct);
                    continue;
                }
                var reply = RobotProtocol.ParseReply(frame);
                if (reply is null) continue;
                var waiting = _waiting;
                if (waiting is null) continue;
                bool matches = reply.Id is null
                    ? waiting.Kind == ReplyKind.PlainOk
                    : reply.Id == waiting.Id;
                if (matches)
                    waiting.Completion.TrySetResult(new CommandResult(true, reply.Value, null));
            }
        }
    }

    private async Task WriteRawAsync(string text, CancellationToken ct)
    {
        var stream = _stream ?? throw new IOException("Non collegato");
        var bytes = Encoding.ASCII.GetBytes(text);
        await _writeLock.WaitAsync(ct);
        try { await stream.WriteAsync(bytes, ct); }
        finally { _writeLock.Release(); }
    }

    private void FailPending(string error)
    {
        _waiting?.Completion.TrySetResult(new CommandResult(false, null, error));
        _waiting = null;
        while (_queue.Reader.TryRead(out var cmd))
            cmd.Completion.TrySetResult(new CommandResult(false, null, error));
    }

    private void SetConnected(bool value)
    {
        if (_connected == value) return;
        _connected = value;
        ConnectionChanged?.Invoke(value);
    }

    private sealed class PendingCommand(IReadOnlyDictionary<string, int> fields, CancellationToken callerToken)
    {
        public IReadOnlyDictionary<string, int> Fields { get; } = fields;
        public CancellationToken CallerToken { get; } = callerToken;
        public TaskCompletionSource<CommandResult> Completion { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public string? Id { get; set; }
        public ReplyKind Kind { get; set; }
    }
}
