namespace CalcioPixel.Core;

/// <summary>
/// How good the CPU is when it plays a human (menu: CPU LEVEL). Each level also says how much of a
/// show the CPU puts on: bananas, crosses and showpieces are rare on easy, more frequent on normal
/// and frequent on hard, where the CPU is also quicker on the ball than you and hard to rob.
/// </summary>
public enum Difficulty { Easy, Normal, Hard, MegaHard }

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
    float Tackle,     // how often they go to ground to win the ball (and nick it off your feet)
    float Curl,       // chance that a shot is a curled one (the banana, round the keeper)
    float Flair,      // chance of going for a showpiece when the ball comes in just right
    float Cross,      // chance that a ball from out wide into the box is a proper cross
    float Shoot,      // how keen they are to shoot (multiplies the chance of a shot when in range)
    float Shield,     // multiplies your chance of nicking the ball off their feet (lower = they keep it better)
    float Sense,      // metres at which they feel you closing in and look for a pass
    float Dribble,    // extra speed with the ball at their feet (on top of Pace)
    float Pass,       // how firmly they zip a ground pass (harder to cut out)
    float Runs,       // how often their forwards attack the box when they have the ball (0..1)
    float Power,      // shot speed (a harder shot is harder to hold)
    float Build)      // building the play: chance, at each decision, of a pass forward even with nobody
                      // on them, and of the passer going on for the return (give-and-go)
{
    public static readonly Skill Easy = new(0.88f, 0.75f, 1.5f, 2.0f, -0.12f, 0.6f, 0.08f, 0.12f, 0.25f, 0.7f, 1.3f, 2.0f, 0.95f, 0.9f, 0.3f, 1f, 0.03f);
    public static readonly Skill Normal = new(1f, 1f, 1f, 1f, 0f, 1f, 0.25f, 0.45f, 0.55f, 1f, 0.7f, 3f, 1.08f, 1.15f, 0.85f, 1f, 0.05f);
    public static readonly Skill Hard = new(1.14f, 1.5f, 0.45f, 0.35f, 0.12f, 2.0f, 0.5f, 0.75f, 0.85f, 1.35f, 0.35f, 3.5f, 1.1f, 1.3f, 1f, 1.1f, 0.14f);
    public static readonly Skill MegaHard = new(1.2f, 1.8f, 0.3f, 0.12f, 0.18f, 2.6f, 0.55f, 0.9f, 0.95f, 1.15f, 0.2f, 3.5f, 1.18f, 1.4f, 1f, 1.32f, 0.2f);
}

public sealed partial class Match
{
    internal Skill SkillOf(Team t)
    {
        var level = t.Human != null || t.Opponent.Human == null ? Skill.Normal
            : Options.Difficulty switch { Difficulty.Easy => Skill.Easy, Difficulty.Hard => Skill.Hard, Difficulty.MegaHard => Skill.MegaHard, _ => Skill.Normal };
        // A cup side's character comes on top of the level (the human's side has it too: slow pensioners are slow).
        return StyleOf(t) is { } s
            ? level with { Pace = level.Pace * s.Pace, Accel = level.Accel * s.Accel, Think = level.Think * s.Think, Aim = level.Aim * s.Aim, Save = level.Save + s.Save, Tackle = level.Tackle * s.Tackle }
            : level;
    }
}
