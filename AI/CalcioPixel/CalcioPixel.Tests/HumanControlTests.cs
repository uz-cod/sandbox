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
        Assert.InRange(softSpeed, 22f, 26f);
        Assert.InRange(hardSpeed, 34f, 36.5f);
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
        // A clear bend, but not a boomerang: 4-6 m here (over 6 m was too much banana, under 4 too tame).
        Assert.InRange(bent.Ball.Pos.X - straight.Ball.Pos.X, 4f, 6f);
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
        m.Ball.Pos = new Vector2(0f, -9f);   // near (4 m), but out of volley range
        m.Teams[0].Human!.Controlled = me;
        foreach (var p in m.Teams[0].Players) if (p != me) p.Pos = new Vector2(p.Pos.X, 45f);

        Hold(m, Buttons.Up | Buttons.Fire, 2);
        Assert.Equal(PlayerState.Sliding, me.State);
    }

    [Fact]
    public void Retreating_with_the_ball_a_tap_passes_back_to_the_keeper()
    {
        // Red defends the bottom goal: a centre back near his box runs back towards it and taps fire.
        var m = new Match(120f, humans: 1, seed: 1);
        m.ForceOpenPlay();
        foreach (var o in m.Teams[1].Players) o.Pos = new Vector2(o.Pos.X, o.Pos.Y - 30f);
        var me = m.Teams[0].Players[2];
        me.Pos = new Vector2(2f, 30f);
        m.Ball.Owner = me;
        m.Teams[0].Human!.Controlled = me;
        m.PrimeInput(Buttons.None, Buttons.None);

        Hold(m, Buttons.Down, 30);
        Hold(m, Buttons.Down | Buttons.Fire, 3);
        Hold(m, Buttons.Down, 1);

        Assert.Same(m.Teams[0].Keeper, m.Ball.IntendedReceiver);
    }

    [Fact]
    public void A_pass_slightly_off_the_stick_still_finds_the_only_team_mate_there()
    {
        var (m, striker) = Setup();
        foreach (var p in m.Teams[0].Players) if (p != striker) p.Pos = new Vector2(p.Pos.X, 45f);
        var mate = m.Teams[0].Players[10];
        mate.Pos = new Vector2(10f, -8f);   // ~51° off "right": outside the narrow cone, inside the wide one

        Hold(m, Buttons.Right | Buttons.Fire, 3);
        Hold(m, Buttons.Right, 1);

        Assert.Same(mate, m.Ball.IntendedReceiver);
    }

    [Fact]
    public void Automatic_switching_waits_half_a_second_between_changes()
    {
        var (m, striker) = Setup();
        m.Ball.Owner = null;
        m.Ball.Pos = new Vector2(0f, 20f);
        var c = m.Teams[0].Human!;
        var a = m.Teams[0].Players[6];
        var b = m.Teams[0].Players[7];
        foreach (var p in m.Teams[0].Players) if (p != a && p != b) p.Pos = new Vector2(p.Pos.X, -40f);
        a.Pos = new Vector2(0f, 15f);
        b.Pos = new Vector2(0f, 5f);
        c.SwitchTo(b);

        b.Pos = new Vector2(0f, 2f);      // a is now clearly the nearer one...
        Hold(m, Buttons.None, 10);        // ...but only 1/6 s has passed
        Assert.Same(b, c.Controlled);

        Hold(m, Buttons.None, 25);        // past the half second
        Assert.Same(a, c.Controlled);
    }

    /// <summary>Blue #9 dribbling down at our goal (+Y) from midfield; everyone else out of the way.</summary>
    private static (Match m, Player carrier, HumanController c) Defence()
    {
        var (m, _) = Setup();
        var carrier = m.Teams[1].Players[9];
        foreach (var p in m.Teams.SelectMany(t => t.Players)) if (!p.IsKeeper) p.Pos = new Vector2(p.Pos.X < 0 ? -30f : 30f, p.Pos.Y);
        carrier.Pos = new Vector2(0f, 10f);
        carrier.Vel = new Vector2(0f, 7f);
        carrier.Facing = Vector2.UnitY;
        m.Ball.Place(carrier.Pos + new Vector2(0f, 0.4f));
        m.Ball.Owner = carrier;
        return (m, carrier, m.Teams[0].Human!);
    }

    [Fact]
    public void In_defence_control_goes_to_the_defender_goal_side_not_to_the_one_chasing_from_behind()
    {
        var (m, carrier, c) = Defence();
        var chaser = m.Teams[0].Players[9];
        var back = m.Teams[0].Players[3];
        chaser.Pos = new Vector2(1f, 5f);     // 5 m away, but behind the ball
        back.Pos = new Vector2(2f, 19f);      // 9 m away, between the ball and our goal
        c.SwitchTo(chaser);
        c.LastBallOwner = carrier;            // not a fresh turnover
        c.SinceSwitch = 1f;

        Hold(m, Buttons.None, 2);

        Assert.Same(back, c.Controlled);
    }

    [Fact]
    public void Losing_the_ball_switches_at_once_to_the_best_placed_defender()
    {
        var (m, carrier, c) = Defence();
        var striker = m.Teams[0].Players[9];
        var back = m.Teams[0].Players[3];
        striker.Pos = new Vector2(0f, 2f);
        back.Pos = new Vector2(-3f, 18f);
        c.SwitchTo(striker);                  // he just had the ball...
        c.LastBallOwner = striker;
        c.SinceSwitch = 0f;                   // ...a moment ago: no half-second wait on a turnover

        Hold(m, Buttons.None, 1);

        Assert.Same(back, c.Controlled);
    }

    [Fact]
    public void A_defender_about_to_tackle_keeps_control()
    {
        var (m, carrier, c) = Defence();
        var me = m.Teams[0].Players[6];
        var back = m.Teams[0].Players[3];
        me.Pos = carrier.Pos + new Vector2(1.5f, -0.5f);   // right on him
        back.Pos = new Vector2(0f, 16f);
        c.SwitchTo(me);
        c.LastBallOwner = carrier;
        c.SinceSwitch = 1f;

        Hold(m, Buttons.None, 6);

        Assert.Same(me, c.Controlled);
    }

    [Fact]
    public void Fire_far_from_the_ball_changes_player_instead_of_sliding()
    {
        var (m, striker) = Setup();
        m.Ball.Owner = null;
        m.Ball.Pos = new Vector2(0f, 20f);
        var me = m.Teams[0].Players[9];
        var near = m.Teams[0].Players[3];
        foreach (var p in m.Teams[0].Players) if (p != me && p != near) p.Pos = new Vector2(p.Pos.X, -40f);
        me.Pos = new Vector2(0f, 0f);       // 20 m from the ball
        near.Pos = new Vector2(1f, 18f);
        var c = m.Teams[0].Human!;
        c.SwitchTo(me);
        c.SinceSwitch = 0f;                // the automatic rule would not switch yet

        Hold(m, Buttons.Fire, 1);

        Assert.Same(near, c.Controlled);
        Assert.Equal(PlayerState.Normal, me.State);
    }

    /// <summary>Shoots with the stick held <paramref name="stick"/> and reports where the ball crossed the goal line.</summary>
    private static (float X, float Z, bool Goal) ShootFrom(Vector2 at, Buttons stick, int chargeFrames)
    {
        var (m, striker) = Setup();
        foreach (var p in m.Teams[1].Players) p.Pos = new Vector2(p.Pos.X, 40f);   // nobody in the way
        foreach (var p in m.Teams[0].Players) if (p != striker) p.Pos = new Vector2(p.Pos.X, 40f);
        m.Teams[1].Keeper.Pos = new Vector2(30f, -52f);
        striker.Pos = at;
        m.Ball.Place(at + new Vector2(0f, -0.4f));
        m.Ball.Owner = striker;
        Hold(m, stick | Buttons.Fire, chargeFrames);
        for (int i = 0; i < 240; i++)
        {
            m.Step(Buttons.None, Buttons.None);
            if (m.Ball.Pos.Y < -Pitch.NormalHalfLength)
            {
                float cx = m.Ball.Pos.X, cz = m.Ball.Z;
                for (int k = 0; k < 20; k++) m.Step(Buttons.None, Buttons.None);   // let the goal be given
                return (cx, cz, m.Teams[0].Score == 1);
            }
        }
        throw new Xunit.Sdk.XunitException($"never reached the goal line: ball at {m.Ball.Pos}, z {m.Ball.Z}, owner {m.Ball.Owner?.Number}");
    }

    [Theory]
    [InlineData(12f, -30f, 30)]    // wide right, 22 m out, stick straight up: would hit the line at x = 12
    [InlineData(-10f, -24f, 40)]   // wide left, 28 m out, full power: no longer over the bar
    public void A_good_shot_roughly_at_goal_is_helped_on_target(float x, float y, int frames)
    {
        var shot = ShootFrom(new Vector2(x, y), Buttons.Up, frames);
        Assert.True(shot.Goal, $"crossed at x = {shot.X}, z = {shot.Z}");
        Assert.InRange(MathF.Abs(shot.X), 0f, Pitch.GoalHalfWidth - 0.4f);
    }

    [Fact]
    public void A_soft_shot_gets_no_help()
    {
        var shot = ShootFrom(new Vector2(12f, -40f), Buttons.Up, 14);   // barely more than a tap
        Assert.True(MathF.Abs(shot.X) > Pitch.GoalHalfWidth, $"crossed at x = {shot.X}");
    }
}
