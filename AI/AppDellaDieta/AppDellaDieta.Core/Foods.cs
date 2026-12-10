using System.Text;

namespace AppDellaDieta.Core;

/// <summary>A food with its values per 100 g.</summary>
public sealed class Food
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Category { get; set; } = "";
    public double Kcal { get; set; }
    public double Protein { get; set; }
    public double Carbs { get; set; }
    public double Fat { get; set; }
    /// <summary>Usual portion in grams, proposed when the food is added to the diary.</summary>
    public double Portion { get; set; } = 100;
    public bool IsCustom { get; set; }
}

public static class FoodCatalog
{
    private static Food F(string name, string cat, double kcal, double p, double c, double f, double portion) => new()
    {
        Id = "b:" + Normalize(name).Replace(' ', '-'),
        Name = name, Category = cat, Kcal = kcal, Protein = p, Carbs = c, Fat = f, Portion = portion,
    };

    /// <summary>
    /// Common Italian foods. Approximate values per 100 g (raw unless stated), from public food composition
    /// tables: good enough for a diary, not for clinical use.
    /// </summary>
    public static IReadOnlyList<Food> Builtin { get; } =
    [
        F("Pasta di semola (cruda)", "Cereali", 353, 13, 70, 1.5, 80),
        F("Pasta integrale (cruda)", "Cereali", 340, 13.5, 64, 2.5, 80),
        F("Riso (crudo)", "Cereali", 332, 6.7, 80, 0.4, 80),
        F("Pane comune", "Cereali", 270, 8.5, 56, 1.2, 50),
        F("Pane integrale", "Cereali", 230, 8, 46, 1.5, 50),
        F("Fette biscottate", "Cereali", 410, 11.5, 78, 6, 20),
        F("Fiocchi d'avena", "Cereali", 372, 13, 60, 7, 40),
        F("Biscotti secchi", "Cereali", 420, 7, 78, 9, 30),
        F("Corn flakes", "Cereali", 361, 7, 84, 0.7, 30),
        F("Farro (crudo)", "Cereali", 335, 15, 67, 2.5, 80),
        F("Patate", "Cereali", 85, 2.1, 18, 0.1, 200),
        F("Pizza margherita", "Piatti pronti", 250, 11, 33, 8.5, 300),
        F("Cornetto", "Dolci", 410, 7, 50, 20, 50),
        F("Petto di pollo", "Carne e pesce", 100, 23.3, 0, 0.8, 150),
        F("Petto di tacchino", "Carne e pesce", 107, 24, 0, 1.2, 150),
        F("Manzo magro", "Carne e pesce", 120, 21, 0, 4, 150),
        F("Lonza di maiale", "Carne e pesce", 146, 21, 0, 7, 150),
        F("Prosciutto crudo", "Carne e pesce", 250, 26, 0, 16, 50),
        F("Prosciutto cotto", "Carne e pesce", 215, 19.8, 0.9, 14.7, 50),
        F("Bresaola", "Carne e pesce", 151, 32, 0, 2.6, 50),
        F("Salmone", "Carne e pesce", 185, 18.4, 0, 12, 150),
        F("Merluzzo", "Carne e pesce", 71, 17, 0, 0.3, 150),
        F("Tonno al naturale (sgocciolato)", "Carne e pesce", 103, 23.5, 0, 1, 80),
        F("Tonno sott'olio (sgocciolato)", "Carne e pesce", 192, 25, 0, 10, 80),
        F("Uova", "Uova e latticini", 128, 12.4, 0, 8.7, 60),
        F("Albume", "Uova e latticini", 43, 10.7, 0, 0, 100),
        F("Latte parzialmente scremato", "Uova e latticini", 46, 3.3, 5, 1.5, 200),
        F("Latte intero", "Uova e latticini", 64, 3.3, 4.9, 3.6, 200),
        F("Yogurt bianco intero", "Uova e latticini", 66, 3.8, 4.3, 3.9, 125),
        F("Yogurt greco 0%", "Uova e latticini", 57, 10, 4, 0, 150),
        F("Mozzarella", "Uova e latticini", 253, 18.7, 0.7, 19.5, 100),
        F("Ricotta", "Uova e latticini", 146, 8.8, 3.5, 10.9, 100),
        F("Parmigiano", "Uova e latticini", 392, 33.5, 0, 28.1, 10),
        F("Fiocchi di latte", "Uova e latticini", 115, 12, 3, 6, 150),
        F("Ceci (lessati)", "Legumi", 164, 8.9, 27, 2.6, 150),
        F("Lenticchie (lessate)", "Legumi", 116, 9, 20, 0.4, 150),
        F("Fagioli (lessati)", "Legumi", 127, 8.7, 22.8, 0.5, 150),
        F("Cotechino (cotto)", "Carne", 350, 20, 1, 30, 100),
        F("Zampone (cotto)", "Carne", 340, 20, 1, 28, 100),
        F("Mela", "Frutta", 52, 0.3, 14, 0.2, 180),
        F("Banana", "Frutta", 89, 1.1, 23, 0.3, 120),
        F("Arancia", "Frutta", 47, 0.9, 12, 0.1, 150),
        F("Pera", "Frutta", 57, 0.4, 15, 0.1, 170),
        F("Fragole", "Frutta", 32, 0.7, 7.7, 0.3, 150),
        F("Kiwi", "Frutta", 61, 1.1, 15, 0.5, 80),
        F("Insalata", "Verdura", 15, 1.4, 2.9, 0.2, 80),
        F("Pomodori", "Verdura", 18, 0.9, 3.9, 0.2, 150),
        F("Zucchine", "Verdura", 17, 1.2, 3.1, 0.3, 200),
        F("Carote", "Verdura", 41, 0.9, 10, 0.2, 100),
        F("Broccoli", "Verdura", 34, 2.8, 7, 0.4, 200),
        F("Spinaci", "Verdura", 23, 2.9, 3.6, 0.4, 200),
        F("Melanzane", "Verdura", 25, 1, 6, 0.2, 200),
        F("Peperoni", "Verdura", 31, 1, 6, 0.3, 150),
        F("Olio extravergine d'oliva", "Condimenti", 884, 0, 0, 100, 10),
        F("Burro", "Condimenti", 717, 0.9, 0.1, 81, 10),
        F("Zucchero", "Condimenti", 387, 0, 100, 0, 5),
        F("Miele", "Condimenti", 304, 0.3, 82, 0, 10),
        F("Marmellata", "Condimenti", 278, 0.4, 69, 0.1, 20),
        F("Mandorle", "Frutta secca", 579, 21, 22, 50, 30),
        F("Noci", "Frutta secca", 654, 15, 14, 65, 30),
        F("Cioccolato fondente 70%", "Dolci", 598, 7.8, 46, 43, 20),
        F("Gelato fiordilatte", "Dolci", 207, 3.5, 24, 11, 100),
        F("Panettone", "Dolci", 365, 6.5, 52, 14.5, 80),
        F("Pandoro", "Dolci", 410, 7.5, 50, 20, 80),
        F("Torrone", "Dolci", 470, 9, 58, 23, 30),
        F("Struffoli", "Dolci", 400, 6, 60, 15, 75),
        F("Panforte", "Dolci", 400, 5.5, 68, 12, 40),
        F("Cantucci", "Dolci", 430, 10, 68, 13, 40),
        F("Frutta secca (noci, nocciole, mandorle)", "Frutta secca", 620, 17, 8, 56, 30),
        F("Vino rosso", "Bevande", 85, 0.1, 2.6, 0, 125),
        F("Birra", "Bevande", 43, 0.5, 3.6, 0, 330),
        F("Bibita zuccherata (cola)", "Bevande", 42, 0, 10.6, 0, 330),
    ];

    /// <summary>Foods whose name contains every word of the query, accents and case ignored.</summary>
    public static IEnumerable<Food> Search(IEnumerable<Food> foods, string? query)
    {
        var words = Normalize(query ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
        return foods
            .Where(f => { var n = Normalize(f.Name); return words.All(n.Contains); })
            .OrderBy(f => words.Length > 0 && Normalize(f.Name).StartsWith(words[0]) ? 0 : 1)
            .ThenBy(f => f.Name, StringComparer.Ordinal);
    }

    /// <summary>Lower case, Italian accents removed, punctuation as spaces. No ICU needed.</summary>
    internal static string Normalize(string s)
    {
        var sb = new StringBuilder(s.Length);
        foreach (var ch in s.ToLowerInvariant())
        {
            sb.Append(ch switch
            {
                'à' or 'á' or 'â' => 'a',
                'è' or 'é' or 'ê' => 'e',
                'ì' or 'í' or 'î' => 'i',
                'ò' or 'ó' or 'ô' => 'o',
                'ù' or 'ú' or 'û' => 'u',
                _ when char.IsLetterOrDigit(ch) => ch,
                _ => ' ',
            });
        }
        return sb.ToString();
    }
}
