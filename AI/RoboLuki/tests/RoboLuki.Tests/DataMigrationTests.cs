using Xunit;
using RoboLuki.Storage;

namespace RoboLuki.Tests;

public sealed class DataMigrationTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "roboluki-test-" + Guid.NewGuid().ToString("N"));
    private string Legacy => Path.Combine(_root, "RoboLuki", "dati");
    private string Base => Path.Combine(_root, "RoboLuki-dati");

    public DataMigrationTests() => Directory.CreateDirectory(_root);
    public void Dispose() => Directory.Delete(_root, recursive: true);

    private void MakeLegacy()
    {
        Directory.CreateDirectory(Path.Combine(Legacy, "progetti"));
        File.WriteAllText(Path.Combine(Legacy, "profilo.json"), """{"nome":"X"}""");
        File.WriteAllText(Path.Combine(Legacy, "progetti", "p-1.json"), """{"nome":"Esploratore"}""");
    }

    [Fact]
    public void CopiaIDatiVecchiCompresiIProgetti()
    {
        MakeLegacy();
        var msg = DataMigration.MigrateLegacy(Base, Legacy);
        Assert.StartsWith("Dati copiati", msg);
        Assert.Equal("""{"nome":"X"}""", File.ReadAllText(Path.Combine(Base, "dati", "profilo.json")));
        Assert.True(File.Exists(Path.Combine(Base, "dati", "progetti", "p-1.json")));
        Assert.True(File.Exists(Path.Combine(Legacy, "profilo.json")), "la vecchia cartella resta come copia di sicurezza");
    }

    [Fact]
    public void NonSovrascriveDatiGiaPresenti()
    {
        MakeLegacy();
        Directory.CreateDirectory(Path.Combine(Base, "dati"));
        File.WriteAllText(Path.Combine(Base, "dati", "profilo.json"), """{"nome":"Nuovo"}""");
        Assert.Null(DataMigration.MigrateLegacy(Base, Legacy));
        Assert.Equal("""{"nome":"Nuovo"}""", File.ReadAllText(Path.Combine(Base, "dati", "profilo.json")));
    }

    [Fact]
    public void SenzaDatiVecchiNonFaNiente()
    {
        Assert.Null(DataMigration.MigrateLegacy(Base, Legacy));
        Assert.False(Directory.Exists(Path.Combine(Base, "dati")));
    }

    [Fact]
    public void RiprendeUnaCopiaInterrotta()
    {
        MakeLegacy();
        Directory.CreateDirectory(Path.Combine(Base, "dati.copia-in-corso"));
        File.WriteAllText(Path.Combine(Base, "dati.copia-in-corso", "mezzo.json"), "{");
        Assert.StartsWith("Dati copiati", DataMigration.MigrateLegacy(Base, Legacy));
        Assert.False(File.Exists(Path.Combine(Base, "dati", "mezzo.json")));
        Assert.False(Directory.Exists(Path.Combine(Base, "dati.copia-in-corso")));
    }
}
