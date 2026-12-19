using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public enum SceneKind { Stretcher, Arrest, WalkOff }

/// <summary>
/// How the stretcher's trip off goes: a few steps carried, then he slides off the back, lies there
/// while the monkeys walk on, gets up shaking his fist, and chases them off the pitch.
/// </summary>
public enum StretcherStage { Carry, Fallen, GetUp, Chase }

/// <summary>
/// A little cartoon on the pitch, while play waits:
/// <list type="bullet">
/// <item><see cref="SceneKind.Stretcher"/>: after a nasty foul two monkeys run on with a stretcher,
/// load the injured man and carry him a few steps; then he falls off, gets up and chases the
/// monkeys off the pitch (his side still plays a man short).</item>
/// <item><see cref="SceneKind.Arrest"/>: after a red card an American police car drives on, two cops
/// jump out, handcuff the player sent off, bundle him into the back seat and it drives away
/// (a "criminal foul": about half the reds).</item>
/// <item><see cref="SceneKind.WalkOff"/>: the other reds. He stomps off to the nearer touchline, stopping
/// to protest with his arms (and a cloud of curses); play waits only a moment, then restarts while
/// he is still on his way.</item>
/// </list>
/// Pure choreography: positions only, no physics. The player is already off his team's list.
/// </summary>
public sealed class Scene
{
    public const float MonkeySpeed = 9f, CarrySpeed = 6f, CopSpeed = 8f, MarchSpeed = 4.5f;
    public const float LoadTime = 1.0f, CuffTime = 1.3f;
    public const float CarryTime = 1.3f, FallenTime = 1.1f, GetUpTime = 0.8f;
    /// <summary>The fall off the stretcher: the wobble before it, and the flight (he lands at the end).</summary>
    public const float TipTime = 0.35f, FallTime = 0.6f;
    public const float FleeSpeed = 9.5f, ChaseSpeed = 8.5f;
    public const float VanSpeed = 14f, EscortSpeed = 4.5f, BoardTime = 1.1f;
    /// <summary>Walk-off: his pace, and how long play waits before restarting without him.</summary>
    public const float TrudgeSpeed = 3.2f, WalkOffWait = 1.8f;
    /// <summary>Arrest phases.</summary>
    public const int VanIn = 0, CopsOut = 1, Cuffing = 2, Escort = 3, Boarding = 4, VanOut = 5, ArrestDone = 6;

    public Scene(SceneKind kind, Player who)
    {
        Kind = kind;
        Who = who;
        Spot = who.Pos;
        float side = who.Pos.X >= 0f ? 1f : -1f;   // in from the nearer touchline
        Exit = new Vector2(side * (HalfWidth + 6f), who.Pos.Y);
        ToExit = new Vector2(side, 0f);
        // Stretcher bearers walk one behind the other, the stretcher between them, the front one
        // on the touchline side.
        A = Exit + ToExit * Half;
        B = Exit - ToExit * Half;
        if (kind == SceneKind.Arrest)
        {
            // The van drives along a lane 3 m above him (on screen), nose first, and parks with its
            // side door facing him; it starts out of the picture.
            Park = new Vector2(Spot.X + side * 1.5f, Spot.Y - 3.2f);
            V = new Vector2(side * (HalfWidth + 12f), Park.Y);
            FacingV = -ToExit;
            A = C = V;
            B = Spot;
        }
        else if (kind == SceneKind.WalkOff)
        {
            A = C = B = Spot;
            FacingB = ToExit;
        }
    }

    /// <summary>Arrest: the police car (centre of its footprint) and where it parks.</summary>
    public Vector2 V, FacingV;
    public Vector2 Park { get; }
    /// <summary>The car's back door, on the side towards the camera.</summary>
    public Vector2 Door => V + new Vector2(0f, 1.3f);
    /// <summary>Arrest: who is inside the car (not drawn).</summary>
    public bool CopAInside => Kind == SceneKind.Arrest && (Phase == VanIn || (Phase == Boarding && PhaseTime > 0.75f) || Phase >= VanOut);
    public bool CopCInside => Kind == SceneKind.Arrest && (Phase == VanIn || (Phase == Boarding && PhaseTime > 0.95f) || Phase >= VanOut);
    public bool PrisonerInside => Kind == SceneKind.Arrest && ((Phase == Boarding && PhaseTime > 0.4f) || Phase >= VanOut);
    /// <summary>Arrest: the car's back door is open (while the policemen get out and the prisoner gets in).</summary>
    public bool DoorOpen => Kind == SceneKind.Arrest && Phase >= CopsOut && Phase <= Boarding && !(Phase == Boarding && PhaseTime > BoardTime - 0.1f);

    private const float Half = 1.1f;   // half the stretcher's length
    /// <summary>Unit vector towards the touchline they came from.</summary>
    public Vector2 ToExit { get; }

    public SceneKind Kind { get; }
    public Player Who { get; }
    /// <summary>Where it happened.</summary>
    public Vector2 Spot { get; }
    /// <summary>Off the pitch, where the actors come from and go back to.</summary>
    public Vector2 Exit { get; }
    /// <summary>0 coming on, 1 loading / handcuffing, 2 going off, 3 done.</summary>
    public int Phase { get; private set; }
    public float PhaseTime { get; private set; }
    /// <summary>The two monkeys, or the policeman (A) and the player (B).</summary>
    public Vector2 A, B;
    public Vector2 FacingA = new(-1f, 0f), FacingB = new(-1f, 0f);
    public float WalkA, WalkB;
    /// <summary>Stretcher only: the injured man once he is off the stretcher.</summary>
    public Vector2 C, FacingC = new(1f, 0f);
    public float WalkC;
    public StretcherStage Stage { get; private set; }
    public float StageTime { get; private set; }
    public bool Done => Phase == (Kind switch { SceneKind.Arrest => ArrestDone, SceneKind.WalkOff => 1, _ => 3 });
    /// <summary>
    /// Both are big moments: play waits for the whole scene (the stretcher's fall and chase, the van
    /// driving away) and the camera watches it.
    /// </summary>
    public bool Blocking => Kind == SceneKind.WalkOff ? !Done && PhaseTime < WalkOffWait : !Done;
    /// <summary>Where the camera should look while the scene blocks play.</summary>
    public Vector2 Focus => Kind == SceneKind.WalkOff ? B : Kind == SceneKind.Arrest
        ? (Phase >= VanOut ? Vector2.Lerp(Park, V, 0.5f) : (Spot + (Phase == VanIn ? V : Park)) * 0.5f)
        : Phase switch
        {
            0 => (A + Spot) * 0.5f,
            1 => Spot,
            _ => Stage != StretcherStage.Carry ? (B + C) * 0.5f : (A + B) * 0.5f,
        };
    /// <summary>The injured man is on the stretcher / the player is in handcuffs.</summary>
    public bool Loaded => Kind == SceneKind.WalkOff ? Gesturing : Kind == SceneKind.Arrest
        ? Phase > Cuffing || (Phase == Cuffing && PhaseTime > CuffTime * 0.5f)
        : (Phase >= 2 && Stage == StretcherStage.Carry) || (Phase == 1 && PhaseTime > LoadTime * 0.5f);

    public void Step(float dt)
    {
        PhaseTime += dt;
        if (Kind == SceneKind.Stretcher) StepStretcher(dt);
        else if (Kind == SceneKind.WalkOff) StepWalkOff(dt);
        else StepArrest(dt);
    }

    private void StepStretcher(float dt)
    {
        switch (Phase)
        {
            case 0:
                bool a = Move(ref A, ref FacingA, ref WalkA, Spot + ToExit * Half, MonkeySpeed, dt);
                bool b = Move(ref B, ref FacingB, ref WalkB, Spot - ToExit * Half, MonkeySpeed, dt);
                if (a && b) Next();
                break;
            case 1:
                FacingA = Vec.NormOr(Spot - A, FacingA);
                FacingB = Vec.NormOr(Spot - B, FacingB);
                if (PhaseTime > LoadTime) Next();
                break;
            case 2:
                StepTripOff(dt);
                break;
        }
    }

    // Off, the slapstick way (play has restarted by now).
    private void StepTripOff(float dt)
    {
        StageTime += dt;
        Vector2 far = Exit + ToExit * 4f;   // well past the touchline, out of the picture
        switch (Stage)
        {
            case StretcherStage.Carry:
            {
                // He falls after a few steps, at the latest halfway to the touchline, so it always happens.
                if (_dropAt < 0f) _dropAt = MathF.Min(CarryTime, Vector2.Distance(B, Exit - ToExit * Half) * 0.5f / CarrySpeed);
                bool ea = Move(ref A, ref FacingA, ref WalkA, Exit + ToExit * Half, CarrySpeed, dt);
                bool eb = Move(ref B, ref FacingB, ref WalkB, Exit - ToExit * Half, CarrySpeed, dt);
                Who.Pos = (A + B) * 0.5f;
                if (ea && eb) { Next(); break; }
                if (StageTime > _dropAt)
                {
                    // The stretcher tips and he flies off the back end, tumbling, and lands well behind
                    // the rear monkey.
                    _fallFrom = C = (A + B) * 0.5f;
                    _fallTo = B - ToExit * 1.8f + new Vector2(0f, 0.6f);
                    FacingC = ToExit;
                    Who.Pos = C;
                    NextStage();
                }
                break;
            }
            case StretcherStage.Fallen:
                if (StageTime < FallTime)
                {
                    C = Vector2.Lerp(_fallFrom, _fallTo, StageTime / FallTime);
                    Who.Pos = C;
                }
                else C = _fallTo;
                // The monkeys have not noticed: on they go with the empty stretcher.
                Move(ref A, ref FacingA, ref WalkA, Exit + ToExit * Half, CarrySpeed, dt);
                Move(ref B, ref FacingB, ref WalkB, Exit - ToExit * Half, CarrySpeed, dt);
                if (StageTime > FallTime + FallenTime) NextStage();
                break;
            case StretcherStage.GetUp:
                // Up he gets, shaking his fist; the monkeys stop and look back at him: uh-oh.
                FacingA = Vec.NormOr(C - A, FacingA);
                FacingB = Vec.NormOr(C - B, FacingB);
                FacingC = Vec.NormOr(B - C, FacingC);
                if (StageTime > GetUpTime) NextStage();
                break;
            case StretcherStage.Chase:
            {
                bool fa = Move(ref A, ref FacingA, ref WalkA, far + ToExit * Half, FleeSpeed, dt);
                bool fb = Move(ref B, ref FacingB, ref WalkB, far - ToExit * Half, FleeSpeed, dt);
                bool fc = Move(ref C, ref FacingC, ref WalkC, far - ToExit * (Half + 1.5f), ChaseSpeed, dt);
                Who.Pos = C;
                if (fa && fb && fc) Next();
                break;
            }
        }
    }

    private float _dropAt = -1f;
    private Vector2 _fallFrom, _fallTo;

    /// <summary>
    /// Stretcher tilt for the drawing: 0 level, 1 wobbling (just before he falls), 2 tipped back
    /// (as he slides off).
    /// </summary>
    public int Tilt => Kind != SceneKind.Stretcher || Phase != 2 ? 0
        : Stage == StretcherStage.Carry ? (_dropAt >= 0f && StageTime > _dropAt - TipTime ? 1 : 0)
        : Stage == StretcherStage.Fallen && StageTime < 0.25f ? 2 : 0;

    /// <summary>Seconds since he came off the stretcher (the flight, the bump, lying there); -1 before.</summary>
    public float SinceFall => Kind == SceneKind.Stretcher && Phase == 2 && Stage == StretcherStage.Fallen ? StageTime : -1f;

    private void StepWalkOff(float dt)
    {
        // Straight for the nearer touchline, in no hurry and far from happy: every few steps he stops,
        // turns back towards where it happened and waves his arms about.
        if (Gesturing) FacingB = -ToExit;
        else if (Move(ref B, ref FacingB, ref WalkB, Exit, TrudgeSpeed, dt)) Next();
        Who.Pos = B;
    }

    /// <summary>Walk-off: one round of steps then protests, repeated.</summary>
    public const float TrudgeSteps = 1.3f, ProtestTime = 1.0f;

    /// <summary>Walk-off: he has stopped to protest (at once, then after every few steps).</summary>
    public bool Gesturing => Kind == SceneKind.WalkOff && Phase == 0
        && (PhaseTime % (TrudgeSteps + ProtestTime)) < ProtestTime
        && MathF.Abs(B.X) < HalfWidth;   // past the touchline he just goes

    private void NextStage()
    {
        Stage++;
        StageTime = 0f;
    }

    private void StepArrest(float dt)
    {
        // A beside his left arm, C beside his right (on screen), once they have hold of him.
        Vector2 left = B + new Vector2(-0.6f, 0f), right = B + new Vector2(0.6f, 0f);
        switch (Phase)
        {
            case VanIn:
                // Brakes on over the last few metres.
                float speed = MathF.Max(3f, MathF.Min(VanSpeed, Vector2.Distance(V, Park) * 2.5f));
                var f = FacingV;
                if (Move(ref V, ref f, ref _vanWalk, Park, speed, dt)) Next();
                A = C = Door;
                FacingB = Vec.NormOr(V - B, FacingB);
                break;
            case CopsOut:
                bool a = Move(ref A, ref FacingA, ref WalkA, left, CopSpeed, dt);
                bool c = Move(ref C, ref FacingC, ref WalkC, right, CopSpeed, dt);
                if (a && c) Next();
                break;
            case Cuffing:
                FacingA = Vec.NormOr(B - A, FacingA);
                FacingC = Vec.NormOr(B - C, FacingC);
                if (PhaseTime > CuffTime) Next();
                break;
            case Escort:
            {
                // Frog-marched to the door between them.
                bool done = Move(ref B, ref FacingB, ref WalkB, Door + new Vector2(0f, 0.4f), EscortSpeed, dt);
                Move(ref A, ref FacingA, ref WalkA, B + new Vector2(-0.6f, 0f), EscortSpeed * 1.5f, dt);
                Move(ref C, ref FacingC, ref WalkC, B + new Vector2(0.6f, 0f), EscortSpeed * 1.5f, dt);
                FacingA = FacingC = FacingB;
                if (done) Next();
                break;
            }
            case Boarding:
                // In he goes, then the policemen, and the door slams.
                Move(ref B, ref FacingB, ref WalkB, Door, 3f, dt);
                if (PhaseTime > 0.4f) Move(ref A, ref FacingA, ref WalkA, Door, 4f, dt);
                if (PhaseTime > 0.6f) Move(ref C, ref FacingC, ref WalkC, Door, 4f, dt);
                if (PhaseTime > BoardTime) { FacingV = ToExit; Next(); }
                break;
            case VanOut:
            {
                // Off it goes, siren on, the way it came.
                var target = new Vector2(Exit.X + ToExit.X * 10f, V.Y);
                float s = MathF.Min(VanSpeed, 4f + PhaseTime * 10f);
                var fv = FacingV;
                bool gone = Move(ref V, ref fv, ref _vanWalk, target, s, dt);
                A = B = C = Door;
                if (gone) Next();
                break;
            }
        }
        Who.Pos = B;
    }

    private float _vanWalk;

    private void Next()
    {
        Phase++;
        PhaseTime = 0f;
    }

    private static bool Move(ref Vector2 pos, ref Vector2 facing, ref float walk, Vector2 target, float speed, float dt)
    {
        Vector2 d = target - pos;
        float dist = d.Length(), step = speed * dt;
        if (dist <= step)
        {
            pos = target;
            return true;
        }
        facing = d / dist;
        pos += facing * step;
        walk += step;
        return false;
    }
}
