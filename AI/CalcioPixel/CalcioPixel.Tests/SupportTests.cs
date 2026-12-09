using System.Numerics;
using CalcioPixel.Core;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Tests;

/// <summary>Team-mates off the ball when the player you control has it: runs in behind, a short option, wingers up.</summary>
public class SupportTests
{
    [Theory]
    [InlineData(11)]
    [InlineData(4)]
    public void With_you_on_the_ball_one_forward_runs_in_behind_one_comes_short_and_the_wingers_go_up(int seed)
    {
        var m = new Match(120f, humans: 1, seed: seed);
        m.ForceOpenPlay();
        var t = m.Teams[0];
        float up = MathF.Sign(t.OppGoal.Y);
        var me = t.Players[7];                     // a central midfielder on the ball at the centre spot
        me.Pos = Vector2.Zero;
        me.Facing = new Vector2(0f, up);
        m.Ball.Owner = me;
        t.Human!.Controlled = me;
        foreach (var o in m.Teams[1].Players) o.Pos = new Vector2(o.Pos.X * 0.5f, t.OppGoal.Y - up * 3f);   // nobody pressing yet
        m.PrimeInput(Buttons.None, Buttons.None);

        for (int i = 0; i < 60 * 4; i++) m.Step(Buttons.None, Buttons.None);   // they start from the kick-off shape
        Assert.Same(me, m.Ball.Owner);

        float Ahead(Player p) => (p.Pos.Y - me.Pos.Y) * up;
        var forwards = new[] { t.Players[9], t.Players[10] };
        Assert.True(forwards.Max(Ahead) > 12f, $"nobody ran in behind: {string.Join(", ", forwards.Select(f => f.Pos))}");

        // Somebody close enough for an easy pass, but not on top of him.
        Assert.Contains(t.Players, p => p != me && !p.IsKeeper && Vector2.Distance(p.Pos, me.Pos) is > 6f and < 13f);

        foreach (var w in new[] { t.Players[5], t.Players[8] })
        {
            Assert.True(Ahead(w) > 4f, $"winger #{w.Number} stayed back at {w.Pos}");
            Assert.True(MathF.Abs(w.Pos.X) > HalfWidth - 11f, $"winger #{w.Number} not wide: {w.Pos}");
        }
    }

    /// <summary>Our #11 on the ball out wide on the left, 25 m from goal, defenders far away.</summary>
    private static (Match m, Team t, Player me, float up) Wide(int seed)
    {
        var m = new Match(120f, humans: 1, seed: seed);
        m.ForceOpenPlay();
        var t = m.Teams[0];
        float up = MathF.Sign(t.OppGoal.Y);
        var me = t.Players[8];
        me.Pos = new Vector2(-HalfWidth + 6f, t.OppGoal.Y - up * 25f);
        me.Facing = new Vector2(1f, 0f);
        m.Ball.Owner = me;
        t.Human!.Controlled = me;
        foreach (var o in m.Teams[1].Players.Where(o => !o.IsKeeper)) o.Pos = new Vector2(o.Pos.X * 0.3f + 15f, -t.OppGoal.Y * 0.2f);
        // An attack in progress: the forwards and the far winger are up with play, 30 m out.
        foreach (var i in new[] { 5, 9, 10 }) t.Players[i].Pos = new Vector2(t.Players[i].Pos.X * 0.5f, t.OppGoal.Y - up * 30f);
        m.PrimeInput(Buttons.None, Buttons.None);
        return (m, t, me, up);
    }

    [Theory]
    [InlineData(11)]
    [InlineData(4)]
    public void Near_goal_the_forwards_sprint_into_the_box_near_post_and_penalty_spot(int seed)
    {
        var (m, t, me, up) = Wide(seed);
        for (int i = 0; i < 60 * 2.5f; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Same(me, m.Ball.Owner);
        bool InBox(Player p) => MathF.Abs(p.Pos.X) < BoxHalfWidth && MathF.Abs(t.OppGoal.Y - p.Pos.Y) < BoxDepth;
        var forwards = new[] { t.Players[9], t.Players[10] };
        Assert.All(forwards, f => Assert.True(InBox(f), $"#{f.Number} not in the box: {f.Pos}"));
        // One on the near post side (the ball's side), one further out.
        var near = Assert.Single(forwards, f => f.Pos.X < 0f);
        var spot = forwards.Single(f => f != near);
        Assert.True(MathF.Abs(t.OppGoal.Y - near.Pos.Y) < MathF.Abs(t.OppGoal.Y - spot.Pos.Y), "the near-post man is the deeper one");
        Assert.True(MathF.Abs(t.OppGoal.Y - near.Pos.Y) < 11f, $"near post run too short: {near.Pos}");
    }

    [Theory]
    [InlineData(11)]
    [InlineData(4)]
    [InlineData(23)]
    public void A_pass_from_the_wing_to_the_box_is_a_cross_and_a_swipe_meets_it_with_a_showpiece(int seed)
    {
        var (m, t, me, up) = Wide(seed);
        for (int i = 0; i < 60 * 2.5f; i++) m.Step(Buttons.None, Buttons.None);   // let them get into the box
        // Tap fire with the stick towards the goal area.
        m.Step(Buttons.Fire | Buttons.Right, Buttons.None);
        for (int i = 0; i < 5; i++) m.Step(Buttons.Right, Buttons.None);
        m.Step(Buttons.None, Buttons.None);
        Assert.Null(m.Ball.Owner);
        Assert.True(m.Ball.Airborne, "a cross goes in the air");
        var target = m.Ball.IntendedReceiver;
        Assert.NotNull(target);
        Assert.Same(target, t.Human!.Controlled);

        bool ready = false;
        for (int i = 0; i < 60 && !ready; i++) { m.Step(Buttons.None, Buttons.None); ready |= m.FlairReady(t); }
        Assert.True(ready, "the ring should flash: a showpiece is on");
        m.Step(Buttons.Fire, Buttons.None);   // swipe / fire while it is on its way
        for (int i = 0; i < 60 * 2 && m.LastFlair == FlairKind.None; i++) m.Step(Buttons.None, Buttons.None);
        Assert.NotEqual(FlairKind.None, m.LastFlair);
    }
}
