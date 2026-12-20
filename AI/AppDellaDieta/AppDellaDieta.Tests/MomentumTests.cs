namespace AppDellaDieta.Tests;

public class MomentumTests
{
    private static readonly DietPlan Plan = TestData.Plan();
    private static readonly DateOnly D0 = Plan.StartDate;
    private const double Target = 2000;
    private static readonly StreakRules Firm = StreakRules.For(CoachTone.Firm); // +10%, max 2 freezes

    /// <summary>One entry per day with the given kcal; null means nothing logged.</summary>
    private static StreakSummary Run(double?[] kcal, StreakRules? rules = null, double minSafe = 1500, DateOnly[]? declined = null, int? todayOffset = null)
    {
        var meals = kcal.Select((k, i) => (k, i)).Where(x => x.k is not null)
            .Select(x => new MealEntry { Date = D0.AddDays(x.i), Grams = 100, KcalPer100 = x.k!.Value }).ToList();
        return Momentum.Compute(Plan, meals, _ => Target, rules ?? Firm, minSafe, D0.AddDays(todayOffset ?? kcal.Length), declined);
    }

    private static double?[] InLine(int n) => Enumerable.Repeat<double?>(1800, n).ToArray();

    [Fact]
    public void Days_within_target_plus_margin_grow_the_streak()
    {
        var s = Run([1800, 2000, 2200]);   // 2200 = +10%: still in line for the Firm tone
        Assert.Equal(3, s.Current);
        Assert.All(s.Days.Take(3), d => Assert.Equal(DayStatus.InLine, d.Status));
        Assert.Equal(DayStatus.Today, s.Days[^1].Status);
    }

    [Theory]
    [InlineData(CoachTone.Gentle, 2300, true)]
    [InlineData(CoachTone.Firm, 2300, false)]
    [InlineData(CoachTone.Relentless, 2150, false)]
    [InlineData(CoachTone.Relentless, 2100, true)]
    public void The_margin_follows_the_tone(CoachTone tone, double kcal, bool inLine)
    {
        var s = Run([1800, kcal], StreakRules.For(tone));
        Assert.Equal(inLine ? DayStatus.InLine : DayStatus.Frozen, s.Days[1].Status);
    }

    [Fact]
    public void An_empty_or_half_empty_diary_does_not_count_as_a_good_day()
    {
        var s = Run([1800, 900, null]);   // 900 < 50% of 2000
        Assert.Equal(DayStatus.Frozen, s.Days[1].Status);
        Assert.Equal(DayStatus.Unlogged, s.Days[2].Status);   // no freeze left after the first: broken
        Assert.Equal(0, s.Current);
        Assert.Contains(s.Events, e => e.Kind == StreakEventKind.FreezeUsed && e.Reason == DayStatus.Unlogged);
    }

    [Fact]
    public void A_freeze_keeps_the_streak_without_growing_it()
    {
        var s = Run([1800, 1800, 2600, 1800]);
        Assert.Equal(DayStatus.Frozen, s.Days[2].Status);
        Assert.Equal(3, s.Current);
        Assert.Equal(0, s.Freezes);
        var used = Assert.Single(s.Events, e => e.Kind == StreakEventKind.FreezeUsed);
        Assert.Equal((DayStatus.Over, 0), (used.Reason, used.Value));
    }

    [Fact]
    public void Freezes_are_earned_every_7_days_in_line_up_to_the_tone_maximum()
    {
        var s = Run(InLine(21));
        Assert.Equal(2, s.Freezes);   // started with 1, +1 at day 7, full at max 2
        Assert.Single(s.Events, e => e.Kind == StreakEventKind.FreezeEarned);
        Assert.Null(s.DaysToNextFreeze);

        var relentless = Run(InLine(14), StreakRules.For(CoachTone.Relentless));
        Assert.Equal(1, relentless.Freezes);
        Assert.DoesNotContain(relentless.Events, e => e.Kind == StreakEventKind.FreezeEarned);
    }

    [Fact]
    public void Nothing_to_protect_uses_no_freeze()
    {
        var s = Run([2600, 1800]);
        Assert.Equal(DayStatus.Over, s.Days[0].Status);
        Assert.Equal(1, s.Freezes);
        Assert.Equal(1, s.Current);
        Assert.Empty(s.Events);
    }

    [Fact]
    public void Without_freezes_the_streak_breaks_and_a_repair_mission_starts_today()
    {
        var s = Run([1800, 1800, 1800, 2600, 2600]);   // first slip frozen, second breaks
        Assert.Equal(0, s.Current);
        var broken = Assert.Single(s.Events, e => e.Kind == StreakEventKind.Broken);
        Assert.Equal(3, broken.Value);
        Assert.NotNull(s.Mission);
        Assert.Equal(3, s.Mission!.LostStreak);
        Assert.Equal(1800, s.Mission.LimitKcal);   // 90% of 2000
    }

    [Fact]
    public void A_completed_mission_puts_the_streak_back()
    {
        var s = Run([1800, 1800, 2600, 2600, 1700]);
        Assert.Equal(DayStatus.Repaired, s.Days[3].Status);
        Assert.Equal(3, s.Current);   // 2 + the repaired streak counted back, then the mission day itself
        Assert.Contains(s.Events, e => e.Kind == StreakEventKind.Repaired && e.Value == 2);
        Assert.Null(s.Mission);
    }

    [Fact]
    public void A_failed_or_declined_mission_leaves_the_streak_broken()
    {
        var failed = Run([1800, 1800, 2600, 2600, 1900]);   // 1900 > 1800 mission limit, yet in line: new streak of 1
        Assert.Equal(1, failed.Current);
        Assert.Equal(DayStatus.Over, failed.Days[3].Status);

        var declined = Run([1800, 1800, 2600, 2600, 1700], declined: [D0.AddDays(3)]);
        Assert.Equal(1, declined.Current);
        Assert.Null(Run([1800, 1800, 2600, 2600], declined: [D0.AddDays(3)]).Mission);
    }

    [Fact]
    public void The_mission_never_asks_to_eat_below_the_safe_minimum()
    {
        Assert.Equal(1500, StreakRules.MissionLimit(1600, 1500));
        Assert.Equal(1800, StreakRules.MissionLimit(2000, 1200));
        Assert.Equal(1500, StreakRules.MissionLimit(1500, 1500));
    }

    [Fact]
    public void Milestones_and_a_new_record_after_a_break_are_events()
    {
        var kcal = InLine(4).Concat(new double?[] { 2600, 2600, 2600 }).Concat(InLine(6)).ToArray();
        var s = Run(kcal);
        Assert.Equal(new[] { 3, 3 }, s.Events.Where(e => e.Kind == StreakEventKind.Milestone).Select(e => e.Value));
        var record = Assert.Single(s.Events, e => e.Kind == StreakEventKind.Record);
        Assert.Equal(5, record.Value);
        Assert.Equal(6, s.Best);
        Assert.Equal(7, s.NextMilestone);
    }

    [Fact]
    public void Today_is_open_and_judged_so_far()
    {
        var meals = new List<MealEntry> { new() { Date = D0, Grams = 100, KcalPer100 = 1500 } };
        var s = Momentum.Compute(Plan, meals, _ => Target, Firm, 1500, D0);
        Assert.Equal(0, s.Current);
        Assert.Equal(500, s.Today!.LeftToTarget);
        Assert.Equal(700, s.Today.LeftToLimit);
        Assert.Equal(DayStatus.InLine, s.Today.SoFar);
    }

    [Fact]
    public void Correcting_the_diary_corrects_the_past()
    {
        var meals = new List<MealEntry>
        {
            new() { Date = D0, Grams = 100, KcalPer100 = 1800 },
            new() { Date = D0.AddDays(1), Grams = 100, KcalPer100 = 2600 },
        };
        Assert.Equal(DayStatus.Frozen, Momentum.Compute(Plan, meals, _ => Target, Firm, 1500, D0.AddDays(2)).Days[1].Status);
        meals[1].SetKcal(1900);
        Assert.Equal(2, Momentum.Compute(Plan, meals, _ => Target, Firm, 1500, D0.AddDays(2)).Current);
    }

    [Fact]
    public void Nothing_is_judged_before_the_plan_or_after_giving_up()
    {
        Assert.Empty(Momentum.Compute(Plan, [], _ => Target, Firm, 1500, D0.AddDays(-3)).Days);
        var quit = TestData.Plan();
        quit.AbandonedOn = D0.AddDays(2);
        var s = Momentum.Compute(quit, [], _ => Target, Firm, 1500, D0.AddDays(10));
        Assert.Equal(2, s.Days.Count);
        Assert.Null(s.Today);
    }
}

public class StreakCoachTests
{
    private static readonly DietPlan Plan = TestData.Plan();
    private static readonly DateOnly D0 = Plan.StartDate;
    private static readonly ReminderSettings R = new() { WakeTime = new(7, 0), BedTime = new(23, 0) };

    private static StreakSummary Run(double[] kcal, double today) =>
        Momentum.Compute(Plan, kcal.Append(today).Select((k, i) => new MealEntry { Date = D0.AddDays(i), Grams = 100, KcalPer100 = k }).Where(m => m.KcalPer100 > 0).ToList(),
            _ => 2000, StreakRules.For(CoachTone.Firm), 1500, D0.AddDays(kcal.Length));

    private static List<Nudge> At(StreakSummary s, int hour, int minute = 0) =>
        StreakCoach.Nudges(s, R, CoachTone.Firm, D0.AddDays(s.ClosedDays).ToDateTime(new(hour, minute))).ToList();

    [Fact]
    public void Nothing_at_night_or_when_the_day_is_fine()
    {
        var s = Run([1800, 1800], 1000);
        Assert.Empty(At(s, 6));
        Assert.Empty(At(s, 21, 30));
    }

    [Fact]
    public void Empty_diary_in_the_afternoon()
    {
        var s = Run([1800, 1800], 0);
        Assert.Empty(At(s, 12));
        Assert.Equal("empty", At(s, 17)[0].Key.Split(':')[0]);
    }

    [Fact]
    public void Close_to_the_limit_in_the_evening()
    {
        var s = Run([1800, 1800], 2050);   // limit 2200, 90% = 1980
        Assert.Empty(At(s, 20));
        var n = At(s, 21, 30).Single();
        Assert.StartsWith("risk:", n.Key);
        Assert.Contains("150", n.Body);   // kcal left to the limit
        Assert.StartsWith("over:", At(Run([1800, 1800], 2400), 21, 30).Single().Key);
    }

    [Fact]
    public void Morning_news_about_a_used_freeze()
    {
        var s = Run([1800, 1800, 2600], 0);
        var news = At(s, 8).First();
        Assert.StartsWith("news:", news.Key);
        Assert.Equal("Congelamento usato", news.Title);
        Assert.Contains("Non te ne restano altri", news.Body);
    }

    [Fact]
    public void The_check_in_verdict_comes_from_the_diary()
    {
        Assert.True(StreakCoach.Verdict(Run([1800], 1520)).Good);
        Assert.Equal("In riga: 1.520 su 2.000 kcal", StreakCoach.Verdict(Run([1800], 1520)).Title);
        Assert.False(StreakCoach.Verdict(Run([1800], 2400)).Good);
        Assert.Contains("congelamento", StreakCoach.Verdict(Run([1800], 2400)).Detail);
    }
}
