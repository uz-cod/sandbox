using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

public class HumanControlTests
{
    /// <summary>Red #9 on the ball at the centre spot, facing the top goal, controlled by player 1.</summary>
    private static (Match m, Player striker) Setup()
    {
        var m = new Match(120f, humans: 1, seed: 11);
        m.ForceOpenPlay();
        var striker = m.Teams[0].Players[9];
        foreach (var p in m.Teams[1].Players) p.Pos = new Vector2(p.Pos.X, -45f);   // opponents out of the way
        m.Teams[1].Keeper.Pos = new Vector2(30f, -52f);
        striker.Pos = Vector2.Zero;
        striker.Facing = new Vector2(0, -1);
        m.Ball.Owner = striker;
        m.Teams[0].Human!.Controlled = striker;
        m.PrimeInput(Buttons.None, Buttons.None);
        return (m, striker);
    }

    private static void Hold(Match m, Buttons b, int frames)
    {
        for (int i = 0; i < frames; i++) m.Step(b, Buttons.None);
    }

    [Fact]
    public void A_tap_passes_to_the_team_mate_in_the_stick_direction()
    {
        var (m, striker) = Setup();
        var mate = m.Teams[0].Players[10];
        foreach (var p in m.Teams[0].Players) if (p != striker) p.Pos = new Vector2(p.Pos.X, 40f);
        mate.Pos = new Vector2(12f, 0f);   // the only one to the right

        Hold(m, Buttons.Right | Buttons.Fire, 3);   // 50 ms: a tap
        Hold(m, Buttons.Right, 2);                  // release (kick), then one tick for the control switch

        Assert.Null(m.Ball.Owner);
        Assert.Same(mate, m.Ball.IntendedReceiver);
        Assert.True(m.Ball.Vel.X > 8f);
        Assert.Same(mate, m.Teams[0].Human!.Controlled);   // control follows the pass
    }

    [Fact]
    public void Holding_fire_charges_a_harder_higher_shot()
    {
        var (m1, _) = Setup();
        Hold(m1, Buttons.Fire, 15);       // 0.25 s
        Hold(m1, Buttons.None, 1);
        float softSpeed = m1.Ball.Speed, softVz = m1.Ball.Vz;

        var (m2, _) = Setup();
        Hold(m2, Buttons.Fire, 40);       // past MaxCharge: goes off by itself at full power
        float hardSpeed = m2.Ball.Speed, hardVz = m2.Ball.Vz;

        Assert.Null(m1.Ball.IntendedReceiver);
        Assert.InRange(softSpeed, 18f, 24f);
        Assert.InRange(hardSpeed, 28f, 31f);
        Assert.True(hardVz > softVz);
    }

    [Fact]
    public void Aftertouch_to_the_right_bends_a_shot_to_the_right()
    {
        var (straight, _) = Setup();
        Hold(straight, Buttons.Fire, 20);
        Hold(straight, Buttons.None, 45);

        var (bent, _) = Setup();
        Hold(bent, Buttons.Fire, 20);
        Hold(bent, Buttons.Right, 30);    // stick right during the aftertouch window
        Hold(bent, Buttons.None, 15);

        Assert.InRange(MathF.Abs(straight.Ball.Pos.X), 0f, 0.6f);
        Assert.True(bent.Ball.Pos.Y < -8f, "the shot must still go up the pitch, not where the stick points");
        Assert.True(bent.Ball.Pos.X > straight.Ball.Pos.X + 2.5f,
            $"bent x = {bent.Ball.Pos.X}, straight x = {straight.Ball.Pos.X}");
    }

    [Fact]
    public void Pulling_back_after_the_shot_lifts_it()
    {
        var (low, _) = Setup();
        Hold(low, Buttons.Fire, 20);
        Hold(low, Buttons.Up, 30);        // push forward: keep it down

        var (high, _) = Setup();
        Hold(high, Buttons.Fire, 20);
        Hold(high, Buttons.Down, 30);     // pull back: lift it

        Assert.True(high.Ball.Z > low.Ball.Z + 0.5f, $"high z = {high.Ball.Z}, low z = {low.Ball.Z}");
    }

    [Fact]
    public void Fire_without_the_ball_is_a_sliding_tackle()
    {
        var (m, striker) = Setup();
        m.Ball.Owner = null;
        var me = m.Teams[0].Players[6];
        me.Pos = new Vector2(0f, -5f);
        m.Ball.Pos = new Vector2(0f, -12f);  // near, but out of volley range
        m.Teams[0].Human!.Controlled = me;
        foreach (var p in m.Teams[0].Players) if (p != me) p.Pos = new Vector2(p.Pos.X, 45f);

        Hold(m, Buttons.Up | Buttons.Fire, 2);
        Assert.Equal(PlayerState.Sliding, me.State);
    }
}
