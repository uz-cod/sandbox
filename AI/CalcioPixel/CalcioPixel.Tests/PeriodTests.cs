using System.Numerics;
using CalcioPixel.Core;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Tests;

/// <summary>Added time, letting an attack finish, extra time and the penalty shootout.</summary>
public class PeriodTests
{
    private static void Step(Match m, int ticks, Buttons b = Buttons.None)
    {
        for (int i = 0; i < ticks; i++) m.Step(b, Buttons.None);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    public void The_referee_adds_a_little_time_and_does_not_blow_at_the_exact_minute(int seed)
    {
        var m = new Match(60f, 0, seed);
        m.ForceOpenPlay();
        m.ForceClock(59f);
        bool sawAdded = false;
        for (int i = 0; i < 60 * 30 && m.Phase == MatchPhase.Play; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            if (m.Phase == MatchPhase.Play && m.Clock > 60f) { sawAdded = true; Assert.InRange(m.AddedMinutes, 1, 4); }
        }
        Assert.True(sawAdded, "no added time");
        Assert.Equal(MatchPhase.HalfTime, m.Phase);
    }

    [Fact]
    public void An_attack_near_the_box_is_allowed_to_finish_but_play_in_midfield_is_not()
    {
        // Ball in midfield: whistle as soon as the added time is up.
        var a = new Match(60f, 0, 4);
        a.ForceOpenPlay();
        a.ForceClock(60f + 60f * 0.08f + 0.01f);   // past any added time
        foreach (var p in a.AllPlayers) p.Pos = new Vector2(p.Pos.X, 0f);
        a.Ball.Place(Vector2.Zero);
        Step(a, 2);
        Assert.Equal(MatchPhase.HalfTime, a.Phase);

        // Ball at the edge of a box, nobody near: he waits.
        var b = new Match(60f, 0, 4);
        b.ForceOpenPlay();
        b.ForceClock(60f + 60f * 0.08f + 0.01f);
        foreach (var p in b.AllPlayers.Where(p => !p.IsKeeper)) p.Pos = new Vector2(p.Pos.X, 0f);
        b.Ball.Place(new Vector2(5f, HalfLength - 20f));
        Step(b, 2);
        Assert.Equal(MatchPhase.Play, b.Phase);
        // ...but not for ever.
        bool ended = false;
        for (int i = 0; i < 60 * 12 && !ended; i++) { b.Step(Buttons.None, Buttons.None); ended = b.Phase != MatchPhase.Play; }
        Assert.True(ended, "the half never ended");
    }

    /// <summary>Plays to the end of the current half quickly.</summary>
    private static void EndHalfNow(Match m)
    {
        for (int guard = 0; guard < 4000 && m.Phase == MatchPhase.Play; guard++)
        {
            if (m.Restart == RestartKind.KickOff) m.ForceOpenPlay();   // a human kick-off would wait for us
            m.ForceClock(MathF.Max(m.Clock, m.CurrentHalfDuration * 1.25f));
            m.Step(Buttons.None, Buttons.None);
        }
    }

    [Fact]
    public void A_draw_goes_to_two_short_halves_of_extra_time_then_penalties()
    {
        var m = new Match(60f, 0, 7);
        m.ForceOpenPlay();
        int scoreA = m.Teams[0].Score, scoreB = m.Teams[1].Score;
        m.Teams[1].Score = m.Teams[0].Score;
        Assert.Equal(1, m.Half);
        EndHalfNow(m);
        Step(m, 60 * 5);
        Assert.Equal(2, m.Half);
        m.Teams[1].Score = m.Teams[0].Score;
        EndHalfNow(m);
        Assert.Equal(MatchMessage.ExtraTime, m.Message);
        Step(m, 60 * 4);
        Assert.Equal(3, m.Half);
        Assert.True(m.CurrentHalfDuration < m.HalfDuration * 0.5f, "extra time is short");
        Assert.InRange(m.Minute, 90, 105);
        m.Teams[1].Score = m.Teams[0].Score;
        EndHalfNow(m);
        Step(m, 60 * 4);
        Assert.Equal(4, m.Half);
        m.Teams[1].Score = m.Teams[0].Score;
        EndHalfNow(m);
        Assert.Equal(MatchPhase.Shootout, m.Phase);
    }

    [Fact]
    public void A_win_in_normal_time_is_the_end()
    {
        var m = new Match(60f, 0, 7);
        m.ForceOpenPlay();
        EndHalfNow(m);
        Step(m, 60 * 5);
        m.Teams[0].Score = m.Teams[1].Score + 1;
        EndHalfNow(m);
        Assert.Equal(MatchPhase.FullTime, m.Phase);
    }

    private static Match ToShootout(int seed, int humans = 0)
    {
        var m = new Match(60f, humans, seed);
        m.ForceOpenPlay();
        for (int half = 1; half <= 4; half++)
        {
            m.Teams[1].Score = m.Teams[0].Score;
            EndHalfNow(m);
            if (half < 4) Step(m, 60 * 5);
        }
        Assert.Equal(MatchPhase.Shootout, m.Phase);
        return m;
    }

    [Theory]
    [InlineData(3)]
    [InlineData(8)]
    [InlineData(21)]
    [InlineData(40)]
    public void The_shootout_is_best_of_five_then_sudden_death_and_has_a_winner(int seed)
    {
        var m = ToShootout(seed);
        Step(m, 60 * 300);
        Assert.Equal(MatchPhase.FullTime, m.Phase);
        var w = Assert.IsType<Team>(m.ShootoutWinner);
        int wi = w == m.Teams[0] ? 0 : 1, li = 1 - wi;
        Assert.True(m.ShootGoals[wi] > m.ShootGoals[li]);
        Assert.True(m.ShootKicks[wi] >= 3 && m.ShootKicks[li] >= 3);
        Assert.InRange(m.ShootKicks[0] - m.ShootKicks[1], -1, 1);
        if (m.ShootKicks[0] > ShootoutRoundsPlusOne() - 1)
            Assert.Equal(m.ShootKicks[0], m.ShootKicks[1]);   // sudden death goes in pairs
        Assert.Equal(m.ShootGoals[0], System.Numerics.BitOperations.PopCount((uint)m.ShootResults[0]));
    }

    private static int ShootoutRoundsPlusOne() => Match.ShootoutRounds + 1;

    [Fact]
    public void Against_you_the_stick_picks_the_keepers_dive()
    {
        foreach (var (stick, sign) in new[] { (Buttons.Left, -1f), (Buttons.Right, 1f) })
        {
            var m = ToShootout(5, humans: 1);
            // Wait for a kick by the CPU side (team B), holding the stick throughout.
            var keeper = m.Teams[0].Keeper;
            bool dived = false;
            for (int i = 0; i < 60 * 40 && !dived; i++)
            {
                bool theirs = m.Restart == RestartKind.Penalty && m.RestartTeam == m.Teams[1];
                m.Step(theirs ? stick : (i % 30 < 15 ? Buttons.Fire : Buttons.None), Buttons.None);   // fire takes our own kicks
                if (keeper.State == PlayerState.Diving) { dived = true; Assert.Equal(sign, MathF.Sign(keeper.Vel.X)); }
            }
            Assert.True(dived, "the keeper never dived");
        }
    }
}
