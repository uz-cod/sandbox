using System.Globalization;
using System.Text;

namespace CalcioPixel.Core;

/// <summary>A league match: home and away sides (team ids) and the score.</summary>
public readonly record struct LeagueResult(int A, int B, int GoalsA, int GoalsB);

/// <summary>One side's line in the table.</summary>
public struct LeagueRow
{
    public int Played, Won, Drawn, Lost, GoalsFor, GoalsAgainst;
    public readonly int Points => 3 * Won + Drawn;
    public readonly int Diff => GoalsFor - GoalsAgainst;
}

/// <summary>How the player's season ended.</summary>
public enum SeasonOutcome { None, Champions, Promoted, Stayed, Relegated }

/// <summary>
/// CAMPIONATO: three divisions of eight (0 LEGA DELLE SCHIAPPE, 1 MEDIOCRI, 2 QUASI BRAVI), one round
/// robin of seven matchdays a season. The player picks a side of the bottom division once, at the start
/// (<see cref="Choices"/>: A.S. ULTIMA SPIAGGIA or one of the cup's), and keeps it; the other matches
/// of a matchday are made up on the spot from the sides' strength. At the end the top two of a
/// division go up and the bottom two of the one above come down (the other divisions' seasons are
/// made up whole). Saved after every match (see <see cref="Serialize"/>): one slot, nothing to manage.
/// <para>Team ids: 0-7 the cup's sides (as in <see cref="Cup.Styles"/>), 8 the player's, 9-15 the new
/// MEDIOCRI, 16-23 the new QUASI BRAVI. The renderer has their names and kits in the same order.</para>
/// </summary>
public sealed class League
{
    public const int DivisionCount = 3, Size = 8, Rounds = Size - 1, TeamCount = DivisionCount * Size;
    /// <summary>A.S. ULTIMA SPIAGGIA, the side made for the league (and the one every old save plays).</summary>
    public const int PlayerTeam = 8;
    /// <summary>The sides the player can pick, in card order: the bottom division at the start.</summary>
    public static readonly int[] Choices = [PlayerTeam, 0, 1, 2, 3, 4, 5, 6];

    /// <summary>The player's side (one of <see cref="Choices"/>).</summary>
    public int Me { get; private set; } = PlayerTeam;
    /// <summary>Sides that go up (and come down) between two divisions.</summary>
    public const int Movers = 2;

    /// <summary>
    /// How good each side is: the made-up results, and the CPU level the player meets them at
    /// (see <see cref="DifficultyOf"/>). Roughly 0.8-1.05 at the bottom, 1.1-1.35 in the middle, 1.4-1.65 at the top.
    /// </summary>
    public static readonly float[] Strength =
    [
        0.9f, 1.0f, 0.8f, 0.9f, 0.85f, 0.8f, 1.05f, 1.15f,     // the cup's sides (CUGINI start in the middle)
        1.0f,                                                  // A.S. ULTIMA SPIAGGIA (not used: the player plays)
        1.1f, 1.2f, 1.15f, 1.3f, 1.35f, 1.25f, 1.1f,           // DIVANO, PANCHINA, PIGIAMA, RITARDO, SUOCERE, GRIGLIATA, LOMBAGGINE
        1.45f, 1.6f, 1.4f, 1.45f, 1.5f, 1.55f, 1.65f, 1.6f,    // TRAVERSA, SECONDO POSTO, LATTA, SELFIE, GEL, PROCURATORI, TIKI TAKA, PRIMEDONNE
    ];

    /// <summary>The new sides' character (ids 9-23), with the knobs the cup's sides use.</summary>
    private static readonly TeamStyle[] NewStyles =
    [
        new() { Pace = 0.92f, Accel = 0.9f },                                    // ATLETICO DIVANO: in no hurry
        new() { Think = 1.15f },                                                 // REAL PANCHINA: they think it over
        new() { Accel = 0.85f, Save = -0.03f },                                  // DINAMO PIGIAMA: still half asleep
        new() { Think = 1.25f, Favourite = MishapKind.CoachRant },               // SPORTING RITARDO: always a second late
        new() { HardMen = 3, Tackle = 1.6f, Favourite = MishapKind.CoachRant },  // UNIONE SUOCERE: nothing gets past them
        new() { Bombers = 2, Pace = 0.95f },                                     // CALCIO GRIGLIATA: well fed
        new() { Pace = 0.86f, Accel = 0.8f, Aim = 0.75f },                       // ASD LOMBAGGINE: slow, but they know where to put it
        new() { Aim = 1.4f, Bombers = 2 },                                       // FC PALO E TRAVERSA: they hit the woodwork
        new() { Save = 0.04f, Tackle = 1.2f },                                   // ATLETICO SECONDO POSTO: solid, never quite there
        new() { Bombers = 2, Aim = 1.2f },                                       // SCARPINI DI LATTA: tin boots, big shots
        new() { Butterfingers = true, Pace = 1.04f },                            // SPORTING SELFIE: the keeper is posing
        new() { Pace = 1.05f, Accel = 1.05f },                                   // OLIMPIA GEL: quick, and the hair holds
        new() { HardMen = 2, Tackle = 1.4f },                                    // UNIONE PROCURATORI: they play for the contract
        new() { Think = 0.8f, Aim = 0.85f },                                     // FC TIKI TAKA: quick heads, neat feet
        new() { Bombers = 2, Aim = 0.85f, Tackle = 0.8f },                       // A.C. PRIMEDONNE: everybody wants to score
    ];

    /// <summary>A side's character: the cup's eight, the player's (plain), the new ones.</summary>
    public static TeamStyle Style(int team) => team < Cup.Size ? Cup.Styles[team] : team == PlayerTeam ? new TeamStyle() : NewStyles[team - PlayerTeam - 1];

    /// <summary>The CPU level a side plays at against the player: its strength, not the CPU LEVEL option.</summary>
    public static Difficulty DifficultyOf(int team) => Strength[team] switch
    {
        < 0.95f => Difficulty.Easy,
        < 1.25f => Difficulty.Normal,
        < 1.55f => Difficulty.Hard,
        _ => Difficulty.MegaHard,
    };

    /// <summary>Random, fixed for a season: the renderer's roll of honour records each title once.</summary>
    public int Id { get; private set; }
    public int Season { get; private set; } = 1;
    /// <summary>The matchday to play next (0-6); <see cref="Rounds"/> = the season is over.</summary>
    public int Round { get; private set; }
    /// <summary>The members of each division, in fixture order (see <see cref="Fixture"/>).</summary>
    public int[][] Divisions { get; } = [new int[Size], new int[Size], new int[Size]];
    /// <summary>The player's division's table, by team id.</summary>
    public LeagueRow[] Table { get; } = new LeagueRow[TeamCount];
    /// <summary>The last matchday played in the player's division (empty before the first).</summary>
    public LeagueResult[] Last { get; private set; } = [];
    /// <summary>Set once the season is over: how it went, and the division the player plays in next.</summary>
    public SeasonOutcome Outcome { get; private set; }

    public bool SeasonOver => Round >= Rounds;

    /// <summary>The division the player is in (0 bottom, 2 top).</summary>
    public int Division
    {
        get
        {
            for (int d = 0; d < DivisionCount; d++) if (Array.IndexOf(Divisions[d], Me) >= 0) return d;
            return 0;
        }
    }

    /// <summary>A new league: the player and seven cup sides at the bottom, CUGINI and the MEDIOCRI above, the QUASI BRAVI on top.</summary>
    public static League New(Random rng, int me = PlayerTeam)
    {
        var l = new League { Id = rng.Next(1, int.MaxValue), Me = Array.IndexOf(Choices, me) >= 0 ? me : PlayerTeam };
        int[] bottom = [PlayerTeam, 0, 1, 2, 3, 4, 5, 6], middle = [7, 9, 10, 11, 12, 13, 14, 15], top = [16, 17, 18, 19, 20, 21, 22, 23];
        bottom.CopyTo(l.Divisions[0], 0);
        middle.CopyTo(l.Divisions[1], 0);
        top.CopyTo(l.Divisions[2], 0);
        foreach (var d in l.Divisions) rng.Shuffle(d);
        return l;
    }

    /// <summary>
    /// Matchday <paramref name="round"/> of a division (the circle method): four (home, away) pairs.
    /// Over the seven matchdays everybody meets everybody once.
    /// </summary>
    public static (int A, int B)[] Fixture(int[] division, int round)
    {
        var pairs = new (int, int)[Size / 2];
        int At(int k) => k == 0 ? division[0] : division[1 + (k - 1 + round) % (Size - 1)];
        for (int i = 0; i < Size / 2; i++)
        {
            int a = At(i), b = At(Size - 1 - i);
            pairs[i] = (i + round) % 2 == 0 ? (a, b) : (b, a);
        }
        return pairs;
    }

    /// <summary>The side the player meets on the next matchday, or -1 when the season is over.</summary>
    public int Opponent
    {
        get
        {
            if (SeasonOver) return -1;
            foreach (var (a, b) in Fixture(Divisions[Division], Round))
                if (a == Me || b == Me) return a == Me ? b : a;
            return -1;
        }
    }

    /// <summary>The player's division, best first: points, goal difference, goals scored, then fixture order.</summary>
    public int[] Standings() => Standings(Divisions[Division], Table);

    private static int[] Standings(int[] division, LeagueRow[] table) =>
        division.Select((t, i) => (t, i))
            .OrderByDescending(x => table[x.t].Points).ThenByDescending(x => table[x.t].Diff)
            .ThenByDescending(x => table[x.t].GoalsFor).ThenBy(x => x.i)
            .Select(x => x.t).ToArray();

    /// <summary>The player's place in the table, 1-8.</summary>
    public int Position => Array.IndexOf(Standings(), Me) + 1;

    /// <summary>
    /// The player's match is over (goals from the player's side): it goes in the table with the other
    /// three of the matchday, made up now. After the seventh the season ends (see <see cref="Outcome"/>).
    /// </summary>
    public void Record(int goalsFor, int goalsAgainst, Random rng)
    {
        if (SeasonOver) return;
        var day = new List<LeagueResult>();
        foreach (var (a, b) in Fixture(Divisions[Division], Round))
        {
            var r = a == Me ? new LeagueResult(a, b, goalsFor, goalsAgainst)
                  : b == Me ? new LeagueResult(a, b, goalsAgainst, goalsFor)
                  : Simulate(a, b, rng);
            Add(Table, r);
            day.Add(r);
        }
        Last = [.. day];
        Round++;
        if (SeasonOver) Outcome = OutcomeOf(Division, Position);
    }

    private static SeasonOutcome OutcomeOf(int division, int position) =>
        position == 1 && division == DivisionCount - 1 ? SeasonOutcome.Champions
        : position <= Movers && division < DivisionCount - 1 ? SeasonOutcome.Promoted
        : position > Size - Movers && division > 0 ? SeasonOutcome.Relegated
        : SeasonOutcome.Stayed;

    private static void Add(LeagueRow[] table, LeagueResult r)
    {
        ref var a = ref table[r.A];
        ref var b = ref table[r.B];
        a.Played++; b.Played++;
        a.GoalsFor += r.GoalsA; a.GoalsAgainst += r.GoalsB;
        b.GoalsFor += r.GoalsB; b.GoalsAgainst += r.GoalsA;
        if (r.GoalsA > r.GoalsB) { a.Won++; b.Lost++; }
        else if (r.GoalsA < r.GoalsB) { b.Won++; a.Lost++; }
        else { a.Drawn++; b.Drawn++; }
    }

    /// <summary>
    /// The season is over: the other divisions' seasons are made up, the top two of each division go
    /// up and the bottom two of the one above come down, and a new season starts (matchday 1, a new draw).
    /// </summary>
    public void NextSeason(Random rng)
    {
        if (!SeasonOver) return;
        int mine = Division;
        var order = new int[DivisionCount][];
        for (int d = 0; d < DivisionCount; d++)
        {
            if (d == mine) { order[d] = Standings(); continue; }
            var table = new LeagueRow[TeamCount];
            for (int r = 0; r < Rounds; r++)
                foreach (var (a, b) in Fixture(Divisions[d], r)) Add(table, Simulate(a, b, rng));
            order[d] = Standings(Divisions[d], table);
        }
        var next = order.Select(o => o.ToList()).ToArray();
        for (int d = 0; d < DivisionCount - 1; d++)
        {
            var up = order[d].Take(Movers).ToArray();
            var down = order[d + 1].Skip(Size - Movers).ToArray();
            next[d].RemoveAll(up.Contains);
            next[d + 1].RemoveAll(down.Contains);
            next[d].AddRange(down);
            next[d + 1].AddRange(up);
        }
        for (int d = 0; d < DivisionCount; d++)
        {
            var members = next[d].ToArray();
            rng.Shuffle(members);
            members.CopyTo(Divisions[d], 0);
        }
        Array.Clear(Table);
        Last = [];
        Round = 0;
        Season++;
        Outcome = SeasonOutcome.None;
        Id = rng.Next(1, int.MaxValue);
    }

    /// <summary>A match nobody watches: goals at random, more for the better side.</summary>
    public static LeagueResult Simulate(int a, int b, Random rng)
    {
        float sa = Strength[a], sb = Strength[b];
        return new LeagueResult(a, b, Poisson(1.35 * Math.Pow(sa / sb, 1.5), rng), Poisson(1.2 * Math.Pow(sb / sa, 1.5), rng));
    }

    private static int Poisson(double mean, Random rng)
    {
        double l = Math.Exp(-mean), p = 1.0;
        int k = 0;
        do { k++; p *= rng.NextDouble(); } while (p > l && k < 8);
        return k - 1;
    }

    // ------------------------------------------------------------------ save

    private const string Version = "L2";

    /// <summary>
    /// One line for localStorage: version|id|season|round|outcome|divisions (d0;d1;d2, ids by commas)|
    /// table (24 rows of P,W,D,L,GF,GA by semicolons)|last matchday (A,B,GA,GB by semicolons)|the
    /// player's side. "L1" saves (before the pick) have no last field: they play ULTIMA SPIAGGIA.
    /// </summary>
    public string Serialize()
    {
        var sb = new StringBuilder();
        sb.Append(Version).Append('|').Append(Id).Append('|').Append(Season).Append('|').Append(Round).Append('|')
          .Append((int)Outcome).Append('|')
          .Append(string.Join(';', Divisions.Select(d => string.Join(',', d)))).Append('|')
          .Append(string.Join(';', Table.Select(r => $"{r.Played},{r.Won},{r.Drawn},{r.Lost},{r.GoalsFor},{r.GoalsAgainst}"))).Append('|')
          .Append(string.Join(';', Last.Select(r => $"{r.A},{r.B},{r.GoalsA},{r.GoalsB}"))).Append('|')
          .Append(Me);
        return sb.ToString();
    }

    /// <summary>The league a save describes, or null if the save is missing, stale or does not add up.</summary>
    public static League? Parse(string? s)
    {
        if (string.IsNullOrEmpty(s)) return null;
        try
        {
            var f = s.Split('|');
            bool v1 = f.Length == 8 && f[0] == "L1";
            if (!v1 && (f.Length != 9 || f[0] != Version)) return null;
            int I(string x) => int.Parse(x, CultureInfo.InvariantCulture);
            var l = new League { Id = I(f[1]), Season = I(f[2]), Round = I(f[3]), Outcome = (SeasonOutcome)I(f[4]), Me = v1 ? PlayerTeam : I(f[8]) };
            if (Array.IndexOf(Choices, l.Me) < 0) return null;
            if (l.Season < 1 || l.Round < 0 || l.Round > Rounds || !Enum.IsDefined(l.Outcome)) return null;
            var divs = f[5].Split(';');
            if (divs.Length != DivisionCount) return null;
            var seen = new HashSet<int>();
            for (int d = 0; d < DivisionCount; d++)
            {
                var ids = divs[d].Split(',').Select(I).ToArray();
                if (ids.Length != Size || ids.Any(t => t < 0 || t >= TeamCount || !seen.Add(t))) return null;
                ids.CopyTo(l.Divisions[d], 0);
            }
            var rows = f[6].Split(';');
            if (rows.Length != TeamCount) return null;
            for (int t = 0; t < TeamCount; t++)
            {
                var v = rows[t].Split(',').Select(I).ToArray();
                if (v.Length != 6 || v.Any(x => x < 0 || x > 999) || v[1] + v[2] + v[3] != v[0] || v[0] > Rounds) return null;
                l.Table[t] = new LeagueRow { Played = v[0], Won = v[1], Drawn = v[2], Lost = v[3], GoalsFor = v[4], GoalsAgainst = v[5] };
            }
            if (f[7].Length > 0)
            {
                var day = new List<LeagueResult>();
                foreach (var m in f[7].Split(';'))
                {
                    var v = m.Split(',').Select(I).ToArray();
                    if (v.Length != 4 || v[0] < 0 || v[0] >= TeamCount || v[1] < 0 || v[1] >= TeamCount || v[2] < 0 || v[3] < 0 || v[2] > 99 || v[3] > 99) return null;
                    day.Add(new LeagueResult(v[0], v[1], v[2], v[3]));
                }
                if (day.Count != Size / 2) return null;
                l.Last = [.. day];
            }
            if (l.Divisions[l.Division].Any(t => l.Table[t].Played != l.Round)) return null;   // the table must match the matchday
            return l;
        }
        catch (FormatException) { return null; }
        catch (OverflowException) { return null; }
    }
}
