namespace CalcioPixel.Core;

public enum Weather { Random, Sunny, Rain, Mud, Wind }   // (snow removed: you could not see a thing)

/// <summary>
/// How often something silly happens in a match: a dog on the pitch, the ball bursting, the referee
/// knocked out, the groundsman mowing, pigeons. Never the same one twice in a row.
/// </summary>
public enum Mishaps { Off, Sometimes, Often }

/// <summary>
/// A player's speciality: Bomber shoots harder, Winger is quicker, HardMan goes to ground more and
/// gets booked more, Butterfingers (keepers only) lets the ball slip like a bar of soap.
/// </summary>
public enum Trait { None, Bomber, Winger, HardMan, Butterfingers }

/// <summary>
/// How a match is played. The defaults are a plain match, as the tests and the attract mode expect;
/// the menu turns on the rest.
/// </summary>
public sealed record MatchOptions
{
    /// <summary>Practice: the opponents' outfield players are cones, their keeper is real, no clock.</summary>
    public bool Training { get; init; }
    public Weather Weather { get; init; } = Weather.Sunny;
    /// <summary>A pitch several times longer than a real one, the kind that never ends in cartoons.</summary>
    public bool LongPitch { get; init; }
    /// <summary>Holes open up on the pitch now and then: a ball that drops in is a goal for the other side.</summary>
    public bool Holes { get; init; }
    public bool FireBall { get; init; }
    /// <summary>Gags during the match (never in practice).</summary>
    public Mishaps Mishaps { get; init; }
    /// <summary>Some players have a speciality (striker, flying winger, hard man, butterfingers keeper).</summary>
    public bool Traits { get; init; }
    /// <summary>How good the CPU is against a human (see <see cref="Skill"/>).</summary>
    public Difficulty Difficulty { get; init; } = Difficulty.Normal;
    /// <summary>The attract mode behind the menu: mishaps come often (a shop window for the surprises).</summary>
    public bool Showcase { get; init; }
    /// <summary>Cup sides (see <see cref="Cup.Styles"/>): the red team's and the blue team's character, null = plain.</summary>
    public TeamStyle? StyleA { get; init; }
    public TeamStyle? StyleB { get; init; }
    /// <summary>Cup: a draw after the second half goes straight to penalties (no extra time).</summary>
    public bool StraightToPenalties { get; init; }
    /// <summary>League: a draw is a draw (no extra time, no penalties).</summary>
    public bool Draws { get; init; }
}
