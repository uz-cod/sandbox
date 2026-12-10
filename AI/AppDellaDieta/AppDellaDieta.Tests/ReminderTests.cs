namespace AppDellaDieta.Tests;

public class ReminderTests
{
    private static readonly ReminderSettings S = new()
    {
        WakeTime = new(7, 0), BedTime = new(23, 0), CheckInEveryHours = 3, WeighInEveryDays = 3,
    };

    private static DateTime At(DietPlan plan, int dayOffset, int h, int m = 0) => plan.StartDate.AddDays(dayOffset).ToDateTime(new TimeOnly(h, m));

    [Fact]
    public void Check_ins_every_n_hours_then_a_recap_before_bed()
    {
        var slots = Reminders.CheckInSlots(S, new(2027, 1, 1)).Select(t => t.ToString("HH:mm"));
        Assert.Equal(["10:00", "13:00", "16:00", "19:00", "22:30"], slots);
    }

    [Fact]
    public void Disabled_check_ins_have_no_slots() =>
        Assert.Empty(Reminders.CheckInSlots(new ReminderSettings { CheckInsEnabled = false }, new(2027, 1, 1)));

    [Fact]
    public void Weigh_ins_every_n_days_and_on_the_last_day_never_daily()
    {
        var plan = TestData.Plan(days: 11);
        var days = Enumerable.Range(0, 11).Where(i => Reminders.IsWeighInDay(S, plan, plan.StartDate.AddDays(i)));
        Assert.Equal([3, 6, 9, 10], days);
    }

    [Fact]
    public void Morning_weigh_in_is_asked_only_right_after_waking()
    {
        var plan = TestData.Plan();
        Assert.Contains(Reminders.Due(S, plan, [], [], At(plan, 3, 7, 15)), d => d.Kind == PromptKind.WeighMorning);
        Assert.DoesNotContain(Reminders.Due(S, plan, [], [], At(plan, 3, 11)), d => d.Kind == PromptKind.WeighMorning);
        Assert.DoesNotContain(Reminders.Due(S, plan, [], [], At(plan, 4, 7, 15)), d => d.Kind == PromptKind.WeighMorning);
    }

    [Fact]
    public void Weigh_in_done_is_not_asked_again()
    {
        var plan = TestData.Plan();
        var w = new WeightEntry { At = At(plan, 3, 7, 10), Kg = 79, Moment = WeighMoment.Morning };
        Assert.DoesNotContain(Reminders.Due(S, plan, [], [w], At(plan, 3, 7, 30)), d => d.Kind == PromptKind.WeighMorning);
        Assert.Contains(Reminders.Due(S, plan, [], [w], At(plan, 3, 22, 40)), d => d.Kind == PromptKind.WeighEvening);
    }

    [Fact]
    public void Check_in_is_pending_until_answered()
    {
        var plan = TestData.Plan();
        var now = At(plan, 1, 13, 20);
        var due = Reminders.Due(S, plan, [], [], now);
        Assert.Equal(new DuePrompt(PromptKind.CheckIn, At(plan, 1, 13)), Assert.Single(due));
        var answered = new CheckIn { At = At(plan, 1, 13, 5), Adherence = Adherence.Strict };
        Assert.Empty(Reminders.Due(S, plan, [answered], [], now));
    }

    [Fact]
    public void Nothing_is_asked_while_snoozed_after_abandoning_or_outside_the_period()
    {
        var plan = TestData.Plan();
        var now = At(plan, 1, 13, 20);
        Assert.Empty(Reminders.Due(S, plan, [], [], now, snoozedUntil: now.AddMinutes(10)));
        Assert.Empty(Reminders.Due(S, plan, [], [], At(plan, -1, 13, 20)));
        plan.AbandonedOn = plan.StartDate;
        Assert.Empty(Reminders.Due(S, plan, [], [], now));
    }

    [Fact]
    public void Next_check_in_rolls_over_to_tomorrow()
    {
        var day = new DateOnly(2027, 1, 1);
        Assert.Equal(day.ToDateTime(new(16, 0)), Reminders.NextCheckIn(S, day.ToDateTime(new(13, 1))));
        Assert.Equal(day.AddDays(1).ToDateTime(new(10, 0)), Reminders.NextCheckIn(S, day.ToDateTime(new(22, 45))));
    }

    [Theory]
    [InlineData(7, 30, WeighMoment.Morning)]
    [InlineData(14, 0, WeighMoment.Other)]
    [InlineData(22, 15, WeighMoment.Evening)]
    [InlineData(0, 30, WeighMoment.Evening)]
    public void Moment_of_a_weigh_in(int h, int m, WeighMoment expected) =>
        Assert.Equal(expected, Reminders.MomentAt(S, new DateTime(2027, 1, 1, h, m, 0)));
}
