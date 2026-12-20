using System.Globalization;

namespace AppDellaDieta.Core;

/// <summary>A notification about the streak; <see cref="Key"/> makes sure each one is sent once.</summary>
public sealed record Nudge(string Key, string Title, string Body);

/// <summary>What the app says about the streak: Duolingo-style nagging, in the coach's tone.</summary>
public static class StreakCoach
{
    /// <summary>At most this many streak notifications a day.</summary>
    public const int MaxNudgesPerDay = 2;

    private static readonly NumberFormatInfo Thousands = new() { NumberGroupSeparator = ".", NumberDecimalSeparator = "," };

    /// <summary>1.520, as an Italian would write it (no ICU needed).</summary>
    internal static string K(double kcal) => Math.Round(kcal).ToString("#,0", Thousands);

    /// <summary>
    /// The streak notifications that apply now, most important first. Only while awake, never when the day is
    /// going fine: yesterday's news in the morning, a mission about to fail, an empty diary in the afternoon,
    /// the limit getting close in the evening.
    /// </summary>
    public static IEnumerable<Nudge> Nudges(StreakSummary s, ReminderSettings r, CoachTone tone, DateTime now)
    {
        var t = TimeOnly.FromDateTime(now);
        if (t < r.WakeTime || t >= r.BedTime) yield break;
        var today = DateOnly.FromDateTime(now);
        var day = today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        if (News(s, today.AddDays(-1), tone) is { } news)
            yield return new($"news:{day}", news.Title, news.Body);

        if (s.Mission is { } m && m.KcalSoFar >= m.LimitKcal * 0.8)
            yield return new($"mission:{day}", "🩹 Missione recupero",
                m.Failing
                    ? Pick(tone, $"La missione è sfumata ({K(m.KcalSoFar)} su {K(m.LimitKcal)}). Domani si riparte.",
                                 $"Missione fallita: {K(m.KcalSoFar)} su {K(m.LimitKcal)}. Lo slancio di {m.LostStreak} giorni è perso.",
                                 $"{m.LostStreak} giorni di slancio. Andati. Due volte.")
                    : Pick(tone, $"Ancora {K(m.LimitKcal - m.KcalSoFar)} kcal e la missione è compiuta: tieni duro!",
                                 $"Ti restano {K(m.LimitKcal - m.KcalSoFar)} kcal per salvare {m.LostStreak} giorni di slancio. Chiudi la cucina.",
                                 $"{K(m.LimitKcal - m.KcalSoFar)} kcal tra te e {m.LostStreak} giorni salvati. Non farmi pentire."));

        if (s.Today is not { } d || s.Current == 0) yield break;

        if (d.Kcal == 0 && t >= new TimeOnly(17, 0))
            yield return new($"empty:{day}", "📓 Diario vuoto",
                Pick(tone, $"Il diario di oggi è ancora vuoto. Due minuti e lo slancio di {s.Current} giorni è al sicuro.",
                           $"Diario ancora vuoto. Uno slancio di {s.Current} giorni non si mantiene a digiuno di dati.",
                           $"Diario vuoto. O non hai mangiato (non ci credo) o non me lo dici. {s.Current} giorni in bilico."));

        if (t >= r.EveningTime.AddHours(-1) && d.Kcal >= d.LimitKcal * 0.9)
        {
            var saver = s.Freezes > 0
                ? (s.Freezes == 1 ? "l'ultimo congelamento" : "un congelamento")
                : "tutto lo slancio";
            yield return d.IsOver
                ? new($"over:{day}", "🔥 Slancio in pericolo",
                    Pick(tone, $"Oggi sei andato un po' oltre ({K(d.Kcal)} su {K(d.TargetKcal)}). Domani mi costerà {saver}.",
                               $"Sei a {K(d.Kcal)} su {K(d.TargetKcal)}: domattina ti costa {saver}. Da qui in poi, solo acqua.",
                               $"{K(d.Kcal)} su {K(d.TargetKcal)}. Domattina ti costa {saver}. Spero ne valesse la pena."))
                : new($"risk:{day}", "🔥 Slancio in pericolo",
                    Pick(tone, $"Ancora un piccolo sforzo: ti restano {K(d.LeftToLimit)} kcal e anche oggi è fatta 🔥",
                               $"Sei a {K(d.Kcal)} su {K(d.TargetKcal)}. Ancora {K(d.LeftToLimit)} kcal e domattina ti costa {saver}. Chiudi la cucina.",
                               $"{s.Current} giorni. Davvero li butti per un biscotto? Ti restano {K(d.LeftToLimit)} kcal."));
        }
    }

    /// <summary>The morning message about yesterday, if anything happened.</summary>
    public static (string Emoji, string Title, string Body)? News(StreakSummary s, DateOnly yesterday, CoachTone tone)
    {
        var ev = s.EventsOn(yesterday).ToList();
        StreakEvent? Of(StreakEventKind k) => ev.LastOrDefault(e => e.Kind == k);

        if (Of(StreakEventKind.Broken) is { } b)
            return ("💨", "Lo slancio si è spento",
                (b.Reason == DayStatus.Unlogged ? "Ieri il diario è rimasto quasi vuoto" : $"Ieri: {K(b.Kcal)} kcal su {K(b.TargetKcal)}")
                + $" e nessun congelamento rimasto. {(s.Mission is not null ? "Ma oggi puoi recuperarlo: c'è la missione recupero." : "")}".TrimEnd());
        if (Of(StreakEventKind.Repaired) is { } rep)
            return ("🩹", "Missione compiuta!", Pick(tone,
                $"Slancio recuperato: di nuovo {rep.Value} giorni. Bravo!",
                $"Slancio recuperato a {rep.Value} giorni. Non abituarti.",
                $"Recuperato. {rep.Value} giorni. La prossima volta non ci sarà la rete."));
        if (Of(StreakEventKind.FreezeUsed) is { } f)
            return ("🧊", "Congelamento usato",
                (f.Reason == DayStatus.Unlogged ? "Ieri il diario è rimasto quasi vuoto" : $"Ieri hai sgarrato ({K(f.Kcal)} su {K(f.TargetKcal)})")
                + $": ho usato un congelamento, lo slancio è salvo. " + (f.Value == 0
                    ? Pick(tone, "Non te ne restano altri: oggi con calma.", "Non te ne restano altri. Oggi niente scherzi.", "Zero congelamenti. Zero scuse.")
                    : $"Te ne {(f.Value == 1 ? "resta 1" : $"restano {f.Value}")}."));
        if (Of(StreakEventKind.Record) is { } rec)
            return ("🏆", "Nuovo record!", $"{rec.Value} giorni di slancio: mai così in riga.");
        if (Of(StreakEventKind.Milestone) is { } ms)
            return (ms.Value >= StreakSummary.BlueFlame ? "💙" : "🏅", $"{ms.Value} giorni!", ms.Value >= StreakSummary.BlueFlame
                ? "Cento giorni. La fiamma è diventata blu."
                : Pick(tone, $"{ms.Value} giorni di slancio. Che bello!", $"{ms.Value} giorni in riga. Avanti così.", $"{ms.Value} giorni. Non male. Per un principiante."));
        if (Of(StreakEventKind.FreezeEarned) is { } fe)
            return ("🧊", "Congelamento guadagnato", $"Altri {StreakRules.EarnEvery} giorni in riga: un congelamento in più (ora {fe.Value}). Non sprecarlo.");
        return null;
    }

    /// <summary>What the coach says when the streak is gone.</summary>
    public static string LostQuote(CoachTone tone, int lost) => Pick(tone,
        $"{lost} giorni sono tanti: ripartiamo, ce la fai.",
        $"{lost} giorni. Peccato. Si riparte, oggi.",
        $"{lost} giorni buttati. Ne valeva la pena?");

    /// <summary>The check-in's automatic verdict on today, from the diary.</summary>
    public static (bool Good, string Title, string Detail) Verdict(StreakSummary s)
    {
        if (s.Today is not { } d) return (true, "", "");
        if (s.Mission is { } m)
            return m.Failing
                ? (false, $"Missione fallita: {K(d.Kcal)} su {K(m.LimitKcal)} kcal", "Lo slancio riparte da domani.")
                : (true, $"Missione in corso: {K(d.Kcal)} su {K(m.LimitKcal)} kcal", $"Resta sotto e domattina torni a {m.LostStreak + 1} 🔥");
        return d.SoFar switch
        {
            DayStatus.Over => (false, $"Oltre: {K(d.Kcal)} su {K(d.TargetKcal)} kcal",
                s.Current == 0 ? "Oggi non conta per lo slancio." :
                s.Freezes > 0 ? "Domattina userò un congelamento 🧊" : $"Domattina lo slancio di {s.Current} giorni si spegne."),
            DayStatus.Unlogged => (false, $"Diario scarso: {K(d.Kcal)} su {K(d.TargetKcal)} kcal",
                "Sotto metà dell'obiettivo il giorno non conta: hai segnato tutto?"),
            _ => (true, $"In riga: {K(d.Kcal)} su {K(d.TargetKcal)} kcal",
                $"Domattina lo slancio sale a {s.Current + 1} 🔥 (se il diario è completo)"),
        };
    }

    private static string Pick(CoachTone tone, string gentle, string firm, string relentless) => tone switch
    {
        CoachTone.Gentle => gentle,
        CoachTone.Firm => firm,
        _ => relentless,
    };
}
