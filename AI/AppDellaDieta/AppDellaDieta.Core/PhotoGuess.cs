namespace AppDellaDieta.Core;

/// <summary>
/// Share of the photo's pixels in each colour family, measured by the browser on a small canvas.
/// Plate: white/very light and unsaturated (plate, table, background). Dark: shadows.
/// </summary>
public sealed record ColorStats(double Green, double Red, double Yellow, double Brown, double Plate, double Dark);

public sealed record CalorieGuess(int Kcal, string Label, string Comment);

/// <summary>
/// "Indovina le calorie": a playful guess from the colours of the plate. Not science, and it says so:
/// green looks like vegetables, beige like pasta or bread, brown like meat or fried food, red like sauce
/// or meat; the more of the photo is food rather than plate, the bigger the portion.
/// </summary>
public static class PhotoGuess
{
    // Calories of a full, normal plate of each colour family.
    private const double GreenPlate = 160, RedPlate = 480, YellowPlate = 650, BrownPlate = 720;

    public static CalorieGuess Estimate(ColorStats c, CoachTone tone = CoachTone.Firm)
    {
        var food = c.Green + c.Red + c.Yellow + c.Brown;
        if (food < 0.05)
            return new CalorieGuess(0, "Non vedo cibo", Pick(tone,
                "Non riesco a vedere cibo in questa foto. Riprova più da vicino?",
                "Qui vedo solo un piatto vuoto. O hai già finito?",
                "Piatto vuoto. Prove distrutte, eh?"));

        // Mix of the colour families, weighted by how much each covers.
        var mix = (c.Green * GreenPlate + c.Red * RedPlate + c.Yellow * YellowPlate + c.Brown * BrownPlate) / food;
        // Coverage of the frame (food vs plate and background), dark pixels are ignored.
        var coverage = Math.Clamp(food / Math.Max(0.01, food + c.Plate), 0, 1);
        var kcal = (int)(Math.Round(mix * (0.45 + 0.85 * coverage) / 10) * 10);

        var dominant = new[] { ("green", c.Green), ("red", c.Red), ("yellow", c.Yellow), ("brown", c.Brown) }.MaxBy(x => x.Item2).Item1;
        var (label, comment) = dominant switch
        {
            "green" => ("Sembra verdura", Pick(tone,
                "Tanta verdura: ottima scelta!",
                "Verde, bene. Occhio a quanto olio ci hai messo sopra.",
                "Verde. Sospetto. Sotto l'insalata cosa c'è?")),
            "yellow" => ("Sembra un primo o del pane", Pick(tone,
                "Carboidrati: vanno bene, con la porzione giusta.",
                "Pasta, pane o patatine? Comunque sia, porzione da controllare.",
                "Quella montagna beige non mi convince per niente.")),
            "brown" => ("Carne, fritto o dolce?", Pick(tone,
                "Bella dorata! Speriamo non troppo fritta.",
                "Marrone vuol dire carne, fritto o cioccolato. Dimmi la verità.",
                "Marrone. Fritto o cioccolato. In entrambi i casi: ti vedo.")),
            _ => ("Sugo, carne o pomodoro", Pick(tone,
                "Colori vivaci, sembra buono!",
                "Rosso: pomodoro va bene, salame un po' meno.",
                "Rosso. Spero sia pomodoro e non 'nduja.")),
        };
        return new CalorieGuess(Math.Max(kcal, 30), label, comment);
    }

    /// <summary>The diary entry for a guess, possibly corrected by the user. Macros are a rough split.</summary>
    public static MealEntry ToEntry(DateOnly date, MealType meal, int kcal, string label, string? photo) => new()
    {
        Date = date, Meal = meal, FoodName = "📷 " + label, Grams = 100, KcalPer100 = kcal,
        ProteinPer100 = kcal * 0.18 / 4, CarbsPer100 = kcal * 0.50 / 4, FatPer100 = kcal * 0.32 / 9,
        IsEstimate = true, Photo = photo,
    };

    private static string Pick(CoachTone tone, string gentle, string firm, string relentless) => tone switch
    {
        CoachTone.Gentle => gentle,
        CoachTone.Firm => firm,
        _ => relentless,
    };
}
