using System.Text.Json.Serialization;

namespace AppDellaDieta.Core;

/// <summary>Extra is for what is eaten between meals, typically confessed at the evening recap.</summary>
public enum MealType { Breakfast, MorningSnack, Lunch, AfternoonSnack, Dinner, Extra }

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

    /// <summary>Calories guessed from a photo rather than weighed: shown as "stima".</summary>
    public bool IsEstimate { get; set; }

    /// <summary>Small JPEG thumbnail (data URL) of the photo, if any.</summary>
    public string? Photo { get; set; }

    [JsonIgnore]
    public NutritionTotals Totals => new(
        KcalPer100 * Grams / 100, ProteinPer100 * Grams / 100,
        CarbsPer100 * Grams / 100, FatPer100 * Grams / 100);

    /// <summary>
    /// Sets the entry's total calories, scaling protein, carbs and fat with them (the split stays the same).
    /// Weighed entries keep their grams and change the per-100 g values: it is a correction, not a new food.
    /// </summary>
    public void SetKcal(double kcal)
    {
        kcal = Math.Max(0, kcal);
        if (Grams <= 0) Grams = 100;
        var current = Totals.Kcal;
        if (current > 0)
        {
            var k = kcal / current;
            KcalPer100 *= k; ProteinPer100 *= k; CarbsPer100 *= k; FatPer100 *= k;
        }
        else
        {
            KcalPer100 = kcal * 100 / Grams;
        }
    }

    public static MealEntry From(Food food, DateOnly date, MealType meal, double grams) => new()
    {
        Date = date, Meal = meal, FoodName = food.Name, Grams = grams,
        KcalPer100 = food.Kcal, ProteinPer100 = food.Protein, CarbsPer100 = food.Carbs, FatPer100 = food.Fat,
    };
}

/// <summary>A one-tap extra for the evening recap: "4 biscotti", "1 merendina"…</summary>
public sealed class QuickExtra
{
    public string Emoji { get; set; } = "🍽️";
    public string Name { get; set; } = "";
    public string Portion { get; set; } = "1 porzione";
    public double Kcal { get; set; }

    public static List<QuickExtra> Defaults() =>
    [
        new() { Emoji = "🍪", Name = "Biscotti", Portion = "4 biscotti", Kcal = 130 },
        new() { Emoji = "🥨", Name = "Cracker", Portion = "1 pacchetto", Kcal = 110 },
        new() { Emoji = "🧁", Name = "Merendina", Portion = "1 merendina", Kcal = 160 },
        new() { Emoji = "🍎", Name = "Frutta", Portion = "1 frutto", Kcal = 70 },
    ];

    /// <summary>The diary entry for <paramref name="count"/> portions. Macros are a rough snack split.</summary>
    public MealEntry ToEntry(DateOnly date, int count) => new()
    {
        Date = date, Meal = MealType.Extra, FoodName = count == 1 ? $"{Emoji} {Name}" : $"{Emoji} {Name} ×{count}",
        Grams = 100, KcalPer100 = Kcal * count,
        ProteinPer100 = Kcal * count * 0.07 / 4, CarbsPer100 = Kcal * count * 0.63 / 4, FatPer100 = Kcal * count * 0.30 / 9,
        IsEstimate = true,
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
