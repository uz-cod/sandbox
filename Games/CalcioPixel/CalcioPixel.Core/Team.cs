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
        Players = new Player[Formation442.Length];
        for (int i = 0; i < Players.Length; i++)
            Players[i] = new Player(this, i, Numbers[i], Formation442[i]);
    }

    public int Id { get; }
    public string Name { get; }
    public Player[] Players { get; }
    public Team Opponent { get; internal set; } = null!;
    public HumanController? Human { get; internal set; }

    /// <summary>True when this team attacks the goal at the top of the screen (Y = -HalfLength).</summary>
    public bool AttacksUp;
    public int Score;

    public Player Keeper => Players[0];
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
