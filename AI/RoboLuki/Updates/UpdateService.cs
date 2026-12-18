using Velopack;
using Velopack.Sources;

namespace RoboLuki.Updates;

public sealed class UpdateOptionsConfig
{
    /// <summary>Repository GitHub con le release (pubblico: nessun token nell'app).</summary>
    public string RepoUrl { get; set; } = "https://github.com/uz-cod/sandbox";
    /// <summary>Canale Velopack: il feed è <c>releases.{Channel}.json</c>, così le release degli altri progetti del repo sono ignorate.</summary>
    public string Channel { get; set; } = "roboluki";
    public int CheckEveryMinutes { get; set; } = 30;
}

/// <summary>Stato degli aggiornamenti, mostrato dalla pagina.</summary>
/// <param name="State">nessuno · download · pronto · offline (Internet non raggiungibile) · sviluppo</param>
/// <param name="LastCheck">ora dell'ultimo controllo riuscito o fallito (locale)</param>
public sealed record UpdateStatus(string Current, string State, string? NewVersion, string? Notes,
    DateTimeOffset? LastCheck = null, string? LastError = null);

/// <summary>
/// Controlla le GitHub Release all'avvio e poi periodicamente (solo se l'app è installata con
/// Velopack e c'è Internet: sul Wi-Fi della macchinina il controllo fallisce in silenzio).
/// Un aggiornamento scaricato si installa quando RoboLuki viene chiuso: alla riapertura è già nuovo.
/// </summary>
public sealed class UpdateService(Microsoft.Extensions.Options.IOptions<UpdateOptionsConfig> options,
    IHostApplicationLifetime lifetime, ILogger<UpdateService> log)
    : BackgroundService
{
    private readonly UpdateOptionsConfig _opt = options.Value;
    private volatile UpdateStatus _status = new(CurrentVersion(), "nessuno", null, null);

    public UpdateStatus Status => _status;

    // «Controlla adesso» dalla modalità Papà: sveglia il ciclo senza aspettare i 30 minuti.
    private readonly SemaphoreSlim _wake = new(0, 1);
    private VelopackAsset? _pending;   // ultima versione scaricata: si installa alla chiusura
    public void CheckNow() { if (_wake.CurrentCount == 0) _wake.Release(); }

    private static string CurrentVersion() =>
        typeof(UpdateService).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        UpdateManager mgr;
        try
        {
            mgr = new UpdateManager(new GithubSource(_opt.RepoUrl, null, false),
                new UpdateOptions { ExplicitChannel = _opt.Channel });
            if (!mgr.IsInstalled)
            {
                _status = _status with { State = "sviluppo" };
                return;
            }
            _status = _status with { Current = mgr.CurrentVersion?.ToString() ?? _status.Current };
        }
        catch (Exception ex)
        {
            log.LogWarning(ex, "Aggiornamenti non disponibili");
            return;
        }

        // Un solo installatore, registrato alla chiusura con la versione più recente scaricata.
        lifetime.ApplicationStopping.Register(() =>
        {
            var pending = _pending;
            if (pending is null) return;
            try
            {
                mgr.WaitExitThenApplyUpdates(pending, silent: true, restart: false);
                log.LogInformation("Alla chiusura installo la {Version}", pending.Version);
            }
            catch (Exception ex) { log.LogWarning(ex, "Installazione dell'aggiornamento non avviata"); }
        });

        await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                // Si controlla anche con un aggiornamento già pronto: se nel frattempo è uscita una versione
                // più nuova, si scarica quella (prima restava la vecchia fino al riavvio).
                var info = await mgr.CheckForUpdatesAsync();
                var version = info?.TargetFullRelease.Version.ToString();
                if (info is not null && !(_status.State == "pronto" && _status.NewVersion == version))
                {
                    _status = _status with { State = "download", NewVersion = version, LastCheck = DateTimeOffset.Now, LastError = null };
                    log.LogInformation("Scarico l'aggiornamento {Version}", version);
                    await mgr.DownloadUpdatesAsync(info, cancelToken: stoppingToken);
                    _pending = info.TargetFullRelease;   // si installa quando RoboLuki si chiude
                    _status = _status with { State = "pronto", Notes = info.TargetFullRelease.NotesMarkdown };
                    log.LogInformation("Aggiornamento {Version} pronto", version);
                }
                else
                {
                    _status = _status with
                    {
                        State = _status.State == "pronto" ? "pronto" : "nessuno",
                        LastCheck = DateTimeOffset.Now, LastError = null,
                    };
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                // Tipico sul Wi-Fi ELEGOO: niente Internet. Si riprova più tardi.
                log.LogInformation("Controllo aggiornamenti non riuscito: {Message}", ex.Message);
                _status = _status with
                {
                    State = _status.State == "pronto" ? "pronto" : "offline",
                    LastCheck = DateTimeOffset.Now, LastError = ex.Message,
                };
            }
            try { await _wake.WaitAsync(TimeSpan.FromMinutes(_opt.CheckEveryMinutes), stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }
}
