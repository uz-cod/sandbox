using System.Numerics;

namespace CalcioPixel.Core;

/// <summary>
/// Showpiece finishes: what the man on the end of a team-mate's pass or cross does if you swipe (or press
/// fire) just before the ball reaches him, picked by where it arrives: height, distance, and whether it
/// comes from the side or over his shoulder with his back to goal.
/// </summary>
public enum FlairKind { None, Bicycle, DivingHeader, Scissor, SlideFinish, FirstTime, JumpHeader }

public sealed partial class Match
{
    /// <summary>Only near the opponents' goal: a showpiece is a finish, not a way of passing.</summary>
    public const float FlairRange = 32f;
    /// <summary>A swipe this long before the ball arrives books the move (the player waits for the ball).</summary>
    public const float FlairArmTime = 0.6f;
    /// <summary>After an ordinary first touch, a swipe within this window still strikes it first time.</summary>
    public const float FlairAfterGain = 0.3f;

    /// <summary>Seconds of slow motion left (the host runs the game slower while it is above 0).</summary>
    public float SlowMo { get; private set; }
    /// <summary>The last showpiece, where the ball was struck, and how long ago (for the burst of light).</summary>
    public FlairKind LastFlair { get; private set; }
    public Vector3 FlairSpot { get; private set; }
    public float FlairAge { get; private set; } = 99f;
    /// <summary>KickId of the last showpiece strike: the keeper is less likely to hold it.</summary>
    private int _flairKick = -1;
    public const float FlairSaveMalus = 0.3f;

    private static float FlairDuration(FlairKind k) => k switch
    {
        FlairKind.Bicycle => 1.0f,
        FlairKind.DivingHeader => 0.9f,
        FlairKind.Scissor => 0.75f,
        FlairKind.SlideFinish => 0.7f,
        FlairKind.FirstTime => 0.35f,
        _ => 0.6f,
    };

    /// <summary>Animation stage 0-3 of a player doing a showpiece (for the renderer).</summary>
    public static int FlairStage(Player p) =>
        Math.Min(3, (int)(4f * p.StateTimer / FlairDuration(p.Flair)));

    private void TickFlair()
    {
        if (SlowMo > 0f) SlowMo = MathF.Max(0f, SlowMo - Dt);
        FlairAge += Dt;
    }

    /// <summary>A loose ball from a team-mate, in shooting range, and the player free to go for it.</summary>
    private bool CanFlair(Player p) =>
        Restart == RestartKind.None && Phase == MatchPhase.Play && Ball.Owner == null && !Ball.InHands
        && p.State == PlayerState.Normal && p.NoTouch <= 0f && p.Stun <= 0f && !p.IsKeeper
        && Ball.LastTouch is { } l && l.Team == p.Team && l != p
        && Vector2.Distance(p.Pos, p.Team.OppGoal) < FlairRange;

    /// <summary>
    /// What can be done with the ball as it comes now, or None (not yet / not possible). A ball passing
    /// right by is struck where it is (volley, scissor kick, bicycle kick, header); one passing a couple
    /// of metres off is met with a dive or a slide towards the point where it goes by.
    /// </summary>
    private FlairKind PickFlair(Player p, out Vector2 meet)
    {
        Vector2 rel = p.Pos - Ball.Pos;
        float d = rel.Length(), z = Ball.Z;
        Vector2 v = Ball.Vel;
        float v2 = v.LengthSquared();
        float tc = v2 > 1f ? Math.Clamp(Vector2.Dot(rel, v) / v2, 0f, 0.6f) : 0f;
        meet = Ball.Pos + v * tc;
        float cpa = Vector2.Distance(meet, p.Pos);
        float zc = MathF.Max(0f, z + Ball.Vz * tc - 0.5f * Ball.Gravity * tc * tc);

        Vector2 toGoal = Vec.NormOr(p.Team.OppGoal - p.Pos, Vector2.UnitY);
        float goalward = Vector2.Dot(Vec.NormOr(v, -rel), toGoal);

        if (cpa < 1.25f || d < 1.35f)
        {
            if (d > 1.35f) return FlairKind.None;   // coming straight at him: wait for it
            meet = Ball.Pos;
            if (z < 0.5f) return FlairKind.FirstTime;
            if (z < 1.3f) return MathF.Abs(goalward) < 0.6f && z > 0.6f ? FlairKind.Scissor : FlairKind.FirstTime;
            if (z < 2.8f) return goalward > 0.25f && z < 2.45f ? FlairKind.Bicycle : FlairKind.JumpHeader;
            return FlairKind.None;
        }
        if (cpa < 3.6f && tc < 0.32f)
        {
            if (zc < 0.35f) return FlairKind.SlideFinish;
            if (zc < 1.3f) return FlairKind.DivingHeader;
        }
        return FlairKind.None;
    }

    /// <summary>
    /// A swipe or a fire press without the ball. Returns true if it started (or booked) a showpiece;
    /// false leaves the press to the ordinary volley / tackle / change of player.
    /// </summary>
    private bool TryFlair(Player p, HumanController c, Vector2 aim)
    {
        if (!CanFlair(p) || Ball.Speed < 3f) return false;
        bool coming = Vector2.Dot(Ball.Vel, p.Pos - Ball.Pos) > 0f;
        var kind = PickFlair(p, out var meet);
        if (kind != FlairKind.None)
        {
            StartFlair(p, kind, aim, meet);
            return true;
        }
        if (!coming || Vector2.Distance(p.Pos, Ball.Pos) > Ball.Speed * (FlairArmTime + 0.3f) + 3f) return false;
        c.FlairArm = FlairArmTime;
        c.FlairDir = aim;
        return true;
    }

    /// <summary>Every tick of the controlled player: a booked move goes off as soon as the ball allows it.</summary>
    private void UpdateFlairArm(Player p, HumanController c)
    {
        if (c.FlairArm <= 0f) return;
        c.FlairArm -= Dt;
        if (!CanFlair(p))
        {
            if (Ball.Owner != null || Restart != RestartKind.None) c.FlairArm = 0f;
            return;
        }
        var kind = PickFlair(p, out var meet);
        if (kind == FlairKind.None) return;
        c.FlairArm = 0f;
        StartFlair(p, kind, c.FlairDir, meet);
    }

    /// <summary>A swipe with the ball just after an ordinary first touch from a pass: strike it first time.</summary>
    private bool TryFirstTimeAfterGain(Player p, HumanController c, Vector2 aim)
    {
        if (c.SinceGain > FlairAfterGain || !c.GainFromPass || Restart != RestartKind.None || Ball.InHands) return false;
        if (Vector2.Distance(p.Pos, p.Team.OppGoal) >= FlairRange) return false;
        c.GainFromPass = false;
        StartFlair(p, FlairKind.FirstTime, aim, Ball.Pos);
        return true;
    }

    private void StartFlair(Player p, FlairKind kind, Vector2 aim, Vector2 meet)
    {
        p.SetState(PlayerState.Flair);
        p.Flair = kind;
        p.FlairAim = Vec.NormOr(aim, Vec.NormOr(p.Team.OppGoal - p.Pos, Vector2.UnitY));
        p.FlairPending = true;
        Vector2 to = Vec.NormOr(meet - p.Pos, p.Facing);
        p.Facing = Vec.NormOr(Ball.Pos - p.Pos, to);
        switch (kind)
        {
            case FlairKind.SlideFinish:
                p.Facing = to;
                p.Vel = to * 12f;
                break;
            case FlairKind.DivingHeader:
                p.Facing = to;
                p.Vel = to * 10f;
                break;
            default:
                p.Vel *= 0.3f;
                break;
        }
        SlowMo = 0.45f;
        TryFlairContact(p);
    }

    /// <summary>The state update of a player in the middle of a showpiece.</summary>
    private void UpdateFlairPlayer(Player p)
    {
        float damp = p.Flair is FlairKind.SlideFinish or FlairKind.DivingHeader ? 2.5f : 8f;
        p.Vel *= MathF.Max(0f, 1f - damp * Dt);
        if (p.FlairPending)
        {
            TryFlairContact(p);
            if (p.FlairPending && p.StateTimer > 0.45f) p.FlairPending = false;   // missed it
        }
        if (p.StateTimer > FlairDuration(p.Flair))
        {
            p.Flair = FlairKind.None;
            p.SetState(PlayerState.Normal);
            p.NoTouch = MathF.Max(p.NoTouch, 0.15f);
        }
        Integrate(p);
    }

    private void TryFlairContact(Player p)
    {
        if (Ball.Owner != null || Ball.InHands || Restart != RestartKind.None) { p.FlairPending = false; return; }
        float h = Vector2.Distance(p.Pos + p.Facing * 0.3f, Ball.Pos), z = Ball.Z;
        bool hit = p.Flair switch
        {
            FlairKind.SlideFinish => z < 0.6f && h < 1.0f,
            FlairKind.DivingHeader => z < 1.5f && h < 1.0f,
            FlairKind.FirstTime => z < 1.3f && h < 1.5f,
            FlairKind.Scissor => z is > 0.3f and < 1.7f && h < 1.5f,
            FlairKind.Bicycle => z is > 1.0f and < 2.9f && h < 1.7f,
            FlairKind.JumpHeader => z is > 0.9f and < 3.0f && h < 1.8f,
            _ => false,
        };
        if (hit) FlairShot(p);
    }

    /// <summary>
    /// The strike: towards the goal, on the side the swipe points to (where its line meets the goal
    /// line, kept inside the posts, with a little scatter), hard, and lifted just enough to arrive at the
    /// height the move wants (headers bounce down, volleys fly in at mid height).
    /// </summary>
    private void FlairShot(Player p)
    {
        p.FlairPending = false;
        var kind = p.Flair;
        Vector2 from = Ball.Pos, goal = p.Team.OppGoal, a = p.FlairAim;
        float dy = goal.Y - from.Y;
        float tx = MathF.Sign(a.Y) == MathF.Sign(dy) && MathF.Abs(a.Y) > 0.2f
            ? from.X + a.X / a.Y * dy
            : -MathF.Sign(from.X == 0f ? 1f : from.X) * 2.4f;   // swiped any old way: the far post
        tx = Math.Clamp(tx, -2.9f, 2.9f) + (_rng.NextSingle() - 0.5f) * 1.2f;
        // A showpiece is placed: if the line runs straight at the keeper (often off his line to meet the
        // cross), it goes past him on the other side instead, still inside the posts.
        var k = p.Team.Opponent.Keeper;
        float kt = (k.Pos.Y - from.Y) / dy;
        if (kt is > 0f and < 1f)
        {
            float lineX = from.X + (tx - from.X) * kt;
            float off = lineX - k.Pos.X;
            if (MathF.Abs(off) < 1.1f)
            {
                float side = off != 0f ? MathF.Sign(off) : (tx >= 0f ? 1f : -1f);
                float need = k.Pos.X + side * 1.3f;                    // pass him by this much...
                float tNeed = from.X + (need - from.X) / kt;           // ...which means aiming here
                tx = Math.Clamp(tNeed, -3.2f, 3.2f);
            }
        }
        Vector2 target = new(tx, goal.Y);

        Vector2 dir = Vec.NormOr(target - from, Vec.NormOr(goal - from, Vector2.UnitY));

        (float speed, float zt) = kind switch
        {
            FlairKind.Bicycle => (25f, 1.5f),
            FlairKind.DivingHeader => (21f, 0.5f),
            FlairKind.Scissor => (28f, 1.2f),
            FlairKind.SlideFinish => (19f, 0.2f),
            FlairKind.FirstTime => (30f, 0.9f),
            _ => (22f, 0.6f),
        };
        float dist = Vector2.Distance(from, target);
        float t = dist / (speed * (1f - 0.5f * Ball.AirDrag * dist / speed));
        float vz = (zt - Ball.Z + 0.5f * Ball.Gravity * t * t) / t;

        FlairSpot = new Vector3(from, Ball.Z);
        KickBall(p, dir * speed, vz, 0f, null);
        if (Ball.Owner != null || Ball.LastTouch != p) return;   // burnt by the fireball
        LastFlair = kind;
        FlairAge = 0f;
        _flairKick = Ball.KickId;
        ShowMessage(kind switch
        {
            FlairKind.Bicycle => MatchMessage.Bicycle,
            FlairKind.DivingHeader => MatchMessage.DivingHeader,
            FlairKind.Scissor => MatchMessage.Scissor,
            FlairKind.SlideFinish => MatchMessage.SlideFinish,
            FlairKind.FirstTime => MatchMessage.FirstTime,
            _ => MatchMessage.JumpHeader,
        }, 1.6f);
        Events |= Sfx.Flair;
    }

    /// <summary>
    /// Debug / preview: a team-mate plays the ball in so that it arrives at the striker as a given
    /// showpiece needs, and the move is booked as if swiped towards goal.
    /// </summary>
    private void DebugFlair(string what)
    {
        if (Restart != RestartKind.None) ForceOpenPlay();
        var t = Teams[0];
        var c = t.Human;
        if (c == null) return;
        float gs = MathF.Sign(t.OppGoal.Y);
        Vector2 G(float x, float fromGoal) => new(x, t.OppGoal.Y - gs * fromGoal);

        var striker = t.Players[9];
        var passer = t.Players[7];
        foreach (var q in t.Players) if (q != striker && q != passer && !q.IsKeeper) q.Pos = new Vector2(q.Pos.X * 0.5f, -gs * 5f);
        foreach (var q in t.Opponent.Players)
            if (!q.IsKeeper) q.Pos = new Vector2(q.Pos.X < 0 ? -26f : 26f, t.OppGoal.Y - gs * (8f + 3f * (q.Slot % 4)));
        t.Opponent.Keeper.Pos = G(0f, 1.2f);
        t.Opponent.Keeper.Vel = Vector2.Zero;

        // (striker, ball from, where it should reach and at what height, flight time)
        (Vector2 s, Vector2 from, Vector2 to, float zt, float time) = what switch
        {
            "bicycle" => (G(-1f, 10f), G(-3f, 34f), G(-1f, 10.6f), 1.8f, 1.4f),
            "diving" => (G(0f, 11.8f), G(24f, 5f), G(-4f, 9.5f), 0.7f, 1.0f),
            "scissor" => (G(1f, 12f), G(-26f, 6f), G(1f, 12.4f), 0.95f, 1.1f),
            "slide" => (G(-1f, 8.5f), G(16f, 0.8f), G(-3f, 6.8f), 0f, 0.9f),
            "firsttime" => (G(-2f, 17f), G(-14f, 34f), G(-2f, 17.6f), 0f, 1.1f),
            _ => (G(0f, 8f), G(-30f, 2f), G(0f, 8.4f), 2.2f, 1.25f),   // "header"
        };
        striker.Pos = s;
        striker.Vel = Vector2.Zero;
        striker.Facing = Vec.NormOr(from - s, Vector2.UnitY);
        striker.SetState(PlayerState.Normal);
        striker.NoTouch = 0f;
        passer.Pos = from - Vec.NormOr(to - from, Vector2.UnitY) * 0.6f;
        passer.Facing = Vec.NormOr(to - from, Vector2.UnitY);

        Ball.Place(from);
        Vector2 vel;
        float vz;
        if (zt <= 0f)
        {
            // Along the ground: start fast enough that friction brings it there in that time.
            float dist = Vector2.Distance(from, to);
            float v0 = (dist + 0.5f * Ball.Friction * time * time) / time;
            vel = Vec.NormOr(to - from, Vector2.UnitY) * v0;
            vz = 0f;
        }
        else
        {
            vel = (to - from) / (time * (1f - 0.5f * Ball.AirDrag * time));
            vz = (zt + 0.5f * Ball.Gravity * time * time) / time;
        }
        KickBall(passer, vel, vz, 0f, null);
        c.SwitchTo(striker);
        c.SinceSwitch = 0f;
        c.FlairArm = time + 0.3f;
        c.FlairDir = Vec.NormOr(new Vector2(s.X <= 0f ? 2.7f : -2.7f, t.OppGoal.Y) - s, Vector2.UnitY);   // swiped at a corner
    }
}
