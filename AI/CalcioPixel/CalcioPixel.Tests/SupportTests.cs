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
}
