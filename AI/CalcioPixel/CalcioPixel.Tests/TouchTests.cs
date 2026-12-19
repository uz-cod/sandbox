using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

public class TouchTests
{
    /// <summary>Red #9 on the ball at the centre spot, facing the top goal, opponents out of the way.</summary>
    private static (Match m, Player striker) Setup()
    {
        var m = new Match(120f, humans: 1, seed: 11);
        m.ForceOpenPlay();
        var striker = m.Teams[0].Players[9];
        foreach (var p in m.Teams[1].Players) p.Pos = new Vector2(p.Pos.X, -45f);
        m.Teams[1].Keeper.Pos = new Vector2(30f, -52f);
        striker.Pos = Vector2.Zero;
        striker.Facing = new Vector2(0, -1);
        m.Ball.Place(new Vector2(0f, -0.4f));
        m.Ball.Owner = striker;
        m.Teams[0].Human!.Controlled = striker;
        m.PrimeInput(Buttons.None, Buttons.None);
        return (m, striker);
    }

    private static float Degrees(Vector2 a, Vector2 b) =>
        MathF.Acos(Math.Clamp(Vector2.Dot(Vector2.Normalize(a), Vector2.Normalize(b)), -1f, 1f)) * 180f / MathF.PI;

    [Fact]
    public void A_swipe_shoots_in_exactly_that_direction_harder_when_faster()
    {
        var dir = Vector2.Normalize(new Vector2(0.35f, -1f));   // 19 degrees right of straight: not one of the 8 stick directions
        var (soft, _) = Setup();
        soft.QueueSwipe(0, dir, power: 0f, curl: 0f);
        soft.Step(Buttons.None, Buttons.None);

        var (hard, _) = Setup();
        hard.QueueSwipe(0, dir, power: 1f, curl: 0f);
        hard.Step(Buttons.None, Buttons.None);

        Assert.Null(soft.Ball.Owner);
        Assert.InRange(Degrees(soft.Ball.Vel, dir), 0f, 1f);
        Assert.InRange(soft.Ball.Speed, 21f, 23f);
        Assert.InRange(hard.Ball.Speed, 34f, 36.5f);
        Assert.True(hard.Ball.Vz > soft.Ball.Vz);
    }

    [Fact]
    public void A_curved_swipe_starts_wide_and_bends_back()
    {
        var (m, _) = Setup();
        m.QueueSwipe(0, new Vector2(0f, -1f), power: 0.3f, curl: 1f);   // bends towards Perp(up) = right
        m.Step(Buttons.None, Buttons.None);

        Assert.True(m.Ball.Vel.X < -2f, $"starts to the left: vx = {m.Ball.Vel.X}");
        Assert.True(m.Ball.Spin > 0.8f);
        for (int i = 0; i < 45; i++) m.Step(Buttons.None, Buttons.None);
        Assert.True(m.Ball.Vel.X > 0f, $"and comes back right: vx = {m.Ball.Vel.X}");
    }

    [Fact]
    public void A_swipe_without_the_ball_slides_that_way()
    {
        var (m, striker) = Setup();
        var opp = m.Teams[1].Players[6];
        opp.Pos = new Vector2(3f, 0f);
        m.Ball.Owner = opp;
        m.Ball.Place(new Vector2(3f, 0.4f));
        m.Ball.Owner = opp;

        m.QueueSwipe(0, new Vector2(1f, 0f), 0.5f, 0f);
        m.Step(Buttons.None, Buttons.None);

        Assert.Equal(PlayerState.Sliding, striker.State);
        Assert.True(striker.Vel.X > 8f);
    }

    [Fact]
    public void A_penalty_swipe_goes_where_its_line_meets_the_goal_line()
    {
        var m = new Match(120f, humans: 1, seed: 4);
        m.ForceOpenPlay();
        var victim = m.Teams[0].Players[9];
        victim.Pos = new Vector2(0f, -HalfLengthMinus(6f));
        m.CommitFoul(m.Teams[1].Players[3], victim, false);
        for (int i = 0; i < 60 && !m.RestartLocked; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(RestartKind.Penalty, m.Restart);
        Assert.Same(m.Taker, m.Teams[0].Human!.Controlled);

        // Aim at the right post from the spot: x = 3 m at 11 m.
        m.QueueSwipe(0, Vector2.Normalize(new Vector2(3f, -11f)), 0.5f, 0f);
        m.Step(Buttons.None, Buttons.None);

        float t = (Pitch.HalfLength - MathF.Abs(m.Ball.Pos.Y)) / MathF.Abs(m.Ball.Vel.Y);
        Assert.InRange(m.Ball.Pos.X + m.Ball.Vel.X * t, 2.6f, 3.4f);
    }

    private static float HalfLengthMinus(float d) => Pitch.HalfLength - d;

    [Fact]
    public void Tapping_menu_rows_starts_a_match_or_changes_the_options()
    {
        var g = new Game();
        int d = g.DurationIndex;
        int options = Game.MainRow(4);
        Assert.Equal(-1, Game.MainRow(2));    // 2 PLAYERS hidden for now
        Assert.Equal(-1, Game.MainRow(3));    // match length and CPU level live in OPTIONS now
        Assert.Equal(-1, Game.MainRow(7));
        Assert.Equal(0, Game.MainRow(1));     // QUICK MATCH first
        Assert.Equal(1, Game.MainRow(9));     // then LEAGUE
        Assert.Equal(2, Game.MainRow(8));     // then TOURNAMENT
        Assert.Equal(3, Game.Durations[d]);   // 3 minutes by default

        // OPTIONS page and back. A tap on another row only selects it; on the selected row it changes it.
        g.MenuTouch(options, 1);
        Assert.Equal(1, g.MenuPage);
        g.MenuTouch(1, 1);
        Assert.Equal(1, g.MenuIndex);                // only selected
        g.MenuTouch(1, 1);
        Assert.Equal(Mishaps.Often, g.OptMishaps);   // now and then -> often
        g.MenuTouch(2, +1);
        Assert.Equal(d, g.DurationIndex);
        g.MenuTouch(2, +1);
        Assert.Equal(d + 1, g.DurationIndex);
        g.MenuTouch(2, -1);
        Assert.Equal(d, g.DurationIndex);
        g.MenuTouch(4, -1);
        Assert.Equal(1, g.Language);          // a stray tap on LANGUAGE only selects it
        g.MenuTouch(4, 1);
        Assert.Equal(2, g.Language);          // English -> Spanish
        Assert.True(g.OptVibrate);            // vibration is always on: no row for it
        Assert.Equal(6, Game.PageRows[1]);    // no VIBRATION or ENDLESS PITCH rows any more
        g.MenuTouch(5, 1);                    // BACK
        Assert.Equal(0, g.MenuPage);
        Assert.Equal(options, g.MenuIndex);

        g.MenuTouch(Game.MainRow(1), 0);
        Assert.Equal(GameScreen.Match, g.Screen);
        Assert.Equal(1, g.Humans);
        Assert.False(g.Match!.Options.LongPitch);
        Assert.Equal(Mishaps.Often, g.Match.Options.Mishaps);
        Assert.False(g.Match.Training);
    }

    [Fact]
    public void A_view_wider_than_the_pitch_keeps_the_camera_centred_across()
    {
        var g = new Game();
        g.SetView(41f, 17f);                 // phone layout: whole width visible
        g.StartMatch(1, seed: 3);
        g.Match!.Ball.Owner = null;
        g.Match.Ball.Place(new Vector2(30f, -40f));
        for (int i = 0; i < 120; i++) g.Update(1f / 60f, Buttons.None, Buttons.None);
        Assert.Equal(0f, g.Camera.X);
        Assert.True(g.Camera.Y < -20f);      // still follows the play up and down
    }

    [Fact]
    public void First_run_asks_for_the_language_and_the_choice_sticks()
    {
        var g = new Game();
        g.SetLanguage(0, ask: true);          // the browser says Italian
        Assert.Equal(2, g.MenuPage);
        Assert.Equal(0, g.MenuIndex);
        g.MenuTouch(2, 0);                    // move onto ESPANOL: the texts follow
        Assert.Equal(2, g.Language);
        Assert.Equal(2, g.MenuPage);
        g.MenuTouch(2, 0);                    // tap it again: chosen
        Assert.Equal(0, g.MenuPage);
        Assert.Equal(2, g.Language);
    }

    [Fact]
    public void Saved_options_are_restored_and_bad_values_ignored()
    {
        var g = new Game();
        g.SetOptions((int)Weather.Mud, true, true, false, 6);
        Assert.Equal(Weather.Mud, g.OptWeather);
        Assert.True(!g.OptLongPitch && !g.OptHoles && !g.OptFireBall);   // the endless pitch, holes and fire are gone as options: an old save cannot turn them on
        Assert.Equal(6, Game.Durations[g.DurationIndex]);
        g.SetOptions(99, false, false, false, 7);
        Assert.Equal(Weather.Mud, g.OptWeather);
        Assert.Equal(6, Game.Durations[g.DurationIndex]);
    }
}
