using CalcioPixel.Core;

namespace CalcioPixel.Tests;

/// <summary>COPPA DELLE SCHIAPPE: the draw, the rounds, the appeal, the save, the sides' character and the flow through the game.</summary>
public class CupTests
{
    private static Cup NewCup(int player = 2, int seed = 1) => Cup.New(player, new Random(seed));

    [Fact]
    public void A_new_cup_draws_all_eight_sides_and_the_player_starts_in_a_quarter_final()
    {
        var cup = NewCup();
        Assert.Equal(Enumerable.Range(0, 8), cup.Draw.Order());
        Assert.Equal(0, cup.Round);
        Assert.InRange(cup.PlayerMatch, 0, 3);
        Assert.NotEqual(cup.Player, cup.Opponent);
        Assert.InRange(cup.Opponent, 0, 7);
        Assert.Null(cup.Sides(4));   // the semi-finals are not known yet
    }

    [Fact]
    public void Three_wins_make_the_player_champion_and_the_other_matches_are_made_up()
    {
        var cup = NewCup();
        var rng = new Random(5);
        cup.Record(2, 1, 0, 0, rng);
        Assert.Equal(1, cup.Round);
        Assert.All(Enumerable.Range(0, 4), k => Assert.NotNull(cup.Results[k]));   // all four quarter-finals
        Assert.InRange(cup.PlayerMatch, 4, 5);
        cup.Record(1, 1, 5, 4, rng);   // a draw won on penalties
        Assert.Equal(2, cup.Round);
        Assert.Equal(6, cup.PlayerMatch);
        cup.Record(3, 0, 0, 0, rng);
        Assert.Equal(CupStatus.Won, cup.Status);
        Assert.Equal(cup.Player, cup.Results[6]!.Value.Winner);
        Assert.Equal(-1, cup.PlayerMatch);
    }

    [Fact]
    public void A_made_up_draw_is_always_settled_on_penalties()
    {
        var rng = new Random(3);
        for (int i = 0; i < 500; i++)
        {
            var r = Cup.Simulate(0, 1, rng);
            Assert.InRange(r.GoalsA, 0, 6);
            if (r.GoalsA == r.GoalsB) Assert.NotEqual(r.PensA, r.PensB);
            else Assert.Equal(0, r.PensA + r.PensB);
        }
    }

    [Fact]
    public void A_defeat_puts_the_player_out_and_the_appeal_replays_it_once()
    {
        var cup = NewCup();
        var rng = new Random(9);
        int k = cup.PlayerMatch, opponent = cup.Opponent;
        cup.Record(0, 2, 0, 0, rng);
        Assert.Equal(CupStatus.Out, cup.Status);
        Assert.Equal(k, cup.LastMatch);
        Assert.True(cup.CanAppeal);
        var others = Enumerable.Range(0, 4).Where(m => m != k).Select(m => cup.Results[m]).ToArray();

        cup.Appeal();   // RICORSO AL TAR
        Assert.Equal(CupStatus.Playing, cup.Status);
        Assert.Null(cup.Results[k]);
        Assert.Equal(opponent, cup.Opponent);   // the same match again
        cup.Record(1, 3, 0, 0, rng);
        Assert.Equal(others, Enumerable.Range(0, 4).Where(m => m != k).Select(m => cup.Results[m]).ToArray());   // the rest stands
        Assert.Equal(CupStatus.Out, cup.Status);
        Assert.False(cup.CanAppeal);   // once per cup
        cup.Close();
        Assert.Equal(CupStatus.Over, cup.Status);
    }

    [Theory]
    [InlineData(Difficulty.Normal, Difficulty.Easy, Difficulty.Normal, Difficulty.Hard)]
    [InlineData(Difficulty.Easy, Difficulty.Easy, Difficulty.Easy, Difficulty.Normal)]
    [InlineData(Difficulty.Hard, Difficulty.Normal, Difficulty.Hard, Difficulty.MegaHard)]
    [InlineData(Difficulty.MegaHard, Difficulty.Hard, Difficulty.MegaHard, Difficulty.MegaHard)]
    public void The_CPU_gets_better_round_by_round_around_the_chosen_level(Difficulty level, Difficulty quarters, Difficulty semis, Difficulty final)
    {
        var cup = NewCup();
        var rng = new Random(2);
        Assert.Equal(quarters, cup.DifficultyFor(level));
        cup.Record(1, 0, 0, 0, rng);
        Assert.Equal(semis, cup.DifficultyFor(level));
        cup.Record(1, 0, 0, 0, rng);
        Assert.Equal(final, cup.DifficultyFor(level));
    }

    [Fact]
    public void The_sides_play_in_character()
    {
        // ATLETICO BAR SPORT: both strikers are bombers; POLISPORTIVA CUGINI: the keeper is always butterfingers.
        for (int seed = 1; seed <= 5; seed++)
        {
            var m = new Match(60f, 1, seed, new MatchOptions { Traits = true, StyleA = Cup.Styles[0], StyleB = Cup.Styles[7] });
            Assert.Equal(Trait.Bomber, m.Teams[0].Roster[9].Trait);
            Assert.Equal(Trait.Bomber, m.Teams[0].Roster[10].Trait);
            Assert.Equal(Trait.Butterfingers, m.Teams[1].Keeper.Trait);
        }
        // DINAMO CONDOMINIO: three hard men at the back.
        var d = new Match(60f, 1, 3, new MatchOptions { Traits = true, StyleB = Cup.Styles[1] });
        Assert.Equal(3, d.Teams[1].Roster.Count(p => p.Trait == Trait.HardMan));
        // VIRTUS PENSIONATI: slower but sharper, on top of the CPU level.
        var v = new Match(60f, 1, 3, new MatchOptions { Difficulty = Difficulty.Normal, StyleB = Cup.Styles[2] });
        Assert.True(v.SkillOf(v.Teams[1]).Pace < 1f);
        Assert.True(v.SkillOf(v.Teams[1]).Aim < 1f);
    }

    [Fact]
    public void A_draw_in_a_cup_match_goes_straight_to_penalties()
    {
        var m = new Match(60f, 0, 7, new MatchOptions { StraightToPenalties = true });
        m.ForceOpenPlay();
        m.Teams[1].Score = m.Teams[0].Score;
        EndHalfNow(m);
        for (int i = 0; i < 60 * 5; i++) m.Step(Buttons.None, Buttons.None);
        Assert.Equal(2, m.Half);
        m.Teams[1].Score = m.Teams[0].Score;
        EndHalfNow(m);
        Assert.Equal(MatchPhase.Shootout, m.Phase);
    }

    private static void EndHalfNow(Match m)
    {
        for (int guard = 0; guard < 4000 && m.Phase == MatchPhase.Play; guard++)
        {
            if (m.Restart == RestartKind.KickOff) m.ForceOpenPlay();
            m.ForceClock(MathF.Max(m.Clock, m.CurrentHalfDuration * 1.25f));
            m.Step(Buttons.None, Buttons.None);
        }
    }

    private static void Run(Game g, float seconds, Buttons b = Buttons.None)
    {
        for (float t = 0; t < seconds; t += Match.Dt) g.Update(Match.Dt, b, Buttons.None);
    }

    /// <summary>Plays the game's cup match to the final whistle with the given score (a win or a defeat, no draw).</summary>
    private static void FinishMatch(Game g, int goalsFor, int goalsAgainst)
    {
        var m = g.Match!;
        EndHalfNow(m);
        Run(g, 5f);
        m.Teams[0].Score = goalsFor;
        m.Teams[1].Score = goalsAgainst;
        EndHalfNow(m);
        Assert.Equal(MatchPhase.FullTime, m.Phase);
        Run(g, 2.5f);
        Run(g, 0.05f, Buttons.Fire);
    }

    [Fact]
    public void Through_the_game_pick_a_side_play_win_lose_and_appeal()
    {
        var g = new Game();
        g.MenuTouch(Game.MainRow(8), 1);   // TOURNAMENT
        Assert.Equal(GameScreen.Cup, g.Screen);
        Assert.Equal(CupPage.Teams, g.CupPage);
        g.CupTouch(0, 5);                  // UNIONE PICCIONI
        Assert.Equal(5, g.CupCursor);
        int saves = g.CupSaves;
        g.CupTouch(1, 0);                  // PLAY
        Assert.Equal(CupPage.Bracket, g.CupPage);
        Assert.Equal(5, g.Cup!.Player);
        Assert.True(g.CupSaves > saves);

        g.CupTouch(1, 0);                  // PLAY the quarter-final
        Assert.Equal(GameScreen.Match, g.Screen);
        Assert.True(g.CupMatch);
        var o = g.Match!.Options;
        Assert.Same(Cup.Styles[5], o.StyleA);
        Assert.Same(Cup.Styles[g.Cup.Opponent], o.StyleB);
        Assert.True(o.StraightToPenalties);
        Assert.Equal(Difficulty.Easy, o.Difficulty);   // quarter-finals: one step under NORMAL

        FinishMatch(g, 2, 0);
        Assert.Equal(GameScreen.Cup, g.Screen);
        Assert.Equal(CupPage.Bracket, g.CupPage);
        Assert.Equal(1, g.Cup.Round);

        // A defeat in the semi-final, then the appeal: the same match again, at once.
        g.CupTouch(1, 0);
        FinishMatch(g, 0, 1);
        Assert.Equal(CupPage.Out, g.CupPage);
        Assert.Equal(0, g.CupCursor);      // on RICORSO AL TAR
        g.CupTouch(1, 0);
        Assert.Equal(GameScreen.Match, g.Screen);
        Assert.True(g.Cup.Appealed);
        FinishMatch(g, 1, 0);
        Assert.Equal(2, g.Cup.Round);

        // The final, won: champions.
        g.CupTouch(1, 0);
        Assert.Equal(Difficulty.Hard, g.Match!.Options.Difficulty);
        FinishMatch(g, 3, 1);
        Assert.Equal(CupPage.Champions, g.CupPage);
        Assert.Equal(CupStatus.Won, g.Cup.Status);

        // NEW CUP from the champions page: pick a side again, the cursor on the one you had.
        g.CupTouch(1, 0);
        Assert.Equal(CupPage.Teams, g.CupPage);
        Assert.Equal(5, g.CupCursor);
    }

    [Fact]
    public void The_cup_is_kept_between_matches_and_walking_off_a_match_loses_it_0_3()
    {
        var g = new Game();
        g.MenuTouch(Game.MainRow(8), 1);
        g.CupTouch(0, 2);
        g.CupTouch(1, 0);                  // PLAY: the draw
        g.CupTouch(1, 0);                  // the quarter-final
        FinishMatch(g, 1, 0);
        Assert.Equal(1, g.Cup!.Round);

        // MENU from the draw: the cup stays, TOURNAMENT picks it up where it was.
        g.CupTouch(3, 0);
        Assert.Equal(GameScreen.Menu, g.Screen);
        Assert.NotNull(g.Cup);
        g.MenuTouch(Game.MainRow(8), 1);
        Assert.Equal(CupPage.Bracket, g.CupPage);
        Assert.Equal(1, g.Cup!.Round);

        // ... and so does a reload: the save brings it back.
        var save = g.CupState();
        var g2 = new Game();
        g2.SetCup(save);
        g2.MenuTouch(Game.MainRow(8), 1);
        Assert.Equal(CupPage.Bracket, g2.CupPage);
        Assert.Equal(save, g2.CupState());

        // Walking off half-way through a cup match: the first ESC pauses, the second loses it 0-3.
        g.CupTouch(1, 0);
        Assert.True(g.CupMatch);
        Run(g, 0.05f, Buttons.Menu);
        Assert.True(g.Paused);
        Assert.Equal(GameScreen.Match, g.Screen);
        Run(g, 0.1f);
        Run(g, 0.05f, Buttons.Menu);
        Assert.Equal(GameScreen.Menu, g.Screen);
        Assert.False(g.CupMatch);
        Assert.Equal(CupStatus.Out, g.Cup!.Status);
        var r = g.Cup.Results[g.Cup.LastMatch]!.Value;
        Assert.Equal((0, Game.ForfeitGoals), r.A == g.Cup.Player ? (r.GoalsA, r.GoalsB) : (r.GoalsB, r.GoalsA));
        g.MenuTouch(Game.MainRow(8), 1);
        Assert.Equal(CupPage.Out, g.CupPage);   // the appeal is still there
    }

    [Fact]
    public void A_bad_cup_save_is_ignored()
    {
        Assert.Null(Cup.Parse(""));
        Assert.Null(Cup.Parse("garbage"));
        Assert.Null(Cup.Parse("1|5|2|0,1,2,3,4,5,6,6|0|0|0|-1|-;-;-;-;-;-;-"));   // a side twice
        var cup = Cup.New(3, new Random(4));
        Assert.Equal(cup.Serialize(), Cup.Parse(cup.Serialize())!.Serialize());
    }

    [Fact]
    public void Knocked_out_without_the_appeal_the_cup_is_over()
    {
        var g = new Game();
        g.MenuTouch(Game.MainRow(8), 1);
        g.CupTouch(1, 0);   // the side under the cursor
        g.CupTouch(1, 0);
        FinishMatch(g, 0, 3);
        Assert.Equal(CupPage.Out, g.CupPage);
        Run(g, 0.05f, Buttons.Down);   // to BACK TO MENU
        Assert.Equal(1, g.CupCursor);
        Run(g, 0.1f);
        Run(g, 0.05f, Buttons.Fire);
        Assert.Equal(GameScreen.Menu, g.Screen);
        Assert.Null(g.Cup);
        g.MenuTouch(Game.MainRow(8), 1);
        Assert.Equal(CupPage.Teams, g.CupPage);
        Assert.False(g.Back());   // back from the cup: the menu, never the app
        Assert.Equal(GameScreen.Menu, g.Screen);
    }

    [Fact]
    public void The_cup_page_writes_the_draw_and_a_cup_match_its_kits()
    {
        var g = new Game();
        var buf = new double[RenderLayout.Capacity];
        g.MenuTouch(Game.MainRow(8), 1);
        g.CupTouch(0, 3);
        g.CupTouch(1, 0);
        g.WriteRender(buf);
        Assert.Equal(2, buf[RenderLayout.Screen]);
        Assert.Equal((int)CupPage.Bracket, buf[RenderLayout.CupPage]);
        Assert.Equal(3, buf[RenderLayout.CupPlayer]);
        Assert.Equal(g.Cup!.Draw[0], buf[RenderLayout.CupDraw]);
        Assert.Equal(-1, buf[RenderLayout.CupResults]);
        Assert.Equal(-1, buf[RenderLayout.CupSides + 8]);   // semi-final sides not known
        g.CupTouch(1, 0);
        g.WriteRender(buf);
        Assert.Equal(4, buf[RenderLayout.CupKitA]);
        Assert.Equal(1 + g.Cup.Opponent, buf[RenderLayout.CupKitB]);
        Assert.Equal(Weather.Mud, g.Match!.Options.Weather);   // SPORTING PALTA's pitch
    }
}
