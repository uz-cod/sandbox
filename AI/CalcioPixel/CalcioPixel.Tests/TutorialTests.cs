using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

/// <summary>HOW TO PLAY: every scene must actually show its move.</summary>
public class TutorialTests
{
    [Fact]
    public void Every_scene_shows_its_move_and_the_tour_ends()
    {
        var tut = new Tutorial();
        var seen = new Dictionary<Tutorial.Lesson, bool>();
        var log = new List<string>();
        for (int guard = 0; guard < 60 * 150 && !tut.Done; guard++)
        {
            var lesson = tut.Current;
            if (lesson == Tutorial.Lesson.Surprises)
            {
                // The teaser: every shot comes on and shows its gag.
                var shots = new HashSet<int>();
                while (!tut.Done && tut.Current == Tutorial.Lesson.Surprises)
                {
                    var tm = tut.Match;
                    if (tm.Gags.Count > 0 || tm.Scenes.Count > 0 || tm.Holes.Count > 0 || tm.Fire != FireState.None || tm.Party != PartyKind.None)
                        shots.Add(tut.ClipIndex);
                    tut.Tick(Match.Dt);
                }
                seen[lesson] = shots.Count == Tutorial.ClipCount;
                continue;
            }
            var m = tut.Match;
            var startPos = m.Teams[0].Human!.Controlled!.Pos;
            int step = tut.Step;
            bool ok = false;
            Player? firstCarrier = m.Ball.Owner;
            while (!tut.Done && tut.Step == step)
            {
                tut.Tick(Match.Dt);
                var b = m.Ball;
                ok |= lesson switch
                {
                    Tutorial.Lesson.Move => b.Owner != null && Vector2.Distance(b.Owner.Pos, startPos) > 5f,
                    Tutorial.Lesson.Pass => b.Owner != null && b.Owner != firstCarrier && b.Owner.Team == m.Teams[0],
                    Tutorial.Lesson.Shot => b.Owner == null && b.Speed > 18f && b.IntendedReceiver == null || m.Teams[0].Score > 0,
                    Tutorial.Lesson.Curl => b.Owner == null && MathF.Abs(b.Spin) > 0.5f,
                    Tutorial.Lesson.LongBall => b.Airborne && b.IntendedReceiver is { } r && r != firstCarrier && r.Team == m.Teams[0],
                    Tutorial.Lesson.Showpiece => m.LastFlair != FlairKind.None,
                    Tutorial.Lesson.Tackle => m.Teams[0].Players.Any(p => p.State == PlayerState.Sliding),
                    Tutorial.Lesson.Penalty => m.Restart == RestartKind.None && b.Owner == null && b.Speed > 15f || m.Teams[0].Score > 0,
                    _ => false,
                };
            }
            seen[lesson] = ok;
        }
        Assert.True(tut.Done);
        foreach (var l in Tutorial.Lessons) Assert.True(seen.GetValueOrDefault(l), $"scene {l} did not show its move");
    }

    [Fact]
    public void From_the_menu_fire_skips_and_back_leaves()
    {
        var g = new Game();
        g.StartTutorial();
        Assert.Equal(GameScreen.Match, g.Screen);
        Assert.NotNull(g.Tutorial);
        int step = g.Tutorial!.Step;
        for (int i = 0; i < 6; i++) g.Update(Match.Dt, Buttons.Fire, Buttons.None);
        for (int i = 0; i < 6; i++) g.Update(Match.Dt, Buttons.None, Buttons.None);
        Assert.Equal(step + 1, g.Tutorial!.Step);
        Assert.False(g.Back());
        Assert.Equal(GameScreen.Menu, g.Screen);
        Assert.Null(g.Tutorial);
    }

    [Fact]
    public void The_tour_ends_by_itself_back_on_the_menu()
    {
        var g = new Game();
        g.StartTutorial();
        for (int i = 0; i < 60 * 90 && g.Screen == GameScreen.Match; i++) g.Update(Match.Dt, Buttons.None, Buttons.None);
        Assert.Equal(GameScreen.Menu, g.Screen);
    }

    [Fact]
    public void How_to_play_is_a_training_tab_and_goes_back_to_training()
    {
        var g = new Game();
        Assert.Equal(-1, Game.MainRow(6));   // no longer on the main page
        g.MenuTouch(Game.MainRow(0), 1);     // TRAINING
        Assert.True(g.Match!.Training);
        g.SetDrill(Game.HowToPlayTab);
        Assert.NotNull(g.Tutorial);
        Assert.False(g.Back());              // leave the tour: back to practice, not the menu
        Assert.Null(g.Tutorial);
        Assert.Equal(GameScreen.Match, g.Screen);
        Assert.True(g.Match!.Training);
    }

    [Fact]
    public void Each_scene_holds_still_while_its_caption_is_read()
    {
        var tut = new Tutorial();
        var start = tut.Match.Ball.Pos;
        for (float t = 0; t < Tutorial.Lead * 0.9f; t += Match.Dt) tut.Tick(Match.Dt);
        Assert.Equal(start, tut.Match.Ball.Pos);
        Assert.Equal(0, tut.Step);
    }
}
