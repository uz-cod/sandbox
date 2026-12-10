namespace AppDellaDieta.Tests;

public class CoachTests
{
    private static readonly ReminderSettings S = new() { WakeTime = new(7, 0), BedTime = new(23, 0), Tone = CoachTone.Firm };
    private static readonly DailyTarget Target = new(2000, 120, 230, 62, 2500, -500, false);
    private static readonly DateOnly Day = new(2027, 1, 5);

    private static DayAssessment Assess(double kcal, int entries, int hour, Adherence? answer = null) =>
        Coach.Assess(new NutritionTotals(kcal, 0, 0, 0), entries, Target, Day, Day.ToDateTime(new(hour, 0)), S, answer);

    [Fact] public void Way_over_target_is_off_track() => Assert.Equal(Verdict.OffTrack, Assess(2300, 5, 21).Verdict);
    [Fact] public void Confessed_slip_is_off_track() => Assert.Equal(Verdict.OffTrack, Assess(800, 2, 13, Adherence.Broke).Verdict);
    [Fact] public void Slightly_over_is_a_warning() => Assert.Equal("Obiettivo superato", Assess(2100, 5, 21).Headline);
    [Fact] public void Empty_diary_at_lunch_time_is_a_warning() => Assert.Equal("Diario vuoto", Assess(0, 0, 14).Headline);
    [Fact] public void Empty_diary_at_breakfast_is_fine() => Assert.Equal(Verdict.NoData, Assess(0, 0, 7).Verdict);
    [Fact] public void Eating_too_fast_is_a_warning() => Assert.Equal("Stai correndo", Assess(1500, 3, 10).Headline);
    [Fact] public void On_pace_is_on_track() => Assert.Equal(Verdict.OnTrack, Assess(900, 3, 14).Verdict);

    [Fact]
    public void Eating_too_little_is_flagged_never_praised()
    {
        var past = Coach.Assess(new NutritionTotals(700, 0, 0, 0), 2, Target, Day, Day.AddDays(1).ToDateTime(new(9, 0)), S, null);
        Assert.Equal("Troppo poco", past.Headline);
    }

    [Theory]
    [InlineData(CoachTone.Gentle)]
    [InlineData(CoachTone.Firm)]
    [InlineData(CoachTone.Relentless)]
    public void Each_tone_has_its_own_words(CoachTone tone)
    {
        var others = Enum.GetValues<CoachTone>().Where(t => t != tone)
            .Select(t => Coach.CheckInQuestion(t, Day.ToDateTime(new(13, 0)), false));
        Assert.DoesNotContain(Coach.CheckInQuestion(tone, Day.ToDateTime(new(13, 0)), false), others);
    }

    [Fact]
    public void Streak_counts_ligi_days_back_from_yesterday()
    {
        var plan = TestData.Plan();
        MealEntry Meal(int day, double kcal) => new() { Date = plan.StartDate.AddDays(day), Grams = 100, KcalPer100 = kcal };
        var meals = new List<MealEntry> { Meal(0, 2500), Meal(1, 1800), Meal(2, 1900), Meal(3, 2050), Meal(4, 99999) };
        var today = plan.StartDate.AddDays(4);
        Assert.Equal(3, Coach.Streak(plan, meals, [], _ => 2000, today));

        var slip = new CheckIn { At = plan.StartDate.AddDays(3).ToDateTime(new(20, 0)), Adherence = Adherence.Broke };
        Assert.Equal(0, Coach.Streak(plan, meals, [slip], _ => 2000, today));
    }
}
