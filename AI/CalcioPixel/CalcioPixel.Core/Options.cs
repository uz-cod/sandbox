namespace CalcioPixel.Core;

public enum Weather { Random, Sunny, Rain, Snow, Mud, Wind }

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
    /// <summary>Some players have a speciality (striker, flying winger, hard man, butterfingers keeper).</summary>
    public bool Traits { get; init; }
}
