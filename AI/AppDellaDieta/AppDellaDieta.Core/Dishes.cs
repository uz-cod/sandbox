namespace AppDellaDieta.Core;

public enum DishCategory { Pasta, Pizza, Main, Fish, Salad, Soup, Sandwich, Fried, Starter, Dessert, OneDish }

/// <summary>A dish the photo model knows: its Food-101 label, Italian name, usual portion and calories.</summary>
public sealed record Dish(string Label, string Name, string Portion, int Kcal, DishCategory Category);

public enum PortionSize { Small, Normal, Large }

public sealed record DishCandidate(Dish Dish, double Probability);

public sealed record Recognition(IReadOnlyList<DishCandidate> Candidates, bool Confident)
{
    public DishCandidate Best => Candidates[0];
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

    public static int KcalFor(Dish dish, PortionSize size) => (int)(Math.Round(dish.Kcal * Multiplier(size) / 10, MidpointRounding.AwayFromZero) * 10);

    public static MealEntry ToEntry(Dish dish, PortionSize size, int kcal, DateOnly date, MealType meal, string? photo)
    {
        var (p, c, f) = Split(dish.Category);
        return new MealEntry
        {
            Date = date, Meal = meal, Grams = 100, KcalPer100 = kcal,
            FoodName = size == PortionSize.Normal ? $"📷 {dish.Name}" : $"📷 {dish.Name} ({Label(size).ToLowerInvariant()})",
            ProteinPer100 = kcal * p / 4, CarbsPer100 = kcal * c / 4, FatPer100 = kcal * f / 9,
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
