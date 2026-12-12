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
        g.MenuTouch(row, +1);                              // selects the row
        Assert.Equal(Difficulty.Normal, g.OptDifficulty);
        g.MenuTouch(row, +1);
        Assert.Equal(Difficulty.Hard, g.OptDifficulty);
        g.MenuTouch(row, +1);
        Assert.Equal(Difficulty.MegaHard, g.OptDifficulty);
        g.MenuTouch(row, +1);
        Assert.Equal(Difficulty.Easy, g.OptDifficulty);
        g.MenuTouch(row, -1);
        Assert.Equal(Difficulty.MegaHard, g.OptDifficulty);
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

public class CpuFlairTests
{
    [Fact]
    public void Every_attacking_knob_grows_from_easy_to_hard()
    {
        var (e, n, h) = (Skill.Easy, Skill.Normal, Skill.Hard);
        var mega = Skill.MegaHard;
        foreach (var k in new Func<Skill, float>[] { s => s.Curl, s => s.Flair, s => s.Cross, s => s.Shoot, s => s.Runs, s => s.Dribble, s => s.Pass, s => s.Sense, s => s.Build })
            Assert.True(k(e) < k(n) && k(n) < k(h), $"{k(e)} {k(n)} {k(h)}");
        // Mega hard: quicker, sharper and harder to rob than hard, and it shoots harder; it does not
        // shoot more often (it carries the ball closer instead).
        foreach (var k in new Func<Skill, float>[] { s => s.Pace, s => s.Accel, s => s.Save, s => s.Tackle, s => s.Curl, s => s.Flair, s => s.Cross, s => s.Dribble, s => s.Pass, s => s.Power, s => s.Build })
            Assert.True(k(mega) > k(h), $"{k(h)} {k(mega)}");
        Assert.True(mega.Think < h.Think && mega.Aim < h.Aim && mega.Shield < h.Shield);
        Assert.True(e.Shield > n.Shield && n.Shield > h.Shield);   // harder to rob
        // On hard the CPU on the ball is quicker than you: you cannot just catch him from behind.
        Assert.True(Player.AiDribbleSpeed * h.Pace * h.Dribble > Player.HumanRunSpeed);
    }

    [Theory]
    [InlineData(1, 8f)]
    [InlineData(2, -8f)]
    [InlineData(3, 14f)]
    [InlineData(4, -3f)]
    public void A_CPU_banana_starts_wide_and_bends_back_inside_the_post(int seed, float x)
    {
        var m = new Match(120f, humans: 1, seed: seed, new MatchOptions { Difficulty = Difficulty.Hard });
        m.ForceOpenPlay();
        var t = m.Teams[1];
        float gs = MathF.Sign(t.OppGoal.Y);
        var p = t.Players[9];
        p.Pos = new Vector2(x, t.OppGoal.Y - gs * 22f);
        m.Ball.Place(p.Pos);
        m.Ball.Wind = Vector2.Zero;
        m.AiCurlShot(p, 0f);
        Assert.Null(m.Ball.Owner);
        Assert.True(MathF.Abs(m.Ball.Spin) > 0.2f, "it has spin on it");

        Vector2 from = m.Ball.Pos, end;
        float maxOff = 0f;
        var path = new List<Vector2>();
        for (int i = 0; i < 300 && MathF.Abs(m.Ball.Pos.Y) < MathF.Abs(t.OppGoal.Y); i++)
        {
            m.Ball.Integrate(Match.Dt);
            path.Add(m.Ball.Pos);
        }
        end = m.Ball.Pos;
        Assert.True(MathF.Abs(end.X) < Pitch.GoalHalfWidth, $"inside the posts: x {end.X}");
        Assert.True(m.Ball.Z < Pitch.GoalHeight, $"under the bar: z {m.Ball.Z}");
        Vector2 chord = Vector2.Normalize(end - from);
        foreach (var q in path) maxOff = MathF.Max(maxOff, MathF.Abs(chord.X * (q - from).Y - chord.Y * (q - from).X));
        Assert.True(maxOff > 0.6f, $"it actually bends: {maxOff:0.00} m off the straight line");
    }

    /// <summary>How many of <paramref name="n"/> crosses to a CPU striker in the box he hits with a showpiece.</summary>
    private static int Showpieces(Difficulty d, int n)
    {
        int count = 0;
        for (int seed = 1; seed <= n; seed++)
        {
            var m = new Match(120f, humans: 1, seed: seed, new MatchOptions { Difficulty = d });
            m.ForceOpenPlay();
            m.PrimeInput(Buttons.None, Buttons.None);
            var t = m.Teams[1];
            float gs = MathF.Sign(t.OppGoal.Y);
            Vector2 G(float gx, float fromGoal) => new(gx, t.OppGoal.Y - gs * fromGoal);
            foreach (var q in t.Opponent.Players) if (!q.IsKeeper) q.Pos = new Vector2(q.Pos.X * 0.5f, -gs * 20f);
            foreach (var q in t.Players) if (!q.IsKeeper) q.Pos = new Vector2(q.Pos.X * 0.5f, 0f);
            var striker = t.Players[9];
            var winger = t.Players[7];
            striker.Pos = G(1f, 13f);
            striker.Vel = Vector2.Zero;
            winger.Pos = G(-24f, 8f);
            m.Ball.Place(winger.Pos);
            m.Ball.Owner = winger;
            m.Cross(winger, striker);
            for (int i = 0; i < 150 && m.LastFlair == FlairKind.None; i++) m.Step(Buttons.None, Buttons.None);
            if (m.LastFlair != FlairKind.None) count++;
        }
        return count;
    }

    [Fact]
    public void A_CPU_striker_tries_more_showpieces_the_higher_the_level()
    {
        int easy = Showpieces(Difficulty.Easy, 40), normal = Showpieces(Difficulty.Normal, 40), hard = Showpieces(Difficulty.Hard, 40);
        Assert.True(easy < normal && normal < hard, $"easy {easy} normal {normal} hard {hard}");
        Assert.True(hard >= 15, $"hard {hard}");
    }

    [Theory]
    [InlineData(Difficulty.Easy, 0)]
    [InlineData(Difficulty.Hard, 8)]
    [InlineData(Difficulty.MegaHard, 10)]
    public void Having_passed_a_good_CPU_side_goes_on_for_the_one_two(Difficulty d, int atLeast)
    {
        int runs = 0;
        for (int seed = 1; seed <= 20; seed++)
        {
            var m = new Match(120f, humans: 1, seed: seed, new MatchOptions { Difficulty = d });
            m.ForceOpenPlay();
            var t = m.Teams[1];
            var from = t.Players[6];
            var to = t.Players[9];
            float before = t.YToDepth(from.Pos.Y);
            m.GiveAndGo(from, to);
            if (from.SupportFor != to) continue;
            runs++;
            Assert.True(from.SupportBoost);
            Assert.True(t.YToDepth(from.SupportSpot.Y) > before, "the run goes forward");
        }
        if (atLeast == 0) Assert.Equal(0, runs);   // an easy side just watches
        else Assert.True(runs >= atLeast, $"{runs} runs out of 20");
    }
}
