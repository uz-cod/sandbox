namespace CalcioPixel.Core;

/// <summary>
/// Pitch geometry in metres. Origin at the centre spot, X to the right, Y downwards
/// (the same orientation as the screen), so the "top" goal is at Y = -HalfLength.
/// </summary>
public static class Pitch
{
    public const float HalfWidth = 34f;        // 68 m wide
    public const float HalfLength = 52.5f;     // 105 m long
    public const float GoalHalfWidth = 3.66f;  // 7.32 m
    public const float GoalHeight = 2.44f;
    public const float GoalDepth = 2f;
    public const float BoxHalfWidth = 20.16f;  // penalty area 40.32 m
    public const float BoxDepth = 16.5f;
    public const float PostRadius = 0.06f;
    public const float CentreCircle = 9.15f;
}
