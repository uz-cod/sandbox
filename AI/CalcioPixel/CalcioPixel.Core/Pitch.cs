namespace CalcioPixel.Core;

/// <summary>
/// Pitch geometry in metres. Origin at the centre spot, X to the right, Y downwards
/// (the same orientation as the screen), so the "top" goal is at Y = -HalfLength.
/// </summary>
public static class Pitch
{
    public const float HalfWidth = 34f;        // 68 m wide
    public const float NormalHalfLength = 52.5f;  // 105 m long
    /// <summary>The cartoon pitch that never ends: five times as long, everything else as normal.</summary>
    public const float LongHalfLength = 262.5f;

    [ThreadStatic] private static float _halfLength;

    /// <summary>
    /// Half length of the pitch being played on. Set by each <see cref="Match"/> (constructor and every
    /// tick), so a long-pitch match and the normal attract-mode demo can live side by side. Per thread,
    /// because tests run matches in parallel.
    /// </summary>
    public static float HalfLength
    {
        get => _halfLength == 0f ? NormalHalfLength : _halfLength;
        set => _halfLength = value;
    }
    public const float GoalHalfWidth = 3.66f;  // 7.32 m
    public const float GoalHeight = 2.44f;
    public const float GoalDepth = 2f;
    public const float BoxHalfWidth = 20.16f;  // penalty area 40.32 m
    public const float BoxDepth = 16.5f;
    public const float PostRadius = 0.06f;
    public const float CentreCircle = 9.15f;
}
