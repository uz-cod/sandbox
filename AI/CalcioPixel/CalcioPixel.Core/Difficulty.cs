namespace CalcioPixel.Core;

/// <summary>How good the CPU is when it plays a human (menu: CPU LEVEL). Normal is the game as it was.</summary>
public enum Difficulty { Easy, Normal, Hard }

/// <summary>
/// The knobs one level turns, applied only to a CPU team facing a human one (the human's own
/// AI team-mates, the attract mode and CPU-vs-CPU are always Normal).
/// </summary>
internal sealed record Skill(
    float Pace,       // run and dribble speed
    float Accel,      // how quickly they get going and turn
    float Think,      // seconds between decisions on the ball (lower = quicker reactions)
    float Aim,        // shooting error
    float Save,       // added to the keeper's chance of holding a shot
    float Tackle)     // how often they go to ground to win the ball
{
    public static readonly Skill Easy = new(0.88f, 0.75f, 1.5f, 2.0f, -0.12f, 0.6f);
    public static readonly Skill Normal = new(1f, 1f, 1f, 1f, 0f, 1f);
    public static readonly Skill Hard = new(1.1f, 1.35f, 0.6f, 0.5f, 0.08f, 1.5f);
}

public sealed partial class Match
{
    internal Skill SkillOf(Team t)
    {
        var level = t.Human != null || t.Opponent.Human == null ? Skill.Normal
            : Options.Difficulty switch { Difficulty.Easy => Skill.Easy, Difficulty.Hard => Skill.Hard, _ => Skill.Normal };
        // A cup side's character comes on top of the level (the human's side has it too: slow pensioners are slow).
        return StyleOf(t) is { } s
            ? new Skill(level.Pace * s.Pace, level.Accel * s.Accel, level.Think * s.Think, level.Aim * s.Aim, level.Save + s.Save, level.Tackle * s.Tackle)
            : level;
    }
}
