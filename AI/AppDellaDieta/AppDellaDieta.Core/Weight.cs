using System.Text.Json.Serialization;

namespace AppDellaDieta.Core;

public enum WeighMoment { Morning, Evening, Other }

public sealed class WeightEntry
{
    public DateTime At { get; set; }
    public double Kg { get; set; }
    public WeighMoment Moment { get; set; }

    [JsonIgnore] public DateOnly Date => DateOnly.FromDateTime(At);
}

public static class WeightLog
{
    /// <summary>
    /// The weight the targets are computed from: the latest weigh-in up to <paramref name="date"/>,
    /// preferring morning ones (evening weight includes the day's food and water), else the start weight.
    /// </summary>
    public static double CurrentWeight(IEnumerable<WeightEntry> entries, DietPlan plan, DateOnly date)
    {
        var upTo = entries.Where(e => e.Date <= date).ToList();
        var morning = upTo.Where(e => e.Moment == WeighMoment.Morning).MaxBy(e => e.At);
        var any = upTo.MaxBy(e => e.At);
        // A morning weight from the same day as the latest weigh-in, or newer, wins.
        var pick = morning is not null && any is not null && morning.Date >= any.Date ? morning : any;
        return pick?.Kg ?? plan.StartWeightKg;
    }

    /// <summary>Adds a weigh-in, replacing one of the same day and moment (a second try overwrites).</summary>
    public static void Record(List<WeightEntry> entries, WeightEntry entry)
    {
        entries.RemoveAll(e => e.Date == entry.Date && e.Moment == entry.Moment);
        entries.Add(entry);
        entries.Sort((a, b) => a.At.CompareTo(b.At));
    }
}

public enum TrendMood { Good, Bad, Neutral }

/// <summary>The home page arrow: change since the start weight, and whether that is good news for this plan.</summary>
public sealed record WeightTrend(double DeltaKg, TrendMood Mood)
{
    public static WeightTrend Of(DietPlan plan, double currentKg)
    {
        var delta = Math.Round(currentKg - plan.StartWeightKg, 1);
        if (Math.Abs(delta) < 0.1) return new(0, TrendMood.Neutral);
        var good = plan.Direction switch
        {
            GoalDirection.Lose => delta < 0,
            GoalDirection.Gain => delta > 0,
            _ => false,
        };
        // Maintaining: any change is (mildly) bad news.
        return new(delta, good ? TrendMood.Good : TrendMood.Bad);
    }

    public bool IsUp => DeltaKg > 0;
}
