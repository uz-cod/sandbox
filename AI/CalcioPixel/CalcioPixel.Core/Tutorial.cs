using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

/// <summary>
/// HOW TO PLAY: a quick guided tour. Each step is a little scene on a real pitch where the game itself
/// presses the buttons (or swipes) for player 1, so you see the move done while the caption says how
/// to do it with your keys or your thumb. Fire / a tap skips to the next step, Esc / back leaves.
/// </summary>
public sealed partial class Tutorial
{
    public enum Lesson { Move, Pass, Shot, Curl, LongBall, Showpiece, Tackle, Penalty, Surprises }

    public static readonly Lesson[] Lessons = Enum.GetValues<Lesson>();
    /// <summary>
    /// Seconds each scene stands still at the start, so the caption can be read before anything moves.
    /// </summary>
    public const float Lead = 1.2f;
    /// <summary>
    /// Seconds each scene runs before moving on by itself: the lead, the scripted action, and time to
    /// watch how it ends (testers found the first version too quick to follow).
    /// </summary>
    private static readonly float[] Durations = [Lead + 5f, Lead + 5.5f, Lead + 5.5f, Lead + 5.5f, Lead + 6f, Lead + 7f, Lead + 5.5f, Lead + 6f, TeaserLength];

    public int Step { get; private set; }
    public float Time { get; private set; }
    public bool Done { get; private set; }
    public Match Match { get; private set; } = null!;
    public Lesson Current => Lessons[Step];
    public float StepDuration => Durations[Step];

    private Team Us => Match.Teams[0];
    /// <summary>+1 / -1: the y direction of the goal the scenes attack (the camera leans that way).</summary>
    public float AttackSign => _up;
    private float _up;            // +1 / -1: the y direction of the goal we attack
    private bool _struck;         // the scripted press of this scene has happened
    private Player? _target;

    public Tutorial() => Begin(0);

    /// <summary>Next step (or the end).</summary>
    public void Next()
    {
        if (Step + 1 >= Lessons.Length) Done = true;
        else Begin(Step + 1);
    }

    private void Begin(int step)
    {
        Step = step;
        Time = 0f;
        _struck = false;
        _target = null;
        if (Current == Lesson.Surprises) { StartClip(0); return; }
        Match = new Match(1e6f, 1, 11 + step, new MatchOptions { Weather = Weather.Sunny });
        Match.ForceOpenPlay();
        Match.ClearMessage();
        _up = MathF.Sign(Us.OppGoal.Y);
        Setup(Current);
        Match.PrimeInput(Buttons.None, Buttons.None);
    }

    /// <summary>Metres from our attacking goal line, x across: a point on the pitch.</summary>
    private Vector2 At(float x, float fromGoal) => new(x, Us.OppGoal.Y - _up * fromGoal);

    private Buttons Towards(Vector2 from, Vector2 to)
    {
        Vector2 d = to - from;
        var b = Buttons.None;
        if (d.X > 0.8f) b |= Buttons.Right; else if (d.X < -0.8f) b |= Buttons.Left;
        if (d.Y > 0.8f) b |= Buttons.Down; else if (d.Y < -0.8f) b |= Buttons.Up;
        return b;
    }

    private Buttons Forward => _up < 0 ? Buttons.Up : Buttons.Down;

    private void Give(Player p)
    {
        Match.Ball.Owner = p;
        Match.Ball.Place(p.Pos + p.Facing * 0.5f);
        Match.Ball.Owner = p;
        Us.Human!.Controlled = p;
    }

    /// <summary>Everybody not in the scene stands well out of the way.</summary>
    private void ClearPitch()
    {
        int i = 0;
        foreach (var p in Match.AllPlayers)
        {
            p.Vel = Vector2.Zero;
            if (p.IsKeeper) continue;
            float side = (i++ % 2 == 0) ? -1f : 1f;
            p.Pos = new Vector2(side * (HalfWidth - 1f), Us.OppGoal.Y * -0.1f + i * 0.5f);
        }
        Match.Teams[1].Keeper.Pos = new Vector2(0f, Us.OppGoal.Y - _up * 1f);
    }

    private void Setup(Lesson l)
    {
        ClearPitch();
        var me = Us.Players[7];
        var mate = Us.Players[9];
        var fw2 = Us.Players[10];
        switch (l)
        {
            case Lesson.Move:
                me.Pos = At(0f, 40f);
                me.Facing = new Vector2(0f, _up);
                Give(me);
                break;
            case Lesson.Pass:
                me.Pos = At(-10f, 62f);   // far from goal: no showpiece ring to distract
                mate.Pos = At(9f, 54f);
                me.Facing = Vec.NormOr(mate.Pos - me.Pos, Vector2.UnitY);
                Give(me);
                _target = mate;
                break;
            case Lesson.Shot:
                me.Pos = At(-3f, 19f);
                me.Facing = new Vector2(0f, _up);
                Give(me);
                break;
            case Lesson.Curl:
                me.Pos = At(12f, 18f);
                me.Facing = new Vector2(0f, _up);
                Give(me);
                break;
            case Lesson.LongBall:
                me = Us.Players[2];
                me.Pos = At(-6f, 85f);
                mate.Pos = At(4f, 45f);
                me.Facing = new Vector2(0f, _up);
                Give(me);
                _target = mate;
                break;
            case Lesson.Showpiece:
                me = Us.Players[8];
                me.Pos = At(HalfWidth - 6f, 24f);
                mate.Pos = At(-1f, 22f);
                fw2.Pos = At(4f, 24f);
                Us.Players[5].Pos = At(-14f, 26f);
                me.Facing = new Vector2(-1f, 0f);
                Give(me);
                break;
            case Lesson.Tackle:
            {
                var them = Match.Teams[1].Players[9];
                them.Pos = At(2f, 60f);
                them.Facing = new Vector2(0f, -_up);
                Match.Ball.Owner = them;
                Match.Ball.Place(them.Pos);
                Match.Ball.Owner = them;
                me.Pos = At(0f, 70f);
                Us.Human!.Controlled = me;
                _target = them;
                break;
            }
            case Lesson.Penalty:
                Match.TutorialPenalty(Us);
                break;
        }
    }

    /// <summary>One tick: the scripted input for this scene, then the match step.</summary>
    public void Tick(float dt)
    {
        if (Current == Lesson.Surprises) { TickTeaser(dt); return; }
        Time += dt;
        if (Time < Lead) return;   // the scene holds still while the caption is read
        var b = Script();
        Match.Step(b, Buttons.None);
        Match.Events &= ~Sfx.Whistle;   // no whistles on every scene change
        if (Time >= StepDuration) Next();
    }

    private Buttons Script()
    {
        var c = Us.Human!;
        var me = c.Controlled;
        float t = Time - Lead;
        switch (Current)
        {
            case Lesson.Move:
                // A little square: right, forward, left, back.
                return t < 0.4f ? Buttons.None : t < 1.4f ? Buttons.Right : t < 2.4f ? Forward : t < 3.4f ? Buttons.Left : Buttons.None;
            case Lesson.Pass:
                if (t > 0.8f && t < 0.88f) return Towards(me!.Pos, _target!.Pos) | Buttons.Fire;   // a tap
                if (t > 2.8f && !_struck && Match.Ball.Owner == _target)
                {
                    _struck = true;
                    return Buttons.Fire | Towards(_target.Pos, Us.Players[7].Pos);   // and back
                }
                return Buttons.None;
            case Lesson.Shot:
                // Hold fire for half a second towards goal, then let go.
                if (t > 0.8f && t < 1.3f) return Buttons.Fire | Forward;
                return Buttons.None;
            case Lesson.Curl:
                if (t > 0.8f && !_struck)
                {
                    _struck = true;
                    // Aimed outside the far post, bending back in.
                    Match.QueueSwipe(0, new Vector2(-0.55f, _up), 0.75f, -_up * 0.9f);
                }
                return Buttons.None;
            case Lesson.LongBall:
                if (t > 0.8f && t < 1.4f) return Buttons.Fire | Forward;
                return Buttons.None;
            case Lesson.Showpiece:
                if (t > 1.2f && t < 1.28f) return Buttons.Fire | Buttons.Left;   // the cross
                if (t > 1.5f && !_struck && Match.FlairReady(Us))
                {
                    _struck = true;
                    return Buttons.Fire;   // the ring flashed: strike!
                }
                return Buttons.None;
            case Lesson.Tackle:
                if (me == null || _target == null) return Buttons.None;
                float d = Vector2.Distance(me.Pos, _target.Pos);
                if (!_struck && d < 3.2f)
                {
                    _struck = true;
                    return Buttons.Fire | Towards(me.Pos, _target.Pos);
                }
                return _struck ? Buttons.None : Towards(me.Pos, _target.Pos);
            case Lesson.Penalty:
                if (t > 1.5f && t < 1.58f) return Buttons.Fire | Buttons.Left;   // tap, stick left: placed in the left corner
                return Buttons.None;
        }
        return Buttons.None;
    }
}
