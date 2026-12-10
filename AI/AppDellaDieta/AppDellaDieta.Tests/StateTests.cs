namespace AppDellaDieta.Tests;

public class StateTests
{
    [Fact]
    public void State_survives_a_round_trip()
    {
        var state = new AppState { Profile = TestData.Woman(), Plan = TestData.Plan() };
        state.Meals.Add(MealEntry.From(FoodCatalog.Builtin[0], new(2027, 1, 2), MealType.Lunch, 80));
        state.Weights.Add(new WeightEntry { At = new(2027, 1, 4, 7, 10, 0), Kg = 79.4, Moment = WeighMoment.Morning });
        state.CheckIns.Add(new CheckIn { At = new(2027, 1, 4, 13, 0, 0), Adherence = Adherence.Partial, Note = "pizza" });
        state.Reminders.Tone = CoachTone.Relentless;

        var json = state.Serialize();
        Assert.Contains("\"Relentless\"", json); // enums as names: readable and stable
        var back = AppState.Deserialize(json)!;

        Assert.Equal(state.Plan!.EndDate, back.Plan!.EndDate);
        Assert.Equal(282.4, back.Meals.Single().Totals.Kcal, 3);
        Assert.Equal(WeighMoment.Morning, back.Weights.Single().Moment);
        Assert.Equal("pizza", back.CheckIns.Single().Note);
        Assert.Equal(new TimeOnly(22, 30), back.Reminders.BedTime);
    }

    [Fact]
    public void Unreadable_json_is_reported_not_silently_replaced()
    {
        Assert.Null(AppState.Deserialize("{ not json"));
        Assert.NotNull(AppState.Deserialize(null));
    }

    [Fact]
    public void Current_weight_prefers_the_latest_morning_weigh_in()
    {
        var plan = TestData.Plan(start: 80);
        var w = new List<WeightEntry>();
        Assert.Equal(80, WeightLog.CurrentWeight(w, plan, plan.StartDate));
        WeightLog.Record(w, new() { At = plan.StartDate.AddDays(3).ToDateTime(new(7, 0)), Kg = 79, Moment = WeighMoment.Morning });
        WeightLog.Record(w, new() { At = plan.StartDate.AddDays(3).ToDateTime(new(22, 30)), Kg = 80.2, Moment = WeighMoment.Evening });
        Assert.Equal(79, WeightLog.CurrentWeight(w, plan, plan.StartDate.AddDays(4)));
        WeightLog.Record(w, new() { At = plan.StartDate.AddDays(5).ToDateTime(new(22, 30)), Kg = 79.8, Moment = WeighMoment.Evening });
        Assert.Equal(79.8, WeightLog.CurrentWeight(w, plan, plan.StartDate.AddDays(6)));
    }

    [Fact]
    public void Weighing_twice_in_the_same_moment_overwrites()
    {
        var w = new List<WeightEntry>();
        WeightLog.Record(w, new() { At = new(2027, 1, 4, 7, 0, 0), Kg = 79, Moment = WeighMoment.Morning });
        WeightLog.Record(w, new() { At = new(2027, 1, 4, 7, 5, 0), Kg = 78.8, Moment = WeighMoment.Morning });
        Assert.Equal(78.8, Assert.Single(w).Kg);
    }

    [Theory]
    [InlineData("citta", 0)]
    [InlineData("POLLO", 1)]
    [InlineData("pasta crud", 2)]
    [InlineData("olio d oliva", 1)]
    public void Food_search_ignores_case_accents_and_word_order(string query, int expected) =>
        Assert.Equal(expected, FoodCatalog.Search(FoodCatalog.Builtin, query).Count());

    [Fact]
    public void Builtin_food_energy_is_consistent_with_macros()
    {
        // Alcoholic drinks get most of their energy from alcohol, not from macros.
        foreach (var f in FoodCatalog.Builtin.Where(f => f.Category != "Bevande" || f.Name.Contains("cola")))
        {
            var fromMacros = f.Protein * 4 + f.Carbs * 4 + f.Fat * 9;
            Assert.True(Math.Abs(fromMacros - f.Kcal) <= Math.Max(40, f.Kcal * 0.15), $"{f.Name}: {f.Kcal} vs {fromMacros:0}");
        }
    }

    [Fact]
    public void Builtin_food_ids_are_unique() =>
        Assert.Equal(FoodCatalog.Builtin.Count, FoodCatalog.Builtin.Select(f => f.Id).Distinct().Count());
}

public class SerializationShapeTests
{
    [Fact]
    public void Computed_properties_are_not_stored()
    {
        var state = new AppState { Plan = TestData.Plan() };
        state.Meals.Add(MealEntry.From(FoodCatalog.Builtin[0], new(2027, 1, 2), MealType.Lunch, 80));
        state.Weights.Add(new WeightEntry { At = new(2027, 1, 4, 7, 10, 0), Kg = 79.4 });
        var json = state.Serialize();
        foreach (var name in new[] { "\"Totals\"", "\"Date\":\"2027-01-04\"", "\"TotalDays\"", "\"Direction\"", "\"IsActive\"", "\"EveningTime\"", "\"AllFoods\"" })
            Assert.DoesNotContain(name, json);
    }
}
