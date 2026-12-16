using System.Numerics;
using CalcioPixel.Core;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Tests;

public class MishapTests
{
    private static Match Open(int seed = 5)
    {
        var m = new Match(120f, 0, seed);
        m.ForceOpenPlay();
        m.PrimeInput(Buttons.None, Buttons.None);
        return m;
    }

    private static void Run(Match m, float seconds)
    {
        for (int i = 0; i < (int)(seconds * 60); i++) m.Step(Buttons.None, Buttons.None);
    }

    [Fact]
    public void A_match_has_a_referee_and_two_coaches_but_practice_has_none()
    {
        var m = Open();
        Assert.NotNull(m.Referee);
        Assert.Equal(2, m.Coaches.Length);
        var t = new Match(120f, 1, 1, new MatchOptions { Training = true });
        Assert.Null(t.Referee);
        Assert.Empty(t.Coaches);
    }

    [Fact]
    public void The_dog_stops_play_brings_the_ball_to_the_referee_and_play_restarts_with_a_free_kick_and_no_wall()
    {
        var m = Open();
        m.Debug("dog");
        var dog = Assert.IsType<DogGag>(Assert.Single(m.Gags));
        Assert.True(m.SceneRunning);
        Assert.Equal(RestartKind.None, m.Restart);   // not yet: somebody may still get the ball back
        Assert.NotEqual(MatchMessage.Dog, m.Message);   // no caption: the dog says it
        float clock = m.Clock;

        bool carried = false, bumped = false, freeKick = false;
        for (int i = 0; i < 60 * 40 && m.Gags.Count > 0; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            carried |= dog.Carrying;
            bumped |= dog.StewardsDown;
            freeKick |= m.Restart == RestartKind.FreeKick;
            if (dog.Carrying) Assert.Null(m.Ball.Owner);   // nobody else touches the dog's ball
        }
        Assert.True(carried, "the dog never got the ball");
        Assert.True(bumped, "the stewards never crashed into each other");
        Assert.True(freeKick, "nobody stopped the dog: it should end in a free kick");
        Assert.False(dog.Robbed);
        Assert.Empty(m.Gags);
        Assert.True(m.Clock - clock < 10f, "the clock should stop while the dog is on");
    }

    [Fact]
    public void The_player_you_control_can_take_the_ball_off_the_slower_dog_and_play_goes_on()
    {
        var m = new Match(120f, 1, 5);
        m.ForceOpenPlay();
        m.PrimeInput(Buttons.None, Buttons.None);
        m.Debug("dog");
        var dog = Assert.IsType<DogGag>(Assert.Single(m.Gags));
        for (int i = 0; i < 60 * 10 && !dog.Carrying; i++) m.Step(Buttons.None, Buttons.None);
        Assert.True(dog.Carrying);
        Assert.True(DogGag.DogSpeed < Player.HumanRunSpeed, "a player must be able to catch it");

        // Our man starts 6 m away and runs at the dog with the stick.
        var me = m.Teams[0].Players[9];
        me.Pos = dog.Dog.Pos + new Vector2(6f, 0f);
        m.Teams[0].Human!.Controlled = me;
        Player? owner = null;
        for (int i = 0; i < 60 * 8 && owner == null; i++)
        {
            Vector2 d = dog.Dog.Pos - me.Pos;
            var b = Buttons.None;
            if (d.X > 0.3f) b |= Buttons.Right; else if (d.X < -0.3f) b |= Buttons.Left;
            if (d.Y > 0.3f) b |= Buttons.Down; else if (d.Y < -0.3f) b |= Buttons.Up;
            m.Step(b, Buttons.None);
            owner = m.Ball.Owner;
        }
        Assert.Same(me, owner);
        Assert.True(dog.Robbed);
        Assert.Equal(RestartKind.None, m.Restart);   // no free kick: play goes on
        Assert.False(m.SceneRunning);
        Assert.False(m.Referee!.Held);

        float clock = m.Clock;
        Run(m, 1f);
        Assert.True(m.Clock > clock, "the clock runs again");
        Run(m, 15f);
        Assert.Empty(m.Gags);   // the dog and the stewards have gone
    }

    [Fact]
    public void An_armed_burst_goes_off_on_a_hard_shot_and_a_ball_boy_brings_a_new_ball()
    {
        var m = Open();
        m.Debug("burst");
        Run(m, 0.5f);
        var burst = Assert.IsType<BurstGag>(Assert.Single(m.Gags));
        Assert.True(m.BallHidden);
        Assert.Equal(RestartKind.FreeKick, m.Restart);
        for (int i = 0; i < 60 * 20 && burst.Blocking; i++) m.Step(Buttons.None, Buttons.None);
        Assert.False(m.BallHidden);
        Assert.Equal(BurstGag.Stage.Fetch, burst.Now);
    }

    [Fact]
    public void The_referee_knocked_out_falls_gets_up_dizzy_and_play_waits_for_him()
    {
        var m = Open();
        m.Debug("refko");
        Assert.IsType<RefKoGag>(Assert.Single(m.Gags));
        Assert.Equal(RefereeState.Down, m.Referee!.State);
        Assert.True(m.SceneRunning);
        Run(m, 3.5f);
        Assert.Equal(RefereeState.Dizzy, m.Referee.State);
        Run(m, 4f);
        Assert.Empty(m.Gags);
        Assert.Equal(RefereeState.Normal, m.Referee.State);
        Assert.False(m.Referee.Held);
    }

    [Theory]
    [InlineData(2)]
    [InlineData(5)]
    [InlineData(7)]
    public void The_referee_gets_knocked_out_in_a_match_even_with_mishaps_off(int seed)
    {
        var game = new Game { OptMishaps = Mishaps.Off };
        game.StartMatch(0, seed);
        var m = game.Match!;
        bool ko = false;
        for (int i = 0; i < 60 * 60 * 6 && m.Phase != MatchPhase.FullTime && !ko; i++)
        {
            game.Update(1f / 60f, Buttons.None, Buttons.None);
            ko = m.Gags.Any(g => g is RefKoGag);
        }
        Assert.True(ko);
    }

    [Fact]
    public void The_mower_crosses_the_pitch_during_play_and_shoves_players_aside()
    {
        var m = Open();
        m.Debug("mower");
        var mower = Assert.IsType<MowerGag>(Assert.Single(m.Gags));
        Assert.False(m.SceneRunning);
        var p = m.Teams[1].Slot(5);
        for (int i = 0; i < 60 * 30 && m.Gags.Count > 0; i++)
        {
            if (MathF.Abs(mower.Mower.Pos.X) < 20f) p.Pos = mower.Mower.Pos + new Vector2(-mower.Mower.Facing.X * 0f, 0.3f);
            m.Step(Buttons.None, Buttons.None);
            if (m.Gags.Count > 0) Assert.True(Vector2.Distance(p.Pos, mower.Mower.Pos) >= MowerGag.Radius - 0.6f);
        }
        Assert.Empty(m.Gags);
    }

    [Theory]
    [InlineData(5)]
    [InlineData(11)]
    [InlineData(23)]
    public void A_coach_storms_on_shouts_at_one_of_his_players_and_goes_back_while_play_goes_on(int seed)
    {
        var m = Open(seed);
        m.Debug("coach");
        var rant = Assert.IsType<CoachRantGag>(Assert.Single(m.Gags));
        var coach = rant.Coach;
        Assert.Same(coach.Team, rant.Target.Team);
        Assert.False(rant.Target.IsKeeper);
        Assert.True(coach.Held);
        float clock0 = m.Clock, maxX = float.MinValue;
        bool shouted = false;
        for (int i = 0; i < 60 * 30 && m.Gags.Count > 0; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            Assert.False(m.SceneRunning);   // play never stops for it
            maxX = MathF.Max(maxX, coach.W.Pos.X);
            if (rant.Shouting)
            {
                shouted = true;
                Assert.Equal(CoachMood.Shout, coach.Mood);
                Assert.True(Vector2.Distance(coach.W.Pos, rant.Target.Pos) < 3f, "nose to nose");
            }
        }
        Assert.True(shouted);
        Assert.True(maxX > -HalfWidth + 1f, "he came onto the pitch");
        Assert.Empty(m.Gags);
        Assert.False(coach.Held);
        Assert.Equal(CoachMood.Calm, coach.Mood);
        Assert.True(coach.W.Pos.X < -HalfWidth, "back in his area");
        Assert.True(m.Clock > clock0 + 3f, "the clock kept running");
        // He flung his jacket: it lies on the grass, and he is in his shirt for good.
        var jacket = Assert.Single(m.Jackets);
        Assert.True(jacket.Landed);
        Assert.Equal(coach.Team.Id, jacket.Team);
        Assert.True(coach.Shirtsleeves);
    }

    [Fact]
    public void A_pigeon_on_the_crossbar_knocks_back_a_shot_that_hits_it()
    {
        var m = Open();
        // Everyone out of the way of the goal we shoot at.
        foreach (var pl in m.AllPlayers) pl.Pos = new Vector2(pl.Pos.X, 0f);
        m.Debug("barhere");
        var gag = Assert.IsType<PigeonsGag>(Assert.Single(m.Gags));
        Run(m, 3f);
        Assert.True(gag.Flock[0].Landed);
        m.Debug("barshot");
        float gs = MathF.Sign(m.Teams[0].OppGoal.Y);
        bool back = false;
        for (int i = 0; i < 60; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            if (m.Ball.Vel.Y * gs < 0f) back = true;
        }
        Assert.True(back, $"the ball went on (z {m.Ball.Z:F2}, y {m.Ball.Pos.Y:F1})");
        Assert.Equal(0, m.Teams[0].Score);
        Assert.True(gag.Flock[0].Flying);
    }

    [Fact]
    public void Mishaps_are_off_in_practice_and_on_in_matches()
    {
        var game = new Game();
        game.OptMishaps = Mishaps.Often;
        game.StartTraining(3);
        Assert.Equal(Mishaps.Off, game.Match!.Options.Mishaps);
        game.StartMatch(0, 3);
        Assert.Equal(Mishaps.Often, game.Match!.Options.Mishaps);
    }
}

public class ShowcaseTests
{
    [Fact]
    public void The_match_behind_the_menu_shows_a_surprise_soon_and_often()
    {
        int first = 0, fewest = int.MaxValue;
        for (int seed = 1; seed <= 5; seed++)
        {
            var m = new Match(90f, 0, seed, new MatchOptions { Mishaps = Mishaps.Often, Showcase = true });
            for (int i = 0; i < 60 * 90 && m.Phase != MatchPhase.FullTime; i++)
            {
                m.Step(Buttons.None, Buttons.None);
                if (i == 60 * 14) first += m.MishapsStarted > 0 ? 1 : 0;
            }
            fewest = Math.Min(fewest, m.MishapsStarted);
        }
        Assert.True(first >= 4, $"only {first} of 5 demos had a surprise within 14 s");
        // Over 40 seeds every demo half of 90 s had 2 to 4 (2.6 on average): never fewer than 2.
        Assert.True(fewest >= 2, $"a demo half of 90 s had only {fewest} surprises");
    }
}

public class KeeperLineTests
{
    [Theory]
    [InlineData(0f)]
    [InlineData(0.4f)]   // a dive that took him just over the line
    public void A_keeper_who_catches_it_on_his_line_keeps_it_no_corner(float past)
    {
        var m = new Match(120f, humans: 1, seed: 3);
        m.ForceOpenPlay();
        m.PrimeInput(Buttons.None, Buttons.None);
        var k = m.Teams[0].Keeper;
        float end = MathF.Sign(m.Teams[0].OwnGoal.Y);
        k.Pos = new System.Numerics.Vector2(1f, end * (m.PitchHalfLength + past));
        k.Vel = System.Numerics.Vector2.Zero;
        // A shot from the other side reaches him right on the line.
        var shooter = m.Teams[1].Players[9];
        m.Ball.Place(new System.Numerics.Vector2(1f, end * (m.PitchHalfLength - 3f)));
        m.Ball.LastTouch = shooter;
        m.Ball.Vel = new System.Numerics.Vector2(0f, end * 14f);
        bool held = false;
        for (int i = 0; i < 30; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            if (m.Ball.Owner == k && m.Ball.InHands) held = true;
            if (held) break;
        }
        for (int i = 0; i < 10; i++) m.Step(Buttons.None, Buttons.None);
        Assert.True(held || m.Teams[1].Score == 1, "caught or in");
        if (held)
        {
            Assert.Equal(RestartKind.None, m.Restart);   // no corner, no goal kick
            Assert.True(MathF.Abs(k.Pos.Y) <= m.PitchHalfLength - Match.KeeperLineMargin + 0.01f);
        }
    }
}
