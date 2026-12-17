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
public sealed record UpdateStatus(string Current, string State, string? NewVersion, string? Notes);

/// <summary>
/// Controlla le GitHub Release all'avvio e poi periodicamente (solo se l'app è installata con
/// Velopack e c'è Internet: sul Wi-Fi della macchinina il controllo fallisce in silenzio).
/// Un aggiornamento scaricato si installa quando RoboLuki viene chiuso: alla riapertura è già nuovo.
/// </summary>
public sealed class UpdateService(Microsoft.Extensions.Options.IOptions<UpdateOptionsConfig> options, ILogger<UpdateService> log)
    : BackgroundService
{
    private readonly UpdateOptionsConfig _opt = options.Value;
    private volatile UpdateStatus _status = new(CurrentVersion(), "nessuno", null, null);

    public UpdateStatus Status => _status;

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

        await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        while (!stoppingToken.IsCancellationRequested)
        {
            if (_status.State != "pronto")
            {
                try
                {
                    var info = await mgr.CheckForUpdatesAsync();
                    if (info is not null)
                    {
                        var version = info.TargetFullRelease.Version.ToString();
                        _status = _status with { State = "download", NewVersion = version };
                        log.LogInformation("Scarico l'aggiornamento {Version}", version);
                        await mgr.DownloadUpdatesAsync(info, cancelToken: stoppingToken);
                        // Installa appena RoboLuki si chiude, senza riavviarlo.
                        mgr.WaitExitThenApplyUpdates(info.TargetFullRelease, silent: true, restart: false);
                        _status = _status with
                        {
                            State = "pronto",
                            Notes = info.TargetFullRelease.NotesMarkdown,
                        };
                        log.LogInformation("Aggiornamento {Version} pronto", version);
                    }
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
                catch (Exception ex)
                {
                    // Tipico sul Wi-Fi ELEGOO: niente Internet. Si riprova più tardi.
                    log.LogInformation("Controllo aggiornamenti non riuscito: {Message}", ex.Message);
                    if (_status.State == "download") _status = _status with { State = "nessuno" };
                }
            }
            try { await Task.Delay(TimeSpan.FromMinutes(_opt.CheckEveryMinutes), stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }
}
