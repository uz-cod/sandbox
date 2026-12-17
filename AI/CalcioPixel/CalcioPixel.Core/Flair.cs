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
    public const float FlairRange = 35f;
    /// <summary>A swipe this long before the ball arrives books the move (the player waits for the ball).</summary>
    public const float FlairArmTime = 0.6f;
    /// <summary>After an ordinary first touch, a swipe within this window still strikes it first time.</summary>
    public const float FlairAfterGain = 0.45f;

    /// <summary>Seconds of slow motion left (the host runs the game slower while it is above 0).</summary>
    public float SlowMo { get; private set; }
    /// <summary>The last showpiece, where the ball was struck, and how long ago (for the burst of light).</summary>
    public FlairKind LastFlair { get; private set; }
    public Vector3 FlairSpot { get; private set; }
    public float FlairAge { get; private set; } = 99f;
    /// <summary>KickId of the last showpiece strike: the keeper is less likely to hold it.</summary>
    private int _flairKick = -1;
    /// <summary>Taken off the keeper's chance of holding a showpiece (it is harder to read).</summary>
    public const float FlairSaveMalus = 0.45f;
    /// <summary>
    /// When the keeper fails to hold a showpiece, how often he still gets a hand to it (an ordinary
    /// shot: one in two). Simulated with the six showpieces, random keeper spot and aim: about 80%
    /// go in (bicycle and first-time, the far ones, 60%), against 26% for a plain shot from there.
    /// </summary>
    public const float FlairParry = 0.3f;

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
            return StrikeWhereItIs(z, goalward);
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
        // Booked: it waits until the ball gets here (an early swipe used to lapse on a long cross).
        float arrive = Vector2.Distance(p.Pos, Ball.Pos) / MathF.Max(Ball.Speed, 1f);
        c.FlairArm = Math.Clamp(arrive + 0.25f, FlairArmTime, 1.6f);
        c.FlairDir = aim;
        return true;
    }

    /// <summary>A CPU striker only tries a showpiece this close to goal (a human may from <see cref="FlairRange"/>).</summary>
    public const float AiFlairRange = 24f;
    private int _aiFlairKick = -1;
    private Player? _aiFlairPlayer;

    /// <summary>
    /// A CPU side (one without a human) goes for a showpiece too: when a team-mate's ball comes to one
    /// of its forwards just right (a cross, a ball over the top), he decides once per ball whether to
    /// try it, more often the higher the CPU level (<see cref="Skill.Flair"/>), and aims for the corner
    /// away from the keeper. Returns true if he started one.
    /// </summary>
    private static FlairKind StrikeWhereItIs(float z, float goalward) =>
        z < 0.5f ? FlairKind.FirstTime
        : z < 1.3f ? (MathF.Abs(goalward) < 0.6f && z > 0.6f ? FlairKind.Scissor : FlairKind.FirstTime)
        : z < 2.8f ? (goalward > 0.25f && z < 2.45f ? FlairKind.Bicycle : FlairKind.JumpHeader)
        : FlairKind.None;

    private bool TryAiFlair(Player p)
    {
        if (p.Team.Human != null || !CanFlair(p) || Ball.Speed < 3f) return false;
        if (Vector2.Distance(p.Pos, p.Team.OppGoal) > AiFlairRange) return false;
        var kind = PickFlair(p, out var meet);
        // The CPU controls a team-mate's ball a touch further out than a showpiece starts (see
        // ControlReach): at that first touch it may still strike it where it is instead.
        if (kind == FlairKind.None && Vector2.Distance(p.Pos, Ball.Pos) < 1.5f)
        {
            meet = Ball.Pos;
            Vector2 toGoal = Vec.NormOr(p.Team.OppGoal - p.Pos, Vector2.UnitY);
            kind = StrikeWhereItIs(Ball.Z, Vector2.Dot(Vec.NormOr(Ball.Vel, Ball.Pos - p.Pos), toGoal));
        }
        if (kind == FlairKind.None) return false;
        // One roll per ball and player: decided "no", he just plays it as usual.
        if (_aiFlairKick == Ball.KickId && _aiFlairPlayer == p) return false;
        _aiFlairKick = Ball.KickId;
        _aiFlairPlayer = p;
        // A plain first-time shot of a rolling ball is not much of a show: those go for it less often.
        float chance = SkillOf(p.Team).Flair * (kind == FlairKind.FirstTime && !Ball.Airborne ? 0.4f : 1f);
        if (_rng.NextSingle() >= chance) return false;
        var keeper = p.Team.Opponent.Keeper;
        float side = keeper.Pos.X >= 0f ? -1f : 1f;
        Vector2 aim = Vec.NormOr(new Vector2(side * (Pitch.GoalHalfWidth - 0.8f), p.Team.OppGoal.Y) - Ball.Pos, Vector2.UnitY);
        StartFlair(p, kind, aim, meet);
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

    /// <summary>
    /// A showpiece is on for the player <paramref name="t"/>'s human controls right now: a swipe (or
    /// fire) would book or strike one. The renderer makes his ring flash gold, so you know when.
    /// </summary>
    public bool FlairReady(Team t)
    {
        var c = t.Human;
        if (c?.Controlled is not { } p) return false;
        if (c.FlairArm > 0f) return true;
        if (Ball.Owner == p)
            return c.SinceGain <= FlairAfterGain && c.GainFromPass && Restart == RestartKind.None && !Ball.InHands
                   && Vector2.Distance(p.Pos, t.OppGoal) < FlairRange;
        if (!CanFlair(p) || Ball.Speed < 3f) return false;
        if (PickFlair(p, out _) != FlairKind.None) return true;
        return Vector2.Dot(Ball.Vel, p.Pos - Ball.Pos) > 0f
               && Vector2.Distance(p.Pos, Ball.Pos) <= Ball.Speed * (FlairArmTime + 0.3f) + 3f;
    }

    // ------------------------------------------------------------------ crosses

    private Vector2 _crossTarget;
    private int _crossKick = -1;

    /// <summary>
    /// Your pass from out wide in the last 36 m to a team-mate in the box is a cross: in the air,
    /// arriving at his height (from knee to above the head) just ahead of him, so he can meet it with a
    /// volley, a scissor kick, a header or a diving header.
    /// </summary>
    private bool IsCross(Player from, Player to)
    {
        if (Restart != RestartKind.None) return false;
        float gy = from.Team.OppGoal.Y;
        bool wide = MathF.Abs(from.Pos.X) > Pitch.BoxHalfWidth - 3f && MathF.Abs(gy - from.Pos.Y) < 36f;
        bool inBox = MathF.Abs(to.Pos.X) < Pitch.BoxHalfWidth && MathF.Abs(gy - to.Pos.Y) < Pitch.BoxDepth + 2f;
        return wide && inBox;
    }

    internal void Cross(Player from, Player to)
    {
        Vector2 toGoal = Vec.NormOr(to.Team.OppGoal - to.Pos, Vector2.UnitY);
        float dist0 = Vector2.Distance(from.Pos, to.Pos);
        // Just ahead of him, where his run takes him, a step towards goal.
        Vector2 target = to.Pos + to.Vel * MathF.Min(0.6f, dist0 / 20f) + toGoal * 1f;
        Vector2 d = target - from.Pos;
        float dist = MathF.Max(d.Length(), 1f);
        float v = Math.Clamp(13f + dist * 0.35f, 15f, 25f);
        // Air drag slows it on the way: time to cover dist is -ln(1 - k dist / v) / k.
        float k = Ball.AirDrag, f = MathF.Min(0.9f, k * dist / v);
        float tFlight = k > 0f ? -MathF.Log(1f - f) / k : dist / v;
        if (f >= 0.9f) v = k * dist / 0.9f;
        float h = 0.7f + 1.6f * _rng.NextSingle();   // knee height to over the head
        float vz = (h + 0.5f * Ball.Gravity * tFlight * tFlight) / tFlight;
        from.Facing = Vec.NormOr(d, from.Facing);
        KickBall(from, Vec.NormOr(d, from.Facing) * v, vz, 0f, to);
        _crossTarget = target;
        _crossKick = Ball.KickId;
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
        Events |= Sfx.Flair;
        BuzzIfHuman(p, Haptic.Flair);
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
