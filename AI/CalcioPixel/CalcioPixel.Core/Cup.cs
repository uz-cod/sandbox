using System.Globalization;
using System.Text;

namespace CalcioPixel.Core;

/// <summary>
/// What makes a cup side play like itself, built only from what the match already has: traits,
/// the CPU skill knobs (as multipliers), a favourite mishap and a home pitch. The names, kits and
/// jokes live in the renderer; this is the football.
/// </summary>
public sealed record TeamStyle
{
    /// <summary>Strikers who hit it harder (1 = as in any match, 2 = both).</summary>
    public int Bombers { get; init; } = 1;
    public int HardMen { get; init; } = 1;
    /// <summary>null = the usual chance; true/false = always/never a butterfingers keeper.</summary>
    public bool? Butterfingers { get; init; }
    public float Pace { get; init; } = 1f;
    public float Accel { get; init; } = 1f;
    public float Think { get; init; } = 1f;
    public float Aim { get; init; } = 1f;
    public float Save { get; init; }
    public float Tackle { get; init; } = 1f;
    /// <summary>The mishap that follows this side about (picked more often when they play).</summary>
    public MishapKind Favourite { get; init; }
    /// <summary>Their pitch: any match they play is played in this weather.</summary>
    public Weather? Home { get; init; }
}

/// <summary>A match of the cup: the two sides (team indices), the score and the penalties (0-0 if none).</summary>
public readonly record struct CupResult(int A, int B, int GoalsA, int GoalsB, int PensA, int PensB)
{
    public int Winner => GoalsA != GoalsB ? (GoalsA > GoalsB ? A : B) : (PensA > PensB ? A : B);
    public int Loser => Winner == A ? B : A;
}

public enum CupStatus { Playing, Out, Won, Over }

/// <summary>
/// COPPA DELLE SCHIAPPE: eight made-up sides, straight knockout (quarter-finals, semi-finals, final).
/// The player picks a side; the other matches of each round are made up on the spot. A draw goes
/// straight to penalties. Saved after every match (see <see cref="Serialize"/>): leave it between
/// matches and TOURNAMENT picks it up again; walk off during a match and it is lost 0-3. One appeal (the
/// "ricorso al TAR") per cup replays a lost match.
/// </summary>
public sealed class Cup
{
    public const int Size = 8;
    public const int Matches = Size - 1;   // 4 quarter-finals, 2 semi-finals, the final

    /// <summary>
    /// The sides, in the renderer's order: 0 ATLETICO BAR SPORT, 1 DINAMO CONDOMINIO, 2 VIRTUS PENSIONATI,
    /// 3 SPORTING PALTA, 4 OLIMPIA TOSAERBA, 5 UNIONE PICCIONI, 6 FC SBROCCO, 7 POLISPORTIVA CUGINI.
    /// </summary>
    public static readonly TeamStyle[] Styles =
    [
        new() { Bombers = 2, Save = -0.04f },                                        // two strikers, nobody at the back
        new() { HardMen = 3, Tackle = 1.8f },                                        // tackles first, asks later
        new() { Pace = 0.88f, Accel = 0.85f, Think = 0.8f, Aim = 0.6f },             // slow, but they never miss
        new() { Home = Weather.Mud },                                                // the pitch nobody has fixed
        new() { Favourite = MishapKind.Mower },                                      // the groundsman is the chairman
        new() { Favourite = MishapKind.Pigeons },                                    // four hundred uninvited mascots
        new() { HardMen = 2, Tackle = 1.3f, Favourite = MishapKind.CoachRant },      // the coach banned for life (still coaching)
        new() { Butterfingers = true, Pace = 1.05f },                                // the keeper is the chairman's cousin
    ];

    /// <summary>Random, fixed for the cup: the renderer's roll of honour records each cup once.</summary>
    public int Id { get; private set; }
    public int Player { get; private set; }
    /// <summary>The draw: quarter-final k is Draw[2k] against Draw[2k+1].</summary>
    public int[] Draw { get; } = new int[Size];
    /// <summary>0 quarter-finals, 1 semi-finals, 2 final, 3 over.</summary>
    public int Round { get; private set; }
    public CupResult?[] Results { get; } = new CupResult?[Matches];
    public bool Appealed { get; private set; }
    public CupStatus Status { get; private set; }
    /// <summary>The player's last match (index into <see cref="Results"/>), -1 none.</summary>
    public int LastMatch { get; private set; } = -1;

    public static Cup New(int player, Random rng)
    {
        var cup = new Cup { Player = Math.Clamp(player, 0, Size - 1), Id = rng.Next(1, int.MaxValue) };
        for (int i = 0; i < Size; i++) cup.Draw[i] = i;
        rng.Shuffle(cup.Draw);
        return cup;
    }

    public static int RoundOf(int match) => match < 4 ? 0 : match < 6 ? 1 : 2;
    private static int FirstOf(int round) => round switch { 0 => 0, 1 => 4, _ => 6 };
    private static int CountOf(int round) => round switch { 0 => 4, 1 => 2, _ => 1 };

    /// <summary>The two sides of a match, or null while an earlier match that feeds it is unplayed.</summary>
    public (int A, int B)? Sides(int match)
    {
        if (match < 4) return (Draw[2 * match], Draw[2 * match + 1]);
        int f1 = match < 6 ? 2 * (match - 4) : 4, f2 = f1 + 1;
        if (Results[f1] is not { } r1 || Results[f2] is not { } r2) return null;
        return (r1.Winner, r2.Winner);
    }

    /// <summary>The player's match in the round being played (-1 if the cup is over for them).</summary>
    public int PlayerMatch
    {
        get
        {
            if (Status != CupStatus.Playing || Round > 2) return -1;
            for (int k = FirstOf(Round); k < FirstOf(Round) + CountOf(Round); k++)
                if (Sides(k) is { } s && (s.A == Player || s.B == Player)) return k;
            return -1;
        }
    }

    /// <summary>The side the player meets next, or -1.</summary>
    public int Opponent => PlayerMatch is var k && k >= 0 && Sides(k) is { } s ? (s.A == Player ? s.B : s.A) : -1;

    /// <summary>Quarter-finals one step easier than the CPU LEVEL, the semi-final at it, the final one step harder.</summary>
    public Difficulty DifficultyFor(Difficulty level) => (Difficulty)Math.Clamp((int)level + Round - 1, 0, (int)Difficulty.MegaHard);

    /// <summary>
    /// The player's match is over: record it (goals and penalties from the player's side), make up the
    /// rest of the round, and move on (or out).
    /// </summary>
    public void Record(int goalsFor, int goalsAgainst, int pensFor, int pensAgainst, Random rng)
    {
        int k = PlayerMatch;
        if (k < 0) return;
        var (a, b) = Sides(k)!.Value;
        bool home = a == Player;
        Results[k] = home ? new CupResult(a, b, goalsFor, goalsAgainst, pensFor, pensAgainst)
                          : new CupResult(a, b, goalsAgainst, goalsFor, pensAgainst, pensFor);
        LastMatch = k;
        for (int m = FirstOf(Round); m < FirstOf(Round) + CountOf(Round); m++)
            if (Results[m] == null && Sides(m) is { } s) Results[m] = Simulate(s.A, s.B, rng);
        if (Results[k]!.Value.Winner != Player) { Status = CupStatus.Out; return; }
        Round++;
        if (Round > 2) Status = CupStatus.Won;
    }

    /// <summary>RICORSO AL TAR: the lost match is wiped and played again. Once per cup.</summary>
    public bool CanAppeal => Status == CupStatus.Out && !Appealed && LastMatch >= 0;

    public void Appeal()
    {
        if (!CanAppeal) return;
        Results[LastMatch] = null;
        Appealed = true;
        Status = CupStatus.Playing;
    }

    /// <summary>Out and gone back to the menu: the next TORNEO starts a new cup.</summary>
    public void Close()
    {
        if (Status == CupStatus.Out) Status = CupStatus.Over;
    }

    /// <summary>A match nobody watches: a few goals at random, a draw settled on penalties.</summary>
    public static CupResult Simulate(int a, int b, Random rng)
    {
        int ga = Goals(rng), gb = Goals(rng), pa = 0, pb = 0;
        if (ga == gb)
        {
            for (int i = 0; i < 5; i++) { pa += rng.NextSingle() < 0.75f ? 1 : 0; pb += rng.NextSingle() < 0.75f ? 1 : 0; }
            while (pa == pb) { pa += rng.NextSingle() < 0.75f ? 1 : 0; pb += rng.NextSingle() < 0.75f ? 1 : 0; }
        }
        return new CupResult(a, b, ga, gb, pa, pb);
    }

    private static int Goals(Random rng)
    {
        // Roughly Poisson with a mean of 1.4: 0 a quarter of the time, 4 or more rarely.
        double l = Math.Exp(-1.4), p = 1.0;
        int k = 0;
        do { k++; p *= rng.NextDouble(); } while (p > l && k < 7);
        return k - 1;
    }
    // ------------------------------------------------------------------ save

    private const string Version = "1";

    /// <summary>One line for localStorage: version|id|player|draw|round|appealed|status|last|results.</summary>
    public string Serialize()
    {
        var sb = new StringBuilder();
        sb.Append(Version).Append('|').Append(Id).Append('|').Append(Player).Append('|')
          .Append(string.Join(',', Draw)).Append('|').Append(Round).Append('|').Append(Appealed ? 1 : 0).Append('|')
          .Append((int)Status).Append('|').Append(LastMatch).Append('|');
        sb.Append(string.Join(';', Results.Select(r => r is { } x ? $"{x.A},{x.B},{x.GoalsA},{x.GoalsB},{x.PensA},{x.PensB}" : "-")));
        return sb.ToString();
    }

    /// <summary>The cup a save describes, or null if the save is missing, stale or does not add up.</summary>
    public static Cup? Parse(string? s)
    {
        if (string.IsNullOrEmpty(s)) return null;
        try
        {
            var f = s.Split('|');
            if (f.Length != 9 || f[0] != Version) return null;
            int I(string x) => int.Parse(x, CultureInfo.InvariantCulture);
            var cup = new Cup { Id = I(f[1]), Player = I(f[2]), Round = I(f[4]), Appealed = f[5] == "1", Status = (CupStatus)I(f[6]), LastMatch = I(f[7]) };
            var draw = f[3].Split(',').Select(I).ToArray();
            if (draw.Length != Size || draw.Distinct().Count() != Size || draw.Any(t => t < 0 || t >= Size)) return null;
            draw.CopyTo(cup.Draw, 0);
            if (cup.Player < 0 || cup.Player >= Size || cup.Round < 0 || cup.Round > 3 || !Enum.IsDefined(cup.Status)) return null;
            if (cup.LastMatch < -1 || cup.LastMatch >= Matches) return null;
            var rs = f[8].Split(';');
            if (rs.Length != Matches) return null;
            for (int k = 0; k < Matches; k++)
            {
                if (rs[k] == "-") continue;
                var v = rs[k].Split(',').Select(I).ToArray();
                if (v.Length != 6 || cup.Sides(k) is not { } sides || sides != (v[0], v[1])) return null;
                if (v.Skip(2).Any(x => x < 0 || x > 99) || (v[2] == v[3] && v[4] == v[5])) return null;
                cup.Results[k] = new CupResult(v[0], v[1], v[2], v[3], v[4], v[5]);
            }
            return cup;
        }
        catch (FormatException) { return null; }
        catch (OverflowException) { return null; }
    }
}
