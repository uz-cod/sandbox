using System.Diagnostics;

namespace RoboLuki.Desktop;

/// <summary>
/// Apre l'editor in una finestra di Edge "in modalità app" (senza barra degli indirizzi),
/// con un profilo dedicato in <c>%LocalAppData%\RoboLuki\edge</c>: la finestra è un processo
/// a sé e chiuderla chiude anche RoboLuki. Se Edge non c'è, usa il browser predefinito.
/// </summary>
public static class BrowserLauncher
{
    public static void Open(string url, string appDataDir, ILogger log)
    {
        if (OperatingSystem.IsWindows())
        {
            var profile = Path.Combine(appDataDir, "edge");
            var args = $"--app={url} --user-data-dir=\"{profile}\" --no-first-run --no-default-browser-check --window-size=1400,900";
            if (TryStart(FindEdge() ?? "msedge", args, log)) return;
        }
        if (OperatingSystem.IsLinux() && TryStart("xdg-open", url, log)) return;
        if (OperatingSystem.IsMacOS() && TryStart("open", url, log)) return;
        TryStart(url, null, log);
    }

    private static string? FindEdge()
    {
        string[] roots =
        [
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        ];
        return roots
            .Where(r => !string.IsNullOrEmpty(r))
            .Select(r => Path.Combine(r, "Microsoft", "Edge", "Application", "msedge.exe"))
            .FirstOrDefault(File.Exists);
    }

    private static bool TryStart(string file, string? args, ILogger log)
    {
        try
        {
            var psi = new ProcessStartInfo(file) { UseShellExecute = true };
            if (args is not null) psi.Arguments = args;
            Process.Start(psi);
            return true;
        }
        catch (Exception ex)
        {
            log.LogWarning("Impossibile avviare {File}: {Message}", file, ex.Message);
            return false;
        }
    }
}
