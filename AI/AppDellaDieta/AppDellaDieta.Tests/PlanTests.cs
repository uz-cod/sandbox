namespace AppDellaDieta.Tests;

public class PlanTests
{
    [Fact]
    public void Period_is_inclusive()
    {
        var plan = TestData.Plan(days: 30);
        Assert.Equal(30, plan.TotalDays);
        Assert.Equal(1, plan.DayNumberOf(plan.StartDate));
        Assert.Equal(30, plan.DayNumberOf(plan.EndDate));
        Assert.True(plan.Contains(plan.EndDate));
        Assert.False(plan.Contains(plan.EndDate.AddDays(1)));
    }

    [Fact]
    public void Expected_weight_is_a_straight_line()
    {
        var plan = TestData.Plan(start: 80, target: 70, days: 11); // 10 day span
        Assert.Equal(80, plan.ExpectedWeightOn(plan.StartDate.AddDays(-3)));
        Assert.Equal(75, plan.ExpectedWeightOn(plan.StartDate.AddDays(5)), 6);
        Assert.Equal(70, plan.ExpectedWeightOn(plan.EndDate.AddDays(3)));
    }

    [Fact]
    public void Validation_requires_dates_in_order_and_both_weights()
    {
        var plan = new DietPlan { StartDate = new(2027, 1, 10), EndDate = new(2027, 1, 10) };
        var errors = plan.Validate(TestData.Woman());
        Assert.Contains(errors, e => e.Contains("data di fine"));
        Assert.Contains(errors, e => e.Contains("peso di partenza"));
        Assert.Contains(errors, e => e.Contains("peso obiettivo"));
        Assert.Empty(TestData.Plan().Validate(TestData.Woman()));
    }

    [Fact]
    public void Minors_are_refused()
    {
        var teen = TestData.Woman();
        teen.BirthDate = new(2012, 1, 1);
        Assert.Contains(TestData.Plan().Validate(teen), e => e.Contains("maggiorenni"));
    }

    [Theory]
    [InlineData(80, 75, GoalDirection.Lose)]
    [InlineData(70, 75, GoalDirection.Gain)]
    [InlineData(70, 70.02, GoalDirection.Maintain)]
    public void Direction(double start, double target, GoalDirection expected) =>
        Assert.Equal(expected, TestData.Plan(start, target).Direction);
}
