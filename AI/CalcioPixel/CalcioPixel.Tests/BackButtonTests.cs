using CalcioPixel.Core;

namespace CalcioPixel.Tests;

/// <summary>The Android back button: pause, then menu; in the menu, climb back, then quit on confirmation.</summary>
public class BackButtonTests
{
    private static void Run(Game g, float seconds, Buttons b = Buttons.None)
    {
        for (int i = 0; i < (int)(seconds * 60f); i++) g.Update(Match.Dt, b, Buttons.None);
    }

    [Fact]
    public void In_a_match_back_pauses_and_back_again_returns_to_the_menu()
    {
        var g = new Game();
        g.StartMatch(1, seed: 3);
        Run(g, 0.5f);
        Assert.False(g.Back());
        Assert.Equal(GameScreen.Match, g.Screen);
        Assert.True(g.Paused);
        Assert.False(g.Back());
        Assert.Equal(GameScreen.Menu, g.Screen);
        Assert.False(g.Paused);
        Assert.Equal(0f, g.ExitAsk);   // landing on the menu does not arm the quit prompt
    }

    [Fact]
    public void Resuming_from_the_pause_cancels_the_way_back()
    {
        var g = new Game();
        g.StartTraining(seed: 3);
        Assert.False(g.Back());
        Run(g, 0.1f, Buttons.Pause);   // P / RESUME
        Run(g, 0.1f);
        Assert.False(g.Paused);
        Assert.False(g.Back());
        Assert.Equal(GameScreen.Match, g.Screen);   // paused again, not sent to the menu
        Assert.True(g.Paused);
    }

    [Fact]
    public void On_the_main_menu_back_asks_first_and_quits_on_the_second_press()
    {
        var g = new Game();
        Assert.False(g.Back());
        Assert.True(g.ExitAsk > 0f);
        Assert.True(g.Back());
    }

    [Fact]
    public void The_quit_prompt_lapses_and_any_other_input_cancels_it()
    {
        var g = new Game();
        Assert.False(g.Back());
        Run(g, Game.ExitAskTime + 0.2f);
        Assert.Equal(0f, g.ExitAsk);
        Assert.False(g.Back());   // asks again instead of quitting

        Run(g, 0.1f, Buttons.Down);
        Assert.Equal(0f, g.ExitAsk);
        Assert.False(g.Back());

        g.MenuTouch(Game.MainRow(0), 1);   // a tap on a row (TRAINING): starts practice and drops the prompt
        Assert.Equal(GameScreen.Match, g.Screen);
        Assert.Equal(0f, g.ExitAsk);
    }

    [Fact]
    public void Back_from_options_returns_to_the_main_page_without_quitting()
    {
        var g = new Game();
        g.MenuTouch(Game.MainRow(4), 1);   // OPTIONS
        Assert.Equal(1, g.MenuPage);
        Assert.False(g.Back());
        Assert.Equal(0, g.MenuPage);
        Assert.Equal(0f, g.ExitAsk);
    }
}
