using CalcioPixel.Core;
using Xunit;

namespace CalcioPixel.Tests;

public class PartyTests
{
    private static Match Ended(string cmd)
    {
        var m = new Match(600f, 0, 21);
        m.ForceOpenPlay();
        m.Debug(cmd);
        Assert.Equal(MatchPhase.FullTime, m.Phase);
        return m;
    }

    [Theory]
    [InlineData(PartyKind.Jump)]
    [InlineData(PartyKind.Conga)]
    [InlineData(PartyKind.Plane)]
    [InlineData(PartyKind.Bow)]
    public void The_winners_celebrate_for_a_few_seconds_then_stop(PartyKind kind)
    {
        var m = Ended("party:" + kind.ToString().ToLowerInvariant());
        Assert.Equal(kind, m.Party);
        Assert.NotNull(m.PartyFocus);
        var winners = m.Teams[0].Players.Where(p => !p.IsKeeper).ToList();
        for (int i = 0; i < 60 * 15 && m.PartyTime < 2.5f; i++) m.Step(Buttons.None, Buttons.None);   // the run to the terrace, then partying
        Assert.True(m.PartyTime >= 2.5f, "they got to their terrace and started");
        int partying = winners.Count(p => p.State == PlayerState.Celebrating && p.Pose == (int)kind);
        Assert.True(partying >= winners.Count / 2, $"{partying} of {winners.Count} celebrating");
        Assert.DoesNotContain(m.Teams[1].Players, p => p.Pose != 0);   // the losers do not
        for (int i = 0; i < 60 * 5; i++) m.Step(Buttons.None, Buttons.None);
        Assert.DoesNotContain(winners, p => p.State == PlayerState.Celebrating);
        Assert.Null(m.PartyFocus);
    }

    [Fact]
    public void The_celebration_is_picked_at_random_among_the_four()
    {
        var seen = new HashSet<PartyKind>();
        for (int seed = 1; seed <= 40; seed++)
        {
            var m = new Match(600f, 0, seed);
            m.ForceOpenPlay();
            m.Debug("party");
            seen.Add(m.Party);
        }
        Assert.Equal(4, seen.Count);
        Assert.DoesNotContain(PartyKind.None, seen);
    }

    [Theory]
    [InlineData("party:conga", 0)]
    [InlineData("party:conga:blue", 1)]
    public void The_winners_celebrate_under_their_own_terrace_which_goes_wild(string cmd, int winner)
    {
        var m = Ended(cmd);
        Assert.Equal(winner + 1, m.CheeringCurva);
        float sign = winner == Match.CurvaTopTeam ? -1f : 1f;
        Assert.Equal(sign, m.PartySign);
        for (int i = 0; i < 60 * 15 && m.PartyTime < 2f; i++) m.Step(Buttons.None, Buttons.None);
        var line = m.Teams[winner].Players.Where(p => !p.IsKeeper).ToList();
        float meanY = line.Average(p => p.Pos.Y);
        Assert.True(meanY * sign > m.PitchHalfLength - 16f, $"celebrating at y={meanY}, near their end");
        Assert.True(m.PartyFocus!.Value.Y * sign > meanY * sign, "the camera leans towards the terrace");
    }

    [Fact]
    public void A_goal_sets_the_scorers_terrace_off()
    {
        var m = new Match(600f, 0, 21);
        m.ForceOpenPlay();
        Assert.Equal(0, m.CheeringCurva);
        m.Debug("shot");
        for (int i = 0; i < 60 * 3 && m.Phase != MatchPhase.GoalScored; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(MatchPhase.GoalScored, m.Phase);
        Assert.Equal(1, m.CheeringCurva);   // the reds scored
    }
}
