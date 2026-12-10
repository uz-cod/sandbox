using System.Text.Json.Serialization;

namespace AppDellaDieta.Core;

public enum MealType { Breakfast, MorningSnack, Lunch, AfternoonSnack, Dinner }

/// <summary>
/// One food eaten. The values per 100 g are copied from the food when it is logged, so editing or
/// deleting a custom food later does not rewrite the past.
/// </summary>
public sealed class MealEntry
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateOnly Date { get; set; }
    public MealType Meal { get; set; }
    public string FoodName { get; set; } = "";
    public double Grams { get; set; }
    public double KcalPer100 { get; set; }
    public double ProteinPer100 { get; set; }
    public double CarbsPer100 { get; set; }
    public double FatPer100 { get; set; }

    [JsonIgnore]
    public NutritionTotals Totals => new(
        KcalPer100 * Grams / 100, ProteinPer100 * Grams / 100,
        CarbsPer100 * Grams / 100, FatPer100 * Grams / 100);

    public static MealEntry From(Food food, DateOnly date, MealType meal, double grams) => new()
    {
        Date = date, Meal = meal, FoodName = food.Name, Grams = grams,
        KcalPer100 = food.Kcal, ProteinPer100 = food.Protein, CarbsPer100 = food.Carbs, FatPer100 = food.Fat,
    };
}

public readonly record struct NutritionTotals(double Kcal, double Protein, double Carbs, double Fat)
{
    public static NutritionTotals operator +(NutritionTotals a, NutritionTotals b) =>
        new(a.Kcal + b.Kcal, a.Protein + b.Protein, a.Carbs + b.Carbs, a.Fat + b.Fat);

    public static NutritionTotals Sum(IEnumerable<MealEntry> entries) =>
        entries.Aggregate(default(NutritionTotals), (t, e) => t + e.Totals);
}

/// <summary>
/// The meal the clock suggests, so adding food takes one tap less.
/// </summary>
public static class MealClock
{
    public static MealType Suggest(TimeOnly time) => time.Hour switch
    {
        < 10 => MealType.Breakfast,
        < 12 => MealType.MorningSnack,
        < 15 => MealType.Lunch,
        < 18 => MealType.AfternoonSnack,
        _ => MealType.Dinner,
    };
}
