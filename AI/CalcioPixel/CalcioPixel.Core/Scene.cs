using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public enum SceneKind { Stretcher, Arrest }

/// <summary>
/// A little cartoon on the pitch, while play waits:
/// <list type="bullet">
/// <item><see cref="SceneKind.Stretcher"/>: after a nasty foul two monkeys run on with a stretcher,
/// load the injured man and carry him off (his side plays a man short).</item>
/// <item><see cref="SceneKind.Arrest"/>: after a red card a policeman walks on, handcuffs the
/// player sent off and marches him away.</item>
/// </list>
/// Pure choreography: positions only, no physics. The player is already off his team's list.
/// </summary>
public sealed class Scene
{
    public const float MonkeySpeed = 9f, CarrySpeed = 6f, CopSpeed = 8f, MarchSpeed = 4.5f;
    public const float LoadTime = 1.0f, CuffTime = 1.3f;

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
    public bool Done => Phase == 3;
    /// <summary>Play waits until the man is on the stretcher / in handcuffs; the walk off happens during play.</summary>
    public bool Blocking => Phase < 2;
    /// <summary>The injured man is on the stretcher / the player is in handcuffs.</summary>
    public bool Loaded => Phase >= 2 || (Phase == 1 && PhaseTime > (Kind == SceneKind.Stretcher ? LoadTime : CuffTime) * 0.5f);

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
                bool ea = Move(ref A, ref FacingA, ref WalkA, Exit + ToExit * Half, CarrySpeed, dt);
                bool eb = Move(ref B, ref FacingB, ref WalkB, Exit - ToExit * Half, CarrySpeed, dt);
                Who.Pos = (A + B) * 0.5f;
                if (ea && eb) Next();
                break;
        }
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
