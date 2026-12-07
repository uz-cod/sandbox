using System.Numerics;
using CalcioPixel.Core;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Tests;

public class FoulTests
{
    private static Match Clear(int humans = 0, int seed = 3)
    {
        var m = new Match(120f, humans, seed);
        m.ForceOpenPlay();
        // Everyone parked in a far corner, out of the way.
        int i = 0;
        foreach (var p in m.AllPlayers)
        {
            p.Pos = new Vector2(-30f + (i % 11) * 2f, i < 11 ? -20f : -24f);
            p.Vel = Vector2.Zero;
            i++;
        }
        m.PrimeInput(Buttons.None, Buttons.None);
        return m;
    }

    private static void Run(Match m, float seconds, Buttons p1 = Buttons.None)
    {
        for (int i = 0; i < (int)(seconds * 60); i++) m.Step(p1, Buttons.None);
    }

    [Fact]
    public void A_slide_into_the_man_before_the_ball_is_a_free_kick()
    {
        var m = Clear(humans: 1);
        var slider = m.Teams[0].Players[6];
        var victim = m.Teams[1].Players[6];
        slider.Pos = new Vector2(0f, 0f);
        slider.Facing = new Vector2(1f, 0f);
        victim.Pos = new Vector2(1.6f, 0f);
        victim.Facing = new Vector2(-1f, 0f);
        m.Ball.Place(new Vector2(0f, 4f));
        m.Teams[0].Human!.Controlled = slider;

        m.Step(Buttons.Fire, Buttons.None);
        Run(m, 0.2f);

        Assert.Equal(1, m.Fouls);
        Assert.Equal(RestartKind.FreeKick, m.Restart);
        Assert.Same(m.Teams[1], m.RestartTeam);
        Assert.NotSame(victim, m.Taker);
        Assert.InRange(Vector2.Distance(m.RestartSpot, new Vector2(1.6f, 0f)), 0f, 0.6f);
    }

    [Fact]
    public void A_foul_in_the_box_is_a_penalty_with_everyone_out_of_the_area()
    {
        var m = Clear();
        var offender = m.Teams[0].Players[2];                 // red defends the bottom goal
        var victim = m.Teams[1].Players[9];
        victim.Pos = new Vector2(3f, HalfLength - 8f);

        m.CommitFoul(offender, victim, fromBehind: false);
        Assert.Equal(RestartKind.Penalty, m.Restart);
        Assert.Equal(new Vector2(0f, HalfLength - 11f), m.RestartSpot);

        Run(m, 0.8f);
        Assert.True(m.RestartLocked);
        Assert.Same(m.Taker, m.Ball.Owner);
        var keeper = m.Teams[0].Keeper;
        Assert.InRange(keeper.Pos.Y, HalfLength - 0.5f, HalfLength);
        Assert.InRange(MathF.Abs(keeper.Pos.X), 0f, 0.3f);
        foreach (var p in m.AllPlayers)
            if (p != m.Taker && p != keeper)
                Assert.True(Vector2.Distance(p.Pos, m.RestartSpot) > CentreCircle, $"#{p.Number} too close");
    }

    [Fact]
    public void Penalties_are_mostly_but_not_always_scored()
    {
        int goals = 0, n = 40;
        for (int seed = 1; seed <= n; seed++)
        {
            var m = Clear(seed: seed);
            var victim = m.Teams[1].Players[9];
            victim.Pos = new Vector2(0f, HalfLength - 6f);
            m.CommitFoul(m.Teams[0].Players[3], victim, false);
            Run(m, 4f);
            if (m.Phase == MatchPhase.GoalScored) goals++;
        }
        Assert.InRange(goals, n / 2, n - 3);
    }

    [Fact]
    public void A_free_kick_near_goal_gets_a_wall_at_ten_yards()
    {
        var m = Clear();
        var victim = m.Teams[1].Players[9];
        victim.Pos = new Vector2(4f, HalfLength - 20f);   // 20 m out, outside the box

        m.CommitFoul(m.Teams[0].Players[6], victim, fromBehind: false);
        Assert.Equal(RestartKind.FreeKick, m.Restart);
        for (int i = 0; i < 600 && !m.RestartLocked; i++) m.Step(Buttons.None, Buttons.None);   // the taker walks over
        Assert.True(m.RestartLocked);

        Vector2 toGoal = Vector2.Normalize(m.Teams[0].OwnGoal - m.RestartSpot);
        int wall = m.Teams[0].Players.Count(p =>
        {
            float d = Vector2.Distance(p.Pos, m.RestartSpot);
            return d > 8.6f && d < 9.7f && Vector2.Dot(Vector2.Normalize(p.Pos - m.RestartSpot), toGoal) > 0.95f;
        });
        Assert.Equal(4, wall);
    }

    [Fact]
    public void A_second_yellow_is_a_red_and_the_team_plays_with_ten()
    {
        for (int seed = 1; seed <= 30; seed++)
        {
            var m = Clear(humans: 1, seed: seed);
            var offender = m.Teams[0].Players[9];
            offender.Yellows = 1;
            m.Teams[0].Human!.Controlled = offender;
            var victim = m.Teams[1].Players[5];
            victim.Pos = new Vector2(0f, -10f);

            m.CommitFoul(offender, victim, fromBehind: true);
            if (m.Card == CardKind.None) continue;

            Assert.Equal(CardKind.Red, m.Card);
            Assert.Same(offender, m.CardPlayer);
            Assert.True(offender.SentOff);
            Assert.Equal(10, m.Teams[0].Players.Length);
            Assert.DoesNotContain(offender, m.AllPlayers);
            Assert.NotSame(offender, m.Teams[0].Slot(9));
            Run(m, 3f);   // play carries on without them
            Assert.NotSame(offender, m.Teams[0].Human!.Controlled);
            return;
        }
        Assert.Fail("no card in 30 seeds");
    }

    [Fact]
    public void The_ball_stays_glued_to_the_boot_through_a_u_turn()
    {
        var m = Clear(humans: 1);
        var p = m.Teams[0].Players[9];
        p.Pos = new Vector2(0f, 10f);
        p.Facing = new Vector2(1f, 0f);
        m.Ball.Place(p.Pos + new Vector2(0.4f, 0f));
        m.Ball.Owner = p;
        m.Teams[0].Human!.Controlled = p;

        Vector2 lastRel = m.Ball.Pos - p.Pos;
        for (int i = 0; i < 60; i++)
        {
            m.Step(i < 30 ? Buttons.Right : Buttons.Left, Buttons.None);
            Assert.Same(p, m.Ball.Owner);
            Vector2 rel = m.Ball.Pos - p.Pos;
            Assert.InRange(rel.Length(), 0f, 0.55f);
            Assert.InRange(Vector2.Distance(rel, lastRel), 0f, 0.25f);   // swings round, never teleports
            lastRel = rel;
        }
        Assert.True(m.Ball.Pos.X < p.Pos.X - 0.25f);
    }

    [Fact]
    public void A_pass_rolling_past_within_a_step_is_pulled_in_by_the_receiver()
    {
        var m = Clear(humans: 1);
        var mate = m.Teams[0].Players[9];
        mate.Pos = new Vector2(1.2f, 0f);          // 1.2 m to the side of the ball's line
        mate.Facing = new Vector2(0f, 1f);
        m.Teams[0].Human!.Controlled = mate;
        m.Ball.Place(new Vector2(0f, -8f));
        m.Ball.Vel = new Vector2(0f, 12f);
        m.Ball.LastTouch = m.Teams[0].Players[6];
        m.Ball.IntendedReceiver = mate;

        Run(m, 1.0f);

        Assert.Same(mate, m.Ball.Owner);
        Assert.InRange(Vector2.Distance(m.Ball.Pos, mate.Pos), 0f, 0.6f);   // reeled in to the feet
    }

    [Fact]
    public void An_opponent_a_step_away_does_not_get_the_magnet()
    {
        var m = Clear();
        var opp = m.Teams[1].Players[5];
        opp.Pos = new Vector2(1.2f, 0f);
        m.Ball.Place(new Vector2(0f, -8f));
        m.Ball.Vel = new Vector2(0f, 12f);
        m.Ball.LastTouch = m.Teams[0].Players[6];

        // One tick at a time, checking the moment the ball goes by.
        for (int i = 0; i < 50; i++) { m.Step(Buttons.None, Buttons.None); if (m.Ball.Pos.Y > 1.5f) break; }
        Assert.NotSame(opp, m.Ball.Owner);
    }

    [Fact]
    public void After_a_pass_the_receiver_goes_to_meet_the_ball_until_you_move_the_stick()
    {
        var m = Clear(humans: 1);
        var t = m.Teams[0];
        var passer = t.Players[6];
        var mate = t.Players[10];
        passer.Pos = new Vector2(0f, 0f);
        passer.Facing = new Vector2(1f, 0f);
        mate.Pos = new Vector2(14f, -3f);        // 3 m off the line of a square pass: beyond the magnet
        mate.Vel = new Vector2(0f, -6f);         // and running upfield
        m.Ball.Place(passer.Pos + new Vector2(0.4f, 0f));
        m.Ball.Owner = passer;
        t.Human!.Controlled = passer;

        for (int i = 0; i < 3; i++) m.Step(Buttons.Right | Buttons.Fire, Buttons.None);   // tap to the right
        m.Step(Buttons.Right, Buttons.None);
        Assert.Same(mate, m.Ball.IntendedReceiver);
        m.Ball.Vel = new Vector2(m.Ball.Speed, 0f);   // make it a square pass along y = 0

        // Stick still held to the right, then let go: the receiver is steered onto the ball's path.
        for (int i = 0; i < 90 && m.Ball.Owner == null; i++) m.Step(i < 20 ? Buttons.Right : Buttons.None, Buttons.None);

        Assert.Same(mate, m.Ball.Owner);
    }
}
