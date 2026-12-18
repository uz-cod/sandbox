using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace RoboLuki.Storage;

/// <summary>
/// Dati dell'utente su disco, in <c>%LocalAppData%\RoboLuki-dati\dati</c>: sopravvivono agli aggiornamenti
/// dell'app e alla pulizia del browser. Documenti JSON opachi (il contenuto lo decide la pagina):
/// <c>profilo.json</c>, <c>missioni.json</c> e un file per progetto in <c>progetti\</c>.
/// </summary>
public sealed partial class DataStore
{
    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true };
    private readonly string _dir;
    private readonly string _projectsDir;
    private readonly Lock _gate = new();

    public DataStore(string baseDir)
    {
        _dir = Path.Combine(baseDir, "dati");
        _projectsDir = Path.Combine(_dir, "progetti");
        Directory.CreateDirectory(_projectsDir);
    }

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{0,63}$")]
    private static partial Regex IdPattern();

    public static bool IsValidId(string id) => IdPattern().IsMatch(id);

    public static readonly string[] Documents = ["profilo", "missioni"];

    public JsonNode? ReadDocument(string name) =>
        Documents.Contains(name) ? ReadFile(Path.Combine(_dir, name + ".json")) : null;

    public bool WriteDocument(string name, JsonNode doc)
    {
        if (!Documents.Contains(name)) return false;
        WriteFile(Path.Combine(_dir, name + ".json"), doc);
        return true;
    }

    /// <summary>Elenco dei progetti: id, nome e data di modifica, il più recente per primo.</summary>
    public JsonArray ListProjects()
    {
        var list = new List<(DateTime When, JsonObject Item)>();
        foreach (var file in Directory.EnumerateFiles(_projectsDir, "*.json"))
        {
            var id = Path.GetFileNameWithoutExtension(file);
            if (!IsValidId(id)) continue;
            var doc = ReadFile(file) as JsonObject;
            var when = File.GetLastWriteTimeUtc(file);
            list.Add((when, new JsonObject
            {
                ["id"] = id,
                ["nome"] = doc?["nome"]?.GetValue<string>() ?? id,
                ["modificato"] = when.ToString("o"),
            }));
        }
        return [.. list.OrderByDescending(x => x.When).Select(x => (JsonNode)x.Item)];
    }

    public JsonNode? ReadProject(string id) =>
        IsValidId(id) ? ReadFile(Path.Combine(_projectsDir, id + ".json")) : null;

    public bool WriteProject(string id, JsonNode doc)
    {
        if (!IsValidId(id)) return false;
        WriteFile(Path.Combine(_projectsDir, id + ".json"), doc);
        return true;
    }

    public bool DeleteProject(string id)
    {
        if (!IsValidId(id)) return false;
        var path = Path.Combine(_projectsDir, id + ".json");
        if (!File.Exists(path)) return false;
        // Non si cancella davvero: va nel cestino, per ogni evenienza.
        var trash = Path.Combine(_dir, "cestino");
        Directory.CreateDirectory(trash);
        File.Move(path, Path.Combine(trash, $"{id}-{DateTime.Now:yyyyMMdd-HHmmss}.json"), overwrite: true);
        return true;
    }

    private JsonNode? ReadFile(string path)
    {
        lock (_gate)
        {
            if (!File.Exists(path)) return null;
            try { return JsonNode.Parse(File.ReadAllText(path)); }
            catch (JsonException) { return null; }
        }
    }

    private void WriteFile(string path, JsonNode doc)
    {
        lock (_gate)
        {
            // Scrittura atomica: prima un file temporaneo, poi la sostituzione.
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, doc.ToJsonString(Indented));
            File.Move(tmp, path, overwrite: true);
        }
    }
}
