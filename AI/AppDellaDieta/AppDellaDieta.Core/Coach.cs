namespace AppDellaDieta.Core;

public enum Verdict { NoData, OnTrack, Warning, OffTrack }

public sealed record DayAssessment(Verdict Verdict, string Headline, string Message, double ConsumedKcal, double TargetKcal, double RemainingKcal);

/// <summary>
/// The voice of the app: reads the day's diary against the target and the time, and says, with the
/// tone the user picked, whether they are being "ligi". It pushes, but never towards eating too little.
/// </summary>
public static class Coach
{
    public static DayAssessment Assess(
        NutritionTotals totals, int entries, DailyTarget target, DateOnly day, DateTime now,
        ReminderSettings s, Adherence? lastAnswer)
    {
        var consumed = totals.Kcal;
        var kcal = target.Kcal;
        var remaining = kcal - consumed;
        var fraction = DayFraction(s, day, now);
        var expected = kcal * fraction;
        var t = s.Tone;

        DayAssessment A(Verdict v, string head, string msg) => new(v, head, msg, consumed, kcal, remaining);

        if (consumed > kcal * 1.10)
            return A(Verdict.OffTrack, $"Sforato di {consumed - kcal:0} kcal", Pick(t,
                "Oggi è andata oltre. Succede: domani si riparte, senza compensare saltando i pasti.",
                $"Obiettivo superato di {consumed - kcal:0} kcal. Fermati qui per oggi.",
                $"{consumed - kcal:0} kcal oltre il limite. Lo so io, lo sai tu. E la bilancia lo saprà presto."));

        if (lastAnswer == Adherence.Broke)
            return A(Verdict.OffTrack, "Sgarro ammesso", Pick(t,
                "Grazie per la sincerità. Registra cosa hai mangiato: contare aiuta più del senso di colpa.",
                "Hai ammesso uno sgarro. Mettilo nel diario, tutto: anche quello che vorresti dimenticare.",
                "Sgarro confessato. Adesso scrivilo nel diario, grammo per grammo. Ti sto guardando."));

        if (consumed > kcal)
            return A(Verdict.Warning, "Obiettivo superato", Pick(t,
                $"Sei {consumed - kcal:0} kcal sopra l'obiettivo. Per il resto della giornata, leggero.",
                $"Già {consumed - kcal:0} kcal oltre. Basta spuntini.",
                $"{consumed - kcal:0} kcal di troppo. Chiudi la dispensa. Adesso."));

        if (entries == 0 && fraction >= 0.3)
            return A(Verdict.Warning, "Diario vuoto", Pick(t,
                "Non hai ancora registrato niente. Hai mangiato qualcosa? Annotalo quando puoi.",
                $"Sono le {now:HH:mm} e il diario è vuoto. Hai saltato i pasti o non li hai scritti?",
                $"Ore {now:HH:mm}, diario vuoto. O stai digiunando (male) o stai nascondendo qualcosa (peggio)."));

        if (fraction >= 1 && entries > 0 && consumed < kcal * 0.6)
            return A(Verdict.Warning, "Troppo poco", Pick(t,
                "Oggi hai mangiato davvero poco. Dimagrire non vuol dire digiunare: mangia qualcosa di sano.",
                $"Solo {consumed:0} kcal: troppo poche. Il corpo va nutrito, non punito.",
                $"{consumed:0} kcal? Non è disciplina, è autosabotaggio. Mangia qualcosa di sensato."));

        if (consumed > expected + kcal * 0.25 && fraction < 1)
            return A(Verdict.Warning, "Stai correndo", Pick(t,
                $"Hai già consumato buona parte della giornata: restano {remaining:0} kcal fino a sera.",
                $"Restano solo {remaining:0} kcal e la giornata non è finita. Dosale bene.",
                $"A quest'ora non dovresti essere già a {consumed:0} kcal. Ne restano {remaining:0}. Pensaci."));

        if (lastAnswer == Adherence.Partial)
            return A(Verdict.Warning, "Così così", Pick(t,
                "Hai detto \"così così\": il prossimo pasto può rimettere le cose a posto.",
                "\"Così così\" non è \"ligio\". Il prossimo pasto fallo bene.",
                "\"Così così\"? Non ci siamo. Al prossimo controllo voglio sentire \"ligio\"."));

        if (entries == 0)
            return A(Verdict.NoData, "Giornata appena iniziata", Pick(t,
                "Buona giornata! Registra la colazione quando la fai.",
                "Nuova giornata, diario pulito. Tienilo aggiornato.",
                "Il diario è vuoto. Per ora. Ti controllo."));

        return A(Verdict.OnTrack, "Sei in linea", Pick(t,
            $"Bravo, stai andando bene: restano {remaining:0} kcal.",
            $"In linea. Restano {remaining:0} kcal: non sprecarle.",
            $"In linea. Per ora. Restano {remaining:0} kcal e io conto ognuna."));
    }

    /// <summary>The question asked at each check-in.</summary>
    public static string CheckInQuestion(CoachTone tone, DateTime now, bool isEvening) => isEvening
        ? Pick(tone,
            "Prima di dormire: com'è andata oggi? Hai registrato tutto?",
            "Bilancio della giornata: sei stato ligio? Hai scritto tutto nel diario?",
            "Fine giornata. Niente scuse: sei stato ligio o no? E il diario è completo?")
        : Pick(tone,
            $"Sono le {now:HH:mm}: come stai mangiando? Hai qualcosa da annotare?",
            $"Ore {now:HH:mm}, controllo. Cosa hai mangiato dall'ultima volta? Sei stato ligio?",
            $"Ore {now:HH:mm}. Cosa hai mangiato? Tutto. Sei stato ligio? Rispondi sinceramente.");

    public static string WeighQuestion(CoachTone tone, PromptKind kind) => kind == PromptKind.WeighMorning
        ? Pick(tone,
            "Buongiorno! Oggi è giorno di pesata: sali sulla bilancia prima di colazione?",
            "Giorno di pesata. Bilancia, adesso: prima di mangiare o bere.",
            "Bilancia. Subito. Prima del caffè.")
        : Pick(tone,
            "Prima di andare a letto, una pesata veloce?",
            "Pesata serale: sali sulla bilancia prima di dormire.",
            "Non andare a letto senza esserti pesato.");

    /// <summary>
    /// Consecutive past days of the plan, ending yesterday, that were "ligi": something logged,
    /// within 5% of the target, and no confessed slip.
    /// </summary>
    public static int Streak(DietPlan plan, IReadOnlyCollection<MealEntry> meals, IReadOnlyCollection<CheckIn> checkIns,
        Func<DateOnly, double> targetKcal, DateOnly today)
    {
        var streak = 0;
        for (var d = today.AddDays(-1); d >= plan.StartDate; d = d.AddDays(-1))
        {
            var dayMeals = meals.Where(m => m.Date == d).ToList();
            var broke = checkIns.Any(c => DateOnly.FromDateTime(c.At) == d && c.Adherence == Adherence.Broke);
            if (dayMeals.Count == 0 || broke || NutritionTotals.Sum(dayMeals).Kcal > targetKcal(d) * 1.05) break;
            streak++;
        }
        return streak;
    }

    private static double DayFraction(ReminderSettings s, DateOnly day, DateTime now)
    {
        var today = DateOnly.FromDateTime(now);
        if (day < today) return 1;
        if (day > today) return 0;
        var start = s.WakeTime.ToTimeSpan();
        var end = s.BedTime.ToTimeSpan();
        if (end <= start) return 1;
        return Math.Clamp((now.TimeOfDay - start) / (end - start), 0, 1);
    }

    private static string Pick(CoachTone tone, string gentle, string firm, string relentless) => tone switch
    {
        CoachTone.Gentle => gentle,
        CoachTone.Firm => firm,
        _ => relentless,
    };
}
