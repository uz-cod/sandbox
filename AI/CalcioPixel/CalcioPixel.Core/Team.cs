using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public sealed class Team
{
    /// <summary>4-4-2: keeper, back four, midfield four, two strikers. (X, depth) in the team's frame.</summary>
    private static readonly Vector2[] Formation442 =
    [
        new(0f, 0.02f),
        new(-0.75f, 0.20f), new(-0.27f, 0.17f), new(0.27f, 0.17f), new(0.75f, 0.20f),
        new(-0.75f, 0.42f), new(-0.25f, 0.38f), new(0.25f, 0.38f), new(0.75f, 0.42f),
        new(-0.22f, 0.60f), new(0.22f, 0.62f),
    ];

    private static readonly int[] Numbers = [1, 2, 5, 4, 3, 7, 8, 6, 11, 9, 10];

    public Team(int id, string name, bool attacksUp)
    {
        Id = id;
        Name = name;
        AttacksUp = attacksUp;
        Roster = new Player[Formation442.Length];
        for (int i = 0; i < Roster.Length; i++)
            Roster[i] = new Player(this, i, Numbers[i], Formation442[i]);
        Players = Roster;
    }

    public int Id { get; }
    public string Name { get; }
    /// <summary>All eleven, in formation order (slot 0 = keeper), sent off or not.</summary>
    public Player[] Roster { get; }

    /// <summary>The players still on the pitch. Same order as <see cref="Roster"/> until someone is sent off.</summary>
    public Player[] Players { get; private set; }
    public Team Opponent { get; internal set; } = null!;
    public HumanController? Human { get; internal set; }

    /// <summary>True when this team attacks the goal at the top of the screen (Y = -HalfLength).</summary>
    public bool AttacksUp;
    public int Score;

    public Player Keeper => Roster[0];

    /// <summary>The player in a formation slot or, if that player was sent off, the last outfield player still on.</summary>
    public Player Slot(int slot)
    {
        var p = Roster[slot];
        return p.SentOff || p.IsCone ? Players.LastOrDefault(x => !x.IsKeeper) ?? Keeper : p;
    }

    /// <summary>Training cones: outfield players turned into fixed obstacles (not in <see cref="Players"/>).</summary>
    public Player[] Cones { get; private set; } = [];

    internal void SendOff(Player p)
    {
        p.SentOff = true;
        Refresh();
    }

    /// <summary>Substitutes used (they come on after a stretcher).</summary>
    public int SubsUsed;

    internal void BringBack(Player p)
    {
        p.SentOff = false;
        Refresh();
    }

    internal void MakeCones(IReadOnlyList<Vector2> spots)
    {
        for (int i = 1; i < Roster.Length; i++)
        {
            var p = Roster[i];
            p.IsCone = true;
            p.ConePos = p.Pos = spots[(i - 1) % spots.Count];
            p.Vel = Vector2.Zero;
        }
        Refresh();
    }

    /// <summary>Training free kicks: these cones get up and stand in the wall.</summary>
    internal void Uncone(IEnumerable<Player> men)
    {
        foreach (var p in men) p.IsCone = false;
        Refresh();
    }

    private void Refresh()
    {
        Players = Roster.Where(x => !x.SentOff && !x.IsCone).ToArray();
        Cones = Roster.Where(x => x.IsCone).ToArray();
    }
    public Vector2 OwnGoal => new(0, AttacksUp ? HalfLength : -HalfLength);
    public Vector2 OppGoal => new(0, AttacksUp ? -HalfLength : HalfLength);

    public float DepthToY(float depth) =>
        AttacksUp ? HalfLength - depth * 2f * HalfLength : -HalfLength + depth * 2f * HalfLength;

    public float YToDepth(float y) =>
        AttacksUp ? (HalfLength - y) / (2f * HalfLength) : (y + HalfLength) / (2f * HalfLength);

    /// <summary>Converts a team-relative X (left back is negative) to world X.</summary>
    public float SideX(float x) => AttacksUp ? x : -x;

    public bool InOwnBox(Vector2 p)
    {
        float d = YToDepth(p.Y) * 2f * HalfLength;
        return MathF.Abs(p.X) < BoxHalfWidth && d < BoxDepth && d > -GoalDepth;
    }
}
