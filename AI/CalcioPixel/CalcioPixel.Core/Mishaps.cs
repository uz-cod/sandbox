using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public enum MishapKind { None, Dog, Burst, RefKo, Mower, Pigeons, CoachRant, Hole, FireBall }

/// <summary>Someone (or something) walking about: where, which way, how far it has walked (legs).</summary>
public sealed class Walker
{
    public Vector2 Pos, Facing = new(0f, 1f);
    public float Walk;
    /// <summary>It moved this tick (the legs only move then).</summary>
    public bool Moving;

    public Walker(Vector2 at) => Pos = at;

    /// <summary>Steps towards <paramref name="target"/>; true once there.</summary>
    public bool MoveTo(Vector2 target, float speed, float dt)
    {
        Vector2 d = target - Pos;
        float dist = d.Length(), step = speed * dt;
        if (dist <= step)
        {
            Moving = dist > 1e-4f;
            Pos = target;
            return true;
        }
        Facing = d / dist;
        Pos += Facing * step;
        Walk += step;
        Moving = true;
        return false;
    }

    public void Look(Vector2 at) => Facing = Vec.NormOr(at - Pos, Facing);
    public float FrameWalk => Moving ? Walk : 0f;
}

/// <summary>A sprite that is not a player: what the renderer needs (see <see cref="RenderLayout.FlagActor"/>).</summary>
public readonly record struct Sprite(Vector2 Pos, Vector2 Facing, float Walk, int Kind, double Team = 0, int Number = 0, bool Flag = false, int Phase = 0, int Stage = 0);

public enum RefereeState { Normal, Down, Dizzy, Pointing }

/// <summary>The man in black: follows play from a diagonal, shows the cards, stays out of the way.</summary>
public sealed class Referee
{
    public readonly Walker W = new(new Vector2(-8f, 3f));
    public RefereeState State;
    /// <summary>A gag is moving him: the normal positioning is off.</summary>
    public bool Held;
}

public enum CoachMood { Calm, Joy, Rage, Shout }

/// <summary>A coach in his technical area on the touchline: shouts, jumps for joy, stamps on his jacket.</summary>
public sealed class Coach(Team team)
{
    public Team Team { get; } = team;
    public readonly Walker W = new(new Vector2(-HalfWidth - 3f, 0f));
    public CoachMood Mood;
    public float MoodTime, Pace;
    /// <summary>A gag is moving him (he has stormed onto the pitch): his usual pacing is off.</summary>
    public bool Held;
    /// <summary>He has flung his jacket away in a rant: in his white shirt for the rest of the match.</summary>
    public bool Shirtsleeves;
}

/// <summary>
/// A coach's jacket, flung in a rant: it flies, lands on the grass and lies there till half-time.
/// Just a prop: players and the ball go straight over it.
/// </summary>
public sealed class Jacket(Vector2 pos, Vector2 vel, int team)
{
    public Vector2 Pos = pos, Vel = vel;
    public float Z = 1.6f, VZ = 4.5f, Spin;
    public readonly int Team = team;
    public bool Landed => Z <= 0f && VZ == 0f;

    public void Step(float dt)
    {
        if (Landed) return;
        Pos += Vel * dt;
        VZ -= 12f * dt;
        Z += VZ * dt;
        Spin += dt;
        if (Z <= 0f) { Z = 0f; VZ = 0f; Vel = Vector2.Zero; }
    }
}

/// <summary>
/// One of the mishaps (see <see cref="Mishaps"/>). A blocking one stops play like the stretcher: a
/// set piece is waiting and the clock stops; the others happen while play goes on.
/// </summary>
public abstract class Gag
{
    public abstract bool Blocking { get; }
    public bool Done { get; protected set; }
    public abstract Vector2 Focus { get; }
    /// <summary>Players keep this far from <see cref="Avoid"/> while play waits.</summary>
    public virtual float AvoidRadius => 0f;
    public virtual Vector2 Avoid => Focus;
    protected float T;

    public void Step(Match m)
    {
        T += Match.Dt;
        Update(m, Match.Dt);
    }

    protected abstract void Update(Match m, float dt);
    public abstract void Sprites(List<Sprite> into);

    protected static Vector2 InPitch(Vector2 p, float margin) =>
        new(Math.Clamp(p.X, -HalfWidth + margin, HalfWidth - margin), Math.Clamp(p.Y, -HalfLength + margin, HalfLength - margin));
}

/// <summary>
/// A dog runs on, grabs the ball and zig-zags off with it; two stewards chase it, try to trap it from
/// both sides and crash into each other. The dog drops the ball at the referee's feet and trots off
/// wagging its tail; the referee restarts with a free kick.
/// While it trots about with the ball (it is slower than a player) the player you control may run up
/// and take it off it: play simply goes on from there, and the dog and the stewards leave.
/// </summary>
public sealed class DogGag : Gag
{
    public enum Stage { RunIn, Chase, Trap, Charge, Bump, Deliver, Sit, Leave }

    public readonly Walker Dog, S1, S2;
    public Stage Now { get; private set; }
    public bool Carrying { get; private set; }
    public bool StewardsDown => _downTime >= 0f && _downTime < DownTime;
    private readonly Vector2 _grab, _spot, _trap;
    private readonly Vector2[] _path;
    private readonly float _side;
    private int _wp;
    private float _stageTime, _downTime = -1f;
    private bool _s1Off, _s2Off, _dogOff;
    public const float DogSpeed = 6.3f, StewardSpeed = 8.5f, ChaseStewardSpeed = 5.8f, DownTime = 1.8f;
    /// <summary>How close to the dog the player you control must get to take the ball.</summary>
    public const float StealReach = 1.3f;
    /// <summary>Somebody took the ball off the dog: play goes on, everyone leaves.</summary>
    public bool Robbed { get; private set; }
    /// <summary>The dog has the ball and can still be robbed (until it heads for the referee).</summary>
    public bool Robbable => Carrying && Now is Stage.Chase or Stage.Trap or Stage.Charge or Stage.Bump;
    /// <summary>Before the dog heads back to the referee play is not yet a free kick.</summary>
    public bool BeforeRestart => Now < Stage.Deliver && !Robbed;

    /// <param name="spot">Where the set piece will be: the referee stands there and gets the ball.</param>
    public DogGag(Vector2 ball, Vector2 spot, Random rng)
    {
        _grab = ball;
        _spot = spot;
        _side = MathF.Abs(ball.X) > 4f ? MathF.Sign(ball.X) : (rng.Next(2) == 0 ? -1f : 1f);
        float ys = ball.Y > 0f ? -1f : 1f;   // zig-zag towards the middle of the pitch
        Dog = new Walker(new Vector2(_side * (HalfWidth + 5f), ball.Y + ys * 6f));
        S1 = new Walker(new Vector2(_side * (HalfWidth + 3f), ball.Y - 5f));
        S2 = new Walker(new Vector2(_side * (HalfWidth + 3f), ball.Y + 5f));
        _path =
        [
            InPitch(ball + new Vector2(-_side * 6f, ys * 5f), 3f),
            InPitch(ball + new Vector2(-_side * 11f, -ys * 3f), 3f),
            InPitch(ball + new Vector2(-_side * 16f, ys * 6f), 3f),
        ];
        _trap = InPitch(ball + new Vector2(-_side * 20f, ys * 3f), 6f);
    }

    /// <summary>Play restarts as soon as the ball is back; the dog and the stewards leave during play.</summary>
    public override bool Blocking => Now < Stage.Leave;
    public override float AvoidRadius => 5f;
    public override Vector2 Avoid => Dog.Pos;

    public override Vector2 Focus => Now switch
    {
        Stage.RunIn => (Dog.Pos + _grab) * 0.5f,
        Stage.Deliver or Stage.Sit => (Dog.Pos + _spot) * 0.5f,
        Stage.Leave => (Dog.Pos + _spot) * 0.5f,
        _ => (Dog.Pos * 2f + S1.Pos + S2.Pos) * 0.25f,
    };

    private void Next(Stage s)
    {
        Now = s;
        _stageTime = 0f;
    }

    protected override void Update(Match m, float dt)
    {
        _stageTime += dt;
        Dog.Moving = S1.Moving = S2.Moving = false;
        var ball = m.Ball;
        switch (Now)
        {
            case Stage.RunIn:
                if (Dog.MoveTo(_grab, 12f, dt)) { Carrying = true; Next(Stage.Chase); }
                if (T > 0.5f) { S1.MoveTo(Dog.Pos, StewardSpeed, dt); S2.MoveTo(Dog.Pos, StewardSpeed, dt); }
                break;
            case Stage.Chase:
                Vector2 target = _wp < _path.Length ? _path[_wp] : _trap;
                if (Dog.MoveTo(target, DogSpeed, dt) && ++_wp > _path.Length) Next(Stage.Trap);
                S1.MoveTo(Dog.Pos + new Vector2(0f, -1f), ChaseStewardSpeed, dt);
                S2.MoveTo(Dog.Pos + new Vector2(0f, 1f), ChaseStewardSpeed, dt);
                break;
            case Stage.Trap:
            {
                // The dog sits and waits, tail going; the stewards creep round to either side of it.
                Dog.Facing = new Vector2(0f, 1f);
                var (l, r) = S1.Pos.X <= S2.Pos.X ? (S1, S2) : (S2, S1);
                bool a = l.MoveTo(_trap + new Vector2(-5f, 0f), StewardSpeed, dt);
                bool b = r.MoveTo(_trap + new Vector2(5f, 0f), StewardSpeed, dt);
                if ((a && b && _stageTime > 0.5f) || _stageTime > 3f) Next(Stage.Charge);
                break;
            }
            case Stage.Charge:
            {
                // Both dive for it at once; at the last moment it hops out of the way.
                var (l, r) = S1.Pos.X <= S2.Pos.X ? (S1, S2) : (S2, S1);
                bool a = l.MoveTo(_trap + new Vector2(-0.35f, 0f), 11f, dt);
                bool b = r.MoveTo(_trap + new Vector2(0.35f, 0f), 11f, dt);
                if (Vector2.Distance(l.Pos, _trap) < 3f) Dog.MoveTo(_trap + new Vector2(0f, 2.6f), 14f, dt);
                Dog.Facing = new Vector2(0f, 1f);
                if (a && b)
                {
                    l.Facing = new Vector2(1f, 0f);
                    r.Facing = new Vector2(-1f, 0f);
                    _downTime = 0f;
                    m.Events |= Sfx.Tackle;
                    Next(Stage.Bump);
                }
                break;
            }
            case Stage.Bump:
                Dog.Look((S1.Pos + S2.Pos) * 0.5f);
                if (_stageTime > 0.9f)
                {
                    m.DogGoesToReferee(_spot);   // nobody stopped it: now it is a free kick
                    Next(Stage.Deliver);
                }
                break;
            case Stage.Deliver:
                if (Dog.MoveTo(_spot + new Vector2(-0.9f, 0.3f), 7f, dt))
                {
                    Carrying = false;
                    ball.Place(_spot);
                    Next(Stage.Sit);
                }
                break;
            case Stage.Sit:
                Dog.Facing = new Vector2(1f, 0f);
                if (_stageTime > 1.0f) Next(Stage.Leave);
                break;
            case Stage.Leave:
                _dogOff = Dog.MoveTo(new Vector2(MathF.Sign(Dog.Pos.X == 0f ? 1f : Dog.Pos.X) * (HalfWidth + 7f), Dog.Pos.Y), 7.5f, dt);
                break;
        }

        if (Robbable && m.DogThief(Dog.Pos) is { } thief)
        {
            Carrying = false;
            Robbed = true;
            m.RobDog(thief);
            if (_downTime < 0f) _downTime = DownTime;   // the stewards give up and walk off at once
            Next(Stage.Leave);
        }

        // Once they have picked themselves up, the stewards limp off.
        if (_downTime >= 0f && (_downTime += dt) > DownTime)
        {
            _s1Off = S1.MoveTo(new Vector2(_side * (HalfWidth + 4f), _trap.Y - 1.2f), 4.5f, dt);
            _s2Off = S2.MoveTo(new Vector2(_side * (HalfWidth + 4f), _trap.Y + 1.2f), 4.5f, dt);
        }

        if (Carrying)
        {
            ball.Owner = null;
            ball.Pos = ball.PrevPos = Dog.Pos + Dog.Facing * 0.8f + new Vector2(0f, 0.05f);
            ball.Z = 0.35f;
            ball.Vel = Vector2.Zero;
            ball.Vz = 0f;
        }
        else if (Now == Stage.RunIn) ball.Vel = Vector2.Zero;

        if (_dogOff && _s1Off && _s2Off) Done = true;
    }

    public override void Sprites(List<Sprite> into)
    {
        int dogPhase = Now is Stage.Trap or Stage.Sit || (Now == Stage.Bump && !Dog.Moving) ? 1 : 0;
        into.Add(new Sprite(Dog.Pos, Dog.Facing, Dog.FrameWalk, RenderLayout.ActorDog, Flag: Carrying, Phase: dogPhase));
        if (!_s1Off) into.Add(new Sprite(S1.Pos, S1.Facing, S1.FrameWalk, RenderLayout.ActorSteward, Number: 1, Flag: StewardsDown));
        if (!_s2Off) into.Add(new Sprite(S2.Pos, S2.Facing, S2.FrameWalk, RenderLayout.ActorSteward, Number: 2, Flag: StewardsDown));
    }
}

/// <summary>
/// A hard shot and BANG: the ball bursts, flies off like a let-go balloon and lands flat. A ball boy
/// runs on with a new one, then takes the dead one away.
/// </summary>
public sealed class BurstGag : Gag
{
    public enum Stage { Bang, Fly, Flat, BoyIn, Place, Fetch, BoyOut }

    public Stage Now { get; private set; }
    public Vector2 Balloon;
    public float BalloonZ;
    private Vector2 _vel;
    public readonly Walker Boy;
    private readonly Vector2 _spot, _exit;
    private readonly Random _rng;
    private float _stageTime, _z0;
    public const float FlyTime = 2.2f;

    public BurstGag(Vector2 at, float z, Vector2 vel, Vector2 spot, Random rng)
    {
        Balloon = at;
        BalloonZ = _z0 = z;
        _spot = spot;
        _rng = rng;
        // It shoots back out the way it came, spinning off to one side, like a let-go balloon.
        _vel = Vec.Rotate(-Vec.NormOr(vel, Vector2.UnitY), (rng.NextSingle() - 0.5f) * 2.4f) * 14f;
        float side = spot.X >= 0f ? 1f : -1f;
        _exit = new Vector2(side * (HalfWidth + 4f), spot.Y);
        Boy = new Walker(_exit);
    }

    /// <summary>Play waits until the new ball is on the spot; the boy takes the old one away during play.</summary>
    public override bool Blocking => Now <= Stage.Place;
    public bool BallHidden => Now < Stage.Place || (Now == Stage.Place && _stageTime < 0.35f);
    public override Vector2 Focus => Now <= Stage.Flat ? Balloon : (Boy.Pos + _spot) * 0.5f;

    private void Next(Stage s)
    {
        Now = s;
        _stageTime = 0f;
    }

    protected override void Update(Match m, float dt)
    {
        _stageTime += dt;
        Boy.Moving = false;
        switch (Now)
        {
            case Stage.Bang:
                if (_stageTime > 0.4f) Next(Stage.Fly);
                break;
            case Stage.Fly:
            {
                // Pfffff: it zig-zags about, climbing and dropping, slowing down.
                float k = _stageTime / FlyTime;
                _vel = Vec.Rotate(_vel, (_rng.NextSingle() - 0.5f) * 22f * dt) * (1f - 0.35f * dt);
                Balloon = InPitch(Balloon + _vel * dt, 2f);
                BalloonZ = MathF.Max(0f, _z0 * (1f - k) + 4.5f * MathF.Sin(MathF.PI * k) + 0.4f * MathF.Sin(_stageTime * 23f) * (1f - k));
                if (_stageTime > FlyTime) { BalloonZ = 0f; m.Events |= Sfx.Bounce; Next(Stage.Flat); }
                break;
            }
            case Stage.Flat:
                if (_stageTime > 0.6f) Next(Stage.BoyIn);
                break;
            case Stage.BoyIn:
                if (Boy.MoveTo(_spot + new Vector2(MathF.Sign(_exit.X) * 0.7f, 0f), 8.5f, dt)) Next(Stage.Place);
                break;
            case Stage.Place:
                Boy.Look(_spot);
                if (_stageTime > 0.6f) Next(Stage.Fetch);
                break;
            case Stage.Fetch:
                if (Boy.MoveTo(Balloon, 8.5f, dt)) Next(Stage.BoyOut);
                break;
            case Stage.BoyOut:
                if (Boy.MoveTo(new Vector2(_exit.X, Boy.Pos.Y), 8.5f, dt)) Done = true;
                break;
        }
    }

    public override void Sprites(List<Sprite> into)
    {
        if (Now <= Stage.Fetch)
            into.Add(new Sprite(Balloon, _vel, 0f, RenderLayout.ActorBurstBall, Number: (int)MathF.Round(BalloonZ * 10f),
                Phase: Now == Stage.Bang ? 2 : Now == Stage.Fly ? 0 : 1));
        if (Now >= Stage.BoyIn)
            into.Add(new Sprite(Boy.Pos, Boy.Facing, Boy.FrameWalk, RenderLayout.ActorBallBoy,
                Phase: Now == Stage.BoyIn ? 0 : Now == Stage.BoyOut ? 2 : 1));
    }
}

/// <summary>
/// The ball smacks the referee: he goes down seeing stars, gets up, staggers about and finally
/// blows his whistle pointing the wrong way.
/// </summary>
public sealed class RefKoGag(Referee referee) : Gag
{
    public enum Stage { Down, GetUp, Dizzy, Point }

    public Stage Now { get; private set; }
    private readonly Vector2 _centre = referee.W.Pos;
    private float _stageTime;
    public const float DownTime = 2.2f, GetUpTime = 0.7f, DizzyTime = 2.2f, PointTime = 1.4f;

    public override bool Blocking => !Done;
    public override Vector2 Focus => _centre;
    public override float AvoidRadius => 4f;

    private void Next(Stage s)
    {
        Now = s;
        _stageTime = 0f;
    }

    protected override void Update(Match m, float dt)
    {
        _stageTime += dt;
        var w = referee.W;
        referee.Held = true;
        w.Moving = false;
        switch (Now)
        {
            case Stage.Down:
                referee.State = RefereeState.Down;
                if (_stageTime > DownTime) Next(Stage.GetUp);
                break;
            case Stage.GetUp:
                referee.State = RefereeState.Dizzy;
                if (_stageTime > GetUpTime) Next(Stage.Dizzy);
                break;
            case Stage.Dizzy:
            {
                // Round and round in a little wobbly circle.
                float a = _stageTime * 4.5f;
                w.MoveTo(_centre + new Vector2(MathF.Cos(a), MathF.Sin(a) * 0.6f) * 0.9f, 3f, dt);
                if (_stageTime > DizzyTime) Next(Stage.Point);
                break;
            }
            case Stage.Point:
                if (_stageTime < dt * 1.5f)
                {
                    // Whistle, arm out... towards the crowd.
                    m.Events |= Sfx.Whistle;
                    w.Facing = new Vector2(w.Pos.X >= 0f ? 1f : -1f, 0f);
                }
                referee.State = RefereeState.Pointing;
                if (_stageTime > PointTime)
                {
                    referee.State = RefereeState.Normal;
                    referee.Held = false;
                    Done = true;
                }
                break;
        }
    }

    public override void Sprites(List<Sprite> into) { }   // the referee draws himself
}

/// <summary>
/// The groundsman crosses the pitch on his ride-on mower during play, slowly, not looking at anyone:
/// players get shoved aside and the ball bounces off it. Leaves a freshly mown stripe.
/// </summary>
public sealed class MowerGag : Gag
{
    public readonly Walker Mower;
    public readonly float StartX;
    private readonly float _dir;
    public const float Speed = 4.2f, Radius = 1.7f;

    public MowerGag(float y, float side)
    {
        StartX = side * (HalfWidth + 3f);
        _dir = -side;
        Mower = new Walker(new Vector2(StartX, y)) { Facing = new Vector2(-side, 0f) };
    }

    public override bool Blocking => false;
    public override Vector2 Focus => Mower.Pos;

    protected override void Update(Match m, float dt)
    {
        Done = Mower.MoveTo(new Vector2(-StartX - _dir * 1f, Mower.Pos.Y), Speed, dt);
        Vector2 mv = new(_dir * Speed, 0f);
        foreach (var p in m.AllPlayers)
        {
            Vector2 d = p.Pos - Mower.Pos;
            float dist = d.Length();
            if (dist < Radius) p.Pos = Mower.Pos + Vec.NormOr(d, new Vector2(0f, 1f)) * Radius;
        }
        var b = m.Ball;
        if (b.Owner == null && b.Z < 1.1f)
        {
            Vector2 d = b.Pos - Mower.Pos;
            float dist = d.Length();
            if (dist < Radius - 0.2f)
            {
                Vector2 n = Vec.NormOr(d, new Vector2(_dir, 0f));
                float vn = Vector2.Dot(b.Vel - mv, n);
                if (vn < 0f)
                {
                    b.Vel -= 1.7f * vn * n;
                    m.Events |= Sfx.Bounce;
                }
                b.Pos = Mower.Pos + n * (Radius - 0.2f);
            }
        }
    }

    public override void Sprites(List<Sprite> into) =>
        into.Add(new Sprite(Mower.Pos, Mower.Facing, Mower.Walk, RenderLayout.ActorMower, Team: StartX));
}

/// <summary>
/// A flock of pigeons lands on the pitch and pecks about until the ball or a player comes near, then
/// they all take off. Now and then one sits on a crossbar instead, and may knock a shot over.
/// </summary>
public sealed class PigeonsGag : Gag
{
    public sealed class Pigeon
    {
        public Vector2 Pos, Target, Vel;
        public float Z = 10f, Hop, Delay;
        public bool Flying = true, Landed, Gone;
        public Vector2 Facing = new(1f, 0f);
    }

    public readonly List<Pigeon> Flock = new();
    /// <summary>The crossbar one: which goal line it sits on (0 = flock on the grass).</summary>
    public readonly float BarY;
    private bool _scattered;
    private readonly Random _rng;
    /// <summary>Cheeky city pigeons: they only take off when the ball or a player is really close.</summary>
    public const float Landing = 1.4f, Life = 30f, BallNervous = 3.5f, PlayerNervous = 2.5f;

    public PigeonsGag(Vector2 centre, Random rng, float barY = 0f, float barX = 0f)
    {
        _rng = rng;
        BarY = barY;
        int n = barY != 0f ? 1 : 7;
        for (int i = 0; i < n; i++)
        {
            Vector2 target = barY != 0f ? new Vector2(barX, barY)
                : centre + new Vector2((rng.NextSingle() - 0.5f) * 5f, (rng.NextSingle() - 0.5f) * 3.5f);
            Flock.Add(new Pigeon
            {
                Target = target,
                Pos = target + new Vector2(-14f - 3f * rng.NextSingle(), -16f),
                Delay = 0.15f * i,
                Facing = new Vector2(rng.Next(2) == 0 ? -1f : 1f, 0f),
            });
        }
    }

    public override bool Blocking => false;
    public override Vector2 Focus => Flock[0].Pos;
    private float RestZ => BarY != 0f ? GoalHeightTop : 0f;
    private const float GoalHeightTop = 2.5f;

    protected override void Update(Match m, float dt)
    {
        var b = m.Ball;
        bool threat = T > Life;
        foreach (var p in Flock)
        {
            if (p.Gone || !p.Landed) continue;
            if (BarY == 0f)
            {
                if (b.Z < 2f && Vector2.Distance(b.Pos, p.Pos) < BallNervous) threat = true;
                foreach (var pl in m.AllPlayers)
                    if (Vector2.DistanceSquared(pl.Pos, p.Pos) < PlayerNervous * PlayerNervous) threat = true;
            }
            else
            {
                // On the crossbar: a shot right at it gets knocked back, then off it flies.
                float gs = MathF.Sign(BarY);
                bool crossed = (b.PrevPos.Y - BarY) * gs < 0.3f && (b.Pos.Y - BarY) * gs > -0.4f;
                if (b.Owner == null && crossed && MathF.Abs(b.Pos.X - p.Pos.X) < 0.9f && b.Z > 1.6f && b.Z < 3.0f && b.Vel.Y * gs > 0f)
                {
                    b.Pos = new Vector2(b.Pos.X, BarY - gs * 0.4f);
                    b.Vel = new Vector2(b.Vel.X * 0.4f + (_rng.NextSingle() - 0.5f) * 4f, -b.Vel.Y * 0.35f);
                    b.Vz = 3f;
                    m.Events |= Sfx.Post;
                    threat = true;
                }
                else if (b.Z > 1.2f && Vector2.Distance(b.Pos, p.Pos) < 1.2f) threat = true;
            }
        }
        if (threat && !_scattered)
        {
            _scattered = true;
            Vector2 from = b.Pos;
            foreach (var p in Flock)
            {
                p.Flying = true;
                p.Delay = 0.25f * _rng.NextSingle();
                p.Vel = Vec.NormOr(p.Pos - from, new Vector2(1f, -1f)) * (7f + 3f * _rng.NextSingle()) + new Vector2(0f, -3f);
                p.Facing = new Vector2(p.Vel.X >= 0f ? 1f : -1f, 0f);
            }
        }

        bool all = true;
        foreach (var p in Flock)
        {
            if (p.Gone) continue;
            all = false;
            if (p.Delay > 0f) { p.Delay -= dt; continue; }
            if (_scattered)
            {
                p.Pos += p.Vel * dt;
                p.Z += 5f * dt;
                if (p.Z > 16f) p.Gone = true;
            }
            else if (!p.Landed)
            {
                // Glide in from the top left, losing height.
                Vector2 d = p.Target - p.Pos;
                float dist = d.Length(), step = 13f * dt;
                if (dist <= step) { p.Pos = p.Target; p.Z = RestZ; p.Landed = true; p.Flying = false; }
                else
                {
                    p.Pos += d / dist * step;
                    p.Z = RestZ + MathF.Min(10f, dist * 0.45f);
                    p.Facing = new Vector2(d.X >= 0f ? 1f : -1f, 0f);
                }
            }
            else if (BarY == 0f && (p.Hop -= dt) <= 0f)
            {
                // Peck, peck, hop.
                p.Hop = 0.4f + 0.8f * _rng.NextSingle();
                if (_rng.Next(3) == 0) p.Facing = -p.Facing;
                p.Pos += new Vector2(p.Facing.X * 0.25f, (_rng.NextSingle() - 0.5f) * 0.2f);
            }
        }
        Done = all;
    }

    public override void Sprites(List<Sprite> into)
    {
        foreach (var p in Flock)
            if (!p.Gone) into.Add(new Sprite(p.Pos, p.Facing, 0f, RenderLayout.ActorPigeon, Number: (int)MathF.Round(p.Z * 10f), Phase: p.Flying ? 1 : 0));
    }
}

/// <summary>
/// A coach loses it with one of his own players: he storms onto the pitch, stands in front of him
/// waving his arms ("#@!") while the player hangs his head, then stomps back to his area. Play goes on
/// the whole time; the player only stands and takes it if the ball is nowhere near him.
/// </summary>
public sealed class CoachRantGag : Gag
{
    public enum Stage { In, Shout, Back }
    public Stage Now { get; private set; }
    public readonly Coach Coach;
    public readonly Player Target;
    private float _stageTime;
    public const float InSpeed = 8f, BackSpeed = 4.5f, ShoutTime = 2.8f;

    public CoachRantGag(Coach coach, Player target)
    {
        Coach = coach;
        Target = target;
        coach.Held = true;
    }

    public override bool Blocking => false;
    public override Vector2 Focus => Coach.W.Pos;
    /// <summary>The player is being told off right now.</summary>
    public bool Shouting => Now == Stage.Shout;
    /// <summary>Storming up to him, nearly there.</summary>
    public bool Closing => Now == Stage.In && Vector2.Distance(Coach.W.Pos, Target.Pos) < 12f;

    private Vector2 Home => new(-HalfWidth - 3f, MathF.Sign(Coach.Team.OwnGoal.Y) * 9f);

    protected override void Update(Match m, float dt)
    {
        _stageTime += dt;
        var w = Coach.W;
        switch (Now)
        {
            case Stage.In:
            {
                // Right up to him, from the touchline side, nose to nose.
                Vector2 to = Target.Pos + Vec.NormOr(w.Pos - Target.Pos, new Vector2(-1f, 0f)) * 1.3f;
                if (w.MoveTo(to, InSpeed, dt) || _stageTime > 7f) Next(Stage.Shout);
                break;
            }
            case Stage.Shout:
            {
                // If the player trots off after the ball, he goes after him, still shouting.
                Vector2 to = Target.Pos + Vec.NormOr(w.Pos - Target.Pos, new Vector2(-1f, 0f)) * 1.3f;
                if (Vector2.Distance(w.Pos, to) > 0.6f) w.MoveTo(to, InSpeed, dt);
                else w.Moving = false;
                if (_stageTime < 0.25f) break;   // whipping the jacket off and flinging it
                if (!Coach.Shirtsleeves)
                {
                    Coach.Shirtsleeves = true;
                    // Away to his side, never at the player: a high, angry fling.
                    Vector2 toTarget = Vec.NormOr(Target.Pos - w.Pos, Vector2.UnitX);
                    Vector2 side = new Vector2(-toTarget.Y, toTarget.X) * (m.RandomSign());
                    m.ThrowJacket(w.Pos, (side * 0.8f - toTarget * 0.4f) * 5f, Coach.Team.Id);
                }
                w.Look(Target.Pos);
                Coach.Mood = CoachMood.Shout;
                Coach.MoodTime = 0f;
                if (_stageTime > ShoutTime + 0.25f) { Coach.Mood = CoachMood.Calm; Next(Stage.Back); }
                break;
            }
            case Stage.Back:
                if (w.MoveTo(Home, BackSpeed, dt) || _stageTime > 12f)
                {
                    Coach.Held = false;
                    Done = true;
                }
                break;
        }
    }

    private void Next(Stage s)
    {
        Now = s;
        _stageTime = 0f;
        if (s == Stage.Shout) { Coach.Mood = CoachMood.Shout; Coach.MoodTime = 0f; Coach.W.Moving = false; }
    }

    public override void Sprites(List<Sprite> into) { }   // the coach is drawn with the coaches
}

public sealed partial class Match
{
    // ------------------------------------------------------------------ referee, coaches, mishaps

    /// <summary>On the pitch in a match (none in practice).</summary>
    public Referee? Referee { get; private set; }
    public Coach[] Coaches { get; private set; } = [];

    /// <summary>Jackets flung by ranting coaches, lying on the pitch till half-time.</summary>
    public IReadOnlyList<Jacket> Jackets => _jackets;
    private readonly List<Jacket> _jackets = new();

    internal void ThrowJacket(Vector2 from, Vector2 vel, int team) => _jackets.Add(new Jacket(from, vel, team));
    internal float RandomSign() => _rng.Next(2) == 0 ? -1f : 1f;
    private readonly List<Gag> _gags = new();
    public IReadOnlyList<Gag> Gags => _gags;
    /// <summary>The ball is not drawn (it has just burst).</summary>
    public bool BallHidden => _gags.OfType<BurstGag>().Any(g => g.BallHidden);

    private float _mishapTimer;
    private MishapKind _lastMishap, _armed;
    private float _armedTime;
    /// <summary>The optional ones. The referee KO is standard, like the stretcher and the arrest (see <see cref="UpdateRefereeKo"/>).</summary>
    private static readonly MishapKind[] AllMishaps = [MishapKind.Dog, MishapKind.Burst, MishapKind.Mower, MishapKind.Pigeons, MishapKind.CoachRant, MishapKind.Hole, MishapKind.FireBall];

    /// <summary>Match time (both halves) at which the referee starts getting in the way, once a match.</summary>
    private float _refKoAt;
    private int _refKoTries;
    private bool _refKoDone;
    private float MatchTime => (Half - 1) * HalfDuration + Clock;

    private void SetupPeople()
    {
        if (Training) return;
        Referee = new Referee();
        Coaches = [new Coach(Teams[0]), new Coach(Teams[1])];
        foreach (var c in Coaches) c.W.Pos = new Vector2(-HalfWidth - 3f, MathF.Sign(c.Team.OwnGoal.Y) * 9f);
        _mishapTimer = NextMishapIn(first: true);
        _refKoAt = HalfDuration * (0.3f + 1.0f * _refRng.NextSingle());
    }

    private float NextMishapIn(bool first = false) => Options.Showcase
        ? (first ? 6f + 4f * _rng.NextSingle() : 15f + 7f * _rng.NextSingle())
        : Options.Mishaps switch
    {
        Mishaps.Often => first ? 25f + 20f * _rng.NextSingle() : 45f + 30f * _rng.NextSingle(),
        Mishaps.Sometimes => first ? 60f + 60f * _rng.NextSingle() : 120f + 60f * _rng.NextSingle(),
        _ => float.MaxValue,
    };

    /// <summary>Gags, the referee and the coaches: every tick, whatever the phase.</summary>
    private void UpdatePeople()
    {
        for (int i = _gags.Count - 1; i >= 0; i--)
        {
            _gags[i].Step(this);
            if (_gags[i].Done) _gags.RemoveAt(i);
        }
        if (Referee != null) UpdateReferee(Referee);
        foreach (var c in Coaches) UpdateCoach(c);
        foreach (var j in _jackets) j.Step(Dt);
        if (Phase == MatchPhase.Play)
        {
            UpdateRefereeKo();
            UpdateMishaps();
        }
    }

    /// <summary>
    /// Standard, whatever the options: about once a match the referee gets too close to play and the
    /// next fast ball knocks him out (otherwise the ball goes through him, as in any football game).
    /// </summary>
    private void UpdateRefereeKo()
    {
        if (Referee == null || Training) return;
        if (_armed == MishapKind.RefKo)
        {
            _armedTime += Dt;
            TryHitReferee(_armedTime > 8f ? 2.2f : 1.6f);
            if (_armed == MishapKind.RefKo && _armedTime > 25f)
            {
                // Nothing came his way: try again a bit later (four goes at most).
                _armed = MishapKind.None;
                _refKoAt = ++_refKoTries < 4 ? MatchTime + 25f : float.MaxValue;
            }
            return;
        }
        if (_armed == MishapKind.None && !_refKoDone && MatchTime >= _refKoAt && Restart == RestartKind.None && !SceneRunning)
        {
            _armed = MishapKind.RefKo;
            _armedTime = 0f;
        }
    }

    private void UpdateMishaps()
    {
        if (Options.Mishaps == Mishaps.Off || Training) return;
        if (_armed == MishapKind.RefKo) return;
        if (_armed != MishapKind.None)
        {
            _armedTime += Dt;
            if (_armedTime > 25f) { _armed = MishapKind.None; _mishapTimer = 5f; }
            return;
        }
        if (Restart != RestartKind.None || SceneRunning || _gags.Count > 0) return;
        if ((_mishapTimer -= Dt) > 0f) return;

        var choices = AllMishaps.Where(k => k != _lastMishap).ToArray();
        var kind = choices[_rng.Next(choices.Length)];
        // A cup side's own mishap (the chairman's mower, the pigeons, the coach) turns up half the time.
        var favourites = Teams.Select(t => StyleOf(t)?.Favourite ?? MishapKind.None).Where(k => k != MishapKind.None && k != _lastMishap).ToArray();
        if (favourites.Length > 0 && _rng.NextSingle() < 0.5f) kind = favourites[_rng.Next(favourites.Length)];
        _lastMishap = kind;
        _mishapTimer = NextMishapIn();
        StartMishap(kind);
    }

    /// <summary>Optional mishaps started so far (tests: how often the attract mode shows one).</summary>
    internal int MishapsStarted;

    private void StartMishap(MishapKind kind)
    {
        MishapsStarted++;
        switch (kind)
        {
            case MishapKind.Dog: StartDog(); break;
            case MishapKind.Mower:
            {
                // Just ahead of or behind play, so it soon gets in the way.
                float y = Math.Clamp(Ball.Pos.Y + (_rng.NextSingle() < 0.5f ? -1f : 1f) * (4f + 5f * _rng.NextSingle()), -HalfLength + 6f, HalfLength - 6f);
                _gags.Add(new MowerGag(y, _rng.Next(2) == 0 ? -1f : 1f));
                break;
            }
            case MishapKind.Pigeons:
                if (_rng.Next(3) == 0) StartBarPigeon();
                else StartPigeons();
                break;
            case MishapKind.CoachRant: StartCoachRant(); break;
            case MishapKind.Hole: SpawnHole(); break;                 // one hole: it flashes, opens, closes
            case MishapKind.FireBall: LightFireBall(); break;         // the ball smokes, then burns once
            default:
                // These wait for their moment: a hard shot, a ball at the referee.
                _armed = kind;
                _armedTime = 0f;
                break;
        }
    }

    /// <summary>One coach storms on to tell off one of his players (not the one you control, not the one on the ball).</summary>
    internal void StartCoachRant()
    {
        if (Coaches.Length == 0 || Coaches.Any(c => c.Held)) return;
        var coach = Coaches[_rng.Next(Coaches.Length)];
        // FC SBROCCO: it is nearly always their coach who loses it.
        if (Coaches.FirstOrDefault(c => StyleOf(c.Team)?.Favourite == MishapKind.CoachRant) is { } ranter && _rng.NextSingle() < 0.8f) coach = ranter;
        Vector2 home = new(-HalfWidth - 3f, MathF.Sign(coach.Team.OwnGoal.Y) * 9f);
        var target = coach.Team.Players
            .Where(p => !p.IsKeeper && p.State == PlayerState.Normal && p != Ball.Owner && p != coach.Team.Human?.Controlled)
            // In the picture but out of the play: about 15 m from the ball, the nearer his coach the better.
            .OrderBy(p => MathF.Abs(Vector2.Distance(p.Pos, Ball.Pos) - 15f) + Vector2.Distance(p.Pos, home) * 0.1f)
            .FirstOrDefault();
        if (target == null) return;
        _gags.Add(new CoachRantGag(coach, target));
    }

    /// <summary>
    /// The player a coach is shouting at stands, head down, and takes it, unless the ball comes near
    /// (then he gets on with the game) or you are controlling him.
    /// </summary>
    private bool TakingAnEarful(Player p)
    {
        foreach (var g in _gags)
        {
            if (g is not CoachRantGag r || !(r.Shouting || r.Closing) || r.Target != p) continue;   // he sees him coming and waits
            if (p.Team.Human?.Controlled == p || Vector2.Distance(p.Pos, Ball.Pos) < 12f || Restart != RestartKind.None) return false;
            p.Vel *= 1f - MathF.Min(1f, 10f * Dt);
            p.Facing = Vec.NormOr(r.Coach.W.Pos - p.Pos, p.Facing);
            return true;
        }
        return false;
    }

    /// <summary>Where a set piece after a gag goes: inside the pitch, outside both boxes.</summary>
    private static Vector2 GagSpot(Vector2 p) =>
        new(Math.Clamp(p.X, -HalfWidth + 2f, HalfWidth - 2f), Math.Clamp(p.Y, -HalfLength + BoxDepth + 2f, HalfLength - BoxDepth - 2f));

    private Team PossessionTeam => Ball.Owner?.Team ?? Ball.LastTouch?.Team ?? Teams[_rng.Next(2)];

    private void StartDog()
    {
        var team = PossessionTeam;
        Vector2 refPos = Referee?.W.Pos ?? Ball.Pos;
        Vector2 spot = GagSpot(refPos + new Vector2(0.8f, 0f));
        Ball.Owner = null;
        Ball.InHands = false;
        Ball.Vel = Vector2.Zero;
        Ball.Vz = 0f;
        Ball.Z = 0f;
        var dog = new DogGag(Ball.Pos, spot, _rng);
        _gags.Add(dog);
        _dogTeam = team;   // the free kick comes only if nobody gets the ball back off the dog
        Ball.Vel = Vector2.Zero;
        if (Referee != null)
        {
            Referee.Held = true;   // he waits on the spot for the dog to bring the ball back
            Referee.W.Pos = spot + new Vector2(0.4f, -0.5f);
        }
    }

    private Team? _dogTeam;

    /// <summary>A dog has (or is about to grab) the ball and play has not become a free kick yet.</summary>
    internal bool DogHasBall => _gags.OfType<DogGag>().Any(g => g.BeforeRestart);

    /// <summary>The dog got away with it and trots to the referee: free kick to the side that had the ball.</summary>
    internal void DogGoesToReferee(Vector2 spot)
    {
        AwardRestart(RestartKind.FreeKick, _dogTeam ?? Teams[0], spot, MatchMessage.None, wall: false);
        Ball.Vel = Vector2.Zero;
    }

    /// <summary>A player the human controls close enough to the dog to take the ball off it.</summary>
    internal Player? DogThief(Vector2 dog)
    {
        foreach (var t in Teams)
            if (t.Human?.Controlled is { State: PlayerState.Normal, Stun: <= 0f } p && Vector2.Distance(p.Pos, dog) < DogGag.StealReach)
                return p;
        return null;
    }

    /// <summary>Ball taken off the dog: it is his, and play goes on from there.</summary>
    internal void RobDog(Player p)
    {
        Ball.Z = 0f;
        Ball.Vz = 0f;
        Ball.Vel = Vector2.Zero;
        Gain(p);
        if (Referee != null) Referee.Held = false;
        Events |= Sfx.Tackle;
    }

    /// <summary>The player you control may chase the dog while everyone else watches.</summary>
    private bool MayChaseDog(Player p) =>
        p.Team.Human?.Controlled == p && _gags.OfType<DogGag>().Any(g => g.Robbable);

    private void StartPigeons()
    {
        // A quiet patch of grass near play: nobody within 8 m (then 6 m, if the pitch is crowded).
        for (int tries = 0; tries < 40; tries++)
        {
            float a = _rng.NextSingle() * MathF.Tau;
            var c = Ball.Pos + new Vector2(MathF.Cos(a), MathF.Sin(a)) * (12f + 8f * _rng.NextSingle());
            if (MathF.Abs(c.X) > HalfWidth - 4f || MathF.Abs(c.Y) > HalfLength - 4f) continue;
            if (AllPlayers.Any(p => Vector2.Distance(p.Pos, c) < (tries < 25 ? 8f : 6f))) continue;
            _gags.Add(new PigeonsGag(c, _rng));
            return;
        }
        StartBarPigeon();
    }

    private void StartBarPigeon()
    {
        // On the crossbar of the goal the ball is nearer to, so it gets seen.
        float y = Ball.Pos.Y >= 0f ? HalfLength : -HalfLength;
        _gags.Add(new PigeonsGag(Vector2.Zero, _rng, y, (_rng.NextSingle() - 0.5f) * 4.6f));
    }

    /// <summary>Called on every kick: an armed burst goes off on the first really hard one.</summary>
    private void OnKick(Player by)
    {
        if (_armed != MishapKind.Burst || Ball.Vel.Length() < 21f) return;
        _armed = MishapKind.None;
        _burstIn = 0.2f;
        _burstTeam = by.Team;
    }

    private float _burstIn = -1f;
    private Team? _burstTeam;

    private void UpdateBurstFuse()
    {
        if (_burstIn < 0f || (_burstIn -= Dt) > 0f) return;
        _burstIn = -1f;
        if (Restart != RestartKind.None || Phase != MatchPhase.Play) return;
        Vector2 spot = GagSpot(Ball.Pos);
        var gag = new BurstGag(Ball.Pos, Ball.Z, Ball.Vel, spot, _rng);
        _gags.Add(gag);
        AwardRestart(RestartKind.FreeKick, _burstTeam ?? PossessionTeam, spot, MatchMessage.None, wall: false);
        Ball.Place(spot);
        Events |= Sfx.Bang;
        Haptics |= Haptic.Boom;
    }

    private void TryHitReferee(float radius)
    {
        var r = Referee;
        if (r == null || r.Held || Ball.Owner != null || Restart != RestartKind.None || SceneRunning) return;
        Vector2 d = Ball.Pos - r.W.Pos;
        if (Ball.Vel.Length() < 8f || Ball.Z > 2.2f || d.Length() > radius) return;
        if (_armed == MishapKind.RefKo) _armed = MishapKind.None;
        HitReferee(r);
    }

    private void HitReferee(Referee r)
    {
        Vector2 n = Vec.NormOr(Ball.Pos - r.W.Pos, -Vec.NormOr(Ball.Vel, Vector2.UnitY));
        float vn = Vector2.Dot(Ball.Vel, n);
        if (vn < 0f) Ball.Vel -= 1.4f * vn * n;
        Ball.Vel *= 0.4f;
        Ball.Vz = 2.5f;
        r.W.Facing = -n;
        Events |= Sfx.Tackle;
        var team = Ball.LastTouch?.Team ?? PossessionTeam;
        _gags.Add(new RefKoGag(r));
        AwardRestart(RestartKind.FreeKick, team, GagSpot(r.W.Pos + new Vector2(1.5f, 0f)), MatchMessage.None, wall: false);
        r.Held = true;
        r.State = RefereeState.Down;
        _refKoDone = true;
    }

    private void UpdateReferee(Referee r)
    {
        var w = r.W;
        w.Moving = false;
        if (r.Held) return;
        Vector2 target = w.Pos;
        float speed = 6.5f;
        if (Phase == MatchPhase.GoalScored) { target = new Vector2(-7f, 4f); speed = 3f; }
        else if (Phase == MatchPhase.Play && !SceneRunning)
        {
            if (Card != CardKind.None && CardPlayer != null && CardPlayer.Team.Players.Contains(CardPlayer))
                target = CardPlayer.Pos + new Vector2(CardPlayer.Pos.X > w.Pos.X ? -1.6f : 1.6f, 0.3f);
            else if (Restart != RestartKind.None)
                target = RestartSpot + new Vector2(RestartSpot.X > 0f ? -9f : 9f, RestartSpot.Y > 0f ? -5f : 5f);
            else
            {
                var b = Ball.Owner?.Pos ?? Ball.Pos;
                if (_armed == MishapKind.RefKo)
                {
                    // His unlucky day: he wanders right into the line of play, a few metres ahead of the ball.
                    Vector2 ahead = Ball.Owner != null ? Vec.NormOr(Ball.Owner.Team.OppGoal - b, Vector2.UnitY) : Vec.NormOr(Ball.Vel, Vector2.UnitY);
                    target = b + ahead * 6f;
                    speed = 8f;
                }
                else target = b + new Vector2(b.X > 0f ? -9f : 9f, (b.Y > 0f ? -1f : 1f) * 9f * 0.7f);
            }
            target = new Vector2(Math.Clamp(target.X, -HalfWidth + 1f, HalfWidth - 1f), Math.Clamp(target.Y, -HalfLength + 1f, HalfLength - 1f));
        }
        // Out of the way of the stretcher, the police and the dog.
        foreach (var sc in _scenes)
            if (sc.Blocking && Vector2.Distance(target, sc.Spot) < 7f) target = sc.Spot + Vec.NormOr(target - sc.Spot, Vector2.UnitX) * 7f;

        float d = Vector2.Distance(w.Pos, target);
        if (d > 1.2f) w.MoveTo(target, MathF.Min(speed, 1f + d * 1.2f), Dt);
        if (Card != CardKind.None && CardPlayer != null) w.Look(CardPlayer.Pos);
        else if (!w.Moving) w.Look(Ball.Pos);
    }

    private void UpdateCoach(Coach c)
    {
        if (c.Held) return;   // on the pitch, telling someone off: the gag moves him
        var w = c.W;
        w.Moving = false;
        c.MoodTime += Dt;
        c.Pace += Dt;
        if (c.Mood != CoachMood.Calm && c.MoodTime > (c.Mood == CoachMood.Joy ? 3.5f : 4.5f)) c.Mood = CoachMood.Calm;
        // His technical area: on the left touchline, level with his own half (they swap at half time).
        Vector2 home = new(-HalfWidth - 3f, MathF.Sign(c.Team.OwnGoal.Y) * 9f);
        if (c.Mood == CoachMood.Calm)
        {
            float d = Vector2.Distance(w.Pos, home);
            if (d > 4f) w.MoveTo(home, 5f, Dt);
            else w.MoveTo(home + new Vector2(0f, MathF.Sin(c.Pace * 0.5f) * 2.5f), 1.4f, Dt);
        }
        if (!w.Moving || c.Mood != CoachMood.Calm) w.Facing = new Vector2(1f, 0f);
    }

    private void CoachesOnGoal(Team scorers)
    {
        foreach (var c in Coaches)
        {
            if (c.Held) continue;
            c.Mood = c.Team == scorers ? CoachMood.Joy : CoachMood.Rage;
            c.MoodTime = 0f;
        }
    }

    /// <summary>
    /// While a scene (stretcher, arrest) or a gag stops play everyone stands and watches it (a step aside if it comes their way),
    /// instead of drifting into the picture.
    /// </summary>
    private bool WatchGag(Player p)
    {
        if (MayChaseDog(p)) return false;
        Vector2 avoid, focus;
        float r;
        var sc = _scenes.FirstOrDefault(x => x.Blocking);
        if (sc != null) { avoid = sc.Spot; focus = sc.Focus; r = 7f; }
        else
        {
            var g = _gags.FirstOrDefault(x => x.Blocking);
            if (g == null) return false;
            avoid = g.Avoid; focus = g.Focus; r = MathF.Max(3f, g.AvoidRadius);
        }
        Vector2 away = p.Pos - avoid;
        if (away.Length() < r) RunTo(p, avoid + Vec.NormOr(away, Vector2.UnitY) * (r + 0.5f), 6f);
        else
        {
            p.Vel *= 1f - MathF.Min(1f, 8f * Dt);
            p.Facing = Vec.NormOr(focus - p.Pos, p.Facing);
        }
        return true;
    }

    /// <summary>The stretcher, the police, the dog...: whatever the camera should watch while play waits.</summary>
    public Vector2? SceneFocus =>
        _scenes.FirstOrDefault(s => s.Blocking)?.Focus ?? _gags.FirstOrDefault(g => g.Blocking)?.Focus;
}
