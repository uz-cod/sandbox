using System.Numerics;
using CalcioPixel.Core;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Tests;

public class MatchTests
{
    private static Match OpenPlay(int seed = 7)
    {
        var m = new Match(halfDurationSeconds: 120f, humans: 2, seed);
        m.ForceOpenPlay();
        // Everyone well away from the action so nobody interferes in the first second.
        int i = 0;
        foreach (var p in m.AllPlayers)
        {
            p.Pos = new Vector2(-30f + (i % 11) * 6f, i < 11 ? 5f : -5f);
            p.Vel = Vector2.Zero;
            i++;
        }
        return m;
    }

    private static void Run(Match m, float seconds)
    {
        for (int i = 0; i < (int)(seconds * 60); i++) m.Step(Buttons.None, Buttons.None);
    }

    [Fact]
    public void Shot_into_the_top_goal_scores_for_the_team_attacking_up()
    {
        var m = OpenPlay();
        var shooter = m.Teams[0].Players[9];
        m.Ball.Pos = new Vector2(0f, -40f);
        m.Ball.Vel = new Vector2(0f, -28f);
        m.Ball.Vz = 1f;
        m.Ball.LastTouch = shooter;

        Run(m, 0.6f);

        Assert.Equal(MatchPhase.GoalScored, m.Phase);
        Assert.Equal(1, m.Teams[0].Score);
        Assert.Equal(0, m.Teams[1].Score);
    }

    [Fact]
    public void Shot_over_the_bar_is_a_goal_kick()
    {
        var m = OpenPlay();
        m.Ball.Pos = new Vector2(0f, -45f);
        m.Ball.Vel = new Vector2(0f, -25f);
        m.Ball.Z = 3.5f;
        m.Ball.Vz = 2f;
        m.Ball.LastTouch = m.Teams[0].Players[9];

        Run(m, 0.5f);

        Assert.Equal(MatchPhase.Play, m.Phase);
        Assert.Equal(RestartKind.GoalKick, m.Restart);
        Assert.Same(m.Teams[1], m.RestartTeam);
        Assert.Same(m.Teams[1].Keeper, m.Taker);
    }

    [Fact]
    public void Defender_putting_it_behind_gives_a_corner()
    {
        var m = OpenPlay();
        m.Ball.Pos = new Vector2(15f, -50f);
        m.Ball.Vel = new Vector2(0f, -15f);
        m.Ball.LastTouch = m.Teams[1].Players[2];

        Run(m, 0.5f);

        Assert.Equal(RestartKind.Corner, m.Restart);
        Assert.Same(m.Teams[0], m.RestartTeam);
        Assert.True(m.RestartSpot.X > 0 && m.RestartSpot.Y < 0);
    }

    [Fact]
    public void Ball_over_the_touchline_is_a_throw_in_for_the_other_side()
    {
        var m = OpenPlay();
        m.Ball.Pos = new Vector2(32f, 10f);
        m.Ball.Vel = new Vector2(15f, 0f);
        m.Ball.LastTouch = m.Teams[0].Players[4];

        Run(m, 0.4f);

        Assert.Equal(RestartKind.ThrowIn, m.Restart);
        Assert.Same(m.Teams[1], m.RestartTeam);
        Assert.Equal(HalfWidth, m.RestartSpot.X);
    }

    [Fact]
    public void Ball_hitting_the_post_stays_in_play()
    {
        var m = OpenPlay();
        m.Ball.Pos = new Vector2(GoalHalfWidth, -45f);
        m.Ball.Vel = new Vector2(0f, -25f);
        m.Ball.LastTouch = m.Teams[0].Players[9];

        Run(m, 0.35f);

        Assert.Equal(0, m.Teams[0].Score);
        Assert.True(m.Ball.Vel.Y > 0f, "the ball should come back off the post");
        Assert.True((m.Events & Sfx.Post) != 0);
    }

    [Fact]
    public void Ground_pass_reaches_the_receiver()
    {
        var m = OpenPlay();
        var from = m.Teams[0].Players[6];
        var to = m.Teams[0].Players[9];
        from.Pos = new Vector2(0f, 10f);
        to.Pos = new Vector2(0f, -10f);
        // Clear lane: with an opponent on the line the pass is (rightly) lofted and contested.
        foreach (var o in m.Teams[1].Players) o.Pos = new Vector2(o.Pos.X, -40f);
        m.Ball.Pos = from.Pos;
        m.Ball.Owner = from;

        m.ExecutePass(from, to, forceLoft: false);
        Assert.Same(to, m.Ball.IntendedReceiver);

        // Stop at the first touch: afterwards an idle human would just be robbed by the CPU.
        for (int i = 0; i < 180 && m.Ball.Owner == null; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Same(to, m.Ball.Owner);
    }

    [Fact]
    public void Kick_off_waits_for_the_taker_and_the_clock_does_not_run()
    {
        var m = new Match(60f, humans: 2, seed: 3);
        Assert.Equal(RestartKind.KickOff, m.Restart);
        Run(m, 2f);   // humans never press fire

        Assert.Equal(RestartKind.KickOff, m.Restart);
        Assert.Equal(0f, m.Clock);
        Assert.NotNull(m.Ball.Owner);
        foreach (var t in m.Teams)
        foreach (var p in t.Players)
            Assert.True(t.YToDepth(p.Pos.Y) <= 0.5f + 0.01f, $"{t.Name} #{p.Number} crossed halfway before the kick-off");
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(5)]
    public void Cpu_versus_cpu_plays_a_whole_match(int seed)
    {
        // Nobody at the controls: both sides run on the AI, through the real Game loop.
        var game = new Game();
        game.StartMatch(0, seed);
        var m = game.Match!;
        int restarts = 0;
        RestartKind last = RestartKind.None;

        for (int i = 0; i < 60 * 60 * 10; i++)   // 4 real minutes, plus breaks, mishaps, and on a draw extra time and penalties
        {
            game.Update(1f / 60f, Buttons.None, Buttons.None);
            if (m.Restart != last && m.Restart != RestartKind.None) restarts++;
            last = m.Restart;

            Assert.True(float.IsFinite(m.Ball.Pos.X) && float.IsFinite(m.Ball.Pos.Y) && float.IsFinite(m.Ball.Z));
            Assert.InRange(MathF.Abs(m.Ball.Pos.X), 0f, HalfWidth + 5.01f);
            Assert.InRange(MathF.Abs(m.Ball.Pos.Y), 0f, HalfLength + 5.01f);
            if (m.Phase == MatchPhase.FullTime) break;
        }

        Assert.Equal(MatchPhase.FullTime, m.Phase);
        Assert.True(restarts >= 2, "at least the two kick-offs");
        Assert.True(m.Ball.KickId > 40, $"only {m.Ball.KickId} touches: is the ball moving at all?");
    }
}
