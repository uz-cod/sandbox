namespace AppDellaDieta.Tests;

internal static class TestData
{
    public static UserProfile Woman() => new() { Sex = Sex.Female, BirthDate = new(1990, 6, 1), HeightCm = 165, Activity = ActivityLevel.Light };
    public static UserProfile Man() => new() { Sex = Sex.Male, BirthDate = new(1990, 6, 1), HeightCm = 180, Activity = ActivityLevel.Moderate };

    public static DietPlan Plan(double start = 80, double target = 75, int days = 70) => new()
    {
        StartDate = new(2027, 1, 1), EndDate = new DateOnly(2027, 1, 1).AddDays(days - 1),
        StartWeightKg = start, TargetWeightKg = target,
    };
}
