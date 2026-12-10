using System.Text.Json.Serialization;

namespace AppDellaDieta.Core;

public enum GoalDirection { Lose, Maintain, Gain }

/// <summary>
/// The diet the user signed up for: a period chosen by them (start and end date, both inclusive),
/// the weight measured before starting and the weight they want to reach by the end.
/// </summary>
public sealed class DietPlan
{
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    public double StartWeightKg { get; set; }
    public double TargetWeightKg { get; set; }

    /// <summary>Set when the user gives up: reminders stop, the farewell screen shows.</summary>
    public DateOnly? AbandonedOn { get; set; }

    [JsonIgnore] public int TotalDays => EndDate.DayNumber - StartDate.DayNumber + 1;

    [JsonIgnore] public bool IsActive => AbandonedOn is null;

    public bool Contains(DateOnly date) => date >= StartDate && date <= EndDate;

    /// <summary>1-based day of the plan ("giorno 3 di 60"); 0 or less before the start.</summary>
    public int DayNumberOf(DateOnly date) => date.DayNumber - StartDate.DayNumber + 1;

    [JsonIgnore] public GoalDirection Direction =>
        Math.Abs(TargetWeightKg - StartWeightKg) < 0.05 ? GoalDirection.Maintain
        : TargetWeightKg < StartWeightKg ? GoalDirection.Lose : GoalDirection.Gain;

    /// <summary>The ideal path: a straight line from the start weight (start date) to the target (end date).</summary>
    public double ExpectedWeightOn(DateOnly date)
    {
        var span = EndDate.DayNumber - StartDate.DayNumber;
        if (span <= 0) return TargetWeightKg;
        var t = Math.Clamp((double)(date.DayNumber - StartDate.DayNumber) / span, 0, 1);
        return StartWeightKg + (TargetWeightKg - StartWeightKg) * t;
    }

    /// <summary>Blocking errors: the plan cannot be saved while any is present.</summary>
    public IReadOnlyList<string> Validate(UserProfile profile)
    {
        var errors = new List<string>();
        if (EndDate <= StartDate)
            errors.Add("La data di fine deve essere successiva alla data di inizio.");
        if (StartWeightKg is < 30 or > 350)
            errors.Add("Inserisci il peso di partenza (tra 30 e 350 kg).");
        if (TargetWeightKg is < 30 or > 350)
            errors.Add("Inserisci il peso obiettivo (tra 30 e 350 kg).");
        if (profile.HeightCm is < 100 or > 250)
            errors.Add("Inserisci un'altezza tra 100 e 250 cm.");
        if (profile.AgeOn(StartDate) < 18)
            errors.Add("AppDellaDieta è pensata per persone maggiorenni.");
        return errors;
    }
}
