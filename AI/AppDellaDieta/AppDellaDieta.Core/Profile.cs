namespace AppDellaDieta.Core;

public enum Sex { Female, Male }

public enum ActivityLevel { Sedentary, Light, Moderate, Active, VeryActive }

/// <summary>Who is dieting: the inputs of the energy-expenditure formula.</summary>
public sealed class UserProfile
{
    public string Name { get; set; } = "";
    public Sex Sex { get; set; } = Sex.Female;
    public DateOnly BirthDate { get; set; } = new(1990, 1, 1);
    public double HeightCm { get; set; } = 170;
    public ActivityLevel Activity { get; set; } = ActivityLevel.Light;

    public int AgeOn(DateOnly date)
    {
        var age = date.Year - BirthDate.Year;
        if (date < BirthDate.AddYears(age)) age--;
        return age;
    }
}

public static class Labels
{
    public static string Of(Sex s) => s == Sex.Male ? "Uomo" : "Donna";

    public static string Of(ActivityLevel a) => a switch
    {
        ActivityLevel.Sedentary => "Sedentario · poco movimento",
        ActivityLevel.Light => "Leggero · sport 1-3 volte/sett.",
        ActivityLevel.Moderate => "Moderato · sport 3-5 volte/sett.",
        ActivityLevel.Active => "Attivo · sport 6-7 volte/sett.",
        _ => "Molto attivo · lavoro fisico",
    };

    public static string Of(MealType m) => m switch
    {
        MealType.Breakfast => "Colazione",
        MealType.MorningSnack => "Spuntino",
        MealType.Lunch => "Pranzo",
        MealType.AfternoonSnack => "Merenda",
        MealType.Dinner => "Cena",
        _ => "Fuori pasto",
    };

    public static string Of(Adherence a) => a switch
    {
        Adherence.Strict => "Ligio",
        Adherence.Partial => "Così così",
        _ => "Ho sgarrato",
    };

    public static string Of(CoachTone t) => t switch
    {
        CoachTone.Gentle => "Gentile",
        CoachTone.Firm => "Deciso",
        _ => "Implacabile",
    };

    public static string Of(WeighMoment m) => m switch
    {
        WeighMoment.Morning => "Al risveglio",
        WeighMoment.Evening => "Prima di dormire",
        _ => "Altro momento",
    };

    private static readonly string[] Days = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
    private static readonly string[] Months = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

    /// <summary>"mercoledì 10 dicembre" without ICU data (the web app runs with invariant globalization).</summary>
    public static string LongDate(DateOnly d) => $"{Days[(int)d.DayOfWeek]} {d.Day} {Months[d.Month - 1]}";

    /// <summary>"16 dic".</summary>
    public static string DayMonth(DateOnly d) => $"{d.Day} {Months[d.Month - 1][..3]}";

    public static string ShortDate(DateOnly d) => $"{d.Day:00}/{d.Month:00}/{d.Year}";
}
