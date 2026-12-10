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

public class ExtrasRecognitionTests
{
    private static double[] Dishes101(string label, double p)
    {
        var v = Enumerable.Repeat((1 - p) / 100, 101).ToArray();
        v[Dishes.All.ToList().FindIndex(d => d.Label == label)] = p;
        return v;
    }

    private static double[] Clip(params (string label, double p)[] hits)
    {
        var all = Dishes.All.Concat(Dishes.Extras).ToList();
        var v = Enumerable.Repeat(0.0001, all.Count).ToArray();
        foreach (var (label, p) in hits) v[all.FindIndex(d => d.Label == label)] = p;
        return v;
    }

    [Fact]
    public void Extras_are_fruit_yogurt_bread_and_vegetables()
    {
        Assert.Equal(60, Dishes.Extras.Count);
        Assert.Contains(Dishes.Extras, d => d.Name == "Banana" && d.Category == DishCategory.Fruit);
        Assert.Contains(Dishes.Extras, d => d.Name == "Yogurt bianco" && d.Category == DishCategory.Yogurt);
        Assert.Contains(Dishes.Extras, d => d.Name == "Pane" && d.Category == DishCategory.Bread);
        Assert.Contains(Dishes.Extras, d => d.Category == DishCategory.Vegetable);
        Assert.Equal("apple", Dishes.Extras[0].Label);   // the embeddings file starts the extras with apple
        Assert.Equal("peppers", Dishes.Extras[30].Label); // the first batch ends with peppers
        Assert.Equal("snack_cake", Dishes.Extras[45].Label);   // then the Christmas sweets
        Assert.Equal("dried_fruit_nuts", Dishes.Extras[55].Label);   // then legumes and cotechino
        Assert.Equal("cotechino_lentils", Dishes.Extras[^1].Label);
    }

    [Fact]
    public void Sure_clip_takes_over_with_only_its_own_two_options()
    {
        var r = Dishes.Recognize(Dishes101("apple_pie", 0.4), Clip(("banana", 0.8), ("apple", 0.1)));
        Assert.Equal(["Banana", "Mela"], r.Candidates.Select(c => c.Dish.Name));   // no dish-model option alongside
        Assert.True(r.Confident);
    }

    [Fact]
    public void Unsure_clip_leaves_the_dish_model_in_charge()
    {
        var r = Dishes.Recognize(Dishes101("pizza", 0.9), Clip(("bread_slices", 0.4), ("pizza", 0.35)));
        Assert.Equal("Pizza", r.Best.Dish.Name);
    }

    [Fact]
    public void A_dish_on_top_in_clip_never_triggers_the_extras()
    {
        var r = Dishes.Recognize(Dishes101("lasagna", 0.6), Clip(("lasagna", 0.25), ("bread_slices", 0.24), ("toast", 0.24), ("crackers", 0.24)));
        Assert.Equal("Lasagne", r.Best.Dish.Name);
    }

    [Fact]
    public void Without_clip_it_is_the_dish_model_alone() =>
        Assert.Equal("Tiramisù", Dishes.Recognize(Dishes101("tiramisu", 0.7), null).Best.Dish.Name);

    [Fact]
    public void Wrong_clip_size_is_an_error() =>
        Assert.Throws<ArgumentException>(() => Dishes.Recognize(Dishes101("pizza", 0.9), new double[50]));
}

public class EverydayFoodTests
{
    [Theory]
    [InlineData("Pasta al pomodoro", DishCategory.Pasta)]
    [InlineData("Riso in bianco", DishCategory.Pasta)]
    [InlineData("Bastoncini di pesce", DishCategory.Fried)]
    [InlineData("Latte", DishCategory.Drink)]
    [InlineData("Tè", DishCategory.Drink)]
    [InlineData("Bibita gassata", DishCategory.Drink)]
    [InlineData("Biscotti", DishCategory.Snack)]
    [InlineData("Merendina", DishCategory.Snack)]
    [InlineData("Formaggio", DishCategory.Dairy)]
    [InlineData("Grissini", DishCategory.Bread)]
    public void Common_italian_foods_are_known(string name, DishCategory category) =>
        Assert.Contains(Dishes.Extras, d => d.Name == name && d.Category == category);

    [Fact]
    public void Every_category_has_a_comment_and_a_split()
    {
        foreach (var c in Enum.GetValues<DishCategory>())
        {
            var (p, cb, f) = Dishes.Split(c);
            Assert.Equal(1, p + cb + f, 3);
            Assert.False(string.IsNullOrEmpty(Dishes.Comment(c, CoachTone.Firm)));
        }
    }

    [Fact]
    public void Dressing_adds_a_spoon_of_oil_to_pasta_but_nothing_to_a_drink()
    {
        var pasta = Dishes.Extras.Single(d => d.Label == "pasta_tomato");
        var soda = Dishes.Extras.Single(d => d.Label == "soda");
        Assert.Equal(540, Dishes.KcalFor(pasta, PortionSize.Normal, dressed: true));
        Assert.Equal(140, Dishes.KcalFor(soda, PortionSize.Normal, dressed: true));
    }

    [Fact]
    public void Dressing_is_counted_as_fat_and_named()
    {
        var pasta = Dishes.Extras.Single(d => d.Label == "pasta_tomato");
        var e = Dishes.ToEntry(pasta, PortionSize.Normal, 540, new DateOnly(2026, 1, 1), MealType.Lunch, null, dressed: true);
        Assert.EndsWith("+ condimento", e.FoodName);
        Assert.Equal((450 * 0.25 + 90) / 9, e.FatPer100, 6);
        Assert.Equal(540, e.Totals.Kcal, 6);
    }
}

public class CorrectionTests
{
    private static Dish D(string label) => Dishes.ByLabel(label)!;

    [Fact]
    public void Search_finds_every_known_dish_by_italian_name_ignoring_accents()
    {
        Assert.Equal(161, Dishes.Known.Count);
        Assert.Equal("Tè", Dishes.Search("te").First().Name);
        Assert.Equal("Tiramisù", Dishes.Search("TIRAMISU").First().Name);
        Assert.Contains(Dishes.Search("riso"), d => d.Name == "Riso in bianco");
        Assert.Contains(Dishes.Search("pasta pesto"), d => d.Name == "Pasta al pesto");
        Assert.Empty(Dishes.Search("  "));
    }

    [Fact]
    public void A_correction_is_learned_and_offered_first_next_time()
    {
        var corrections = new Dictionary<string, string>();
        Dishes.Learn(corrections, D("risotto"), D("white_rice"));

        var model = new Recognition([new(D("risotto"), 0.9), new(D("paella"), 0.05)], true);
        var r = Dishes.Remember(model, corrections);

        Assert.Equal("Riso in bianco", r.Best.Dish.Name);
        Assert.True(r.Best.Remembered);
        Assert.False(r.Confident);
        Assert.Equal("risotto", r.ModelGuess.Label);
        Assert.Equal(["white_rice", "risotto", "paella"], r.Candidates.Select(c => c.Dish.Label));
    }

    [Fact]
    public void Choosing_the_model_guess_forgets_the_correction()
    {
        var corrections = new Dictionary<string, string> { ["risotto"] = "white_rice" };
        Dishes.Learn(corrections, D("risotto"), D("risotto"));
        Assert.Empty(corrections);
        var model = new Recognition([new(D("risotto"), 0.9)], true);
        Assert.Same(model, Dishes.Remember(model, corrections));
    }

    [Fact]
    public void A_remembered_dish_already_among_candidates_is_not_repeated()
    {
        var corrections = new Dictionary<string, string> { ["risotto"] = "paella" };
        var r = Dishes.Remember(new Recognition([new(D("risotto"), 0.6), new(D("paella"), 0.3)], true), corrections);
        Assert.Equal(["paella", "risotto"], r.Candidates.Select(c => c.Dish.Label));
    }

    [Fact]
    public void Recent_dishes_are_newest_first_without_duplicates()
    {
        var recent = new List<string>();
        foreach (var l in new[] { "pizza", "tea", "milk", "pizza", "a1", "a2", "a3", "a4" }.Where(l => Dishes.ByLabel(l) is not null))
            Dishes.Touch(recent, D(l));
        Assert.Equal(["pizza", "milk", "tea"], recent);
        for (var i = 0; i < 10; i++) Dishes.Touch(recent, Dishes.Extras[i]);
        Assert.Equal(6, recent.Count);
        Assert.Equal(Dishes.Extras[9].Label, recent[0]);
    }

    [Fact]
    public void Setting_kcal_scales_macros_and_keeps_grams()
    {
        var e = MealEntry.From(FoodCatalog.Builtin[0], new DateOnly(2026, 1, 1), MealType.Lunch, 80);
        var before = e.Totals;
        e.SetKcal(before.Kcal * 2);
        Assert.Equal(80, e.Grams);
        Assert.Equal(before.Kcal * 2, e.Totals.Kcal, 6);
        Assert.Equal(before.Protein * 2, e.Totals.Protein, 6);
        Assert.Equal(before.Fat * 2, e.Totals.Fat, 6);
    }

    [Fact]
    public void Corrections_and_recent_dishes_survive_a_save()
    {
        var s = new AppState { RecentDishes = ["tea"], DishCorrections = new() { ["risotto"] = "white_rice" } };
        var back = AppState.Deserialize(s.Serialize())!;
        Assert.Equal(["tea"], back.RecentDishes);
        Assert.Equal("white_rice", back.DishCorrections["risotto"]);
    }
}

public class ChristmasTests
{
    [Theory]
    [InlineData("Panettone")]
    [InlineData("Pandoro")]
    [InlineData("Torrone")]
    [InlineData("Struffoli")]
    [InlineData("Tronchetto di Natale")]
    public void Christmas_sweets_are_recognised_and_searchable(string name)
    {
        Assert.Contains(Dishes.Extras, d => d.Name == name && d.Category == DishCategory.Festive);
        Assert.Equal(name, Dishes.Search(name.ToLowerInvariant()).First().Name);
    }

    [Theory]
    [InlineData("panettone")]
    [InlineData("pandoro")]
    [InlineData("torrone")]
    public void Christmas_sweets_are_in_the_diary_catalog(string query) =>
        Assert.Single(FoodCatalog.Search(FoodCatalog.Builtin, query));

    [Fact]
    public void Nobody_dresses_a_panettone() =>
        Assert.Equal(0, Dishes.DressingKcal(DishCategory.Festive));
}

public class NewYearTests
{
    [Theory]
    [InlineData("lenticchie", "Lenticchie", DishCategory.Legume)]
    [InlineData("ceci", "Ceci", DishCategory.Legume)]
    [InlineData("zampone", "Cotechino o zampone", DishCategory.Main)]
    [InlineData("cotechino lenticchie", "Cotechino con lenticchie", DishCategory.Main)]
    public void New_year_foods_are_searchable_from_the_photo(string query, string name, DishCategory category)
    {
        var d = Dishes.Search(query).First();
        Assert.Equal((name, category), (d.Name, d.Category));
    }

    [Theory]
    [InlineData("cotechino")]
    [InlineData("zampone")]
    [InlineData("lenticchie")]
    [InlineData("ceci")]
    public void And_in_the_diary_catalog(string query) =>
        Assert.Single(FoodCatalog.Search(FoodCatalog.Builtin, query));

    [Fact]
    public void Legumes_take_a_spoon_of_oil() => Assert.Equal(90, Dishes.DressingKcal(DishCategory.Legume));
}
