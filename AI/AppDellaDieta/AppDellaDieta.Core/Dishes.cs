namespace AppDellaDieta.Core;

public enum DishCategory { Pasta, Pizza, Main, Fish, Salad, Soup, Sandwich, Fried, Starter, Dessert, OneDish, Fruit, Yogurt, Bread, Vegetable, Dairy, Drink, Snack, Festive, Legume }

/// <summary>A dish the photo model knows: its Food-101 label, Italian name, usual portion and calories.</summary>
public sealed record Dish(string Label, string Name, string Portion, int Kcal, DishCategory Category);

public enum PortionSize { Small, Normal, Large }

/// <param name="Remembered">Put first because the user corrected the model this way before, not by the model.</param>
public sealed record DishCandidate(Dish Dish, double Probability, bool Remembered = false);

/// <param name="ModelBest">What the model itself said first, before any remembered correction.</param>
public sealed record Recognition(IReadOnlyList<DishCandidate> Candidates, bool Confident, Dish? ModelBest = null)
{
    public DishCandidate Best => Candidates[0];
    public Dish ModelGuess => ModelBest ?? Candidates[0].Dish;
}

/// <summary>
/// The 101 dishes of the Food-101 dataset, in the order of the photo model's outputs
/// (ConvNeXt-Tiny fine-tuned on Food-101, run in the browser). Calories are for a typical portion:
/// a fair guess, not a measurement.
/// </summary>
public static class Dishes
{
    public static IReadOnlyList<Dish> All { get; } =
    [
        new("apple_pie", "Torta di mele", "1 fetta", 300, DishCategory.Dessert),
        new("baby_back_ribs", "Costine di maiale", "1 porzione", 650, DishCategory.Main),
        new("baklava", "Baklava", "2 pezzi", 330, DishCategory.Dessert),
        new("beef_carpaccio", "Carpaccio di manzo", "1 piatto", 250, DishCategory.Main),
        new("beef_tartare", "Tartare di manzo", "1 piatto", 320, DishCategory.Main),
        new("beet_salad", "Insalata di barbabietole", "1 piatto", 200, DishCategory.Salad),
        new("beignets", "Bombe fritte", "3 pezzi", 380, DishCategory.Dessert),
        new("bibimbap", "Bibimbap", "1 ciotola", 600, DishCategory.OneDish),
        new("bread_pudding", "Budino di pane", "1 porzione", 400, DishCategory.Dessert),
        new("breakfast_burrito", "Burrito", "1 burrito", 550, DishCategory.Sandwich),
        new("bruschetta", "Bruschette", "2 fette", 220, DishCategory.Starter),
        new("caesar_salad", "Caesar salad", "1 piatto", 450, DishCategory.Salad),
        new("cannoli", "Cannolo siciliano", "1 cannolo", 300, DishCategory.Dessert),
        new("caprese_salad", "Caprese", "1 piatto", 380, DishCategory.Salad),
        new("carrot_cake", "Torta di carote", "1 fetta", 420, DishCategory.Dessert),
        new("ceviche", "Ceviche", "1 piatto", 200, DishCategory.Fish),
        new("cheesecake", "Cheesecake", "1 fetta", 400, DishCategory.Dessert),
        new("cheese_plate", "Tagliere di formaggi", "1 tagliere", 500, DishCategory.Starter),
        new("chicken_curry", "Pollo al curry", "1 piatto", 500, DishCategory.Main),
        new("chicken_quesadilla", "Quesadilla di pollo", "1 quesadilla", 520, DishCategory.Sandwich),
        new("chicken_wings", "Alette di pollo", "6 alette", 600, DishCategory.Fried),
        new("chocolate_cake", "Torta al cioccolato", "1 fetta", 420, DishCategory.Dessert),
        new("chocolate_mousse", "Mousse al cioccolato", "1 coppetta", 350, DishCategory.Dessert),
        new("churros", "Churros", "4 pezzi", 400, DishCategory.Dessert),
        new("clam_chowder", "Zuppa di vongole", "1 ciotola", 350, DishCategory.Soup),
        new("club_sandwich", "Club sandwich", "1 panino", 600, DishCategory.Sandwich),
        new("crab_cakes", "Polpette di granchio", "2 pezzi", 380, DishCategory.Fried),
        new("creme_brulee", "Crème brûlée", "1 coppetta", 330, DishCategory.Dessert),
        new("croque_madame", "Croque madame", "1 toast", 550, DishCategory.Sandwich),
        new("cup_cakes", "Cupcake", "1 cupcake", 300, DishCategory.Dessert),
        new("deviled_eggs", "Uova ripiene", "4 mezze uova", 260, DishCategory.Starter),
        new("donuts", "Ciambella", "1 ciambella", 280, DishCategory.Dessert),
        new("dumplings", "Ravioli cinesi", "6 pezzi", 300, DishCategory.Pasta),
        new("edamame", "Edamame", "1 ciotola", 190, DishCategory.Starter),
        new("eggs_benedict", "Uova alla Benedict", "1 porzione", 600, DishCategory.Main),
        new("escargots", "Lumache", "6 pezzi", 300, DishCategory.Starter),
        new("falafel", "Falafel", "5 pezzi", 330, DishCategory.Fried),
        new("filet_mignon", "Filetto di manzo", "1 filetto", 450, DishCategory.Main),
        new("fish_and_chips", "Fish and chips", "1 porzione", 850, DishCategory.Fried),
        new("foie_gras", "Foie gras", "1 fetta", 300, DishCategory.Starter),
        new("french_fries", "Patatine fritte", "1 porzione media", 370, DishCategory.Fried),
        new("french_onion_soup", "Zuppa di cipolle", "1 ciotola", 380, DishCategory.Soup),
        new("french_toast", "French toast", "2 fette", 450, DishCategory.Dessert),
        new("fried_calamari", "Calamari fritti", "1 porzione", 450, DishCategory.Fried),
        new("fried_rice", "Riso fritto", "1 piatto", 550, DishCategory.Pasta),
        new("frozen_yogurt", "Frozen yogurt", "1 coppetta", 220, DishCategory.Dessert),
        new("garlic_bread", "Pane all'aglio", "2 fette", 300, DishCategory.Starter),
        new("gnocchi", "Gnocchi", "1 piatto", 500, DishCategory.Pasta),
        new("greek_salad", "Insalata greca", "1 piatto", 320, DishCategory.Salad),
        new("grilled_cheese_sandwich", "Toast al formaggio", "1 toast", 450, DishCategory.Sandwich),
        new("grilled_salmon", "Salmone alla griglia", "1 trancio", 420, DishCategory.Fish),
        new("guacamole", "Guacamole con nachos", "1 porzione", 350, DishCategory.Starter),
        new("gyoza", "Gyoza", "6 pezzi", 330, DishCategory.Pasta),
        new("hamburger", "Hamburger", "1 panino", 550, DishCategory.Sandwich),
        new("hot_and_sour_soup", "Zuppa agropiccante", "1 ciotola", 180, DishCategory.Soup),
        new("hot_dog", "Hot dog", "1 panino", 320, DishCategory.Sandwich),
        new("huevos_rancheros", "Uova alla messicana", "1 piatto", 550, DishCategory.Main),
        new("hummus", "Hummus", "1 porzione", 250, DishCategory.Starter),
        new("ice_cream", "Gelato", "1 coppetta", 250, DishCategory.Dessert),
        new("lasagna", "Lasagne", "1 porzione", 600, DishCategory.Pasta),
        new("lobster_bisque", "Bisque di astice", "1 ciotola", 350, DishCategory.Soup),
        new("lobster_roll_sandwich", "Panino all'astice", "1 panino", 500, DishCategory.Sandwich),
        new("macaroni_and_cheese", "Maccheroni al formaggio", "1 piatto", 650, DishCategory.Pasta),
        new("macarons", "Macarons", "3 pezzi", 210, DishCategory.Dessert),
        new("miso_soup", "Zuppa di miso", "1 ciotola", 70, DishCategory.Soup),
        new("mussels", "Cozze", "1 piatto", 350, DishCategory.Fish),
        new("nachos", "Nachos", "1 porzione", 700, DishCategory.Fried),
        new("omelette", "Omelette", "3 uova", 350, DishCategory.Main),
        new("onion_rings", "Anelli di cipolla fritti", "1 porzione", 450, DishCategory.Fried),
        new("oysters", "Ostriche", "6 ostriche", 120, DishCategory.Fish),
        new("pad_thai", "Pad thai", "1 piatto", 650, DishCategory.Pasta),
        new("paella", "Paella", "1 piatto", 600, DishCategory.OneDish),
        new("pancakes", "Pancake", "3 pancake", 520, DishCategory.Dessert),
        new("panna_cotta", "Panna cotta", "1 coppetta", 330, DishCategory.Dessert),
        new("peking_duck", "Anatra laccata", "1 porzione", 550, DishCategory.Main),
        new("pho", "Pho", "1 ciotola", 450, DishCategory.Soup),
        new("pizza", "Pizza", "1 pizza", 800, DishCategory.Pizza),
        new("pork_chop", "Braciola di maiale", "1 braciola", 450, DishCategory.Main),
        new("poutine", "Poutine", "1 porzione", 750, DishCategory.Fried),
        new("prime_rib", "Costata di manzo", "1 porzione", 750, DishCategory.Main),
        new("pulled_pork_sandwich", "Panino con pulled pork", "1 panino", 600, DishCategory.Sandwich),
        new("ramen", "Ramen", "1 ciotola", 550, DishCategory.Soup),
        new("ravioli", "Ravioli", "1 piatto", 450, DishCategory.Pasta),
        new("red_velvet_cake", "Torta red velvet", "1 fetta", 480, DishCategory.Dessert),
        new("risotto", "Risotto", "1 piatto", 500, DishCategory.Pasta),
        new("samosa", "Samosa", "2 pezzi", 300, DishCategory.Fried),
        new("sashimi", "Sashimi", "10 fettine", 250, DishCategory.Fish),
        new("scallops", "Capesante", "4 capesante", 250, DishCategory.Fish),
        new("seaweed_salad", "Insalata di alghe", "1 ciotola", 120, DishCategory.Salad),
        new("shrimp_and_grits", "Gamberi con polenta", "1 piatto", 550, DishCategory.Fish),
        new("spaghetti_bolognese", "Pasta al ragù", "1 piatto", 650, DishCategory.Pasta),
        new("spaghetti_carbonara", "Spaghetti alla carbonara", "1 piatto", 750, DishCategory.Pasta),
        new("spring_rolls", "Involtini primavera", "2 involtini", 300, DishCategory.Fried),
        new("steak", "Bistecca", "1 bistecca", 550, DishCategory.Main),
        new("strawberry_shortcake", "Torta alle fragole", "1 fetta", 380, DishCategory.Dessert),
        new("sushi", "Sushi", "8 pezzi", 380, DishCategory.Fish),
        new("tacos", "Tacos", "2 tacos", 450, DishCategory.Sandwich),
        new("takoyaki", "Takoyaki", "6 pezzi", 330, DishCategory.Fried),
        new("tiramisu", "Tiramisù", "1 porzione", 450, DishCategory.Dessert),
        new("tuna_tartare", "Tartare di tonno", "1 piatto", 280, DishCategory.Fish),
        new("waffles", "Waffle", "2 waffle", 450, DishCategory.Dessert),
    ];

    /// <summary>
    /// Everyday foods Food-101 does not know (fruit, yogurt, bread, vegetables), recognised zero-shot by a
    /// TinyCLIP image encoder against precomputed text embeddings. The embeddings file lists the 101 dishes
    /// first, then these, in this order.
    /// </summary>
    public static IReadOnlyList<Dish> Extras { get; } =
    [
        new("apple", "Mela", "1 mela", 80, DishCategory.Fruit),
        new("banana", "Banana", "1 banana", 105, DishCategory.Fruit),
        new("orange", "Arancia o mandarini", "1 arancia", 70, DishCategory.Fruit),
        new("pear", "Pera", "1 pera", 95, DishCategory.Fruit),
        new("strawberries", "Fragole", "1 coppetta", 50, DishCategory.Fruit),
        new("grapes", "Uva", "1 grappolo", 100, DishCategory.Fruit),
        new("kiwi", "Kiwi", "2 kiwi", 90, DishCategory.Fruit),
        new("pineapple", "Ananas", "2 fette", 80, DishCategory.Fruit),
        new("watermelon", "Anguria", "1 fetta", 90, DishCategory.Fruit),
        new("melon", "Melone", "2 fette", 70, DishCategory.Fruit),
        new("peach", "Pesca", "1 pesca", 60, DishCategory.Fruit),
        new("cherries", "Ciliegie", "1 coppetta", 90, DishCategory.Fruit),
        new("fruit_salad", "Macedonia di frutta", "1 coppetta", 120, DishCategory.Fruit),
        new("yogurt", "Yogurt bianco", "1 vasetto", 85, DishCategory.Yogurt),
        new("yogurt_fruit", "Yogurt con frutta", "1 ciotola", 160, DishCategory.Yogurt),
        new("yogurt_granola", "Yogurt con cereali", "1 ciotola", 250, DishCategory.Yogurt),
        new("bread_slices", "Pane", "2 fette", 160, DishCategory.Bread),
        new("bread_roll", "Panino (rosetta)", "1 panino", 180, DishCategory.Bread),
        new("toast", "Pane in cassetta tostato", "2 fette", 150, DishCategory.Bread),
        new("rusks", "Fette biscottate", "3 fette", 120, DishCategory.Bread),
        new("breadsticks", "Grissini", "5 grissini", 100, DishCategory.Bread),
        new("focaccia", "Focaccia", "1 pezzo", 300, DishCategory.Bread),
        new("crackers", "Cracker", "1 pacchetto", 110, DishCategory.Bread),
        new("croissant", "Cornetto", "1 cornetto", 250, DishCategory.Bread),
        new("green_salad", "Insalata verde", "1 ciotola", 40, DishCategory.Vegetable),
        new("grilled_vegetables", "Verdure grigliate", "1 piatto", 120, DishCategory.Vegetable),
        new("tomatoes", "Pomodori", "2 pomodori", 35, DishCategory.Vegetable),
        new("broccoli", "Broccoli", "1 porzione", 60, DishCategory.Vegetable),
        new("carrots", "Carote", "2 carote", 50, DishCategory.Vegetable),
        new("cooked_vegetables", "Verdure cotte", "1 porzione", 80, DishCategory.Vegetable),
        new("peppers", "Peperoni", "1 peperone", 40, DishCategory.Vegetable),
        new("pasta_tomato", "Pasta al pomodoro", "1 piatto", 450, DishCategory.Pasta),
        new("pasta_pesto", "Pasta al pesto", "1 piatto", 550, DishCategory.Pasta),
        new("pasta_plain", "Pasta in bianco", "1 piatto", 420, DishCategory.Pasta),
        new("white_rice", "Riso in bianco", "1 piatto", 380, DishCategory.Pasta),
        new("pizza_slice", "Trancio di pizza", "1 trancio", 300, DishCategory.Pizza),
        new("burger_patty", "Hamburger al piatto", "1 hamburger (150 g)", 330, DishCategory.Main),
        new("fish_sticks", "Bastoncini di pesce", "6 bastoncini", 300, DishCategory.Fried),
        new("cheese", "Formaggio", "1 porzione (50 g)", 190, DishCategory.Dairy),
        new("mozzarella", "Mozzarella", "1 mozzarella (125 g)", 310, DishCategory.Dairy),
        new("milk", "Latte", "1 tazza", 120, DishCategory.Drink),
        new("caffellatte", "Caffellatte o cappuccino", "1 tazza", 110, DishCategory.Drink),
        new("tea", "Tè", "1 tazza", 20, DishCategory.Drink),
        new("soda", "Bibita gassata", "1 lattina", 140, DishCategory.Drink),
        new("cookies", "Biscotti", "4 biscotti", 200, DishCategory.Snack),
        new("snack_cake", "Merendina", "1 merendina", 170, DishCategory.Snack),
        new("panettone", "Panettone", "1 fetta (80 g)", 300, DishCategory.Festive),
        new("pandoro", "Pandoro", "1 fetta (80 g)", 330, DishCategory.Festive),
        new("torrone", "Torrone", "2 pezzetti (30 g)", 140, DishCategory.Festive),
        new("struffoli", "Struffoli", "1 porzione", 300, DishCategory.Festive),
        new("panforte", "Panforte", "1 fetta (40 g)", 160, DishCategory.Festive),
        new("cantucci", "Cantucci", "4 cantucci", 170, DishCategory.Festive),
        new("ricciarelli", "Ricciarelli", "2 ricciarelli", 180, DishCategory.Festive),
        new("yule_log", "Tronchetto di Natale", "1 fetta", 350, DishCategory.Festive),
        new("mostaccioli", "Mostaccioli", "2 mostaccioli", 200, DishCategory.Festive),
        new("dried_fruit_nuts", "Frutta secca", "1 manciata (30 g)", 180, DishCategory.Festive),
        new("lentils", "Lenticchie", "1 piatto (200 g)", 230, DishCategory.Legume),
        new("chickpeas", "Ceci", "1 piatto (200 g)", 330, DishCategory.Legume),
        new("cotechino", "Cotechino o zampone", "2 fette (100 g)", 350, DishCategory.Main),
        new("cotechino_lentils", "Cotechino con lenticchie", "1 piatto", 580, DishCategory.Main),
    ];

    /// <summary>The 101 dishes and the everyday extras: everything a photo can be matched to by hand.</summary>
    public static IReadOnlyList<Dish> Known { get; } = [.. All, .. Extras];

    private static readonly Dictionary<string, Dish> ByLabelMap = Known.ToDictionary(d => d.Label);

    public static Dish? ByLabel(string label) => ByLabelMap.GetValueOrDefault(label);

    /// <summary>Known dishes whose Italian name contains every word of the query, accents and case ignored.</summary>
    public static IEnumerable<Dish> Search(string? query)
    {
        var words = FoodCatalog.Normalize(query ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (words.Length == 0) return [];
        return Known
            .Select(d => (Dish: d, Name: FoodCatalog.Normalize(d.Name)))
            .Where(x => words.All(x.Name.Contains))
            .OrderBy(x => x.Name.StartsWith(words[0]) ? 0 : 1)
            .ThenBy(x => x.Name.Length)
            .Select(x => x.Dish);
    }

    /// <summary>
    /// If the user once corrected the model's best guess to another dish, offer that dish first
    /// (marked as remembered, with the model's own options after it) and stop claiming to be sure.
    /// </summary>
    public static Recognition Remember(Recognition r, IReadOnlyDictionary<string, string> corrections)
    {
        if (!corrections.TryGetValue(r.Best.Dish.Label, out var label) || ByLabel(label) is not { } fix || fix == r.Best.Dish)
            return r;
        var candidates = r.Candidates.Where(c => c.Dish != fix).Prepend(new DishCandidate(fix, 1, Remembered: true)).ToList();
        return new Recognition(candidates, false, r.Best.Dish);
    }

    /// <summary>
    /// Learns from what the user finally logged: a different dish becomes the correction for the model's guess,
    /// the model's own guess forgets any earlier correction.
    /// </summary>
    public static void Learn(IDictionary<string, string> corrections, Dish modelGuess, Dish chosen)
    {
        if (chosen == modelGuess) corrections.Remove(modelGuess.Label);
        else corrections[modelGuess.Label] = chosen.Label;
    }

    /// <summary>Most recent first, no duplicates, at most <paramref name="max"/>.</summary>
    public static void Touch(List<string> recent, Dish dish, int max = 6)
    {
        recent.Remove(dish.Label);
        recent.Insert(0, dish.Label);
        if (recent.Count > max) recent.RemoveRange(max, recent.Count - max);
    }

    /// <summary>CLIP overrides the dish model only when it is this sure the photo is one of the <see cref="Extras"/>.</summary>
    public const double ExtrasThreshold = 0.7;

    /// <summary>Below this the app says it is not sure and asks the user to pick.</summary>
    public const double ConfidenceThreshold = 0.5;

    public static double Multiplier(PortionSize size) => size switch
    {
        PortionSize.Small => 0.7,
        PortionSize.Large => 1.4,
        _ => 1,
    };

    public static string Label(PortionSize size) => size switch
    {
        PortionSize.Small => "Piccola",
        PortionSize.Large => "Abbondante",
        _ => "Normale",
    };

    /// <summary>
    /// Combines the two models. <paramref name="clip"/> holds CLIP's probabilities over the 101 dishes followed
    /// by the <see cref="Extras"/> (or null when CLIP could not run). When CLIP's best guess is an extra and the
    /// extras together pass <see cref="ExtrasThreshold"/>, the answer is its two best extras (and nothing
    /// from the dish model); otherwise it is the dish model's top three.
    /// Measured: bread 84%, fruit 96% recognised; 0.6% of Food-101 dishes wrongly taken over.
    /// </summary>
    public static Recognition Recognize(IReadOnlyList<double> dishes, IReadOnlyList<double>? clip)
    {
        if (clip is null) return Recognize(dishes);
        if (clip.Count != All.Count + Extras.Count)
            throw new ArgumentException($"Expected {All.Count + Extras.Count} CLIP probabilities, got {clip.Count}.", nameof(clip));

        var best = 0;
        for (var i = 1; i < clip.Count; i++) if (clip[i] > clip[best]) best = i;
        var extrasMass = clip.Skip(All.Count).Sum();
        if (best < All.Count || extrasMass <= ExtrasThreshold) return Recognize(dishes);

        // Only CLIP's own options: a dish from the other model would show a percentage on a different scale.
        var candidates = clip.Skip(All.Count)
            .Select((p, i) => new DishCandidate(Extras[i], p / extrasMass))
            .OrderByDescending(c => c.Probability)
            .Take(2)
            .ToList();
        return new Recognition(candidates, candidates[0].Probability >= ConfidenceThreshold);
    }

    /// <summary>The top <paramref name="count"/> dishes from the model's 101 probabilities.</summary>
    public static Recognition Recognize(IReadOnlyList<double> probabilities, int count = 3)
    {
        if (probabilities.Count != All.Count)
            throw new ArgumentException($"Expected {All.Count} probabilities, got {probabilities.Count}.", nameof(probabilities));
        var top = probabilities
            .Select((p, i) => new DishCandidate(All[i], p))
            .OrderByDescending(c => c.Probability)
            .Take(count)
            .ToList();
        return new Recognition(top, top[0].Probability >= ConfidenceThreshold);
    }

    public static int KcalFor(Dish dish, PortionSize size, bool dressed = false) =>
        (int)(Math.Round((dish.Kcal * Multiplier(size) + (dressed ? DressingKcal(dish.Category) : 0)) / 10, MidpointRounding.AwayFromZero) * 10);

    /// <summary>
    /// What the photo cannot see: the oil, butter or sauce added on top (a spoonful of oil is 90 kcal).
    /// Zero for things nobody dresses, such as fruit, drinks or biscuits.
    /// </summary>
    public static int DressingKcal(DishCategory c) => c switch
    {
        DishCategory.Pasta or DishCategory.Salad or DishCategory.Vegetable or DishCategory.Legume => 90,
        DishCategory.Main or DishCategory.Fish or DishCategory.OneDish or DishCategory.Pizza => 45,
        _ => 0,
    };

    public static MealEntry ToEntry(Dish dish, PortionSize size, int kcal, DateOnly date, MealType meal, string? photo, bool dressed = false)
    {
        var (p, c, f) = Split(dish.Category);
        var dressing = dressed ? Math.Min(DressingKcal(dish.Category), kcal) : 0;   // all fat
        var food = kcal - dressing;
        var name = size == PortionSize.Normal ? $"📷 {dish.Name}" : $"📷 {dish.Name} ({Label(size).ToLowerInvariant()})";
        return new MealEntry
        {
            Date = date, Meal = meal, Grams = 100, KcalPer100 = kcal,
            FoodName = dressing > 0 ? name + " + condimento" : name,
            ProteinPer100 = food * p / 4, CarbsPer100 = food * c / 4, FatPer100 = (food * f + dressing) / 9,
            IsEstimate = true, Photo = photo,
        };
    }

    /// <summary>Rough share of the energy from protein, carbohydrates and fat for each kind of dish.</summary>
    internal static (double P, double C, double F) Split(DishCategory c) => c switch
    {
        DishCategory.Pasta => (0.15, 0.60, 0.25),
        DishCategory.Pizza => (0.16, 0.52, 0.32),
        DishCategory.Main => (0.35, 0.10, 0.55),
        DishCategory.Fish => (0.40, 0.15, 0.45),
        DishCategory.Salad => (0.15, 0.25, 0.60),
        DishCategory.Soup => (0.20, 0.45, 0.35),
        DishCategory.Sandwich => (0.20, 0.42, 0.38),
        DishCategory.Fried => (0.12, 0.40, 0.48),
        DishCategory.Starter => (0.15, 0.35, 0.50),
        DishCategory.Dessert => (0.06, 0.55, 0.39),
        DishCategory.Fruit => (0.05, 0.92, 0.03),
        DishCategory.Yogurt => (0.25, 0.45, 0.30),
        DishCategory.Bread => (0.12, 0.73, 0.15),
        DishCategory.Vegetable => (0.20, 0.60, 0.20),
        DishCategory.Dairy => (0.28, 0.02, 0.70),
        DishCategory.Drink => (0.10, 0.80, 0.10),
        DishCategory.Snack => (0.06, 0.62, 0.32),
        DishCategory.Festive => (0.08, 0.55, 0.37),
        DishCategory.Legume => (0.27, 0.63, 0.10),
        _ => (0.20, 0.55, 0.25),
    };

    /// <summary>What the coach says about the dish, in the user's tone.</summary>
    public static string Comment(DishCategory c, CoachTone tone)
    {
        var (gentle, firm, relentless) = c switch
        {
            DishCategory.Salad => ("Ottima scelta, leggera e colorata!", "Bene. Il condimento però contalo.", "Un'insalata? Mi commuovi. Quasi."),
            DishCategory.Fish => ("Pesce: scelta furba.", "Pesce, bene. Occhio ai contorni.", "Pesce. Promosso. Per stavolta."),
            DishCategory.Soup => ("Una zuppa calda, bella idea.", "Zuppa: va bene, ma niente pane a volontà.", "Zuppa. E il pane che ci hai inzuppato? Lo conto."),
            DishCategory.Main => ("Proteine: ottime per saziarti.", "Secondo, ok. Il contorno sia di verdura.", "Bella porzione. Il grasso intorno si vede, sai."),
            DishCategory.Pasta => ("Un bel primo, gustatelo con calma.", "Primo piatto: porzione giusta, mi raccomando.", "Pasta. Quanti grammi erano? Sinceramente."),
            DishCategory.Pizza => ("Pizza! Ogni tanto ci vuole.", "Pizza. Stasera cena leggera, d'accordo?", "Pizza intera? La bilancia ringrazia. Ironicamente."),
            DishCategory.Sandwich => ("Un panino al volo, capita.", "Panino: comodo, non leggero.", "Panino. Pane, salse, formaggio. Lo so cosa c'è dentro."),
            DishCategory.Fried => ("Fritto: goditelo, ma che resti un'eccezione.", "Fritto. Per questa settimana basta così.", "Fritto. Lo sento da qui. Anche le tue arterie."),
            DishCategory.Starter => ("Un assaggio, ci sta.", "Antipasto: occhio che poi arriva il resto.", "Questo era solo l'antipasto, vero? VERO?"),
            DishCategory.Dessert => ("Un dolce ogni tanto rende felici.", "Dolce. Era proprio necessario?", "Zucchero. Lo vedo io e lo vedrà la bilancia."),
            DishCategory.Fruit => ("Frutta: bravissimo!", "Frutta, ottimo. Questa sì che è una scelta.", "Frutta?! Chi sei e cosa ne hai fatto del vero te?"),
            DishCategory.Yogurt => ("Uno yogurt, leggero e buono.", "Yogurt: bene, se non è pieno di zucchero.", "Yogurt. Spero bianco, non quello alla crema con le palline."),
            DishCategory.Bread => ("Un po' di pane ci sta.", "Pane: conta le fette, non solo i pasti.", "Pane. 'Solo un pezzetto', dicono tutti."),
            DishCategory.Vegetable => ("Verdure: il tuo corpo ringrazia!", "Verdure, perfetto. Olio con giudizio.", "Verdure. Finalmente. Non abituarti a sentirti dire bravo."),
            DishCategory.Dairy => ("Un po' di formaggio, con misura.", "Formaggio: è un secondo, non un contorno.", "Formaggio. 'Solo un pezzetto' di nuovo, eh?"),
            DishCategory.Drink => ("Anche quello che si beve conta, bravo a segnarlo.", "Le calorie liquide non saziano: occhio.", "Una bibita. Zucchero sciolto, ma la bilancia lo trova lo stesso."),
            DishCategory.Snack => ("Uno spuntino ci sta, se resta uno.", "Biscotti e merendine: la confezione non è la porzione.", "Merendina. Quella 'piccola'. Come le altre tre di ieri."),
            DishCategory.Festive => ("È festa: una fetta ci sta, goditela.", "Una fetta. Il resto del panettone non scappa.", "Natale dura un giorno, il panettone in casa tre settimane. Lo so."),
            DishCategory.Legume => ("Legumi: proteine e fibre, ottima scelta!", "Legumi, bene. L'olio a crudo però contalo.", "Legumi. Quasi quasi ti faccio i complimenti. Quasi."),
            _ => ("Piatto unico, comodo e completo.", "Piatto unico: è il pasto, non un antipasto.", "Piatto unico. Unico. Non ce n'è un secondo."),
        };
        return tone switch
        {
            CoachTone.Gentle => gentle,
            CoachTone.Firm => firm,
            _ => relentless,
        };
    }
}
