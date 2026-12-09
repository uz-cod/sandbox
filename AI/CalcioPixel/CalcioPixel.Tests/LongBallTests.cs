using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

/// <summary>A hard shot from your own half becomes a soft long ball to a team-mate up the pitch.</summary>
public class LongBallTests
{
    private static (Match m, Team t, Player me, float up) OnBall(float depth, int seed = 11)
    {
        var m = new Match(120f, humans: 1, seed: seed);
        m.ForceOpenPlay();
        var t = m.Teams[0];
        float up = MathF.Sign(t.OppGoal.Y);
        var me = t.Players[2];
        me.Pos = new Vector2(-5f, t.DepthToY(depth));
        me.Facing = new Vector2(0f, up);
        m.Ball.Owner = me;
        t.Human!.Controlled = me;
        foreach (var o in m.Teams[1].Players.Where(o => !o.IsKeeper)) o.Pos = new Vector2(o.Pos.X, t.OppGoal.Y - up * 8f);   // nobody pressing
        t.Players[9].Pos = new Vector2(-8f, 0f);
        t.Players[10].Pos = new Vector2(8f, up * 5f);
        m.PrimeInput(Buttons.None, Buttons.None);
        return (m, t, me, up);
    }

    private static void HardShot(Match m, float up)
    {
        var fwd = up < 0 ? Buttons.Up : Buttons.Down;
        for (int i = 0; i < 40; i++) m.Step(Buttons.Fire | fwd, Buttons.None);   // held: a full-power shot
        m.Step(fwd, Buttons.None);
    }

    [Fact]
    public void A_hard_shot_from_defence_is_a_soft_long_ball_that_drops_for_a_forward()
    {
        var (m, t, me, up) = OnBall(0.15f);
        HardShot(m, up);
        Assert.Null(m.Ball.Owner);
        var target = m.Ball.IntendedReceiver;
        Assert.NotNull(target);
        Assert.NotSame(me, target);
        Assert.True((target!.Pos.Y - me.Pos.Y) * up > 12f, "it goes to a man up the pitch");
        Assert.True(m.Ball.Speed < 25f, $"soft, not a thunderbolt: {m.Ball.Speed}");
        Assert.Same(target, t.Human!.Controlled);   // control jumps to him

        Player? got = null;
        for (int i = 0; i < 60 * 5 && got == null; i++) { m.Step(Buttons.None, Buttons.None); got = m.Ball.Owner; }
        Assert.Same(target, got);
    }

    [Fact]
    public void A_hard_shot_in_the_opponents_half_is_still_a_shot()
    {
        var (m, _, _, up) = OnBall(0.75f);
        HardShot(m, up);
        Assert.Null(m.Ball.IntendedReceiver);
        Assert.True(m.Ball.Speed > 25f);
    }
}
