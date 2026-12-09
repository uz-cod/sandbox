using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public sealed partial class Match
{
    /// <summary>A shot struck from this deep (0 = own goal line, 0.5 = halfway) becomes a long ball.</summary>
    public const float LongBallMaxDepth = 0.45f;
    /// <summary>The man it goes to is at least this far up the pitch from you, and within range.</summary>
    public const float LongBallMinAhead = 12f, LongBallMaxDist = 60f;

    /// <summary>
    /// A hard shot from your own half goes nowhere: instead the game plays a long ball to the team-mate
    /// up the pitch nearest to where you aimed and with the most room. Null (an ordinary shot / clearance)
    /// if nobody is there roughly in that direction.
    /// </summary>
    private Player? LongBallMate(Player p, Vector2 aim)
    {
        var t = p.Team;
        if (Restart != RestartKind.None || Ball.InHands || t.YToDepth(p.Pos.Y) > LongBallMaxDepth) return null;
        Vector2 fwd = new(0f, MathF.Sign(t.OppGoal.Y));
        Vector2 dir = Vec.NormOr(aim, fwd);
        Player? best = null;
        float bestScore = float.MinValue;
        foreach (var q in t.Players)
        {
            if (q == p || q.IsKeeper || q.InHole || q.State == PlayerState.Down || q.Stun > 0f) continue;
            Vector2 rel = q.Pos - p.Pos;
            float ahead = Vector2.Dot(rel, fwd), dist = rel.Length();
            if (ahead < LongBallMinAhead || dist > LongBallMaxDist) continue;
            float cos = Vector2.Dot(rel / dist, dir);
            if (cos < 0.3f) continue;   // only roughly where you aimed (within ~70 degrees)
            float free = 8f;
            foreach (var o in t.Opponent.Players)
                if (!o.InHole && o.State != PlayerState.Down) free = MathF.Min(free, Vector2.Distance(o.Pos, q.Pos));
            float score = 4f * cos + 0.6f * free + 0.05f * ahead;
            if (score > bestScore)
            {
                bestScore = score;
                best = q;
            }
        }
        return best;
    }

    /// <summary>
    /// High and soft, dropping a few metres in front of him on his way to goal, so he runs on to it
    /// (control jumps to him at once, like any pass of yours).
    /// </summary>
    private void LongBall(Player from, Player m)
    {
        Vector2 toGoal = Vec.NormOr(m.Team.OppGoal - m.Pos, Vector2.UnitY);
        float dist0 = Vector2.Distance(from.Pos, m.Pos);
        float v0 = Math.Clamp(12f + dist0 * 0.28f, 15f, 24f);
        Vector2 target = m.Pos + m.Vel * (0.8f * dist0 / v0) + toGoal * 3f;
        target = new Vector2(Math.Clamp(target.X, -HalfWidth + 2f, HalfWidth - 2f), Math.Clamp(target.Y, -HalfLength + 3f, HalfLength - 3f));
        Vector2 d = target - from.Pos;
        float dist = MathF.Max(d.Length(), 1f);
        float v = Math.Clamp(12f + dist * 0.28f, 15f, 24f);
        float k = Ball.AirDrag, f = MathF.Min(0.9f, k * dist / v);
        float tFlight = k > 0f ? -MathF.Log(1f - f) / k : dist / v;
        Vector2 dir = Vec.NormOr(d, from.Facing);
        from.Facing = dir;
        KickBall(from, dir * v, 0.5f * Ball.Gravity * tFlight, 0f, m);
    }
}
