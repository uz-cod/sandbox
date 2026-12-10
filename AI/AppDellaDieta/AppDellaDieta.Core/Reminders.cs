namespace AppDellaDieta.Core;

public enum CoachTone { Gentle, Firm, Relentless }

public enum Adherence { Strict, Partial, Broke }

/// <summary>The user's answer to "come hai mangiato?".</summary>
public sealed class CheckIn
{
    public DateTime At { get; set; }
    public Adherence Adherence { get; set; }
    public string Note { get; set; } = "";
}

/// <summary>How often the app nags. Everything here is user-configurable.</summary>
public sealed class ReminderSettings
{
    public bool CheckInsEnabled { get; set; } = true;
    public int CheckInEveryHours { get; set; } = 4;
    public CoachTone Tone { get; set; } = CoachTone.Firm;

    public TimeOnly WakeTime { get; set; } = new(7, 30);
    public TimeOnly BedTime { get; set; } = new(22, 30);

    /// <summary>Weigh-ins are asked every N days of the plan, not daily.</summary>
    public int WeighInEveryDays { get; set; } = 3;
    public bool WeighMorning { get; set; } = true;
    public bool WeighEvening { get; set; } = true;

    public bool BrowserNotifications { get; set; }

    /// <summary>Half an hour before bed: the day's recap and the evening weigh-in.</summary>
    [System.Text.Json.Serialization.JsonIgnore] public TimeOnly EveningTime => BedTime.AddMinutes(-30);

    /// <summary>From an hour before the recap on, a check-in is the evening recap.</summary>
    public bool IsEvening(DateTime at) => TimeOnly.FromDateTime(at) >= EveningTime.AddHours(-1) || TimeOnly.FromDateTime(at) < new TimeOnly(3, 0);
}

public enum PromptKind { CheckIn, WeighMorning, WeighEvening }

public sealed record DuePrompt(PromptKind Kind, DateTime Slot);

public static class Reminders
{
    /// <summary>The morning weigh-in is asked only shortly after waking: later it would include breakfast.</summary>
    public static readonly TimeSpan MorningWindow = TimeSpan.FromHours(3);

    /// <summary>
    /// Check-in times for a day: every N hours after waking, then a recap before bed.
    /// </summary>
    public static IReadOnlyList<DateTime> CheckInSlots(ReminderSettings s, DateOnly date)
    {
        if (!s.CheckInsEnabled) return [];
        var evening = date.ToDateTime(s.EveningTime);
        var start = date.ToDateTime(s.WakeTime);
        if (evening <= start) return [];
        var step = TimeSpan.FromHours(Math.Clamp(s.CheckInEveryHours, 1, 12));
        var slots = new List<DateTime>();
        for (var t = start + step; t < evening - TimeSpan.FromMinutes(30); t += step) slots.Add(t);
        slots.Add(evening);
        return slots;
    }

    /// <summary>
    /// Every N days from the start, plus the last day of the plan (the final weigh-in).
    /// The start day itself needs none: the start weight was entered before beginning.
    /// </summary>
    public static bool IsWeighInDay(ReminderSettings s, DietPlan plan, DateOnly date)
    {
        if (!plan.Contains(date) || date == plan.StartDate) return false;
        var n = Math.Clamp(s.WeighInEveryDays, 1, 30);
        return (date.DayNumber - plan.StartDate.DayNumber) % n == 0 || date == plan.EndDate;
    }

    /// <summary>What the app should ask right now, oldest first. Empty while snoozed or outside the plan.</summary>
    public static IReadOnlyList<DuePrompt> Due(
        ReminderSettings s, DietPlan plan, IEnumerable<CheckIn> checkIns, IEnumerable<WeightEntry> weights,
        DateTime now, DateTime? snoozedUntil = null)
    {
        var today = DateOnly.FromDateTime(now);
        if (!plan.IsActive || !plan.Contains(today) || snoozedUntil > now) return [];

        var due = new List<DuePrompt>();
        if (IsWeighInDay(s, plan, today))
        {
            var todays = weights.Where(w => w.Date == today).ToList();
            var wake = today.ToDateTime(s.WakeTime);
            if (s.WeighMorning && now >= wake && now < wake + MorningWindow && todays.All(w => w.Moment != WeighMoment.Morning))
                due.Add(new DuePrompt(PromptKind.WeighMorning, wake));
            var evening = today.ToDateTime(s.EveningTime);
            if (s.WeighEvening && now >= evening && todays.All(w => w.Moment != WeighMoment.Evening))
                due.Add(new DuePrompt(PromptKind.WeighEvening, evening));
        }

        var lastSlot = CheckInSlots(s, today).LastOrDefault(t => t <= now);
        if (lastSlot != default && !checkIns.Any(c => c.At >= lastSlot))
            due.Add(new DuePrompt(PromptKind.CheckIn, lastSlot));

        return due.OrderBy(d => d.Slot).ToList();
    }

    /// <summary>The next check-in after <paramref name="now"/>, today or tomorrow, for the "prossimo alle..." line.</summary>
    public static DateTime? NextCheckIn(ReminderSettings s, DateTime now)
    {
        var today = DateOnly.FromDateTime(now);
        return CheckInSlots(s, today).Concat(CheckInSlots(s, today.AddDays(1))).Cast<DateTime?>().FirstOrDefault(t => t > now);
    }

    /// <summary>The next weigh-in day from <paramref name="from"/> (included), if the plan has one.</summary>
    public static DateOnly? NextWeighInDay(ReminderSettings s, DietPlan plan, DateOnly from)
    {
        for (var d = from; d <= plan.EndDate; d = d.AddDays(1))
            if (IsWeighInDay(s, plan, d)) return d;
        return null;
    }

    /// <summary>The moment a weigh-in entered now belongs to.</summary>
    public static WeighMoment MomentAt(ReminderSettings s, DateTime now)
    {
        var t = TimeOnly.FromDateTime(now);
        if (t >= s.WakeTime.AddHours(-1) && t < s.WakeTime.Add(MorningWindow)) return WeighMoment.Morning;
        if (t >= s.EveningTime.AddHours(-1) || t < new TimeOnly(3, 0)) return WeighMoment.Evening;
        return WeighMoment.Other;
    }
}
