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

public class WeatherTests
{
    private static float RollDistance(Weather w)
    {
        var m = new Match(120f, 0, 4, new MatchOptions { Weather = w });
        m.ForceOpenPlay();
        foreach (var p in m.AllPlayers) p.Pos = new Vector2(30f, 40f);
        var b = m.Ball;
        b.Place(new Vector2(-20f, 20f));
        b.Vel = new Vector2(0f, -10f);
        float y0 = b.Pos.Y;
        for (int i = 0; i < 300; i++) b.Integrate(Match.Dt);
        return y0 - b.Pos.Y;
    }

    [Fact]
    public void Rain_skids_the_ball_on_and_mud_and_snow_stop_it_early()
    {
        float dry = RollDistance(Weather.Sunny), rain = RollDistance(Weather.Rain);
        float snow = RollDistance(Weather.Snow), mud = RollDistance(Weather.Mud);
        Assert.InRange(dry, 12f, 13f);
        Assert.True(rain > dry * 1.4f, $"rain {rain}");
        Assert.True(snow < dry * 0.8f, $"snow {snow}");
        Assert.True(mud < snow, $"mud {mud}");
    }

    [Fact]
    public void Wind_pushes_a_high_ball_and_leaves_one_on_the_ground_alone()
    {
        var m = new Match(120f, 0, 4, new MatchOptions { Weather = Weather.Wind });
        Assert.InRange(m.Wind.Length(), 2.5f, 8f);
        var b = new Ball { Wind = new Vector2(6f, 0f) };
        b.Place(Vector2.Zero);
        b.Vel = new Vector2(0f, -15f);
        b.Vz = 9f;
        while (b.Airborne && b.Pos.Y > -60f) b.Integrate(Match.Dt);
        Assert.True(b.Pos.X > 2f, $"drift {b.Pos.X}");

        var g = new Ball { Wind = new Vector2(6f, 0f) };
        g.Place(Vector2.Zero);
        g.Vel = new Vector2(0f, -15f);
        for (int i = 0; i < 120; i++) g.Integrate(Match.Dt);
        Assert.Equal(0f, g.Pos.X, 3);
    }
}

public class TraitTests
{
    [Fact]
    public void Every_side_gets_a_bomber_a_winger_and_a_hard_man()
    {
        var m = new Match(120f, 1, 9, new MatchOptions { Traits = true });
        foreach (var t in m.Teams)
        {
            Assert.Single(t.Roster, p => p.Trait == Trait.Bomber);
            Assert.Single(t.Roster, p => p.Trait == Trait.Winger);
            Assert.Single(t.Roster, p => p.Trait == Trait.HardMan);
            Assert.All(t.Roster.Where(p => p.Trait == Trait.Butterfingers), p => Assert.True(p.IsKeeper));
        }
        Assert.All(new Match(120f, 1, 9).AllPlayers, p => Assert.Equal(Trait.None, p.Trait));
        Assert.All(new Match(120f, 1, 9, new MatchOptions { Training = true }).AllPlayers, p => Assert.Equal(Trait.None, p.Trait));
    }

    [Fact]
    public void A_bombers_shot_is_harder_and_his_speciality_shows_when_he_gets_the_ball()
    {
        var m = new Match(120f, 0, 9, new MatchOptions { Traits = true });
        m.ForceOpenPlay();
        var bomber = m.Teams[0].Roster.First(p => p.Trait == Trait.Bomber);
        var other = m.Teams[0].Roster[6];
        m.KickBall(other, new Vector2(0f, -25f), 1f, 0f, null);
        float plain = m.Ball.Speed;
        m.KickBall(bomber, new Vector2(0f, -25f), 1f, 0f, null);
        Assert.True(m.Ball.Speed > plain * 1.1f);
        m.KickBall(bomber, new Vector2(0f, -15f), 1f, 0f, null);   // a pass: no boost
        Assert.Equal(15f, m.Ball.Speed, 2);

        foreach (var p in m.AllPlayers) p.Pos = new Vector2(30f, 40f);
        bomber.Pos = new Vector2(0f, 0f);
        bomber.NoTouch = 0f;
        m.Ball.Place(new Vector2(0f, -0.3f));
        for (int i = 0; i < 3; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Same(bomber, m.TraitPlayer);
    }
}

public class OptionTests
{
    [Fact]
    public void Holes_open_after_a_warning_and_a_ball_that_drops_in_is_a_goal_for_the_other_side()
    {
        var m = new Match(600f, 0, 11, new MatchOptions { Holes = true });
        m.ForceOpenPlay();
        Hole? hole = null;
        for (int i = 0; i < 60 * 30 && hole == null; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            hole = m.Holes.FirstOrDefault();
        }
        Assert.NotNull(hole);
        Assert.False(hole!.Open);

        // Wait for it to open, then roll the ball in off a blue player.
        while (!hole.Open) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(MatchPhase.Play, m.Phase);          // seed chosen so no real goal gets in the way
        m.ForceOpenPlay();
        foreach (var p in m.AllPlayers) p.Pos = new Vector2(-30f, 0f);
        int red = m.Teams[0].Score, blue = m.Teams[1].Score;
        m.Ball.Place(hole.Pos + new Vector2(3f, 0f));
        m.Ball.Vel = new Vector2(-6f, 0f);
        m.Ball.LastTouch = m.Teams[1].Roster[6];
        for (int i = 0; i < 60; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(MatchPhase.GoalScored, m.Phase);
        Assert.Equal(red + 1, m.Teams[0].Score);
        Assert.Equal(blue, m.Teams[1].Score);
        Assert.Equal(MatchMessage.HoleGoal, m.Message);
    }

    [Fact]
    public void The_long_pitch_is_three_times_as_long_and_the_normal_one_comes_back_after()
    {
        var m = new Match(120f, 1, 3, new MatchOptions { LongPitch = true });
        Assert.Equal(Pitch.LongHalfLength, Pitch.HalfLength);
        Assert.Equal(-Pitch.LongHalfLength, m.Teams[0].OppGoal.Y);
        for (int i = 0; i < 600; i++) m.Step(Buttons.None, Buttons.None);
        var n = new Match(120f, 1, 3);
        Assert.Equal(Pitch.NormalHalfLength, Pitch.HalfLength);
        Assert.Equal(-Pitch.NormalHalfLength, n.Teams[0].OppGoal.Y);
    }
}
