namespace AppDellaDieta.Tests;

public class NutritionTests
{
    [Fact]
    public void Bmr_matches_Mifflin_St_Jeor()
    {
        Assert.Equal(1780, Nutrition.Bmr(Sex.Male, 80, 180, 30), 3);
        Assert.Equal(1320.25, Nutrition.Bmr(Sex.Female, 60, 165, 30), 3);
    }

    [Fact]
    public void Age_counts_the_birthday()
    {
        var p = new UserProfile { BirthDate = new(1990, 6, 15) };
        Assert.Equal(35, p.AgeOn(new(2026, 6, 14)));
        Assert.Equal(36, p.AgeOn(new(2026, 6, 15)));
    }

    [Fact]
    public void Target_spreads_the_weight_to_lose_over_the_period()
    {
        var man = TestData.Man();
        var plan = TestData.Plan(start: 90, target: 85, days: 70); // 5 kg in 70 days = 550 kcal/day
        var t = Nutrition.TargetFor(man, plan, plan.StartDate, 90);
        Assert.Equal(-550, t.Adjustment, 1);
        Assert.Equal(Math.Round(t.Tdee - 550), t.Kcal);
        Assert.False(t.Limited);
    }

    [Fact]
    public void Target_is_capped_at_the_maximum_deficit_and_flagged()
    {
        var man = TestData.Man();
        var plan = TestData.Plan(start: 100, target: 80, days: 30);
        var t = Nutrition.TargetFor(man, plan, plan.StartDate, 100);
        Assert.Equal(-Nutrition.MaxDeficit, t.Adjustment, 1);
        Assert.True(t.Limited);
    }

    [Fact]
    public void Target_never_goes_below_the_safe_minimum()
    {
        var p = new UserProfile { Sex = Sex.Female, BirthDate = new(1960, 1, 1), HeightCm = 150, Activity = ActivityLevel.Sedentary };
        var plan = TestData.Plan(start: 55, target: 50, days: 20);
        var t = Nutrition.TargetFor(p, plan, plan.StartDate, 55);
        Assert.Equal(1200, t.Kcal);
        Assert.True(t.Limited);
        Assert.Contains(Nutrition.Analyze(p, plan).Warnings, w => w.Contains("movimento"));
    }

    [Fact]
    public void Target_adapts_to_the_current_weight_and_days_left()
    {
        var man = TestData.Man();
        var plan = TestData.Plan(start: 90, target: 85, days: 70);
        var behind = Nutrition.TargetFor(man, plan, plan.StartDate.AddDays(35), 89);   // 4 kg in 35 days
        var ahead = Nutrition.TargetFor(man, plan, plan.StartDate.AddDays(35), 86);    // 1 kg in 35 days
        Assert.Equal(-4 * Nutrition.KcalPerKg / 35, behind.Adjustment, 1);
        Assert.Equal(-1 * Nutrition.KcalPerKg / 35, ahead.Adjustment, 1);
    }

    [Fact]
    public void Reached_goal_means_maintenance()
    {
        var man = TestData.Man();
        var plan = TestData.Plan(start: 90, target: 85);
        var t = Nutrition.TargetFor(man, plan, plan.StartDate.AddDays(10), 84.5);
        Assert.Equal(0, t.Adjustment);
        Assert.Equal(Math.Round(t.Tdee), t.Kcal);
    }

    [Fact]
    public void Macros_add_up_to_the_energy()
    {
        var t = Nutrition.TargetFor(TestData.Woman(), TestData.Plan(70, 65), new(2027, 1, 1), 70);
        Assert.InRange(t.ProteinG * 4 + t.CarbsG * 4 + t.FatG * 9, t.Kcal - 10, t.Kcal + 10);
    }

    [Fact]
    public void Analyze_suggests_a_later_end_date_for_an_unreachable_goal()
    {
        var plan = TestData.Plan(start: 100, target: 80, days: 30);
        var a = Nutrition.Analyze(TestData.Man(), plan);
        Assert.NotNull(a.SuggestedEndDate);
        Assert.True(a.SuggestedEndDate > plan.EndDate);
        Assert.Contains(a.Warnings, w => w.Contains("Ritmo aggressivo"));
        // At the suggested date the deficit is no longer limited.
        plan.EndDate = a.SuggestedEndDate!.Value;
        Assert.False(Nutrition.TargetFor(TestData.Man(), plan, plan.StartDate, 100).Limited);
    }

    [Fact]
    public void Analyze_warns_about_an_underweight_target()
    {
        var a = Nutrition.Analyze(TestData.Woman(), TestData.Plan(start: 55, target: 48, days: 200));
        Assert.Contains(a.Warnings, w => w.Contains("BMI"));
    }

    [Fact]
    public void A_reasonable_plan_has_no_warnings()
    {
        var a = Nutrition.Analyze(TestData.Man(), TestData.Plan(start: 90, target: 85, days: 70));
        Assert.Empty(a.Warnings);
        Assert.Equal(-0.5, a.WeeklyChangeKg, 2);
    }
}
