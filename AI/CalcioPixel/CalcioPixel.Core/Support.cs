using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public sealed partial class Match
{
    /// <summary>How often a team-mate off the ball rethinks where to show for a pass, s.</summary>
    public const float SupportRethink = 0.45f;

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
        p.SupportFor = carrier;
        p.SupportTimer = SupportRethink;

        var t = p.Team;
        Vector2 fwd = Vec.NormOr(t.OppGoal - carrier.Pos, Vector2.UnitY);
        if (MathF.Abs(fwd.Y) < 0.5f) fwd = new Vector2(0f, MathF.Sign(t.OppGoal.Y));
        Vector2 side = Vec.Perp(fwd);

        Vector2 best = home;
        float bestScore = float.MinValue;
        for (int i = -2; i <= 2; i++)
        for (int j = -1; j <= 2; j++)
        {
            Vector2 c = home + side * (i * 3.5f) + fwd * (j * 4f);
            c = new Vector2(Math.Clamp(c.X, -HalfWidth + 1.5f, HalfWidth - 1.5f), Math.Clamp(c.Y, -HalfLength + 2f, HalfLength - 2f));
            float s = SupportScore(p, c, carrier, fwd) - 0.12f * Vector2.Distance(c, home);
            if (s > bestScore)
            {
                bestScore = s;
                best = c;
            }
        }
        p.SupportSpot = best;
        return best;
    }

    private float SupportScore(Player p, Vector2 c, Player carrier, Vector2 fwd)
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
        else if (d > 28f) score -= (d - 28f) * 0.5f;      // out of passing range

        foreach (var q in t.Players)
        {
            if (q == p || q == carrier || q.IsKeeper) continue;
            float dq = Vector2.Distance(q.Pos, c);
            if (dq < 7f) score -= (7f - dq) * 0.8f;       // two men in the same space
        }

        score += Math.Clamp(Vector2.Dot(c - carrier.Pos, fwd), -10f, 15f) * 0.1f;   // ahead of the ball is worth more
        return score;
    }
}
