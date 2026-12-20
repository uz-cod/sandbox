namespace AppDellaDieta.Core;

/// <summary>How a day went for the streak ("slancio").</summary>
public enum DayStatus
{
    /// <summary>Logged, and within the target plus the tone's margin: the streak grows.</summary>
    InLine,
    /// <summary>Over the limit.</summary>
    Over,
    /// <summary>Less than half the target logged: an empty diary is not a good day.</summary>
    Unlogged,
    /// <summary>Over or unlogged, but a freeze kept the streak alive (it does not grow).</summary>
    Frozen,
    /// <summary>Broke the streak, then the next day's repair mission put it back.</summary>
    Repaired,
    /// <summary>Today, still open.</summary>
    Today,
}

public enum StreakEventKind { FreezeUsed, FreezeEarned, Milestone, Record, Broken, Repaired }

/// <param name="Value">Streak length (milestone, record, broken, repaired) or freezes left (freeze used / earned).</param>
/// <param name="Reason">For a used freeze or a broken streak: <see cref="DayStatus.Over"/> or <see cref="DayStatus.Unlogged"/>.</param>
public sealed record StreakEvent(DateOnly Date, StreakEventKind Kind, int Value, double Kcal, double TargetKcal, DayStatus Reason = DayStatus.InLine);

public sealed record StreakDay(DateOnly Date, DayStatus Status, double Kcal, double TargetKcal, int Streak);

/// <summary>How strict the streak is. It follows the coach's tone, so there is no extra setting.</summary>
public sealed record StreakRules(double Margin, int MaxFreezes)
{
    public const int StartFreezes = 1;
    /// <summary>A freeze is earned every this many days in line.</summary>
    public const int EarnEvery = 7;
    /// <summary>Below this share of the target the day counts as not logged.</summary>
    public const double MinLoggedShare = 0.5;
    /// <summary>The repair mission: stay under this share of the target the day after the streak broke.</summary>
    public const double MissionShare = 0.9;

    public static StreakRules For(CoachTone tone) => tone switch
    {
        CoachTone.Gentle => new(0.15, 3),
        CoachTone.Firm => new(0.10, 2),
        _ => new(0.05, 1),
    };

    public double LimitFor(double targetKcal) => targetKcal * (1 + Margin);

    /// <summary>90% of the target, never below the minimum safe intake: the mission is not a fast.</summary>
    public static double MissionLimit(double targetKcal, double minSafeKcal) =>
        Math.Min(targetKcal, Math.Max(targetKcal * MissionShare, minSafeKcal));

    public static bool IsLogged(double kcal, double targetKcal) => kcal >= targetKcal * MinLoggedShare;
}

/// <summary>Today, still open: where it stands against the target and the limit.</summary>
public sealed record TodayStreak(double Kcal, double TargetKcal, double LimitKcal)
{
    public double LeftToTarget => TargetKcal - Kcal;
    public double LeftToLimit => LimitKcal - Kcal;
    public bool IsOver => Kcal > LimitKcal;
    public bool IsLogged => StreakRules.IsLogged(Kcal, TargetKcal);
    /// <summary>How the day would close if it ended now.</summary>
    public DayStatus SoFar => IsOver ? DayStatus.Over : IsLogged ? DayStatus.InLine : DayStatus.Unlogged;
}

/// <summary>The streak broke yesterday: staying under <see cref="LimitKcal"/> today puts it back.</summary>
public sealed record RepairMission(DateOnly BrokenDay, int LostStreak, double LimitKcal, double KcalSoFar)
{
    public bool Failing => KcalSoFar > LimitKcal;
}

public sealed record StreakSummary(
    int Current, int Best, int Freezes, StreakRules Rules,
    IReadOnlyList<StreakDay> Days, IReadOnlyList<StreakEvent> Events,
    TodayStreak? Today, RepairMission? Mission)
{
    public static IReadOnlyList<int> Milestones { get; } = [3, 7, 14, 30, 50, 100];

    /// <summary>From 100 days the flame turns blue.</summary>
    public const int BlueFlame = 100;

    public int? NextMilestone => Milestones.Where(m => m > Current).Cast<int?>().FirstOrDefault();
    public int ClosedDays => Days.Count(d => d.Status != DayStatus.Today);
    public int InLineDays => Days.Count(d => d.Status == DayStatus.InLine);
    public bool IsRecord => Current > 0 && Current >= Best;

    /// <summary>Days in line still needed for the next freeze, or null when the stock is full.</summary>
    public int? DaysToNextFreeze => Freezes >= Rules.MaxFreezes ? null : StreakRules.EarnEvery - InLineDays % StreakRules.EarnEvery;

    /// <summary>What the morning should tell about yesterday.</summary>
    public IEnumerable<StreakEvent> EventsOn(DateOnly date) => Events.Where(e => e.Date == date);
}

/// <summary>
/// The streak ("slancio"), Duolingo style, worked out from the diary alone: nothing is stored, every call replays
/// the plan from its first day, so correcting yesterday's diary corrects the streak too.
/// </summary>
public static class Momentum
{
    public static StreakSummary Compute(
        DietPlan plan, IEnumerable<MealEntry> meals, Func<DateOnly, double> targetKcal,
        StreakRules rules, double minSafeKcal, DateOnly today, IReadOnlyCollection<DateOnly>? declinedRepairs = null)
    {
        var kcalByDay = meals.GroupBy(m => m.Date).ToDictionary(g => g.Key, g => g.Sum(m => m.Totals.Kcal));
        double Kcal(DateOnly d) => kcalByDay.GetValueOrDefault(d);

        var last = Min(today.AddDays(-1), plan.EndDate);
        if (plan.AbandonedOn is { } quit) last = Min(last, quit.AddDays(-1));

        var days = new List<StreakDay>();
        var events = new List<StreakEvent>();
        int streak = 0, best = 0, freezes = Math.Min(StreakRules.StartFreezes, rules.MaxFreezes), inLine = 0;
        var hadBreak = false;
        var recordShown = false;
        (DateOnly Day, int Lost, int Index)? pending = null;

        for (var d = plan.StartDate; d <= last; d = d.AddDays(1))
        {
            var kcal = Kcal(d);
            var target = targetKcal(d);

            if (pending is { } p)
            {
                var repaired = d == p.Day.AddDays(1) && declinedRepairs?.Contains(p.Day) != true
                    && StreakRules.IsLogged(kcal, target) && kcal <= StreakRules.MissionLimit(target, minSafeKcal);
                if (repaired)
                {
                    streak = p.Lost;
                    days[p.Index] = days[p.Index] with { Status = DayStatus.Repaired, Streak = p.Lost };
                    events.Add(new(d, StreakEventKind.Repaired, p.Lost, kcal, target));
                }
                pending = null;
            }

            DayStatus status;
            var logged = StreakRules.IsLogged(kcal, target);
            if (logged && kcal <= rules.LimitFor(target))
            {
                status = DayStatus.InLine;
                streak++;
                inLine++;
                if (inLine % StreakRules.EarnEvery == 0 && freezes < rules.MaxFreezes)
                    events.Add(new(d, StreakEventKind.FreezeEarned, ++freezes, kcal, target));
                if (StreakSummary.Milestones.Contains(streak))
                    events.Add(new(d, StreakEventKind.Milestone, streak, kcal, target));
                if (streak > best)
                {
                    if (hadBreak && !recordShown && best >= 3)
                    {
                        events.Add(new(d, StreakEventKind.Record, streak, kcal, target));
                        recordShown = true;
                    }
                    best = streak;
                }
            }
            else
            {
                var reason = logged ? DayStatus.Over : DayStatus.Unlogged;
                status = reason;
                if (streak > 0 && freezes > 0)
                {
                    status = DayStatus.Frozen;
                    events.Add(new(d, StreakEventKind.FreezeUsed, --freezes, kcal, target, reason));
                }
                else if (streak > 0)
                {
                    events.Add(new(d, StreakEventKind.Broken, streak, kcal, target, reason));
                    pending = (d, streak, days.Count);
                    streak = 0;
                    hadBreak = true;
                    recordShown = false;
                }
            }
            days.Add(new(d, status, kcal, target, streak));
        }

        TodayStreak? todayStreak = null;
        RepairMission? mission = null;
        if (plan.IsActive && plan.Contains(today))
        {
            var target = targetKcal(today);
            todayStreak = new(Kcal(today), target, rules.LimitFor(target));
            days.Add(new(today, DayStatus.Today, Kcal(today), target, streak));
            if (pending is { } p && p.Day == today.AddDays(-1) && declinedRepairs?.Contains(p.Day) != true)
                mission = new(p.Day, p.Lost, StreakRules.MissionLimit(target, minSafeKcal), Kcal(today));
        }

        return new(streak, best, freezes, rules, days, events, todayStreak, mission);
    }

    private static DateOnly Min(DateOnly a, DateOnly b) => a < b ? a : b;
}
