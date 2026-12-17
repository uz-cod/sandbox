using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

public class DrillTests
{
    private static Match Training(TrainingDrill drill, int seed = 3)
    {
        var m = new Match(120f, humans: 1, seed: seed, new MatchOptions { Training = true });
        m.PrimeInput(Buttons.None, Buttons.None);
        for (int i = 0; i < 30; i++) m.Step(Buttons.None, Buttons.None);
        m.SetDrill(drill);
        return m;
    }

    private static void WaitLocked(Match m)
    {
        for (int i = 0; i < 120 && !m.RestartLocked; i++) m.Step(Buttons.None, Buttons.None);
    }

    /// <summary>Swipes at <paramref name="aimX"/> on the goal line and plays until the next attempt is ready.</summary>
    private static void Shoot(Match m, float aimX)
    {
        WaitLocked(m);
        var goal = m.Teams[0].OppGoal;
        m.QueueSwipe(0, Vector2.Normalize(new Vector2(aimX, goal.Y) - m.Ball.Pos), 0.6f, 0f);
        int shots = m.DrillShots;
        for (int i = 0; i < 60 * 8 && m.DrillShots == shots; i++) m.Step(Buttons.None, Buttons.None);
    }

    [Fact]
    public void Penalties_come_one_after_another_and_count_goals_out_of_attempts()
    {
        var m = Training(TrainingDrill.Penalties);
        WaitLocked(m);
        Assert.Equal(RestartKind.Penalty, m.Restart);
        Assert.Same(m.Taker, m.Teams[0].Human!.Controlled);
        for (int k = 0; k < 4; k++) Shoot(m, k % 2 == 0 ? 3f : -3f);
        Assert.Equal(4, m.DrillShots);
        Assert.InRange(m.Teams[0].Score, 0, 4);
        WaitLocked(m);
        Assert.Equal(RestartKind.Penalty, m.Restart);   // and the next one is ready
        // No cone left anywhere near the box.
        Assert.All(m.Teams[1].Cones, c => Assert.True(MathF.Abs(c.Pos.X) > Pitch.HalfWidth));
    }

    [Fact]
    public void Free_kicks_are_taken_from_18_to_30_metres_over_a_wall_that_stands_still()
    {
        var m = Training(TrainingDrill.FreeKicks, seed: 7);
        for (int k = 0; k < 5; k++)
        {
            WaitLocked(m);
            Assert.Equal(RestartKind.FreeKick, m.Restart);
            float d = Vector2.Distance(m.RestartSpot, m.Teams[0].OppGoal);
            Assert.InRange(d, 17.5f, 30.5f);
            var wall = m.Teams[1].Players.Where(p => !p.IsKeeper).ToArray();
            Assert.Equal(4, wall.Length);
            Assert.All(wall, p => Assert.InRange(Vector2.Distance(p.Pos, m.RestartSpot), 8.5f, 10.5f));
            var before = wall.Select(p => p.Pos).ToArray();
            Shoot(m, 2.5f);
            // The wall did not chase the ball (a step at most, from the ball bouncing off them).
            Assert.True(wall.Zip(before).All(w => Vector2.Distance(w.First.Pos, w.Second) < 12f));
        }
        Assert.Equal(5, m.DrillShots);
    }

    [Fact]
    public void Back_to_the_match_tab_the_cones_are_back_and_play_is_open()
    {
        var m = Training(TrainingDrill.FreeKicks);
        WaitLocked(m);
        m.SetDrill(TrainingDrill.Match);
        Assert.Equal(TrainingDrill.Match, m.Drill);
        Assert.Equal(10, m.Teams[1].Cones.Length);
        Assert.Single(m.Teams[1].Players);                // just the keeper
        Assert.Equal(RestartKind.None, m.Restart);
        Assert.Equal(0, m.Teams[0].Score);
    }

    [Fact]
    public void Tabs_work_only_in_training()
    {
        var g = new Game();
        g.StartMatch(1);
        g.SetDrill(1);
        Assert.Equal(TrainingDrill.Match, g.Match!.Drill);
        g.StartTraining();
        g.SetDrill(2);
        Assert.Equal(TrainingDrill.FreeKicks, g.Match!.Drill);
    }
}
