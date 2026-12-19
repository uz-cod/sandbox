using CalcioPixel.Core;
using Xunit;

namespace CalcioPixel.Tests;

public class LeagueTests
{
    [Fact]
    public void A_new_league_puts_the_player_at_the_bottom_with_every_side_once()
    {
        var l = League.New(new Random(1));
        Assert.Equal(0, l.Division);
        Assert.Equal(1, l.Season);
        Assert.Equal(0, l.Round);
        var all = l.Divisions.SelectMany(d => d).ToArray();
        Assert.Equal(League.TeamCount, all.Distinct().Count());
        Assert.Contains(7, l.Divisions[1]);                      // CUGINI start in the middle
        Assert.All(l.Divisions[2], t => Assert.True(t >= 16));  // the QUASI BRAVI on top
        Assert.Equal(League.TeamCount, League.Strength.Length);
        for (int t = 0; t < League.TeamCount; t++) Assert.NotNull(League.Style(t));
    }

    [Fact]
    public void Seven_matchdays_and_everybody_meets_everybody_once()
    {
        int[] div = [10, 11, 12, 13, 14, 15, 16, 17];
        var met = new HashSet<(int, int)>();
        for (int r = 0; r < League.Rounds; r++)
        {
            var day = League.Fixture(div, r);
            Assert.Equal(League.Size, day.SelectMany(p => new[] { p.A, p.B }).Distinct().Count());   // each side once a matchday
            foreach (var (a, b) in day) Assert.True(met.Add((Math.Min(a, b), Math.Max(a, b))));
        }
        Assert.Equal(28, met.Count);
    }

    [Fact]
    public void A_season_fills_the_table_and_ends_with_an_outcome()
    {
        var rng = new Random(2);
        var l = League.New(rng);
        for (int r = 0; r < League.Rounds; r++)
        {
            Assert.False(l.SeasonOver);
            Assert.True(l.Opponent >= 0);
            l.Record(3, 0, rng);   // the player wins them all
            Assert.Equal(4, l.Last.Length);
            Assert.All(l.Divisions[0], t => Assert.Equal(r + 1, l.Table[t].Played));
        }
        Assert.True(l.SeasonOver);
        Assert.Equal(-1, l.Opponent);
        Assert.Equal(21, l.Table[l.Me].Points);
        Assert.Equal(1, l.Position);
        Assert.Equal(SeasonOutcome.Promoted, l.Outcome);

        l.NextSeason(rng);
        Assert.Equal(2, l.Season);
        Assert.Equal(0, l.Round);
        Assert.Equal(1, l.Division);   // up to the MEDIOCRI
        Assert.Equal(SeasonOutcome.None, l.Outcome);
        Assert.Equal(League.TeamCount, l.Divisions.SelectMany(d => d).Distinct().Count());
        Assert.All(l.Table, row => Assert.Equal(0, row.Played));
    }

    [Fact]
    public void Losing_every_match_in_the_middle_sends_the_player_down_and_winning_at_the_top_makes_champions()
    {
        var rng = new Random(3);
        var l = League.New(rng);
        Play(l, 3, 0, rng);
        l.NextSeason(rng);
        Assert.Equal(1, l.Division);
        Play(l, 0, 4, rng);
        Assert.Equal(SeasonOutcome.Relegated, l.Outcome);
        l.NextSeason(rng);
        Assert.Equal(0, l.Division);
        Play(l, 0, 4, rng);
        Assert.Equal(SeasonOutcome.Stayed, l.Outcome);   // nowhere further down than the bottom
        l.NextSeason(rng);
        Play(l, 5, 0, rng); l.NextSeason(rng);
        Play(l, 5, 0, rng); l.NextSeason(rng);
        Assert.Equal(2, l.Division);
        Play(l, 5, 0, rng);
        Assert.Equal(SeasonOutcome.Champions, l.Outcome);
        l.NextSeason(rng);
        Assert.Equal(2, l.Division);   // champions stay on top
    }

    private static void Play(League l, int gf, int ga, Random rng)
    {
        while (!l.SeasonOver) l.Record(gf, ga, rng);
    }

    [Fact]
    public void The_save_brings_the_league_back_and_a_bad_one_is_ignored()
    {
        var rng = new Random(5);
        var l = League.New(rng);
        Assert.Equal(l.Serialize(), League.Parse(l.Serialize())!.Serialize());   // before the first match
        l.Record(2, 2, rng);
        l.Record(1, 0, rng);
        var save = l.Serialize();
        var back = League.Parse(save)!;
        Assert.Equal(save, back.Serialize());
        Assert.Equal(2, back.Round);
        Assert.Equal(l.Position, back.Position);
        Assert.Equal(l.Opponent, back.Opponent);

        Assert.Null(League.Parse(null));
        Assert.Null(League.Parse(""));
        Assert.Null(League.Parse("L1|garbage"));
        Assert.Null(League.Parse(save.Replace("L2|", "L0|")));
        Assert.Null(League.Parse(save.Replace($"|{back.Round}|", "|5|")));   // the table does not match the matchday
    }

    [Fact]
    public void Better_sides_win_more_of_the_made_up_matches()
    {
        var rng = new Random(6);
        int strongWins = 0, weakWins = 0;
        for (int i = 0; i < 2000; i++)
        {
            var r = League.Simulate(22, 2, rng);   // TIKI TAKA against the pensioners
            if (r.GoalsA > r.GoalsB) strongWins++;
            else if (r.GoalsA < r.GoalsB) weakWins++;
        }
        Assert.True(strongWins > 4 * weakWins, $"{strongWins} v {weakWins}");
    }

    [Fact]
    public void The_CPU_level_follows_the_opponent_and_the_divisions_get_harder()
    {
        double Avg(int[] d) => d.Average(t => (int)League.DifficultyOf(t));
        int[] bottom = [0, 1, 2, 3, 4, 5, 6], middle = [7, 9, 10, 11, 12, 13, 14, 15], top = [16, 17, 18, 19, 20, 21, 22, 23];
        Assert.True(Avg(bottom) < Avg(middle) && Avg(middle) < Avg(top));
        Assert.All(bottom, t => Assert.True(League.DifficultyOf(t) <= Difficulty.Normal));
        Assert.All(top, t => Assert.True(League.DifficultyOf(t) >= Difficulty.Hard));
    }

    [Fact]
    public void From_the_menu_a_league_match_is_played_and_recorded()
    {
        var g = new Game();
        g.MenuTouch(Game.MainRow(9), 1);   // LEAGUE
        Assert.Equal(GameScreen.League, g.Screen);
        Assert.Equal(LeaguePage.Teams, g.LeaguePage);   // the first time: pick a side
        Assert.Null(g.League);
        g.CupTouch(1, 0);                  // PLAY: the cursor starts on ULTIMA SPIAGGIA
        Assert.Equal(LeaguePage.Table, g.LeaguePage);
        Assert.Equal(League.PlayerTeam, g.League!.Me);
        var l = g.League!;
        int opp = l.Opponent;
        g.CupTouch(1, 0);                  // PLAY
        Assert.Equal(GameScreen.Match, g.Screen);
        Assert.True(g.LeagueMatch);
        Assert.Equal(League.DifficultyOf(opp), g.Match!.Options.Difficulty);
        Assert.True(g.Match.Options.Draws);

        // The kits and names of the two sides go to the renderer.
        var buf = new double[RenderLayout.Capacity];
        g.WriteRender(buf);
        Assert.Equal(1 + League.PlayerTeam, buf[RenderLayout.CupKitA]);
        Assert.Equal(1 + opp, buf[RenderLayout.CupKitB]);
        Assert.Equal(1, buf[RenderLayout.Forfeit]);

        // A draw stays a draw: no extra time, no penalties.
        var m = g.Match;
        EndHalfNow(m);
        Run(g, 5f);
        m.Teams[0].Score = m.Teams[1].Score = 1;
        EndHalfNow(m);
        Assert.Equal(MatchPhase.FullTime, m.Phase);
        Run(g, 2.5f);
        Run(g, 0.05f, Buttons.Fire);
        Assert.Equal(GameScreen.League, g.Screen);
        Assert.Equal(1, l.Round);
        Assert.Equal(1, l.Table[l.Me].Drawn);

        // MENU keeps it; LEAGUE goes back to it.
        g.CupTouch(3, 0);
        Assert.Equal(GameScreen.Menu, g.Screen);
        g.MenuTouch(Game.MainRow(9), 1);
        Assert.Equal(1, g.League!.Round);
    }

    [Fact]
    public void Walking_off_a_league_match_loses_it_0_3()
    {
        var g = new Game();
        g.MenuTouch(Game.MainRow(9), 1);
        g.CupTouch(1, 0);         // ULTIMA SPIAGGIA
        g.CupTouch(1, 0);         // PLAY
        Assert.False(g.Back());   // pause
        Assert.True(g.Paused);
        Assert.False(g.Back());   // walk off
        Assert.Equal(GameScreen.Menu, g.Screen);
        var row = g.League!.Table[League.PlayerTeam];
        Assert.Equal((1, 0, Game.ForfeitGoals), (row.Lost, row.GoalsFor, row.GoalsAgainst));
    }

    [Fact]
    public void At_the_end_of_the_season_the_big_button_starts_the_next()
    {
        var g = new Game();
        var rng = new Random(8);
        var l = League.New(rng);
        Play(l, 2, 0, rng);
        g.SetLeague(l.Serialize());
        g.MenuTouch(Game.MainRow(9), 1);
        Assert.Equal(LeaguePage.End, g.LeaguePage);
        g.CupTouch(1, 0);
        Assert.Equal(LeaguePage.Table, g.LeaguePage);
        Assert.Equal(2, g.League!.Season);
        Assert.Equal(1, g.League.Division);
    }

    [Fact]
    public void A_side_of_the_bottom_division_can_be_picked_and_kept_and_a_new_league_picked_again()
    {
        var g = new Game();
        g.MenuTouch(Game.MainRow(9), 1);
        int pensioners = Array.IndexOf(League.Choices, 2);
        g.CupTouch(0, pensioners);          // a tap on VIRTUS PENSIONATI's card
        Assert.Equal(pensioners, g.LeagueCursor);
        g.CupTouch(1, 0);                   // PLAY
        var l = g.League!;
        Assert.Equal(2, l.Me);
        Assert.Contains(2, l.Divisions[0]);
        Assert.Contains(League.PlayerTeam, l.Divisions[0]);   // ULTIMA SPIAGGIA plays on, as an opponent
        Assert.NotEqual(2, l.Opponent);

        // The match is theirs: their kit, their character.
        g.CupTouch(1, 0);
        Assert.Same(League.Style(2), g.Match!.Options.StyleA);
        var buf = new double[RenderLayout.Capacity];
        g.WriteRender(buf);
        Assert.Equal(1 + 2, buf[RenderLayout.CupKitA]);
        Assert.Equal(2, buf[RenderLayout.LeagueMe]);

        // Saved and back.
        var back = League.Parse(l.Serialize())!;
        Assert.Equal(2, back.Me);

        // End of the season: NEW LEAGUE (the second button, or down + fire) goes back to the sides.
        var rng = new Random(9);
        var done = League.New(rng, 3);
        while (!done.SeasonOver) done.Record(1, 1, rng);
        var g2 = new Game();
        g2.SetLeague(done.Serialize());
        g2.MenuTouch(Game.MainRow(9), 1);
        Assert.Equal(LeaguePage.End, g2.LeaguePage);
        Run(g2, 0.05f, Buttons.Down);
        Assert.Equal(1, g2.LeagueCursor);
        Run(g2, 0.1f);
        Run(g2, 0.05f, Buttons.Fire);
        Assert.Equal(LeaguePage.Teams, g2.LeaguePage);
        Assert.Equal(Array.IndexOf(League.Choices, 3), g2.LeagueCursor);   // on the side you had
        g2.CupTouch(0, 0);
        g2.CupTouch(1, 0);
        Assert.Equal(League.PlayerTeam, g2.League!.Me);
        Assert.Equal(1, g2.League.Season);
    }

    [Fact]
    public void An_old_save_without_the_pick_plays_ultima_spiaggia()
    {
        var rng = new Random(10);
        var l = League.New(rng);
        l.Record(1, 0, rng);
        var v2 = l.Serialize();
        var v1 = "L1" + v2[2..v2.LastIndexOf('|')];
        var old = League.Parse(v1)!;
        Assert.Equal(League.PlayerTeam, old.Me);
        Assert.Equal(1, old.Round);
        Assert.Null(League.Parse(v2[..v2.LastIndexOf('|')] + "|23"));   // not a side you can pick
    }

    private static void Run(Game g, float seconds, Buttons b = Buttons.None)
    {
        for (float t = 0; t < seconds; t += Match.Dt) g.Update(Match.Dt, b, Buttons.None);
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
}
