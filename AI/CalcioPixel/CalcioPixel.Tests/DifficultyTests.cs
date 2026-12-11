using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

public class DifficultyTests
{
    [Fact]
    public void The_CPU_level_row_steps_easy_normal_hard_and_reaches_the_match()
    {
        var g = new Game();
        const int row = 4;                                  // OPTIONS, right under MATCH LENGTH
        g.MenuTouch(Game.MainRow(4), 1);
        Assert.Equal(1, g.MenuPage);
        Assert.Equal(Difficulty.Normal, g.OptDifficulty);  // default
        g.MenuTouch(row, +1);
        Assert.Equal(Difficulty.Hard, g.OptDifficulty);
        g.MenuTouch(row, +1);
        Assert.Equal(Difficulty.Easy, g.OptDifficulty);
        g.MenuTouch(row, -1);
        Assert.Equal(Difficulty.Hard, g.OptDifficulty);
        Assert.Equal(GameScreen.Menu, g.Screen);
        g.MenuTouch(7, 1);   // BACK
        g.MenuTouch(Game.MainRow(1), 0);
        Assert.Equal(Difficulty.Hard, g.Match!.Options.Difficulty);
    }

    [Fact]
    public void The_level_touches_only_a_CPU_team_facing_a_human()
    {
        var hard = new Match(120f, humans: 1, seed: 1, new MatchOptions { Difficulty = Difficulty.Hard });
        Assert.Same(Skill.Hard, hard.SkillOf(hard.Teams[1]));
        Assert.Same(Skill.Normal, hard.SkillOf(hard.Teams[0]));   // the human's own team-mates
        var demo = new Match(120f, humans: 0, seed: 1, new MatchOptions { Difficulty = Difficulty.Easy });
        Assert.Same(Skill.Normal, demo.SkillOf(demo.Teams[1]));    // attract mode: CPU against CPU
    }

    /// <summary>Metres a CPU outfield player covers in a second's sprint at the ball.</summary>
    private static float Sprint(Difficulty d)
    {
        var m = new Match(120f, humans: 1, seed: 5, new MatchOptions { Difficulty = d });
        m.ForceOpenPlay();
        m.PrimeInput(Buttons.None, Buttons.None);
        var p = m.Teams[1].Players[9];
        m.Ball.Place(p.Pos + new Vector2(25f, 0f));
        var start = p.Pos;
        for (int i = 0; i < 60; i++) m.Step(Buttons.None, Buttons.None);
        return Vector2.Distance(start, p.Pos);
    }

    [Fact]
    public void An_easy_CPU_runs_slower_than_a_hard_one()
    {
        float easy = Sprint(Difficulty.Easy), normal = Sprint(Difficulty.Normal), hard = Sprint(Difficulty.Hard);
        Assert.True(easy < normal && normal < hard, $"easy {easy} normal {normal} hard {hard}");
    }
}
