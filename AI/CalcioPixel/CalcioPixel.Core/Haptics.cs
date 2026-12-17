namespace CalcioPixel.Core;

/// <summary>
/// The moments worth a buzz on a phone, from the human side's point of view (the renderer turns them
/// into vibration patterns). Rare on purpose: goals, posts, your saves and tackles, showpieces, a bang.
/// </summary>
[Flags]
public enum Haptic
{
    None = 0,
    GoalFor = 1,        // you scored (or, with two players, anybody did)
    GoalAgainst = 2,    // the CPU scored against you
    Post = 4,           // woodwork
    Save = 8,           // your keeper saved
    Tackle = 16,        // your man won the ball with a tackle
    Flair = 32,         // your showpiece finish
    Boom = 64,          // a red card or the ball bursting
    Win = 128,          // you won: final whistle (or shoot-out)
    Miss = 256,         // your penalty in the shoot-out missed or saved
}

public sealed partial class Match
{
    /// <summary>This tick's buzzes; the renderer reads and clears them like <see cref="Events"/>.</summary>
    public Haptic Haptics;

    private static bool HumanSide(Team t) => t.Human != null;

    /// <summary>A goal for <paramref name="team"/>: a buzz for whichever side has a human on it.</summary>
    private void BuzzGoal(Team team)
    {
        if (Training && !HumanSide(team)) return;
        if (HumanSide(team)) Haptics |= Haptic.GoalFor;
        else if (HumanSide(team.Opponent)) Haptics |= Haptic.GoalAgainst;
    }

    private void BuzzSave(Team keeperTeam)
    {
        if (HumanSide(keeperTeam)) Haptics |= Haptic.Save;
    }

    private void BuzzIfHuman(Player? p, Haptic h)
    {
        if (p != null && p.Team.Human?.Controlled == p) Haptics |= h;
    }
}
