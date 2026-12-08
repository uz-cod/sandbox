using System.Numerics;
using CalcioPixel.Core;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Tests;

public class TrainingTests
{
    private static Match Training(int seed = 5) =>
        new(120f, 1, seed, new MatchOptions { Training = true });

    private static void Run(Match m, float seconds, Buttons p1 = Buttons.None)
    {
        for (int i = 0; i < (int)(seconds * 60); i++) m.Step(p1, Buttons.None);
    }

    [Fact]
    public void Practice_starts_with_the_ball_at_your_feet_against_ten_cones_and_a_keeper()
    {
        var m = Training();
        Assert.Equal(10, m.Teams[1].Cones.Length);
        Assert.Single(m.Teams[1].Players);
        Assert.True(m.Teams[1].Players[0].IsKeeper);
        Assert.All(m.Teams[1].Cones, c => Assert.True(c.Pos.Y < 0f));   // in the half we attack
        Assert.Equal(RestartKind.None, m.Restart);
        Assert.Same(m.Teams[0].Human!.Controlled, m.Ball.Owner);

        Run(m, 20f);
        Assert.Equal(MatchPhase.Play, m.Phase);                            // no clock: no half time
        Assert.All(m.Teams[1].Cones, c => Assert.Equal(c.ConePos, c.Pos)); // cones never move
    }

    [Fact]
    public void A_ball_rolled_into_a_cone_bounces_off_it()
    {
        var m = Training();
        var cone = m.Teams[1].Cones[0];
        m.ForceOpenPlay();
        m.Ball.Place(cone.Pos + new Vector2(0f, 4f));
        m.Ball.Vel = new Vector2(0f, -12f);
        Run(m, 0.5f);
        Assert.True(m.Ball.Vel.Y > 0f, $"ball vel {m.Ball.Vel}");
        Assert.True(m.Ball.Pos.Y > cone.Pos.Y);
    }

    [Fact]
    public void Dribbling_into_a_cone_knocks_the_ball_off_your_boot()
    {
        var m = Training();
        var you = m.Teams[0].Human!.Controlled!;
        var cone = m.Teams[1].Cones[0];
        you.Pos = cone.Pos + new Vector2(0f, 3f);
        you.Facing = new Vector2(0f, -1f);
        m.Ball.Place(you.Pos + new Vector2(0f, -0.4f));
        m.Ball.Owner = you;
        Run(m, 1.0f, Buttons.Up);
        Assert.NotSame(you, m.Ball.Owner);
        Assert.True(Vector2.Distance(you.Pos, cone.Pos) >= Match.ConeRadius + 0.24f);
    }

    [Fact]
    public void A_shot_wide_comes_back_as_your_free_kick_from_25_metres_without_a_wall()
    {
        var m = Training();
        m.ForceOpenPlay();
        var you = m.Teams[0].Human!.Controlled!;
        m.Ball.Place(new Vector2(15f, -HalfLength + 4f));
        m.Ball.LastTouch = you;
        m.Ball.Vel = new Vector2(0f, -15f);
        Run(m, 2.5f);
        Assert.Equal(RestartKind.FreeKick, m.Restart);
        Assert.Same(m.Teams[0], m.RestartTeam);
        Assert.InRange(m.RestartSpot.Y, -HalfLength + 24f, -HalfLength + 26f);
        Assert.All(m.Teams[1].Cones, c => Assert.Equal(c.ConePos, c.Pos));
    }

    [Fact]
    public void The_keeper_gives_the_ball_back_to_you()
    {
        var m = Training();
        m.ForceOpenPlay();
        var k = m.Teams[1].Keeper;
        var you = m.Teams[0].Human!.Controlled!;
        you.Pos = new Vector2(0f, -20f);
        m.Ball.Place(k.Pos + new Vector2(0f, 0.3f));
        m.Ball.Owner = k;
        Run(m, 4f);
        Assert.True(m.Ball.Owner == null || m.Ball.Owner.Team == m.Teams[0], $"owner {m.Ball.Owner?.Team.Name}");
        Assert.True(m.Ball.Owner != null || m.Ball.IntendedReceiver?.Team == m.Teams[0]);
    }

    [Fact]
    public void Cones_are_drawn_from_the_render_buffer()
    {
        var g = new Game();
        g.StartTraining(seed: 2);
        var buf = new double[RenderLayout.Capacity];
        g.WriteRender(buf);
        Assert.Equal(1, buf[RenderLayout.Training]);
        int n = (int)buf[RenderLayout.PlayerCount], cones = 0;
        for (int i = 0; i < n; i++)
            if (((int)buf[RenderLayout.PlayersStart + i * RenderLayout.PlayerStride + 5] & RenderLayout.FlagCone) != 0) cones++;
        Assert.Equal(10, cones);
        Assert.Equal(22, n);
    }
}
