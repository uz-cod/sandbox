namespace AppDellaDieta.Tests;

public class PhotoGuessTests
{
    [Fact]
    public void Empty_plate_is_not_food() =>
        Assert.Equal(0, PhotoGuess.Estimate(new ColorStats(0, 0, 0.01, 0, 0.9, 0.09)).Kcal);

    [Fact]
    public void A_salad_is_lighter_than_a_plate_of_pasta()
    {
        var salad = PhotoGuess.Estimate(new ColorStats(0.6, 0.05, 0.05, 0, 0.3, 0));
        var pasta = PhotoGuess.Estimate(new ColorStats(0.02, 0.1, 0.55, 0.03, 0.3, 0));
        Assert.Equal("Sembra verdura", salad.Label);
        Assert.Equal("Sembra un primo o del pane", pasta.Label);
        Assert.True(salad.Kcal < pasta.Kcal);
        Assert.InRange(pasta.Kcal, 350, 900);
    }

    [Fact]
    public void A_fuller_plate_means_more_calories()
    {
        var small = PhotoGuess.Estimate(new ColorStats(0, 0, 0.2, 0, 0.8, 0));
        var full = PhotoGuess.Estimate(new ColorStats(0, 0, 0.8, 0, 0.2, 0));
        Assert.True(full.Kcal > small.Kcal);
        Assert.Equal(0, full.Kcal % 10);
    }

    [Fact]
    public void Guess_becomes_an_estimated_diary_entry()
    {
        var e = PhotoGuess.ToEntry(new(2027, 1, 2), MealType.Lunch, 540, "Sembra un primo o del pane", "data:image/jpeg;base64,AA");
        Assert.True(e.IsEstimate);
        Assert.Equal(540, e.Totals.Kcal, 3);
        Assert.InRange(e.Totals.Protein * 4 + e.Totals.Carbs * 4 + e.Totals.Fat * 9, 530, 550);
    }
}

public class ExtrasAndLoginTests
{
    [Fact]
    public void Default_extras_are_biscuits_crackers_snacks_and_fruit() =>
        Assert.Equal(["Biscotti", "Cracker", "Merendina", "Frutta"], QuickExtra.Defaults().Select(e => e.Name));

    [Fact]
    public void Extra_portions_add_up()
    {
        var e = QuickExtra.Defaults()[0].ToEntry(new(2027, 1, 2), 2);
        Assert.Equal(MealType.Extra, e.Meal);
        Assert.Equal(260, e.Totals.Kcal, 3);
        Assert.Contains("×2", e.FoodName);
        Assert.Equal("Fuori pasto", Labels.Of(MealType.Extra));
    }

    [Fact]
    public void Login_is_just_a_saved_name()
    {
        var s = new AppState();
        Assert.False(s.IsLoggedIn);
        s.Profile.Name = "Davide";
        var back = AppState.Deserialize(s.Serialize())!;
        Assert.True(back.IsLoggedIn);
        Assert.Equal("Davide", back.Profile.Name);
        Assert.Equal(4, back.Extras.Count);
    }

    [Fact]
    public void Old_saved_state_gets_the_default_extras()
    {
        var back = AppState.Deserialize("{\"Version\":1}")!;
        Assert.Equal(4, back.Extras.Count);
    }

    [Theory]
    [InlineData(21, 30, true)]
    [InlineData(22, 15, true)]
    [InlineData(18, 0, false)]
    public void Evening_recap_window(int h, int m, bool expected) =>
        Assert.Equal(expected, new ReminderSettings { BedTime = new(22, 30) }.IsEvening(new DateTime(2027, 1, 1, h, m, 0)));
}

public class WeightTrendTests
{
    [Theory]
    [InlineData(80, 75, 78.4, -1.6, TrendMood.Good)]
    [InlineData(80, 75, 80.6, 0.6, TrendMood.Bad)]
    [InlineData(60, 65, 61, 1, TrendMood.Good)]
    [InlineData(80, 75, 80.04, 0, TrendMood.Neutral)]
    public void Arrow_is_green_when_moving_towards_the_goal(double start, double target, double now, double delta, TrendMood mood)
    {
        var t = WeightTrend.Of(TestData.Plan(start, target), now);
        Assert.Equal(delta, t.DeltaKg, 3);
        Assert.Equal(mood, t.Mood);
    }

    [Fact]
    public void Home_shows_only_the_trend_by_default() => Assert.False(new AppState().ShowWeightOnHome);
}

public class ExportTests
{
    [Fact]
    public void Export_is_readable_json_that_imports_back()
    {
        var s = new AppState { Profile = TestData.Woman(), Plan = TestData.Plan() };
        s.Profile.Name = "Anna";
        s.Meals.Add(QuickExtra.Defaults()[2].ToEntry(new(2027, 1, 3), 1));
        var json = s.Export();
        Assert.Contains("\n", json);
        Assert.Contains("\"Name\": \"Anna\"", json);
        var back = AppState.Deserialize(json)!;
        Assert.Equal(160, back.Meals.Single().Totals.Kcal, 3);
        Assert.Equal(s.Plan!.TargetWeightKg, back.Plan!.TargetWeightKg);
    }
}

public class DishTests
{
    [Fact]
    public void All_101_food101_dishes_in_model_order()
    {
        Assert.Equal(101, Dishes.All.Count);
        Assert.Equal("apple_pie", Dishes.All[0].Label);
        Assert.Equal("waffles", Dishes.All[^1].Label);
        // Positions checked against the model's config.json (Food-101 order: "cheesecake" before "cheese plate").
        Assert.Equal("cheesecake", Dishes.All[16].Label);
        Assert.Equal("cheese_plate", Dishes.All[17].Label);
        Assert.Equal("pizza", Dishes.All[76].Label);
        Assert.Equal("tiramisu", Dishes.All[98].Label);
        Assert.Equal(101, Dishes.All.Select(d => d.Label).Distinct().Count());
        Assert.All(Dishes.All, d => Assert.InRange(d.Kcal, 50, 1000));
    }

    private static double[] Probs(params (string label, double p)[] hits)
    {
        var v = Enumerable.Repeat(0.001, 101).ToArray();
        foreach (var (label, p) in hits) v[Dishes.All.ToList().FindIndex(d => d.Label == label)] = p;
        return v;
    }

    [Fact]
    public void Confident_recognition_picks_the_top_dish()
    {
        var r = Dishes.Recognize(Probs(("spaghetti_carbonara", 0.82), ("spaghetti_bolognese", 0.1)));
        Assert.True(r.Confident);
        Assert.Equal("Spaghetti alla carbonara", r.Best.Dish.Name);
        Assert.Equal("Pasta al ragù", r.Candidates[1].Dish.Name);
        Assert.Equal(3, r.Candidates.Count);
    }

    [Fact]
    public void Unsure_recognition_is_flagged() =>
        Assert.False(Dishes.Recognize(Probs(("pizza", 0.31), ("lasagna", 0.29))).Confident);

    [Fact]
    public void Wrong_number_of_outputs_is_an_error() =>
        Assert.Throws<ArgumentException>(() => Dishes.Recognize(new double[10]));

    [Theory]
    [InlineData(PortionSize.Small, 530)]
    [InlineData(PortionSize.Normal, 750)]
    [InlineData(PortionSize.Large, 1050)]
    public void Portion_scales_calories(PortionSize size, int expected) =>
        Assert.Equal(expected, Dishes.KcalFor(Dishes.All.Single(d => d.Label == "spaghetti_carbonara"), size));

    [Fact]
    public void Recognized_dish_becomes_an_estimated_entry()
    {
        var tiramisu = Dishes.All.Single(d => d.Label == "tiramisu");
        var e = Dishes.ToEntry(tiramisu, PortionSize.Large, 630, new(2027, 1, 2), MealType.Dinner, null);
        Assert.Equal("📷 Tiramisù (abbondante)", e.FoodName);
        Assert.True(e.IsEstimate);
        Assert.InRange(e.Totals.Protein * 4 + e.Totals.Carbs * 4 + e.Totals.Fat * 9, 620, 640);
    }

    [Fact]
    public void Every_category_has_three_different_comments()
    {
        foreach (var c in Enum.GetValues<DishCategory>())
            Assert.Equal(3, Enum.GetValues<CoachTone>().Select(t => Dishes.Comment(c, t)).Distinct().Count());
    }
}
