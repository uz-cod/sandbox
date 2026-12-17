using System.Text;

namespace RoboLuki.Robot;

/// <summary>Una risposta letta dalla macchinina, già separata nei suoi pezzi.</summary>
/// <param name="Id">L'<c>H</c> del comando a cui risponde, oppure <c>null</c> per <c>{ok}</c> senza id.</param>
/// <param name="Value">Quello che segue <c>_</c>: <c>ok</c>, <c>true</c>, <c>false</c> o un numero.</param>
internal sealed record RobotReply(string? Id, string Value);

/// <summary>
/// Protocollo del firmware ELEGOO V4: frame <c>{...}</c>. In uscita JSON con <c>H</c> stringa;
/// in entrata <c>{H_valore}</c>, <c>{ok}</c> o <c>{Heartbeat}</c>.
/// </summary>
internal static class RobotProtocol
{
    public const string Heartbeat = "{Heartbeat}";

    /// <summary>Estrae dal buffer i frame completi (da '{' a '}'); il resto resta nel buffer.</summary>
    public static List<string> ExtractFrames(StringBuilder buffer)
    {
        var frames = new List<string>();
        while (true)
        {
            var text = buffer.ToString();
            int start = text.IndexOf('{');
            if (start < 0)
            {
                buffer.Clear();
                return frames;
            }
            int end = text.IndexOf('}', start);
            if (end < 0)
            {
                // Frame non ancora completo: scarta solo l'eventuale spazzatura prima di '{'.
                if (start > 0) buffer.Remove(0, start);
                // Protezione da flussi senza '}' (rumore sulla seriale).
                if (buffer.Length > 512) buffer.Clear();
                return frames;
            }
            frames.Add(text.Substring(start, end - start + 1));
            buffer.Remove(0, end + 1);
        }
    }

    /// <summary>Interpreta un frame di risposta. Restituisce <c>null</c> se non è una risposta (es. heartbeat o eco).</summary>
    public static RobotReply? ParseReply(string frame)
    {
        if (frame.Length < 3 || frame[0] != '{' || frame[^1] != '}') return null;
        var body = frame[1..^1];
        if (body == "Heartbeat") return null;
        if (body == "ok") return new RobotReply(null, "ok");
        if (body.StartsWith('"')) return null; // JSON (eco o altro): non è una risposta
        int us = body.LastIndexOf('_');
        if (us <= 0 || us == body.Length - 1) return null;
        return new RobotReply(body[..us], body[(us + 1)..]);
    }

    /// <summary>Serializza un comando: i campi numerici restano numeri, <c>H</c> è sempre una stringa.</summary>
    public static string Serialize(IReadOnlyDictionary<string, int> fields, string id)
    {
        var sb = new StringBuilder("{");
        sb.Append("\"H\":\"").Append(id).Append('"');
        foreach (var (k, v) in fields)
        {
            if (k == "H") continue;
            sb.Append(",\"").Append(k).Append("\":").Append(v);
        }
        return sb.Append('}').ToString();
    }

    /// <summary>Che tipo di risposta si aspetta il firmware per il comando N.</summary>
    public static ReplyKind ExpectedReply(int n) => n switch
    {
        100 or 101 or 105 or 106 => ReplyKind.PlainOk,
        102 => ReplyKind.None,
        _ => ReplyKind.WithId,
    };
}

internal enum ReplyKind { WithId, PlainOk, None }
