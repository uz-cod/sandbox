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
    public void Rain_skids_the_ball_on_and_mud_stops_it_early()
    {
        float dry = RollDistance(Weather.Sunny), rain = RollDistance(Weather.Rain);
        float mud = RollDistance(Weather.Mud);
        Assert.InRange(dry, 12f, 13f);
        Assert.True(rain > dry * 1.4f, $"rain {rain}");
        Assert.True(mud < dry * 0.75f, $"mud {mud}");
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
    public void Holes_open_after_a_warning_the_ball_rolls_round_them_and_you_fall_in_for_a_goal_against()
    {
        var m = new Match(600f, 1, 11, new MatchOptions { Holes = true });
        m.ForceOpenPlay();
        Hole? hole = null;
        for (int i = 0; i < 60 * 30 && hole == null; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            hole = m.Holes.FirstOrDefault();
        }
        Assert.NotNull(hole);
        Assert.False(hole!.Open);
        while (!hole.Open) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(MatchPhase.Play, m.Phase);

        // A ball rolled straight at it goes round.
        m.ForceOpenPlay();
        foreach (var p in m.AllPlayers) p.Pos = new Vector2(-30f, 0f);
        m.Ball.Place(hole.Pos + new Vector2(4f, 0.2f));
        m.Ball.Vel = new Vector2(-9f, 0f);
        m.Ball.LastTouch = m.Teams[1].Roster[6];
        float minD = 99f;
        for (int i = 0; i < 60; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            minD = MathF.Min(minD, Vector2.Distance(m.Ball.Pos, hole.Pos));
        }
        Assert.Equal(MatchPhase.Play, m.Phase);
        Assert.True(minD >= hole.Radius, $"closest {minD}");

        // You run over it: down you go, a goal for blue.
        var you = m.Teams[0].Roster[6];
        m.Teams[0].Human!.Controlled = you;
        you.Pos = hole.Pos + new Vector2(0f, 3f);
        you.Stun = 0f;
        int blue = m.Teams[1].Score;
        for (int i = 0; i < 60 && m.Phase == MatchPhase.Play; i++) m.Step(Buttons.Up, Buttons.None);
        Assert.True(you.InHole);
        Assert.Equal(MatchPhase.GoalScored, m.Phase);
        Assert.Equal(blue + 1, m.Teams[1].Score);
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

    [Fact]
    public void The_ball_smokes_then_burns_and_whoever_touches_it_is_booked()
    {
        var m = new Match(900f, 0, 13, new MatchOptions { FireBall = true });
        bool smoked = false;
        for (int i = 0; i < 60 * 120 && m.Fire != FireState.Burning; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            smoked |= m.Fire == FireState.Smoking;
        }
        Assert.True(smoked);
        Assert.Equal(FireState.Burning, m.Fire);

        // Throw the burning ball at a player standing still.
        m.ForceOpenPlay();
        Assert.Equal(FireState.Burning, m.Fire);
        foreach (var p in m.AllPlayers) p.Pos = new Vector2(-30f, 40f);
        var victim = m.Teams[1].Players.First(p => !p.IsKeeper && p.Yellows == 0);   // still on, not booked
        victim.Pos = new Vector2(0f, 0f);
        victim.SetState(PlayerState.Normal);
        victim.Stun = victim.NoTouch = 0f;
        int yellows = victim.Yellows;
        m.Ball.Place(new Vector2(2f, 0f));
        m.Ball.Vel = new Vector2(-14f, 0f);
        for (int i = 0; i < 20; i++)
        {
            if (victim.Yellows == yellows) victim.Pos = Vector2.Zero;   // he stands still until the ball hits him
            m.Step(Buttons.None, Buttons.None);
        }
        Assert.Equal(yellows + 1, victim.Yellows);
        Assert.Same(victim, m.CardPlayer);
        Assert.Null(m.Ball.Owner);
        Assert.True(m.Ball.Pos.X > 0.3f, $"ball {m.Ball.Pos}");
    }
}

public class SceneTests
{
    private static Match Open()
    {
        var m = new Match(600f, 0, 21);
        m.ForceOpenPlay();
        return m;
    }

    [Fact]
    public void A_red_card_brings_a_police_car_two_cops_cuff_him_and_drive_him_off_before_the_free_kick()
    {
        var m = Open();
        var offender = m.Teams[0].Roster[6];
        var victim = m.Teams[1].Roster[9];
        victim.Pos = new Vector2(5f, 0f);
        offender.Pos = new Vector2(5f, 1.2f);
        m.CommitFoul(offender, victim, fromBehind: false, CardKind.Red, criminal: true);

        Assert.DoesNotContain(offender, m.Teams[0].Players);
        Assert.True(m.CardCriminal);
        var sc = Assert.Single(m.Scenes);
        Assert.Equal(SceneKind.Arrest, sc.Kind);

        bool cuffed = false, vanArrived = false, twoCops = false;
        float clock = m.Clock;
        for (int i = 0; i < 60 * 30 && m.Scenes.Count > 0; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            Assert.True(m.RestartLocked || m.Restart != RestartKind.None);   // play waits for the whole scene
            if (sc.Blocking)
            {
                Assert.Equal(clock, m.Clock);                                 // ...and so does the clock
                if (i > 90)                                                   // everyone stands and watches, taker included
                    foreach (var p in m.Teams.SelectMany(t => t.Players))
                        if (Vector2.Distance(p.Pos, sc.Spot) > 8f) Assert.True(p.Vel.Length() < 0.3f, $"#{p.Number} still moving");
            }
            cuffed |= sc.Loaded;
            vanArrived |= sc.Phase >= Scene.CopsOut && Vector2.Distance(sc.V, sc.Park) < 0.01f;
            twoCops |= sc.Phase == Scene.Cuffing && Vector2.Distance(sc.A, sc.C) > 1f;
        }
        Assert.True(cuffed);
        Assert.True(vanArrived);
        Assert.True(twoCops);
        Assert.Empty(m.Scenes);
        Assert.True(MathF.Abs(offender.Pos.X) > Pitch.HalfWidth);   // driven off the pitch
    }

    [Fact]
    public void After_a_nasty_foul_two_monkeys_carry_the_victim_off_and_his_side_plays_a_man_short()
    {
        var m = Open();
        var offender = m.Teams[0].Roster[3];
        var victim = m.Teams[1].Roster[9];
        victim.Pos = new Vector2(-8f, 10f);
        offender.Pos = new Vector2(-8f, 11.2f);
        m.CommitFoul(offender, victim, fromBehind: true, CardKind.Yellow);

        Assert.Equal(10, m.Teams[1].Players.Length);
        var sc = Assert.Single(m.Scenes, s => s.Kind == SceneKind.Stretcher);
        Assert.Same(victim, sc.Who);
        Assert.Equal(MatchMessage.Stretcher, m.Message);
        var stages = new HashSet<StretcherStage>();
        for (int i = 0; i < 60 * 30 && m.Scenes.Count > 0; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            if (sc.Phase == 2) stages.Add(sc.Stage);
        }
        Assert.Empty(m.Scenes);
        // Carried a few steps, dropped, up again, and he chases them off the pitch.
        Assert.Equal(Enum.GetValues<StretcherStage>(), stages.Order());
        Assert.True(victim.Pos.X < -Pitch.HalfWidth);
        Assert.Equal(10, m.Teams[1].Players.Length);
    }

    [Fact]
    public void After_the_stretcher_a_substitute_gets_off_the_bench_warms_up_and_comes_on_while_play_waits()
    {
        var m = Open();
        var offender = m.Teams[0].Roster[3];
        var victim = m.Teams[1].Roster[9];
        victim.Pos = new Vector2(-8f, 10f);
        offender.Pos = new Vector2(-8f, 11.2f);
        m.CommitFoul(offender, victim, fromBehind: true, CardKind.Yellow);
        for (int i = 0; i < 60 * 30 && m.Scenes.Count > 0; i++) m.Step(Buttons.None, Buttons.None);

        var sub = Assert.IsType<SubstitutionGag>(Assert.Single(m.Gags, g => g is SubstitutionGag));
        Assert.Equal(1, m.Teams[1].SubsUsed);
        Assert.Equal(12, victim.Number);                       // a fresh man, a new number
        Vector2 seat = sub.W.Pos;
        Assert.True(seat.X < -Pitch.HalfWidth - 3f, "he starts on the bench");
        bool warmed = false;
        for (int i = 0; i < 60 * 20 && m.Gags.Contains(sub); i++)
        {
            Assert.True(m.SceneRunning, "the free kick waits for the substitution");
            Assert.Equal(10, m.Teams[1].Players.Length);
            warmed |= sub.WarmingUp;
            m.Step(Buttons.None, Buttons.None);
        }
        Assert.True(warmed);
        Assert.DoesNotContain(sub, m.Gags);
        Assert.Equal(11, m.Teams[1].Players.Length);           // back to eleven
        Assert.Contains(victim, m.Teams[1].Players);
        Assert.True(victim.Pos.X > -Pitch.HalfWidth, "he is on the pitch");
        Assert.False(m.SceneRunning);
    }

    [Fact]
    public void Only_three_substitutes_then_his_side_plays_a_man_short()
    {
        var m = Open();
        var team = m.Teams[1];
        team.SubsUsed = Match.MaxSubs;
        var offender = m.Teams[0].Roster[3];
        var victim = team.Roster[9];
        victim.Pos = new Vector2(-8f, 10f);
        offender.Pos = new Vector2(-8f, 11.2f);
        m.CommitFoul(offender, victim, fromBehind: true, CardKind.Yellow);
        for (int i = 0; i < 60 * 40 && (m.Scenes.Count > 0 || m.Gags.Count > 0); i++) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(10, team.Players.Length);
    }

    [Fact]
    public void A_fouled_player_who_gets_up_has_a_knock_and_is_slower_for_a_while()
    {
        var m = Open();
        var offender = m.Teams[0].Roster[3];
        var victim = m.Teams[1].Roster[9];
        victim.Pos = new Vector2(-8f, 10f);
        offender.Pos = new Vector2(-8f, 11.2f);
        m.CommitFoul(offender, victim, fromBehind: false, CardKind.None);
        Assert.InRange(victim.Hurt, 8f, 20f);
        Assert.Contains(victim, m.Teams[1].Players);   // no stretcher: he plays on

        // Same match, same moment, with and without the knock: he covers less ground with it.
        float Run(bool hurt)
        {
            var t = Open();
            var p = t.Teams[1].Roster[9];
            p.Hurt = hurt ? 10f : 0f;
            Vector2 start = p.Pos;
            float dist = 0f;
            for (int i = 0; i < 60 * 3; i++)
            {
                Vector2 before = p.Pos;
                t.Step(Buttons.None, Buttons.None);
                dist += Vector2.Distance(before, p.Pos);
            }
            return dist;
        }
        Assert.True(Run(true) < Run(false) * 0.95f, $"{Run(true)} vs {Run(false)}");
    }

    [Fact]
    public void Debug_commands_trigger_the_oddities()
    {
        var g = new Game();
        g.StartMatch(1, seed: 4);
        for (int i = 0; i < 60 * 3; i++) g.Update(Match.Dt, Buttons.None, Buttons.None);
        g.Match!.ForceOpenPlay();
        g.Debug("red");
        Assert.Contains(g.Match.Scenes, s => s.Kind == SceneKind.Arrest);
    }

    [Fact]
    public void A_plain_red_walks_off_and_play_restarts_while_he_is_still_on_his_way()
    {
        var m = Open();
        var offender = m.Teams[0].Roster[6];
        var victim = m.Teams[1].Roster[9];
        victim.Pos = new Vector2(5f, 0f);
        offender.Pos = new Vector2(5f, 1.2f);
        m.CommitFoul(offender, victim, fromBehind: false, CardKind.Red, criminal: false);

        Assert.False(m.CardCriminal);
        Assert.DoesNotContain(offender, m.Teams[0].Players);
        var sc = Assert.Single(m.Scenes);
        Assert.Equal(SceneKind.WalkOff, sc.Kind);
        var buf = new double[RenderLayout.Capacity];

        bool restartedWithHimOn = false;
        for (int i = 0; i < 60 * 30 && m.Scenes.Count > 0; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            if (m.Restart == RestartKind.None && m.Scenes.Count > 0) restartedWithHimOn = true;
        }
        Assert.Empty(m.Scenes);
        Assert.True(restartedWithHimOn, "play should not wait for the whole walk");
        Assert.True(MathF.Abs(offender.Pos.X) > Pitch.HalfWidth, $"{offender.Pos}");   // off the pitch, nearer touchline (right)
        Assert.True(offender.Pos.X > 0f);
    }

    [Fact]
    public void About_half_the_reds_are_criminal_fouls()
    {
        int criminal = 0, n = 200;
        for (int s = 0; s < n; s++)
        {
            var m = new Match(600f, 0, s);
            m.ForceOpenPlay();
            m.CommitFoul(m.Teams[0].Roster[6], m.Teams[1].Roster[9], fromBehind: false, CardKind.Red);
            if (m.CardCriminal) criminal++;
            Assert.Equal(m.CardCriminal ? SceneKind.Arrest : SceneKind.WalkOff, Assert.Single(m.Scenes).Kind);
        }
        Assert.InRange(criminal, n * 0.35, n * 0.65);
    }
}
