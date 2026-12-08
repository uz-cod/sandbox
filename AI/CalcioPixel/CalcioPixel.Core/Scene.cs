using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public enum SceneKind { Stretcher, Arrest }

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
/// <item><see cref="SceneKind.Arrest"/>: after a red card a policeman walks on, handcuffs the
/// player sent off and marches him away.</item>
/// </list>
/// Pure choreography: positions only, no physics. The player is already off his team's list.
/// </summary>
public sealed class Scene
{
    public const float MonkeySpeed = 9f, CarrySpeed = 6f, CopSpeed = 8f, MarchSpeed = 4.5f;
    public const float LoadTime = 1.0f, CuffTime = 1.3f;
    public const float CarryTime = 1.3f, FallenTime = 1.1f, GetUpTime = 0.8f;
    public const float FleeSpeed = 9.5f, ChaseSpeed = 8.5f;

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
    }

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
    public bool Done => Phase == 3;
    /// <summary>
    /// Play waits until the man is in handcuffs (the march off happens during play); for the
    /// stretcher it waits for the whole gag, fall and chase included, so the camera can watch it.
    /// </summary>
    public bool Blocking => Kind == SceneKind.Stretcher ? Phase < 3 : Phase < 2;
    /// <summary>Where the camera should look while the scene blocks play.</summary>
    public Vector2 Focus => Phase switch
    {
        0 => (A + Spot) * 0.5f,
        1 => Spot,
        _ => Kind == SceneKind.Stretcher && Stage != StretcherStage.Carry ? (B + C) * 0.5f : (A + B) * 0.5f,
    };
    /// <summary>The injured man is on the stretcher / the player is in handcuffs.</summary>
    public bool Loaded => (Phase >= 2 && Stage == StretcherStage.Carry) || (Phase == 1 && PhaseTime > (Kind == SceneKind.Stretcher ? LoadTime : CuffTime) * 0.5f);

    public void Step(float dt)
    {
        PhaseTime += dt;
        if (Kind == SceneKind.Stretcher) StepStretcher(dt);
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
                    // He slides off the back end and lands beside the rear monkey.
                    C = B + new Vector2(0f, 0.7f);
                    FacingC = ToExit;
                    Who.Pos = C;
                    NextStage();
                }
                break;
            }
            case StretcherStage.Fallen:
                // The monkeys have not noticed: on they go with the empty stretcher.
                Move(ref A, ref FacingA, ref WalkA, Exit + ToExit * Half, CarrySpeed, dt);
                Move(ref B, ref FacingB, ref WalkB, Exit - ToExit * Half, CarrySpeed, dt);
                if (StageTime > FallenTime) NextStage();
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

    private void NextStage()
    {
        Stage++;
        StageTime = 0f;
    }

    private void StepArrest(float dt)
    {
        switch (Phase)
        {
            case 0:
                B = Who.Pos;
                FacingB = Vec.NormOr(A - B, FacingB);
                Vector2 stop = Who.Pos + Vec.NormOr(A - Who.Pos, Vector2.UnitX) * 0.7f;
                if (Move(ref A, ref FacingA, ref WalkA, stop, CopSpeed, dt)) Next();
                break;
            case 1:
                FacingA = Vec.NormOr(B - A, FacingA);
                if (PhaseTime > CuffTime) Next();
                break;
            case 2:
                // Marched off: the policeman leads, holding him by the arm.
                bool done = Move(ref A, ref FacingA, ref WalkA, Exit, MarchSpeed, dt);
                Vector2 beside = A + Vec.Perp(FacingA) * 0.55f - FacingA * 0.2f;
                Move(ref B, ref FacingB, ref WalkB, beside, MarchSpeed * 1.3f, dt);
                FacingB = FacingA;
                Who.Pos = B;
                if (done) Next();
                break;
        }
    }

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
