using System.Text.Json;
using System.Text.Json.Serialization;

namespace AppDellaDieta.Core;

/// <summary>Everything the app keeps: one JSON document in the browser's localStorage.</summary>
public sealed class AppState
{
    public int Version { get; set; } = 1;
    public UserProfile Profile { get; set; } = new();
    public DietPlan? Plan { get; set; }
    public List<WeightEntry> Weights { get; set; } = [];
    public List<MealEntry> Meals { get; set; } = [];
    public List<Food> CustomFoods { get; set; } = [];
    public List<QuickExtra> Extras { get; set; } = QuickExtra.Defaults();
    /// <summary>Home page shows the weight itself, or only the trend arrow (for whom prefers not to see the number).</summary>
    public bool ShowWeightOnHome { get; set; }
    public ReminderSettings Reminders { get; set; } = new();
    /// <summary>Photo dishes the user logged lately (labels, newest first): quick picks when the model is wrong.</summary>
    public List<string> RecentDishes { get; set; } = [];
    /// <summary>"When the model says X, it was Y": model label to the label the user chose instead.</summary>
    public Dictionary<string, string> DishCorrections { get; set; } = [];
    /// <summary>Broken streaks whose repair mission the user turned down ("ricomincio da 1").</summary>
    public List<DateOnly> DeclinedRepairs { get; set; } = [];
    /// <summary>Streak notifications already sent (keys like "risk:2026-12-20"), newest last.</summary>
    public List<string> SentNudges { get; set; } = [];
    /// <summary>The morning streak news was dismissed up to this day.</summary>
    public DateOnly? StreakNewsSeen { get; set; }
    public List<CheckIn> CheckIns { get; set; } = [];
    public DateTime? SnoozedUntil { get; set; }
    /// <summary>Last prompt slot a browser notification was sent for, so each is sent once.</summary>
    public DateTime? LastNotifiedSlot { get; set; }

    /// <summary>The "login": just a name kept on this device. Empty means "ask who you are".</summary>
    [JsonIgnore] public bool IsLoggedIn => !string.IsNullOrWhiteSpace(Profile.Name);

    [JsonIgnore] public IEnumerable<Food> AllFoods => CustomFoods.Concat(FoodCatalog.Builtin);

    public double CurrentWeight(DateOnly date) => Plan is null ? 0 : WeightLog.CurrentWeight(Weights, Plan, date);

    public DailyTarget? TargetFor(DateOnly date) =>
        Plan is null ? null : Nutrition.TargetFor(Profile, Plan, date, CurrentWeight(date));

    /// <summary>The streak ("slancio"), replayed from the diary; strictness follows the coach's tone.</summary>
    public StreakSummary? StreakOn(DateOnly today) => Plan is null ? null : Momentum.Compute(
        Plan, Meals, d => TargetFor(d)!.Kcal, StreakRules.For(Reminders.Tone), Nutrition.MinSafeKcal(Profile.Sex), today, DeclinedRepairs);

    public List<MealEntry> MealsOn(DateOnly date) => Meals.Where(m => m.Date == date).ToList();

    public Adherence? LastAnswerOn(DateOnly date) =>
        CheckIns.Where(c => DateOnly.FromDateTime(c.At) == date).MaxBy(c => c.At)?.Adherence;

    public string Serialize() => JsonSerializer.Serialize(this, AppJsonContext.Default.AppState);

    /// <summary>Indented JSON for the export file: the same document, readable by a person.</summary>
    public string Export() => JsonSerializer.Serialize(this, Indented.AppState);

    private static readonly AppJsonContext Indented = new(new JsonSerializerOptions(AppJsonContext.Default.Options) { WriteIndented = true });

    /// <summary>Null when the JSON is unreadable, so the caller can keep a copy instead of overwriting it.</summary>
    public static AppState? Deserialize(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return new AppState();
        try { return JsonSerializer.Deserialize(json, AppJsonContext.Default.AppState); }
        catch (JsonException) { return null; }
    }
}

/// <summary>Source-generated serializer: no reflection, safe with trimming in WebAssembly.</summary>
[JsonSourceGenerationOptions(UseStringEnumConverter = true, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(AppState))]
internal sealed partial class AppJsonContext : JsonSerializerContext;
