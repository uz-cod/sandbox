namespace RoboLuki.Storage;

/// <summary>
/// Cartella dei dati di RoboLuki. Velopack installa l'app in <c>%LocalAppData%\RoboLuki</c> e la cancella
/// tutta quando la si disinstalla: i dati (profilo, missioni, progetti), i log e il profilo di Edge stanno
/// quindi in una cartella a parte, <c>%LocalAppData%\RoboLuki-dati</c>.
/// Le versioni fino alla 0.1.7 li tenevano in <c>%LocalAppData%\RoboLuki\dati</c>: al primo avvio vengono
/// copiati (non spostati: la vecchia cartella resta come copia di sicurezza fino alla disinstallazione).
/// </summary>
public static class DataMigration
{
    public static string LocalAppData => Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    public static string DefaultBase => Path.Combine(LocalAppData, "RoboLuki-dati");
    public static string LegacyData => Path.Combine(LocalAppData, "RoboLuki", "dati");

    /// <summary>
    /// Copia i dati vecchi nella nuova cartella se lì non ci sono ancora.
    /// Restituisce una riga da mettere nel log (o null se non c'era niente da fare).
    /// </summary>
    public static string? MigrateLegacy(string baseDir, string legacyData)
    {
        var target = Path.Combine(baseDir, "dati");
        if (Directory.Exists(target) || !Directory.Exists(legacyData)) return null;
        var temp = target + ".copia-in-corso";
        try
        {
            if (Directory.Exists(temp)) Directory.Delete(temp, recursive: true);   // resto di un tentativo interrotto
            CopyDirectory(legacyData, temp);
            Directory.Move(temp, target);   // tutto o niente: «dati» compare solo a copia finita
            return $"Dati copiati da {legacyData} a {target}";
        }
        catch (Exception ex)
        {
            return $"Copia dei dati da {legacyData} non riuscita: {ex.Message}";
        }
    }

    private static void CopyDirectory(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (var file in Directory.EnumerateFiles(from))
            File.Copy(file, Path.Combine(to, Path.GetFileName(file)));
        foreach (var dir in Directory.EnumerateDirectories(from))
            CopyDirectory(dir, Path.Combine(to, Path.GetFileName(dir)));
    }
}
