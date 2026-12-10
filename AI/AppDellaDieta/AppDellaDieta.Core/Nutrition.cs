namespace AppDellaDieta.Core;

public sealed record DailyTarget(
    double Kcal, double ProteinG, double CarbsG, double FatG,
    double Tdee, double Adjustment, bool Limited);

public sealed record PlanAnalysis(
    DailyTarget StartTarget, double Bmr, double WeeklyChangeKg,
    double TargetBmi, IReadOnlyList<string> Warnings, DateOnly? SuggestedEndDate);

public static class Nutrition
{
    /// <summary>Energy in one kilogram of body weight change (common rule of thumb).</summary>
    public const double KcalPerKg = 7700;

    /// <summary>Largest daily deficit the app will plan for.</summary>
    public const double MaxDeficit = 1000;

    /// <summary>Largest daily surplus the app will plan for.</summary>
    public const double MaxSurplus = 500;

    /// <summary>The daily target never goes below this.</summary>
    public static double MinSafeKcal(Sex sex) => sex == Sex.Male ? 1500 : 1200;

    /// <summary>Basal metabolic rate, Mifflin-St Jeor.</summary>
    public static double Bmr(Sex sex, double weightKg, double heightCm, int age) =>
        10 * weightKg + 6.25 * heightCm - 5 * age + (sex == Sex.Male ? 5 : -161);

    public static double ActivityFactor(ActivityLevel level) => level switch
    {
        ActivityLevel.Sedentary => 1.2,
        ActivityLevel.Light => 1.375,
        ActivityLevel.Moderate => 1.55,
        ActivityLevel.Active => 1.725,
        _ => 1.9,
    };

    public static double Tdee(UserProfile p, double weightKg, DateOnly date) =>
        Bmr(p.Sex, weightKg, p.HeightCm, p.AgeOn(date)) * ActivityFactor(p.Activity);

    public static double Bmi(double weightKg, double heightCm) => weightKg / Math.Pow(heightCm / 100, 2);

    /// <summary>
    /// Today's target. Adaptive: the weight still to change, from the latest weigh-in, is spread over the
    /// days left in the period (today included), so falling behind raises the deficit and getting ahead
    /// lowers it, always within <see cref="MaxDeficit"/>/<see cref="MaxSurplus"/> and the minimum intake.
    /// </summary>
    public static DailyTarget TargetFor(UserProfile p, DietPlan plan, DateOnly date, double currentWeightKg)
    {
        var tdee = Tdee(p, currentWeightKg, date);
        var daysLeft = plan.EndDate.DayNumber - Math.Max(date.DayNumber, plan.StartDate.DayNumber) + 1;
        var toGo = plan.TargetWeightKg - currentWeightKg;

        // Goal already reached (or overshot) in the plan's own direction: hold the weight.
        var reached = plan.Direction switch
        {
            GoalDirection.Lose => toGo >= 0,
            GoalDirection.Gain => toGo <= 0,
            _ => true,
        };
        var wanted = reached || daysLeft <= 0 ? 0 : toGo * KcalPerKg / daysLeft;

        var adjustment = Math.Clamp(wanted, -MaxDeficit, MaxSurplus);
        var kcal = tdee + adjustment;
        var limited = Math.Abs(adjustment - wanted) > 1;
        var floor = MinSafeKcal(p.Sex);
        if (kcal < floor && adjustment < 0)
        {
            kcal = floor;
            adjustment = Math.Min(0, kcal - tdee);
            limited = true;
        }

        // Macros: protein 1.6 g/kg, fat 28% of the energy, carbohydrates the rest.
        var protein = 1.6 * currentWeightKg;
        var fat = 0.28 * kcal / 9;
        var carbs = Math.Max(0, (kcal - protein * 4 - fat * 9) / 4);
        return new DailyTarget(Math.Round(kcal), Math.Round(protein), Math.Round(carbs), Math.Round(fat), tdee, adjustment, limited);
    }

    /// <summary>What the plan means, shown while the user sets it up: targets, pace and safety warnings.</summary>
    public static PlanAnalysis Analyze(UserProfile p, DietPlan plan)
    {
        var target = TargetFor(p, plan, plan.StartDate, plan.StartWeightKg);
        var bmr = Bmr(p.Sex, plan.StartWeightKg, p.HeightCm, p.AgeOn(plan.StartDate));
        var days = Math.Max(1, plan.TotalDays);
        var weekly = (plan.TargetWeightKg - plan.StartWeightKg) / days * 7;
        var targetBmi = Bmi(plan.TargetWeightKg, p.HeightCm);
        var warnings = new List<string>();
        DateOnly? suggestedEnd = null;

        if (plan.Direction == GoalDirection.Lose)
        {
            var safeWeekly = plan.StartWeightKg * 0.01;
            if (-weekly > safeWeekly)
                warnings.Add($"Ritmo aggressivo: {-weekly:0.0} kg a settimana. Si consiglia di non superare {safeWeekly:0.0} kg (1% del peso).");

            if (target.Limited)
            {
                // Days needed at the largest deficit the plan allows from the start.
                var maxDeficit = Math.Min(MaxDeficit, Math.Max(100, target.Tdee - MinSafeKcal(p.Sex)));
                var needed = (int)Math.Ceiling((plan.StartWeightKg - plan.TargetWeightKg) * KcalPerKg / maxDeficit);
                suggestedEnd = plan.StartDate.AddDays(needed - 1);
                warnings.Add($"In questo periodo l'obiettivo richiederebbe un deficit oltre il limite sicuro: AppDellaDieta lo limita. Per arrivarci con calma, scegli come data di fine il {Labels.ShortDate(suggestedEnd.Value)}.");
            }
        }
        else if (plan.Direction == GoalDirection.Gain && weekly > 0.5)
        {
            warnings.Add($"Aumento rapido: {weekly:0.0} kg a settimana. Meglio restare sotto 0,5 kg.");
        }

        if (plan.Direction == GoalDirection.Lose && target.Tdee < MinSafeKcal(p.Sex) + 200)
            warnings.Add("Il tuo fabbisogno è già vicino al minimo consigliato: per dimagrire conta più il movimento che tagliare il cibo.");
        if (targetBmi < 18.5)
            warnings.Add($"Il peso obiettivo corrisponde a un BMI di {targetBmi:0.0}, sotto la soglia di normopeso (18,5). Parlane con un medico.");
        if (days < 7)
            warnings.Add("Il periodo è molto breve: in meno di una settimana non si vedono risultati affidabili.");

        return new PlanAnalysis(target, bmr, weekly, targetBmi, warnings, suggestedEnd);
    }
}
