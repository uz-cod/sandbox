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
    /// <summary>Within this distance of goal (you on the ball) the forwards attack the box.</summary>
    public const float BoxAttackRange = 40f;
    /// <summary>...and sprint there: faster than any defender, so they arrive first.</summary>
    public const float BoxRunSprint = 1.18f;

    /// <summary>You have the ball within <see cref="BoxAttackRange"/> of goal.</summary>
    private bool InFinalThird(Player carrier) => Vector2.Distance(carrier.Pos, carrier.Team.OppGoal) < BoxAttackRange;

    /// <summary>Box runners (forwards, and the far winger) in the final third: they head for a precise spot.</summary>
    private bool AttacksBox(Player p, Player carrier) =>
        InFinalThird(carrier) && (IsForward(p) || (IsWinger(p) && IsFarWinger(p, carrier)));

    private static bool IsFarWinger(Player p, Player carrier)
    {
        float s = carrier.Pos.X >= 0f ? 1f : -1f;
        return MathF.Sign(p.Team.SideX(p.Home.X)) != s;
    }

    /// <summary>
    /// The ball is at the feet of the player a human controls, in open play: his team-mates attack
    /// faster and with clear roles (see <see cref="AttackAnchor"/>).
    /// </summary>
    internal bool HumanOnBall(Team t) =>
        Restart == RestartKind.None && Ball.Owner is { } c && c.Team == t && t.Human?.Controlled == c && !Ball.InHands;

    /// <summary>
    /// A CPU side on the ball makes the same runs, as often as its level says (<see cref="Skill.Runs"/>):
    /// never on easy, now and then on normal, every time on hard. Rolled at each rethink.
    /// </summary>
    private bool CpuAttackRun(Team t)
    {
        float runs = SkillOf(t).Runs;
        if (t.Human != null || runs <= 0f) return false;
        return runs >= 1f || _rng.NextSingle() < runs;
    }

    /// <summary>How long the passer keeps going for the return ball, s.</summary>
    public const float GiveAndGoTime = 1.6f;

    /// <summary>
    /// A CPU side that builds its play (<see cref="Skill.Build"/>): having passed, the outfield player
    /// does not stand and watch, he sprints into the space ahead, on the far side from the receiver,
    /// for the one-two. Rolled per pass, so a good side does it most of the time.
    /// </summary>
    internal void GiveAndGo(Player from, Player to)
    {
        var t = from.Team;
        float build = SkillOf(t).Build;
        if (t.Human != null || from.IsKeeper || build < 0.1f || _rng.NextSingle() >= build * 3f) return;
        Vector2 fwd = Vec.NormOr(t.OppGoal - from.Pos, Vector2.UnitY);
        if (MathF.Abs(fwd.Y) < 0.5f) fwd = new Vector2(0f, MathF.Sign(t.OppGoal.Y));
        float side = MathF.Sign(from.Pos.X - to.Pos.X);
        if (side == 0f) side = _rng.NextSingle() < 0.5f ? -1f : 1f;
        Vector2 spot = from.Pos + fwd * 11f + new Vector2(side * 4f, 0f);
        spot = new Vector2(Math.Clamp(spot.X, -HalfWidth + 2f, HalfWidth - 2f), Math.Clamp(spot.Y, -HalfLength + 3f, HalfLength - 3f));
        from.SupportFor = to;
        from.SupportSpot = spot;
        from.SupportTimer = GiveAndGoTime;
        from.SupportBoost = true;
    }

    /// <summary>A team-mate of the carrier on one of those runs: he sprints (see AiPosition).</summary>
    internal bool OnAttackingRun(Player p) =>
        HumanOnBall(p.Team) || (p.SupportBoost && Restart == RestartKind.None && Ball.Owner is { } c && c.Team == p.Team && p.SupportFor == c);

    private static bool IsForward(Player p) => p.Home.Y >= 0.55f;
    private static bool IsWinger(Player p) => p.Home.Y is >= 0.35f and < 0.55f && MathF.Abs(p.Home.X) > 0.6f;

    /// <summary>
    /// With you on the ball each team-mate looks for space around a spot that depends on his role
    /// instead of his formation place:
    /// <list type="bullet">
    /// <item>the forward on the far side from the ball runs in behind, 15 m ahead of you towards goal;</item>
    /// <item>the forward on the ball's side comes towards you, 9 m to one side and a step ahead: the easy pass;</item>
    /// <item>the wingers bomb on down their touchline, 10 m further up than usual and at least 10 m ahead of you;</item>
    /// <item>everybody else steps up 4 m (the midfield follows, the back line pushes up).</item>
    /// </list>
    /// Within <see cref="BoxAttackRange"/> of goal the box is attacked instead: one forward to the near
    /// post, the other to the penalty spot, the far winger to the far post, all sprinting, so a cross
    /// or a cut-back finds somebody arriving: that is where the showpieces come from.
    /// </summary>
    private Vector2 AttackAnchor(Player p, Vector2 home, Player carrier, Vector2 fwd, Vector2 side)
    {
        var t = p.Team;
        float up = MathF.Sign(t.OppGoal.Y);
        Vector2 ClampIn(Vector2 v) => new(Math.Clamp(v.X, -HalfWidth + 2f, HalfWidth - 2f), Math.Clamp(v.Y, -HalfLength + 6f, HalfLength - 6f));
        Vector2 goal = t.OppGoal;
        float ballSide = carrier.Pos.X >= 0f ? 1f : -1f;
        Vector2 Out(float x, float metres) => new(goal.X + x, goal.Y - up * metres);
        if (InFinalThird(carrier) && IsWinger(p) && IsFarWinger(p, carrier))
            return Out(-ballSide * 7f, 8f);   // far post
        if (IsForward(p))
        {
            // Roles by side, so they stay put from one rethink to the next: the forward on the ball's
            // side takes the near post (or comes short), the other the penalty spot (or the run in behind).
            Player? other = null;
            foreach (var q in t.Players)
                if (q != p && q != carrier && IsForward(q) && q.State != PlayerState.Down && !q.InHole) { other = q; break; }
            float mySide = MathF.Sign(t.SideX(p.Home.X));
            bool ballSideMan = mySide == ballSide;
            if (InFinalThird(carrier))
                return other == null || ballSideMan ? Out(ballSide * 2.5f, 6.5f) : Out(-ballSide * 2f, 11f);   // near post / penalty spot
            bool deep = other == null || IsForward(carrier) || !ballSideMan;
            if (deep)
            {
                // In behind: towards goal, drifting to the middle so the through ball is on.
                Vector2 v = carrier.Pos + fwd * 15f;
                return ClampIn(new Vector2(v.X * 0.6f + MathF.Sign(t.SideX(p.Home.X)) * 3f, v.Y));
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
        bool boost = HumanOnBall(t) || CpuAttackRun(t);
        p.SupportBoost = boost;
        p.SupportFor = carrier;
        p.SupportTimer = boost ? HumanSupportRethink : SupportRethink;

        Vector2 fwd = Vec.NormOr(t.OppGoal - carrier.Pos, Vector2.UnitY);
        if (MathF.Abs(fwd.Y) < 0.5f) fwd = new Vector2(0f, MathF.Sign(t.OppGoal.Y));
        Vector2 side = Vec.Perp(fwd);
        float step = 1f;
        if (boost)
        {
            home = AttackAnchor(p, home, carrier, fwd, side);
            if (AttacksBox(p, carrier)) step = 0.35f;   // a precise run: only fine-tune the spot
        }

        Vector2 best = home;
        float bestScore = float.MinValue;
        for (int i = -2; i <= 2; i++)
        for (int j = -1; j <= 2; j++)
        {
            Vector2 c = home + side * (i * 3.5f * step) + fwd * (j * 4f * step);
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
