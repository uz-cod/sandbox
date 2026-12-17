namespace RoboLuki.Desktop;

/// <summary>
/// Log minimale su file (<c>%LocalAppData%\RoboLuki\log\roboluki-AAAAMMGG.log</c>): senza console
/// è l'unico modo per capire cosa è successo sul PC dove gira. Tiene gli ultimi 7 giorni.
/// </summary>
public sealed class FileLoggerProvider : ILoggerProvider
{
    private readonly string _dir;
    private readonly Lock _gate = new();

    public FileLoggerProvider(string dir)
    {
        _dir = dir;
        Directory.CreateDirectory(dir);
        foreach (var old in Directory.EnumerateFiles(dir, "roboluki-*.log")
                     .Where(f => File.GetLastWriteTime(f) < DateTime.Now.AddDays(-7)))
        {
            try { File.Delete(old); } catch { /* in uso */ }
        }
    }

    public ILogger CreateLogger(string categoryName) => new FileLogger(this, categoryName);

    public void Dispose() { }

    private void Write(string line)
    {
        lock (_gate)
        {
            try { File.AppendAllText(Path.Combine(_dir, $"roboluki-{DateTime.Now:yyyyMMdd}.log"), line + Environment.NewLine); }
            catch { /* il log non deve mai far cadere l'app */ }
        }
    }

    private sealed class FileLogger(FileLoggerProvider owner, string category) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Information;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel)) return;
            var shortCat = category[(category.LastIndexOf('.') + 1)..];
            var line = $"{DateTime.Now:HH:mm:ss} {logLevel,-11} {shortCat}: {formatter(state, exception)}";
            if (exception is not null) line += Environment.NewLine + exception;
            owner.Write(line);
        }
    }
}
