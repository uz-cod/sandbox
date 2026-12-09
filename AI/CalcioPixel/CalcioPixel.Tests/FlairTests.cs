using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

public class FlairTests
{
    private static Match Open(int seed = 11)
    {
        var m = new Match(120f, humans: 1, seed: seed);
        m.ForceOpenPlay();
        m.PrimeInput(Buttons.None, Buttons.None);
        return m;
    }

    [Theory]
    [InlineData("bicycle", FlairKind.Bicycle)]
    [InlineData("diving", FlairKind.DivingHeader)]
    [InlineData("scissor", FlairKind.Scissor)]
    [InlineData("slide", FlairKind.SlideFinish)]
    [InlineData("firsttime", FlairKind.FirstTime)]
    [InlineData("header", FlairKind.JumpHeader)]
    public void A_booked_swipe_turns_the_cross_into_the_showpiece_that_fits_it(string scenario, FlairKind expected)
    {
        var m = Open(3);
        m.Debug("flair:" + scenario);
        FlairKind seen = FlairKind.None;
        float shotSpeed = 0f;
        for (int i = 0; i < 60 * 4; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            if (seen == FlairKind.None && m.LastFlair != FlairKind.None) { seen = m.LastFlair; shotSpeed = m.Ball.Speed; }
        }
        Assert.Equal(expected, seen);
        Assert.True(shotSpeed > 15f, $"shot speed {shotSpeed}");
    }

    [Fact]
    public void Far_from_goal_a_swipe_at_an_incoming_pass_is_the_ordinary_one()
    {
        var m = Open();
        var t = m.Teams[0];
        var passer = t.Players[4];
        var me = t.Players[6];
        foreach (var q in m.Teams[1].Players) q.Pos = new Vector2(q.Pos.X, -45f);
        passer.Pos = new Vector2(0f, 30f);
        me.Pos = new Vector2(0f, 15f);                     // our own half: nowhere near their goal
        m.Ball.Place(new Vector2(0f, 29.4f));
        m.Ball.Vel = new Vector2(0f, -14f);
        m.Ball.LastTouch = passer;
        t.Human!.SwitchTo(me);
        m.QueueSwipe(0, new Vector2(0f, -1f), 0.5f, 0f);
        for (int i = 0; i < 90; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(FlairKind.None, m.LastFlair);
        Assert.Equal(0f, t.Human.FlairArm);
    }

    [Fact]
    public void A_booked_move_that_never_fits_lapses_and_the_ball_is_controlled_as_usual()
    {
        var m = Open();
        m.Debug("flair:firsttime");
        var c = m.Teams[0].Human!;
        c.FlairArm = 0.05f;                                // booked too early: it runs out before the ball arrives
        for (int i = 0; i < 120 && m.Ball.Owner == null; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(FlairKind.None, m.LastFlair);
        Assert.Same(m.Teams[0].Players[9], m.Ball.Owner);
    }
}
