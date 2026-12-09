using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public sealed partial class Match
{
    /// <summary>How often a team-mate off the ball rethinks where to show for a pass, s.</summary>
    public const float SupportRethink = 0.45f;
    /// <summary>Same, but quicker, when the ball is at the feet of a player you control.</summary>
    public const float HumanSupportRethink = 0.3f;
    /// <summary>How much faster team-mates make their runs when you have the ball.</summary>
    public const float HumanSupportSprint = 1.12f;

    /// <summary>
    /// The ball is at the feet of the player a human controls, in open play: his team-mates attack
    /// faster and with clear roles (see <see cref="AttackAnchor"/>).
    /// </summary>
    internal bool HumanOnBall(Team t) =>
        Restart == RestartKind.None && Ball.Owner is { } c && c.Team == t && t.Human?.Controlled == c && !Ball.InHands;

    private static bool IsForward(Player p) => p.Home.Y >= 0.55f;
    private static bool IsWinger(Player p) => p.Home.Y is >= 0.35f and < 0.55f && MathF.Abs(p.Home.X) > 0.6f;

    /// <summary>
    /// With you on the ball each team-mate looks for space around a spot that depends on his role
    /// instead of his formation place:
    /// <list type="bullet">
    /// <item>the forward nearer goal runs in behind, 15 m ahead of you towards goal;</item>
    /// <item>the other forward comes towards you, 9 m to one side and a step ahead: the easy pass;</item>
    /// <item>the wingers bomb on down their touchline, 10 m further up than usual and at least 10 m ahead of you;</item>
    /// <item>everybody else steps up 4 m (the midfield follows, the back line pushes up).</item>
    /// </list>
    /// </summary>
    private Vector2 AttackAnchor(Player p, Vector2 home, Player carrier, Vector2 fwd, Vector2 side)
    {
        var t = p.Team;
        float up = MathF.Sign(t.OppGoal.Y);
        Vector2 ClampIn(Vector2 v) => new(Math.Clamp(v.X, -HalfWidth + 2f, HalfWidth - 2f), Math.Clamp(v.Y, -HalfLength + 6f, HalfLength - 6f));
        if (IsForward(p))
        {
            Player? other = null;
            foreach (var q in t.Players)
                if (q != p && q != carrier && IsForward(q) && q.State != PlayerState.Down && !q.InHole) { other = q; break; }
            bool deep = other == null
                        || Vector2.Distance(p.Pos, t.OppGoal) < Vector2.Distance(other.Pos, t.OppGoal) - 0.01f
                        || (MathF.Abs(Vector2.Distance(p.Pos, t.OppGoal) - Vector2.Distance(other.Pos, t.OppGoal)) < 0.01f && p.Slot < other.Slot);
            if (deep)
            {
                // In behind: towards goal, drifting to the middle so the through ball is on.
                Vector2 v = carrier.Pos + fwd * 15f;
                return ClampIn(new Vector2(v.X * 0.6f + MathF.Sign(p.Home.X) * 3f, v.Y));
            }
            // Come short, on his own side of the carrier.
            float sgn = MathF.Sign(Vector2.Dot(p.Pos - carrier.Pos, side));
            if (sgn == 0f) sgn = p.Home.X < 0f ? -1f : 1f;
            return ClampIn(carrier.Pos + side * (9f * sgn) + fwd * 2f);
        }
        if (IsWinger(p))
        {
            // Down the line, level with the deep forward's run if that is further on than his own place.
            float x = MathF.Sign(t.SideX(p.Home.X)) * (HalfWidth - 4f);
            float y = up > 0f ? MathF.Max(home.Y + 10f, carrier.Pos.Y + 10f) : MathF.Min(home.Y - 10f, carrier.Pos.Y - 10f);
            return ClampIn(new Vector2(x, y));
        }
        return ClampIn(home + new Vector2(0f, up * 4f));
    }

    /// <summary>
    /// Off the ball, with a team-mate on it: instead of standing on his formation spot, a player looks
    /// round it (a few metres either side, a little back or further forward) for the place where the
    /// carrier can see him: a clear line for the pass, nobody marking him, not on top of the carrier
    /// or of another team-mate, and a bit nearer goal if possible. Rethought every
    /// <see cref="SupportRethink"/> s, not every tick, so he moves with purpose instead of jittering.
    /// </summary>
    private Vector2 SupportSpot(Player p, Vector2 home, Player carrier)
    {
        if (p.SupportFor == carrier && p.SupportTimer > 0f)
        {
            p.SupportTimer -= Dt;
            return p.SupportSpot;
        }
        var t = p.Team;
        bool boost = HumanOnBall(t);
        p.SupportFor = carrier;
        p.SupportTimer = boost ? HumanSupportRethink : SupportRethink;

        Vector2 fwd = Vec.NormOr(t.OppGoal - carrier.Pos, Vector2.UnitY);
        if (MathF.Abs(fwd.Y) < 0.5f) fwd = new Vector2(0f, MathF.Sign(t.OppGoal.Y));
        Vector2 side = Vec.Perp(fwd);
        if (boost) home = AttackAnchor(p, home, carrier, fwd, side);

        Vector2 best = home;
        float bestScore = float.MinValue;
        for (int i = -2; i <= 2; i++)
        for (int j = -1; j <= 2; j++)
        {
            Vector2 c = home + side * (i * 3.5f) + fwd * (j * 4f);
            c = new Vector2(Math.Clamp(c.X, -HalfWidth + 1.5f, HalfWidth - 1.5f), Math.Clamp(c.Y, -HalfLength + 2f, HalfLength - 2f));
            float s = SupportScore(p, c, carrier, fwd, boost) - 0.12f * Vector2.Distance(c, home);
            if (s > bestScore)
            {
                bestScore = s;
                best = c;
            }
        }
        p.SupportSpot = best;
        return best;
    }

    private float SupportScore(Player p, Vector2 c, Player carrier, Vector2 fwd, bool boost = false)
    {
        var t = p.Team;
        float lane = 4f, free = 6f;
        foreach (var o in t.Opponent.Players)
        {
            if (o.State == PlayerState.Down || o.InHole) continue;
            lane = MathF.Min(lane, Vec.DistToSegment(o.Pos, carrier.Pos, c));
            free = MathF.Min(free, Vector2.Distance(o.Pos, c));
        }
        float score = 1.5f * lane + 0.8f * free;

        float d = Vector2.Distance(carrier.Pos, c);
        if (d < 7f) score -= (7f - d) * 1.5f;             // right on top of him: no use
        else if (d > (boost ? 34f : 28f)) score -= (d - (boost ? 34f : 28f)) * 0.5f;   // out of passing range (you can hit a long ball)

        foreach (var q in t.Players)
        {
            if (q == p || q == carrier || q.IsKeeper) continue;
            float dq = Vector2.Distance(q.Pos, c);
            if (dq < 7f) score -= (7f - dq) * 0.8f;       // two men in the same space
        }

        // Ahead of the ball is worth more (twice as much when you have it: get forward!).
        score += Math.Clamp(Vector2.Dot(c - carrier.Pos, fwd), -10f, 15f) * (boost ? 0.2f : 0.1f);
        return score;
    }
}
