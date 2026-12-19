using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public enum GameScreen { Menu, Match, Cup, League }

/// <summary>The cup's own pages (COPPA DELLE SCHIAPPE): pick a side, the chalkboard, knocked out, champions.</summary>
public enum CupPage { None, Teams, Bracket, Out, Champions }

/// <summary>The league's pages (CAMPIONATO): the table with the next match, the end of the season, pick a side (a new league).</summary>
public enum LeaguePage { None, Table, End, Teams }

/// <summary>
/// Top level: menu, the fixed-timestep loop around <see cref="Match"/>, and the camera.
/// The host calls <see cref="Update"/> once per animation frame with the raw input, then
/// <see cref="WriteRender"/> to fill the buffer the renderer draws.
/// </summary>
public sealed class Game
{
    public static readonly int[] Durations = [2, 3, 4, 6, 10];   // real minutes per match (3: the cup's)
    /// <summary>Metres visible either side of the camera; the renderer sets them (4:3 on a PC, wider on a phone).</summary>
    public float ViewHalfWidth { get; private set; } = 32f;
    public float ViewHalfHeight { get; private set; } = 24f;

    private readonly Pad _menuPad = new();
    private Buttons _pending1, _pending2;
    private float _accumulator;
    /// <summary>Game speed during a showpiece's slow motion.</summary>
    public const float SlowMotion = 0.35f;
    private float _time;

    public GameScreen Screen { get; private set; } = GameScreen.Menu;
    public int MenuIndex { get; private set; }
    public int DurationIndex { get; private set; } = 1;   // 3 minutes
    public int Humans { get; private set; } = 1;
    /// <summary>0 = main menu, 1 = options, 2 = language choice (first run).</summary>
    public int MenuPage { get; private set; }
    /// <summary>Rows on each menu page.</summary>
    public static readonly int[] PageRows = [6, 6, 3];
    /// <summary>2 PLAYERS is hidden for now (the code stays: set this to bring the row back).</summary>
    public static readonly bool TwoPlayersEnabled = false;
    /// <summary>
    /// Main-page items in row order (item ids as in Activate): SINGLE MATCH, LEAGUE, TOURNAMENT, (2 PLAYERS),
    /// TRAINING, OPTIONS, FEEDBACK. Ids 3 and 7 (match length, CPU level) are options now; HOW TO PLAY (6)
    /// is a tab of TRAINING (see <see cref="SetDrill"/>).
    /// </summary>
    public static readonly int[] MainItems = TwoPlayersEnabled ? [1, 9, 8, 2, 0, 4, 5] : [1, 9, 8, 0, 4, 5];
    /// <summary>The main-page row that shows <paramref name="item"/>.</summary>
    public static int MainRow(int item) => Array.IndexOf(MainItems, item);
    public int MenuRows => MenuPage == 0 ? MainItems.Length : PageRows[MenuPage];
    public const int LanguageCount = 3;   // Italian, English, Spanish (the texts live in the renderer)
    public int Language { get; private set; } = 1;
    /// <summary>Counts FEEDBACK selections: the renderer opens the form when it changes.</summary>
    public int FeedbackRequests { get; private set; }
    public Weather OptWeather { get; set; } = Weather.Random;
    /// <summary>The endless pitch is no longer an option (kept for the match code): always off.</summary>
    public bool OptLongPitch => false;
    public bool OptHoles { get; set; }
    public bool OptFireBall { get; set; }
    public Mishaps OptMishaps { get; set; } = Mishaps.Sometimes;
    /// <summary>Phone vibration on the big moments (the renderer does the buzzing): always on, no longer an option.</summary>
    public bool OptVibrate => true;
    /// <summary>How good the CPU is in 1 PLAYER (main page, CPU LEVEL).</summary>
    public Difficulty OptDifficulty { get; set; } = Difficulty.Normal;
    public bool Paused { get; private set; }
    /// <summary>Seconds left on the "back again to quit" prompt of the main menu (0 = not asked).</summary>
    public float ExitAsk { get; private set; }
    /// <summary>How long the quit prompt waits for the second back press.</summary>
    public const float ExitAskTime = 3f;
    public Match? Match { get; private set; }
    /// <summary>The cup in progress (or the last one), restored from the browser's save.</summary>
    public Cup? Cup { get; private set; }
    public CupPage CupPage { get; private set; }
    /// <summary>Team card under the cursor (team page) or button (knocked-out page: 0 appeal, 1 menu).</summary>
    public int CupCursor { get; private set; }
    /// <summary>
    /// Bumps on every cup or league change: the renderer then saves both (<see cref="CupState"/>,
    /// <see cref="LeagueState"/>) and puts a title won in the roll of honour.
    /// </summary>
    public int CupSaves { get; private set; }
    private int _lastCupSide;   // the cursor starts on it next time (this session only)
    /// <summary>The match on screen is the player's cup match.</summary>
    public bool CupMatch { get; private set; }
    /// <summary>The league (CAMPIONATO), restored from the browser's save; null until first opened.</summary>
    public League? League { get; private set; }
    public LeaguePage LeaguePage { get; private set; }
    /// <summary>Card under the cursor on the league's pick-a-side page (index into <see cref="League.Choices"/>).</summary>
    public int LeagueCursor { get; private set; }
    /// <summary>The match on screen is the player's league match.</summary>
    public bool LeagueMatch { get; private set; }
    /// <summary>Goals given away by walking off a cup or league match: lost 0-3, as in real football.</summary>
    public const int ForfeitGoals = 3;
    private readonly Random _cupRng = new();
    /// <summary>HOW TO PLAY running (its scenes are shown as the match).</summary>
    public Tutorial? Tutorial { get; private set; }
    /// <summary>CPU vs CPU match that plays behind the menu.</summary>
    public Match Demo { get; private set; } = NewDemo();
    /// <summary>The match behind the menu: CPU against CPU, a surprise every quarter of a minute or so.</summary>
    private static Match NewDemo() => new(90f, 0, 0, new MatchOptions { Mishaps = Mishaps.Often, Showcase = true });
    public Vector2 Camera { get; private set; }

    /// <summary>Extra metres of terrace the camera may show while the winners celebrate under theirs.</summary>
    private const float PartyStands = 7f;

    public void Update(float dt, Buttons p1, Buttons p2)
    {
        // A press shorter than a tick must not be lost on high refresh-rate screens: latch it
        // until at least one tick has seen it.
        _pending1 |= p1;
        _pending2 |= p2;
        // A showpiece plays in slow motion for a moment.
        _accumulator += Math.Min(dt, 0.1f) * (Screen == GameScreen.Match && Match is { SlowMo: > 0f } ? SlowMotion : 1f);
        while (_accumulator >= Match.Dt)
        {
            _accumulator -= Match.Dt;
            Tick(_pending1, _pending2);
            _pending1 = p1;
            _pending2 = p2;
        }
    }

    private void Tick(Buttons a, Buttons b)
    {
        _time += Match.Dt;
        _menuPad.Push(a | b);

        if (Screen == GameScreen.Menu)
        {
            // The quit prompt lapses on its own, or as soon as the menu is used for something else.
            if (ExitAsk > 0f) ExitAsk = _menuPad.Now != Buttons.None ? 0f : MathF.Max(0f, ExitAsk - Match.Dt);
            TickMenu();
            Demo.Step(Buttons.None, Buttons.None);
            Demo.Events = Sfx.None;   // the demo plays silently
            if (Demo.Phase == MatchPhase.FullTime && Demo.PhaseTimer > 3f) Demo = NewDemo();
            FollowBall(Demo);
            return;
        }

        if (Screen is GameScreen.Cup or GameScreen.League)
        {
            if (Screen == GameScreen.Cup) TickCup(); else TickLeague();
            Demo.Step(Buttons.None, Buttons.None);
            Demo.Events = Sfx.None;
            if (Demo.Phase == MatchPhase.FullTime && Demo.PhaseTimer > 3f) Demo = NewDemo();
            FollowBall(Demo);
            return;
        }

        if (Tutorial is { } tut)
        {
            if (_menuPad.Pressed(Buttons.Menu)) { LeaveTutorial(); return; }
            if (_menuPad.Pressed(Buttons.Pause)) Paused = !Paused;
            if (Paused) return;
            if (_menuPad.Pressed(Buttons.Fire)) tut.Next();   // skip to the next scene
            else tut.Tick(Match.Dt);
            if (tut.Done) { LeaveTutorial(); return; }
            Match = tut.Match;
            FollowBall(tut.Match);
            return;
        }

        var m = Match!;
        if (_menuPad.Pressed(Buttons.Menu))
        {
            // Walking off a cup or league match loses it 0-3: the first ESC only pauses (and says so).
            if ((CupMatch || LeagueMatch) && !Paused && m.Phase != MatchPhase.FullTime) Paused = true;
            else LeaveMatch(m);
            return;
        }
        if (_menuPad.Pressed(Buttons.Pause)) Paused = !Paused;
        if (Paused) return;

        // With one human, either keyboard half (or either pad) drives the red team.
        Buttons h1 = Humans == 1 ? a | b : a;
        m.Step(h1, b);
        FollowBall(m);

        if (m.Phase == MatchPhase.FullTime && m.PhaseTimer > 2f && _menuPad.Pressed(Buttons.Fire))
            LeaveMatch(m);
    }

    /// <summary>
    /// Out of a match: to the menu, or, after the final whistle of a cup match, to the cup with the
    /// result recorded (the same for the league). A cup or league match left before the end is lost
    /// 0-3 (<see cref="ForfeitGoals"/>), and it is back to the menu.
    /// </summary>
    private void LeaveMatch(Match m)
    {
        Paused = false;
        ExitAsk = 0f;
        bool over = m.Phase == MatchPhase.FullTime;
        if (CupMatch && Cup is { } cup)
        {
            CupMatch = false;
            if (over) cup.Record(m.Teams[0].Score, m.Teams[1].Score, m.ShootGoals[0], m.ShootGoals[1], _cupRng);
            else cup.Record(0, ForfeitGoals, 0, 0, _cupRng);
            CupSaves++;
            if (over) { OpenCup(afterMatch: true); return; }
        }
        if (LeagueMatch && League is { } league)
        {
            LeagueMatch = false;
            league.Record(over ? m.Teams[0].Score : 0, over ? m.Teams[1].Score : ForfeitGoals, _cupRng);
            CupSaves++;
            if (over) { OpenLeague(); return; }
        }
        CupMatch = LeagueMatch = false;
        Screen = GameScreen.Menu;
    }

    /// <summary>
    /// The system back button (Android). In a match the first press pauses and the second, from the
    /// pause, goes back to the main menu (after full time it goes straight there). In the menu it
    /// climbs back to the main page; there the first press asks and a second one within
    /// <see cref="ExitAskTime"/> seconds confirms. Returns true when the app should close.
    /// </summary>
    public bool Back()
    {
        if (Tutorial != null)
        {
            LeaveTutorial();   // the tour has nothing to lose: straight back to the menu
            return false;
        }
        if (Screen == GameScreen.Match)
        {
            if (Paused || Match is { Phase: MatchPhase.FullTime }) LeaveMatch(Match!);
            else Paused = true;
            return false;
        }
        if (Screen == GameScreen.Cup)
        {
            LeaveCup();
            return false;
        }
        if (Screen == GameScreen.League)
        {
            LeaveLeague();
            return false;
        }
        switch (MenuPage)
        {
            case 1: OpenPage(0, MainRow(4)); return false;
            case 2: OpenPage(0, 0); return false;   // keeps the language under the cursor
        }
        if (ExitAsk > 0f) return true;
        ExitAsk = ExitAskTime;
        return false;
    }

    // Main page:  0 TRAINING, 1 QUICK MATCH, 2 2 PLAYERS, 4 OPTIONS, 5 FEEDBACK, 6 HOW TO PLAY, 8 TOURNAMENT, 9 LEAGUE
    // Options:    0 WEATHER, 1 MISHAPS, 2 MATCH LENGTH, 3 CPU LEVEL, 4 LANGUAGE, 5 BACK (vibration is always on)
    // Language:   0 ITALIANO, 1 ENGLISH, 2 ESPANOL
    private void TickMenu()
    {
        if (_menuPad.Pressed(Buttons.Up)) MenuIndex = (MenuIndex + MenuRows - 1) % MenuRows;
        if (_menuPad.Pressed(Buttons.Down)) MenuIndex = (MenuIndex + 1) % MenuRows;
        if (MenuPage == 2) Language = MenuIndex;   // the texts follow the cursor
        int side = _menuPad.Pressed(Buttons.Left) ? -1 : _menuPad.Pressed(Buttons.Right) ? 1 : 0;
        bool fire = _menuPad.Pressed(Buttons.Fire);
        if (MenuPage == 1 && _menuPad.Pressed(Buttons.Menu))
        {
            OpenPage(0, MainRow(4));
            return;
        }
        if (side != 0 && IsSetting(MenuIndex)) Activate(MenuIndex, side);
        else if (fire) Activate(MenuIndex, 1);
    }

    private bool IsSetting(int row) => MenuPage switch { 0 => MainItems[row] is 3 or 7, 1 => row < OptionsBackRow, _ => false };

    private void OpenPage(int page, int index)
    {
        MenuPage = page;
        MenuIndex = index;
    }

    /// <summary>
    /// Restores the settings the renderer saved last time (localStorage). Out-of-range values are
    /// ignored, so a stale or edited save cannot break the menu.
    /// </summary>
    public void SetOptions(int weather, bool longPitch, bool holes, bool fireBall, int durationMinutes, int mishaps = (int)Mishaps.Sometimes, bool vibrate = true, int difficulty = (int)Difficulty.Normal)
    {
        _ = vibrate;   // vibration is always on now
        if (difficulty >= 0 && difficulty < Enum.GetValues<Difficulty>().Length) OptDifficulty = (Difficulty)difficulty;
        if (weather >= 0 && weather < Enum.GetValues<Weather>().Length) OptWeather = (Weather)weather;
        _ = longPitch;   // the endless pitch row is gone: an old save cannot turn it on
        // Holes and the fireball used to be options of their own; now they come as mishaps, so an old
        // save that had them on must not leave them on for good with no row to turn them off.
        OptHoles = OptFireBall = false;
        if (mishaps >= 0 && mishaps < Enum.GetValues<Mishaps>().Length) OptMishaps = (Mishaps)mishaps;
        int d = Array.IndexOf(Durations, durationMinutes);
        if (d >= 0) DurationIndex = d;
    }

    /// <summary>
    /// First run: the renderer found no saved language and opens the language page on its best
    /// guess (the browser's language). With a saved one it just sets it.
    /// </summary>
    public void SetLanguage(int language, bool ask)
    {
        Language = Math.Clamp(language, 0, LanguageCount - 1);
        if (ask && Screen == GameScreen.Menu) OpenPage(2, Language);
    }

    /// <summary>Selects a row: starts a match, opens a page or steps a setting by <paramref name="side"/>.</summary>
    private void Activate(int item, int side)
    {
        MenuIndex = item;
        switch (MenuPage)
        {
            case 0:
                switch (MainItems[item])
                {
                    case 0: StartTraining(); break;
                    case 1: StartMatch(1); break;
                    case 2: StartMatch(2); break;
                    case 3: DurationIndex = Step(DurationIndex, Durations.Length, side); break;
                    case 4: OpenPage(1, 0); break;
                    case 5: FeedbackRequests++; break;   // the renderer opens the feedback form
                    case 6: StartTutorial(); break;
                    case 7: OptDifficulty = (Difficulty)Step((int)OptDifficulty, Enum.GetValues<Difficulty>().Length, side); break;
                    case 8: OpenCup(); break;
                    case 9: OpenLeague(); break;
                }
                break;
            case 1:
                switch (item)
                {
                    // Holes and the fireball are mishaps now (with the dog, the mower...), not rows of their own.
                    case 0: OptWeather = (Weather)Step((int)OptWeather, Enum.GetValues<Weather>().Length, side); break;
                    case 1: OptMishaps = (Mishaps)Step((int)OptMishaps, Enum.GetValues<Mishaps>().Length, side); break;
                    case 2: DurationIndex = Step(DurationIndex, Durations.Length, side); break;
                    case 3: OptDifficulty = (Difficulty)Step((int)OptDifficulty, Enum.GetValues<Difficulty>().Length, side); break;
                    case 4: Language = Step(Language, LanguageCount, side); break;
                    case OptionsBackRow: OpenPage(0, MainRow(4)); break;
                }
                break;
            default:
                Language = item;
                OpenPage(0, 0);
                break;
        }
    }

    private const int OptionsBackRow = 5;

    private static int Step(int v, int n, int side) => (v + (side < 0 ? n - 1 : 1)) % n;

    // ------------------------------------------------------------------ the cup (COPPA DELLE SCHIAPPE)

    /// <summary>TOURNAMENT: a new cup (pick a side); from a match just finished, the cup it belongs to.</summary>
    private void OpenCup(bool afterMatch = false)
    {
        Screen = GameScreen.Cup;
        ExitAsk = 0f;
        switch (Cup?.Status)
        {
            case CupStatus.Playing: CupPage = CupPage.Bracket; break;
            case CupStatus.Out: CupPage = CupPage.Out; CupCursor = Cup.CanAppeal ? 0 : 1; break;
            case CupStatus.Won when afterMatch: CupPage = CupPage.Champions; break;   // straight from the final
            default: OpenTeams(); break;
        }
    }

    private void OpenTeams()
    {
        CupPage = CupPage.Teams;
        CupCursor = Cup?.Player ?? _lastCupSide;
    }

    /// <summary>Back to the main menu; the cup stays where it is (TOURNAMENT picks it up again).</summary>
    private void LeaveCup()
    {
        Screen = GameScreen.Menu;
        CupPage = CupPage.None;
        OpenPage(0, MainRow(8));
    }

    private void TickCup()
    {
        if (_menuPad.Pressed(Buttons.Menu)) { LeaveCup(); return; }
        bool fire = _menuPad.Pressed(Buttons.Fire);
        int dx = _menuPad.Pressed(Buttons.Left) ? -1 : _menuPad.Pressed(Buttons.Right) ? 1 : 0;
        int dy = _menuPad.Pressed(Buttons.Up) ? -1 : _menuPad.Pressed(Buttons.Down) ? 1 : 0;
        switch (CupPage)
        {
            case CupPage.Teams:
                // Two rows of four cards.
                if (dx != 0) CupCursor = CupCursor / 4 * 4 + (CupCursor % 4 + dx + 4) % 4;
                if (dy != 0) CupCursor = (CupCursor + 4) % Cup.Size;
                if (fire) CupAction(1);
                break;
            case CupPage.Out:
                if (dy != 0 && Cup is { CanAppeal: true }) CupCursor = 1 - CupCursor;
                if (fire) CupAction(CupCursor == 0 ? 1 : 2);
                break;
            default:
                if (fire) CupAction(1);
                break;
        }
    }

    /// <summary>
    /// A tap on the cup page. kind 0 = team card <paramref name="index"/> (team page), 1 = the big
    /// button (PLAY / APPEAL / NEW CUP), 2 = the second button (BACK TO MENU), 3 = the corner MENU.
    /// </summary>
    public void CupTouch(int kind, int index)
    {
        if (Screen == GameScreen.League)   // the league's page uses the same taps: 1 the big button, 3 MENU
        {
            if (kind == 3) LeaveLeague();
            else if (kind == 0) { if (LeaguePage == LeaguePage.Teams && index >= 0 && index < League.Choices.Length) LeagueCursor = index; }
            else LeagueAction(kind);
            return;
        }
        if (Screen != GameScreen.Cup) return;
        if (kind == 0 && CupPage == CupPage.Teams) { if (index >= 0 && index < Cup.Size) CupCursor = index; return; }
        if (kind == 3) { LeaveCup(); return; }
        CupAction(kind);
    }

    private void CupAction(int button)
    {
        switch (CupPage)
        {
            case CupPage.Teams when button == 1:
                Cup = Cup.New(CupCursor, _cupRng);
                _lastCupSide = CupCursor;
                CupSaves++;
                CupPage = CupPage.Bracket;
                break;
            case CupPage.Bracket when button == 1:
                PlayCupMatch();
                break;
            case CupPage.Out when button == 1 && Cup is { CanAppeal: true } cup:
                cup.Appeal();   // RICORSO AL TAR: straight back on the pitch
                CupSaves++;
                PlayCupMatch();
                break;
            case CupPage.Out when button == 2:
                Cup = null;   // out for good: the next TOURNAMENT is a new cup
                CupSaves++;
                LeaveCup();
                break;
            case CupPage.Champions when button == 1:
                OpenTeams();
                break;
            case CupPage.Champions when button == 2:
                Cup = null;
                CupSaves++;
                LeaveCup();
                break;
        }
    }

    /// <summary>The player's next cup match: their side in red against the opponent, each with its character.</summary>
    public void PlayCupMatch(int seed = 0)
    {
        if (Cup is not { Status: CupStatus.Playing } cup || cup.Opponent < 0) return;
        var rng = seed == 0 ? Random.Shared : new Random(seed);
        var us = Cup.Styles[cup.Player];
        var them = Cup.Styles[cup.Opponent];
        var weather = us.Home ?? them.Home
            ?? (OptWeather == Weather.Random ? (Weather)(1 + rng.Next(Enum.GetValues<Weather>().Length - 1)) : OptWeather);
        Begin(1, seed, training: false, new MatchOptions
        {
            Weather = weather,
            LongPitch = OptLongPitch,
            Mishaps = OptMishaps,
            Traits = true,
            Difficulty = cup.DifficultyFor(OptDifficulty),
            StyleA = us,
            StyleB = them,
            StraightToPenalties = true,
        });
        CupMatch = true;
        CupPage = CupPage.None;
    }

    /// <summary>The cup the browser saved (see <see cref="Cup.Serialize"/>); a bad save is ignored.</summary>
    public void SetCup(string save) => Cup = Cup.Parse(save);

    /// <summary>The line to save, or "" for no cup.</summary>
    public string CupState() => Cup?.Serialize() ?? "";

    // ------------------------------------------------------------------ the league (CAMPIONATO)

    /// <summary>LEAGUE: the table and the next match (a new league the first time), or the end of the season.</summary>
    private void OpenLeague()
    {
        Screen = GameScreen.League;
        ExitAsk = 0f;
        if (League == null) { OpenLeagueTeams(); return; }
        LeaguePage = League.SeasonOver ? LeaguePage.End : LeaguePage.Table;
        LeagueCursor = 0;
    }

    /// <summary>A new league: pick a side of the bottom division (the cursor starts on ULTIMA SPIAGGIA, or the last one).</summary>
    private void OpenLeagueTeams()
    {
        LeaguePage = LeaguePage.Teams;
        LeagueCursor = Math.Max(0, Array.IndexOf(League.Choices, League?.Me ?? League.PlayerTeam));
    }

    /// <summary>Back to the main menu; the league is saved where it is.</summary>
    private void LeaveLeague()
    {
        Screen = GameScreen.Menu;
        LeaguePage = LeaguePage.None;
        OpenPage(0, MainRow(9));
    }

    private void TickLeague()
    {
        if (_menuPad.Pressed(Buttons.Menu)) { LeaveLeague(); return; }
        if (LeaguePage == LeaguePage.Teams)
        {
            // Two rows of four cards, as in the cup.
            int dx = _menuPad.Pressed(Buttons.Left) ? -1 : _menuPad.Pressed(Buttons.Right) ? 1 : 0;
            if (dx != 0) LeagueCursor = LeagueCursor / 4 * 4 + (LeagueCursor % 4 + dx + 4) % 4;
            if (_menuPad.Pressed(Buttons.Up) || _menuPad.Pressed(Buttons.Down)) LeagueCursor = (LeagueCursor + 4) % League.Choices.Length;
        }
        else if (LeaguePage == LeaguePage.End && (_menuPad.Pressed(Buttons.Up) || _menuPad.Pressed(Buttons.Down)))
            LeagueCursor = 1 - LeagueCursor;   // NEXT SEASON / NEW LEAGUE
        if (_menuPad.Pressed(Buttons.Fire)) LeagueAction(LeaguePage == LeaguePage.End && LeagueCursor == 1 ? 2 : 1);
    }

    /// <summary>
    /// The big button (1): PLAY on the table, NEXT SEASON at the end of one, PLAY on the pick-a-side page
    /// (the league starts). The second button (2), at the end of a season: NEW LEAGUE (pick a side again).
    /// </summary>
    private void LeagueAction(int button)
    {
        if (LeaguePage == LeaguePage.Teams)
        {
            if (button != 1) return;
            League = League.New(_cupRng, League.Choices[LeagueCursor]);
            CupSaves++;
            LeaguePage = LeaguePage.Table;
            return;
        }
        if (League is not { } league) return;
        if (button == 2 && LeaguePage == LeaguePage.End) { OpenLeagueTeams(); return; }
        if (button != 1) return;
        if (LeaguePage == LeaguePage.Table) PlayLeagueMatch();
        else if (LeaguePage == LeaguePage.End)
        {
            league.NextSeason(_cupRng);
            CupSaves++;
            LeaguePage = LeaguePage.Table;
            LeagueCursor = 0;
        }
    }

    /// <summary>The player's next league match: their side in red, the opponent at its own CPU level; a draw stays a draw.</summary>
    public void PlayLeagueMatch(int seed = 0)
    {
        if (League is not { SeasonOver: false } league || league.Opponent < 0) return;
        var rng = seed == 0 ? Random.Shared : new Random(seed);
        var us = League.Style(league.Me);
        var them = League.Style(league.Opponent);
        var weather = us.Home ?? them.Home
            ?? (OptWeather == Weather.Random ? (Weather)(1 + rng.Next(Enum.GetValues<Weather>().Length - 1)) : OptWeather);
        Begin(1, seed, training: false, new MatchOptions
        {
            Weather = weather,
            Mishaps = OptMishaps,
            Traits = true,
            Difficulty = League.DifficultyOf(league.Opponent),
            StyleA = us,
            StyleB = them,
            Draws = true,
        });
        LeagueMatch = true;
        LeaguePage = LeaguePage.None;
    }

    /// <summary>The league the browser saved (see <see cref="League.Serialize"/>); a bad save is ignored.</summary>
    public void SetLeague(string save) => League = League.Parse(save);

    /// <summary>The line to save, or "" for no league yet.</summary>
    public string LeagueState() => League?.Serialize() ?? "";

    /// <summary>A training tab (0 match against cones, 1 penalties, 2 free kicks, 3 HOW TO PLAY); only in training.</summary>
    public void SetDrill(int drill)
    {
        if (Screen != GameScreen.Match || Match is not { Training: true } m || Paused || Tutorial != null) return;
        if (drill == HowToPlayTab) { StartTutorial(fromTraining: true); return; }
        if (drill < 0 || drill >= Enum.GetValues<TrainingDrill>().Length) return;
        m.SetDrill((TrainingDrill)drill);
    }

    /// <summary>Touch swipe for player 1 (see <see cref="Match.QueueSwipe"/>). Ignored outside a running match.</summary>
    public void TouchSwipe(Vector2 dir, float power, float curl)
    {
        if (Screen != GameScreen.Match || Paused) return;
        if (Tutorial is { } tut) { tut.Next(); return; }   // in the tour a swipe, like a tap, moves on
        Match?.QueueSwipe(0, dir, power, curl);
    }

    /// <summary>
    /// A tap on a menu row of the current page (<paramref name="side"/> -1 = left half of the row,
    /// steps a setting back; +1 = forward).
    /// </summary>
    public void MenuTouch(int item, int side)
    {
        if (Screen != GameScreen.Menu || item < 0 || item >= MenuRows) return;
        ExitAsk = 0f;
        // On the language page a row is chosen by moving onto it first, so the texts change as you go.
        if (MenuPage == 2 && item != MenuIndex) { MenuIndex = item; Language = item; return; }
        // On the options page too a tap first only selects the row, and a tap on the selected row changes
        // it: the rows are close together on a phone, and a finger that lands on the next one (LANGUAGE,
        // just above BACK) used to change it without anybody noticing. BACK goes at once.
        if (MenuPage == 1 && item != MenuIndex && item != OptionsBackRow) { MenuIndex = item; return; }
        Activate(item, side < 0 ? -1 : 1);
    }

    /// <summary>Developer shortcut (see <see cref="Match.Debug"/>); only the ?debug page calls it.</summary>
    public void Debug(string command)
    {
        if (Screen == GameScreen.Match) Match?.Debug(command);
    }

    /// <summary>The visible area changed (window resized, phone layout on or off).</summary>
    public void SetView(float halfWidth, float halfHeight)
    {
        ViewHalfWidth = Math.Clamp(halfWidth, 10f, 60f);
        ViewHalfHeight = Math.Clamp(halfHeight, 10f, 60f);
    }

    public void StartMatch(int humans, int seed = 0) => Begin(humans, seed, training: false);

    /// <summary>The training tab after the three drills: HOW TO PLAY.</summary>
    public const int HowToPlayTab = 3;
    private bool _tutorialFromTraining;

    /// <summary>HOW TO PLAY: the guided tour (see <see cref="Core.Tutorial"/>); from training it goes back there.</summary>
    public void StartTutorial(bool fromTraining = false)
    {
        _tutorialFromTraining = fromTraining;
        Humans = 1;
        Tutorial = new Tutorial();
        Match = Tutorial.Match;
        Screen = GameScreen.Match;
        Paused = false;
        ExitAsk = 0f;
        Camera = Vector2.Zero;
        _menuPad.Prime(_menuPad.Now);   // the press that chose it must not skip the first scene
    }

    private void LeaveTutorial()
    {
        Tutorial = null;
        Paused = false;
        if (_tutorialFromTraining) { StartTraining(); return; }
        Screen = GameScreen.Menu;
        OpenPage(0, Math.Max(0, MainRow(0)));
    }

    /// <summary>Practice against cones (one player, no clock). The options apply here too.</summary>
    public void StartTraining(int seed = 0) => Begin(1, seed, training: true);

    private void Begin(int humans, int seed, bool training, MatchOptions? cup = null)
    {
        Tutorial = null;
        Humans = humans;
        CupMatch = LeagueMatch = false;
        float half = Durations[DurationIndex] * 60f / 2f;
        var rng = seed == 0 ? Random.Shared : new Random(seed);
        var weather = OptWeather == Weather.Random ? (Weather)(1 + rng.Next(Enum.GetValues<Weather>().Length - 1)) : OptWeather;
        var options = cup ?? new MatchOptions
        {
            Training = training,
            Weather = weather,
            LongPitch = OptLongPitch,
            Holes = OptHoles,
            FireBall = OptFireBall,
            Mishaps = training ? Mishaps.Off : OptMishaps,
            Traits = !training,
            Difficulty = OptDifficulty,
        };
        Match = new Match(half, humans, seed, options);
        Match.PrimeInput(_menuPad.Now, _menuPad.Now);
        Screen = GameScreen.Match;
        Paused = false;
        Camera = Vector2.Zero;
    }

    /// <summary>Metres the tutorial camera leans towards the goal being attacked.</summary>
    private const float TutorialLead = 6f;

    private Match? _followed;

    private void FollowBall(Match m)
    {
        HalfLength = m.PitchHalfLength;
        var ball = m.Ball;
        Vector2 target = ball.Owner?.Pos ?? ball.Pos + ball.Vel * 0.35f;
        // A new match (a cut in the HOW TO PLAY teaser, a new scene): the camera jumps, it does not pan.
        bool cut = !ReferenceEquals(m, _followed);
        _followed = m;
        // Penalty shootout: the camera stays on the goal (top of the pitch), cut there at once.
        if (m.Phase == MatchPhase.Shootout)
        {
            // The goal line 12 m below the top of the view (a little past the usual limit, into the
            // stands), so the goal clears the scoreboard and the phone's pause button.
            float camY = -HalfLength - 12f + ViewHalfHeight;
            Camera = new Vector2(0f, Camera.Y + (camY - Camera.Y) * MathF.Min(1f, 20f * Match.Dt));
            return;
        }
        // A stretcher or an arrest on: the camera goes to watch it.
        float extraUp = 0f, extraDown = 0f;
        if (Tutorial is { Focus: { } gag } && m == Tutorial.Match) target = gag;
        else if (m.SceneFocus is { } focus) target = focus;
        else if (m == Demo && m.Gags.Count > 0 && m.Gags[0].Focus is { } shown) target = shown;   // the demo watches its surprises
        else if (m.PartyFocus is { } party)
        {
            // The winners under their terrace: the camera may go further into the stands to show the fans.
            target = party;
            if (m.PartySign < 0f) extraUp = PartyStands; else extraDown = PartyStands;
        }
        // HOW TO PLAY: the camera leans towards the goal being attacked, and may go a little further
        // into the stands there, so shots and penalties end in sight above the caption at the bottom.
        if (Tutorial is { } tut && m == tut.Match)
        {
            target.Y += tut.AttackSign * TutorialLead;
            if (tut.AttackSign < 0f) extraUp = TutorialLead; else extraDown = TutorialLead;
        }
        Vector2 cam = cut ? target : Camera + (target - Camera) * MathF.Min(1f, 8f * Match.Dt);
        const float margin = 6f;
        // A view wider than the pitch (phone layout) just stays centred on that axis.
        float maxX = MathF.Max(0f, HalfWidth + margin - ViewHalfWidth);
        float maxY = MathF.Max(0f, HalfLength + margin - ViewHalfHeight);
        Camera = new Vector2(Math.Clamp(cam.X, -maxX, maxX), Math.Clamp(cam.Y, -maxY - extraUp, maxY + extraDown));
    }

    /// <summary>Fills <paramref name="buf"/> (at least <see cref="RenderLayout.Capacity"/> long), returns the used length, clears the sound events.</summary>
    public int WriteRender(Span<double> buf)
    {
        buf[..RenderLayout.Capacity].Clear();
        buf[RenderLayout.Screen] = (int)Screen;
        buf[RenderLayout.CamX] = Camera.X;
        buf[RenderLayout.CamY] = Camera.Y;
        buf[RenderLayout.MenuIndex] = MenuIndex;
        buf[RenderLayout.DurationMinutes] = Durations[DurationIndex];
        buf[RenderLayout.Humans] = Humans;
        buf[RenderLayout.Paused] = Paused ? 1 : 0;
        buf[RenderLayout.ExitAsk] = ExitAsk;
        buf[RenderLayout.Time] = _time;
        buf[RenderLayout.MenuPage] = MenuPage;
        buf[RenderLayout.Language] = Language;
        buf[RenderLayout.TwoPlayers] = TwoPlayersEnabled ? 1 : 0;
        buf[RenderLayout.FeedbackRequests] = FeedbackRequests;
        buf[RenderLayout.OptWeather] = (int)OptWeather;
        buf[RenderLayout.OptLong] = OptLongPitch ? 1 : 0;
        buf[RenderLayout.OptVibrate] = OptVibrate ? 1 : 0;
        buf[RenderLayout.OptDifficulty] = (int)OptDifficulty;
        buf[RenderLayout.OptHoles] = OptHoles ? 1 : 0;
        buf[RenderLayout.OptFire] = OptFireBall ? 1 : 0;
        buf[RenderLayout.OptMishaps] = (int)OptMishaps;

        WriteCup(buf);
        WriteLeague(buf);
        var m = Screen == GameScreen.Match ? Match! : Demo;
        buf[RenderLayout.Drill] = m.Training ? (int)m.Drill + 3 * m.DrillShots : 0;
        HalfLength = m.PitchHalfLength;
        if (Screen == GameScreen.Match)
            buf[RenderLayout.FlairReady] = (m.FlairReady(m.Teams[0]) ? 1 : 0) + (m.FlairReady(m.Teams[1]) ? 2 : 0);
        buf[RenderLayout.KeeperGuess] = m.KeeperGuessCode;
        buf[RenderLayout.PenaltyKick] = m.Restart == RestartKind.Penalty ? 1 : 0;
        if (Screen == GameScreen.Match && Tutorial is { } tut)
        {
            buf[RenderLayout.TutorialStep] = tut.Step + 1;
            buf[RenderLayout.TutorialTime] = Math.Min(1f, tut.Time / tut.StepDuration);
            buf[RenderLayout.TutorialSteps] = Tutorial.Lessons.Length;
        }
        bool teaser = Screen == GameScreen.Match && Tutorial is { Current: Tutorial.Lesson.Surprises };
        buf[RenderLayout.TeaserClip] = teaser ? Tutorial!.ClipIndex + 1 : 0;
        buf[RenderLayout.TeaserTime] = teaser ? Tutorial!.ClipTime : 0;
        buf[RenderLayout.AddedMinutes] = m.AddedMinutes;
        buf[RenderLayout.HalfProgress] = m.HalfProgress;
        buf[RenderLayout.AddedProgress] = m.AddedProgress;
        buf[RenderLayout.SubsUsedA] = m.Teams[0].SubsUsed;
        buf[RenderLayout.SubsUsedB] = m.Teams[1].SubsUsed;
        buf[RenderLayout.ShootKicksA] = m.ShootKicks[0];
        buf[RenderLayout.ShootGoalsA] = m.ShootGoals[0];
        buf[RenderLayout.ShootResultsA] = m.ShootResults[0];
        buf[RenderLayout.ShootKicksB] = m.ShootKicks[1];
        buf[RenderLayout.ShootGoalsB] = m.ShootGoals[1];
        buf[RenderLayout.ShootResultsB] = m.ShootResults[1];
        buf[RenderLayout.ShootTurn] = m.ShootTurn;
        buf[RenderLayout.ShootWinner] = m.ShootoutWinner == null ? 0 : m.ShootoutWinner == m.Teams[0] ? 1 : 2;

        buf[RenderLayout.ScoreA] = m.Teams[0].Score;
        buf[RenderLayout.ScoreB] = m.Teams[1].Score;
        buf[RenderLayout.Minute] = m.Minute;
        // In the tour only GOAL! is shown: the other banners (goal kick...) would just get in the way.
        buf[RenderLayout.Message] = Tutorial != null && m.Message != MatchMessage.Goal ? 0 : (int)m.Message;
        buf[RenderLayout.Half] = m.Half;
        buf[RenderLayout.Phase] = (int)m.Phase;
        buf[RenderLayout.BallX] = m.Ball.Pos.X;
        buf[RenderLayout.BallY] = m.Ball.Pos.Y;
        buf[RenderLayout.BallZ] = m.BallHidden ? -1 : m.Ball.Z;
        buf[RenderLayout.Power1] = m.Teams[0].Human?.Power ?? 0;
        buf[RenderLayout.Power2] = m.Teams[1].Human?.Power ?? 0;
        buf[RenderLayout.Events] = (int)m.Events;
        buf[RenderLayout.TeamAAttacksUp] = m.Teams[0].AttacksUp ? 1 : 0;
        buf[RenderLayout.WaitingTaker] = Screen == GameScreen.Match ? m.HumanToTakeRestart : 0;
        buf[RenderLayout.Card] = (int)m.Card;
        buf[RenderLayout.CardCriminal] = m.Card == CardKind.Red && m.CardCriminal ? 1 : 0;
        buf[RenderLayout.CardTeam] = m.CardPlayer?.Team.Id ?? 0;
        buf[RenderLayout.CardNumber] = m.CardPlayer?.Number ?? 0;
        buf[RenderLayout.Training] = m.Training ? 1 : 0;
        buf[RenderLayout.PitchHalfLength] = HalfLength;
        buf[RenderLayout.Weather] = (int)m.Options.Weather;
        buf[RenderLayout.TraitKind] = (int)(m.TraitPlayer?.Trait ?? Trait.None);
        buf[RenderLayout.TraitTeam] = m.TraitPlayer?.Team.Id ?? 0;
        buf[RenderLayout.TraitNumber] = m.TraitPlayer?.Number ?? 0;
        int nh = Math.Min(m.Holes.Count, RenderLayout.MaxHoles);
        buf[RenderLayout.HoleCount] = nh;
        for (int h = 0; h < nh; h++)
        {
            var hole = m.Holes[h];
            int o = RenderLayout.HolesStart + h * RenderLayout.HoleStride;
            buf[o] = hole.Pos.X;
            buf[o + 1] = hole.Pos.Y;
            buf[o + 2] = hole.CurrentRadius;
            buf[o + 3] = Math.Min(1f, hole.Age / Hole.Warning);
        }
        buf[RenderLayout.FireState] = (int)m.Fire;
        buf[RenderLayout.WindX] = m.Wind.X;
        buf[RenderLayout.WindY] = m.Wind.Y;
        m.Events = Sfx.None;
        buf[RenderLayout.Haptics] = Tutorial != null ? 0 : (int)m.Haptics;   // the tour is a demo: no buzzing
        m.Haptics = Haptic.None;
        buf[RenderLayout.FlairKind] = m.FlairAge < 1.2f ? (int)m.LastFlair : 0;
        buf[RenderLayout.FlairX] = m.FlairSpot.X;
        buf[RenderLayout.FlairY] = m.FlairSpot.Y;
        buf[RenderLayout.FlairZ] = m.FlairSpot.Z;
        buf[RenderLayout.FlairAge] = m.FlairAge;
        buf[RenderLayout.CurvaTop] = Match.CurvaTopTeam;
        buf[RenderLayout.CurvaCheer] = m.CheeringCurva;

        int i = RenderLayout.PlayersStart, n = 0;
        foreach (var p in m.AllPlayers)
        {
            int flags = 0;
            if (p.IsKeeper) flags |= RenderLayout.FlagKeeper;
            if (p.State == PlayerState.Sliding) flags |= RenderLayout.FlagSliding;
            if (p.State == PlayerState.Down) flags |= RenderLayout.FlagDown;
            if (p.State == PlayerState.Diving) flags |= RenderLayout.FlagDiving;
            if (p.State == PlayerState.Celebrating) flags |= RenderLayout.FlagCelebrating;
            if (m.Ball.Owner == p) flags |= RenderLayout.FlagHasBall;
            if (p.InHole) flags |= RenderLayout.FlagInHole;
            // The cross blinks for the last two seconds of the knock, then he is back to full speed.
            if (p.Hurt > 2f || (p.Hurt > 0f && (int)(p.Hurt * 6f) % 2 == 0)) flags |= RenderLayout.FlagHurt;

            int marker = 0;
            if (p.Team.Human?.Controlled == p && m.Phase != MatchPhase.FullTime) marker = p.Team.Human.Index + 1;
            if (p.State == PlayerState.Flair)
            {
                flags |= RenderLayout.FlagFlair;
                marker += 4 * (int)p.Flair + 64 * Match.FlairStage(p);
            }
            if (p.State == PlayerState.Celebrating) marker += RenderLayout.PoseUnit * p.Pose;

            buf[i + 0] = p.Pos.X;
            buf[i + 1] = p.Pos.Y;
            buf[i + 2] = p.Team.Id;
            buf[i + 3] = Vec.Dir8(p.Facing);
            buf[i + 4] = p.Vel.LengthSquared() > 0.25f ? p.AnimFrame : 0;
            buf[i + 5] = flags;
            buf[i + 6] = p.Number;
            buf[i + 7] = marker;
            i += RenderLayout.PlayerStride;
            n++;
        }
        foreach (var c in m.Teams[1].Cones)
        {
            buf[i + 0] = c.Pos.X;
            buf[i + 1] = c.Pos.Y;
            buf[i + 2] = 1;
            buf[i + 5] = RenderLayout.FlagCone;
            i += RenderLayout.PlayerStride;
            n++;
        }
        foreach (var sc in m.Scenes)
        {
            var who = sc.Who;
            if (sc.Kind == SceneKind.Stretcher)
            {
                Actor(buf, ref i, ref n, sc, sc.A, sc.FacingA, sc.WalkA, RenderLayout.ActorMonkey);
                Actor(buf, ref i, ref n, sc, sc.B, sc.FacingB, sc.WalkB, RenderLayout.ActorMonkey);
                Actor(buf, ref i, ref n, sc, (sc.A + sc.B) * 0.5f + new Vector2(0f, 0.02f), sc.ToExit, 0f, RenderLayout.ActorStretcher, who.Team.Id, who.Number, frame: sc.Tilt);
                if (sc.Phase < 2) { if (!sc.Loaded) Actor(buf, ref i, ref n, sc, sc.Spot, Vector2.UnitX, 0f, RenderLayout.ActorInjured, who.Team.Id, who.Number); }
                // In the air / just landed: frame = twentieths of a second since he came off (the drawing does the arc).
                else if (sc.Stage == StretcherStage.Fallen) Actor(buf, ref i, ref n, sc, sc.C, sc.ToExit, 0f, RenderLayout.ActorInjured, who.Team.Id, who.Number,
                    frame: (int)MathF.Min(40f, sc.SinceFall * 20f) + 1);
                else if (sc.Stage != StretcherStage.Carry) Actor(buf, ref i, ref n, sc, sc.C, sc.FacingC, sc.WalkC, RenderLayout.ActorChaser, who.Team.Id, who.Number);
            }
            else if (sc.Kind == SceneKind.WalkOff)
                Actor(buf, ref i, ref n, sc, sc.B, sc.FacingB, sc.WalkB, RenderLayout.ActorChaser, who.Team.Id, who.Number, RenderLayout.StageWalkOff);
            else
            {
                // The van is sorted by its front side (the side towards the camera); number = door open.
                Actor(buf, ref i, ref n, sc, sc.V + new Vector2(0f, 1.1f), sc.FacingV, 0f, RenderLayout.ActorVan, 0, sc.DoorOpen ? 1 : 0);
                if (!sc.CopAInside) Actor(buf, ref i, ref n, sc, sc.A, sc.FacingA, sc.WalkA, RenderLayout.ActorCop);
                if (!sc.CopCInside) Actor(buf, ref i, ref n, sc, sc.C, sc.FacingC, sc.WalkC, RenderLayout.ActorCop);
                if (!sc.PrisonerInside) Actor(buf, ref i, ref n, sc, sc.B, sc.FacingB, sc.WalkB, RenderLayout.ActorArrested, who.Team.Id, who.Number);
            }
        }
        _sprites.Clear();
        if (m.Referee is { } r)
            _sprites.Add(new Sprite(r.W.Pos, r.W.Facing, r.W.FrameWalk, RenderLayout.ActorReferee,
                Number: (int)m.Card, Flag: m.Card != CardKind.None && r.State == RefereeState.Normal, Phase: (int)r.State));
        foreach (var c in m.Coaches)
            _sprites.Add(new Sprite(c.W.Pos, c.W.Facing, c.W.FrameWalk, RenderLayout.ActorCoach, Team: c.Team.Id, Flag: c.Shirtsleeves, Phase: (int)c.Mood));
        foreach (var j in m.Jackets)
            _sprites.Add(new Sprite(j.Pos, Vector2.UnitX, 0f, RenderLayout.ActorCoach, Team: j.Team,
                Number: (int)MathF.Round(j.Z * 10f), Flag: j.Landed, Phase: RenderLayout.CoachJacket, Stage: (int)(j.Spin * 12f) & 3));
        foreach (var g in m.Gags) g.Sprites(_sprites);
        foreach (var sp in _sprites) Put(buf, ref i, ref n, sp);
        buf[RenderLayout.PlayerCount] = n;
        return i;
    }

    private readonly List<Sprite> _sprites = new();

    private void WriteCup(Span<double> buf)
    {
        buf[RenderLayout.CupPage] = Screen == GameScreen.Cup ? (int)CupPage : 0;
        buf[RenderLayout.CupCursor] = CupCursor;
        buf[RenderLayout.CupSaves] = CupSaves;
        buf[RenderLayout.CupLast] = -1;
        buf[RenderLayout.CupStatus] = 0;   // no cup (left: it is gone)
        for (int k = 0; k < Cup.Matches; k++)
        {
            int o = RenderLayout.CupResults + k * RenderLayout.CupResultStride;
            buf[o] = buf[o + 1] = buf[o + 2] = buf[o + 3] = -1;
            buf[RenderLayout.CupSides + 2 * k] = buf[RenderLayout.CupSides + 2 * k + 1] = -1;
        }
        if (Cup is not { } cup) return;
        buf[RenderLayout.CupPlayer] = cup.Player;
        buf[RenderLayout.CupRound] = cup.Round;
        buf[RenderLayout.CupAppeal] = cup.CanAppeal || (cup.Status == CupStatus.Playing && !cup.Appealed) ? 1 : 0;
        buf[RenderLayout.CupId] = cup.Id;
        buf[RenderLayout.CupStatus] = 1 + (int)cup.Status;
        buf[RenderLayout.CupLast] = cup.LastMatch;
        if (Screen == GameScreen.Match && CupMatch)
        {
            buf[RenderLayout.CupKitA] = 1 + cup.Player;
            buf[RenderLayout.CupKitB] = 1 + cup.Opponent;
        }
        for (int i = 0; i < Cup.Size; i++) buf[RenderLayout.CupDraw + i] = cup.Draw[i];
        for (int k = 0; k < Cup.Matches; k++)
        {
            if (cup.Sides(k) is { } s) { buf[RenderLayout.CupSides + 2 * k] = s.A; buf[RenderLayout.CupSides + 2 * k + 1] = s.B; }
            if (cup.Results[k] is not { } r) continue;
            int o = RenderLayout.CupResults + k * RenderLayout.CupResultStride;
            buf[o] = r.GoalsA; buf[o + 1] = r.GoalsB; buf[o + 2] = r.PensA; buf[o + 3] = r.PensB;
        }
    }

    private void WriteLeague(Span<double> buf)
    {
        buf[RenderLayout.Forfeit] = Screen == GameScreen.Match && (CupMatch || LeagueMatch) ? 1 : 0;
        buf[RenderLayout.LeaguePage] = Screen == GameScreen.League ? (int)LeaguePage : 0;
        buf[RenderLayout.LeagueOpponent] = -1;
        for (int k = 0; k < 16; k++) buf[RenderLayout.LeagueLast + k] = -1;
        if (Screen == GameScreen.League && LeaguePage is LeaguePage.Teams or LeaguePage.End) buf[RenderLayout.CupCursor] = LeagueCursor;   // the cards share the cup's taps
        if (League is not { } l) return;
        buf[RenderLayout.LeagueMe] = l.Me;
        buf[RenderLayout.LeagueDivision] = l.Division;
        buf[RenderLayout.LeagueRound] = l.Round;
        buf[RenderLayout.LeagueSeason] = l.Season;
        buf[RenderLayout.LeagueOpponent] = l.Opponent;
        buf[RenderLayout.LeagueLevel] = l.Opponent >= 0 ? (int)League.DifficultyOf(l.Opponent) : 0;
        buf[RenderLayout.LeagueOutcome] = (int)l.Outcome;
        buf[RenderLayout.LeagueId] = l.Id;
        buf[RenderLayout.LeaguePosition] = l.Position;
        var order = l.Standings();
        for (int r = 0; r < order.Length; r++)
        {
            int o = RenderLayout.LeagueTable + r * RenderLayout.LeagueRowStride, t = order[r];
            var row = l.Table[t];
            buf[o] = t; buf[o + 1] = row.Played; buf[o + 2] = row.Won; buf[o + 3] = row.Drawn;
            buf[o + 4] = row.Lost; buf[o + 5] = row.GoalsFor; buf[o + 6] = row.GoalsAgainst; buf[o + 7] = row.Points;
        }
        for (int k = 0; k < l.Last.Length; k++)
        {
            var r = l.Last[k];
            int o = RenderLayout.LeagueLast + 4 * k;
            buf[o] = r.A; buf[o + 1] = r.B; buf[o + 2] = r.GoalsA; buf[o + 3] = r.GoalsB;
        }
        if (Screen == GameScreen.Match && LeagueMatch)
        {
            buf[RenderLayout.CupKitA] = 1 + l.Me;
            buf[RenderLayout.CupKitB] = 1 + l.Opponent;
        }
    }

    private static void Put(Span<double> buf, ref int i, ref int n, in Sprite s)
    {
        if (n >= RenderLayout.MaxSprites) return;
        buf[i + 0] = s.Pos.X;
        buf[i + 1] = s.Pos.Y;
        buf[i + 2] = s.Team;
        buf[i + 3] = Vec.Dir8(s.Facing);
        buf[i + 4] = (int)(s.Walk * 2.2f) & 3;
        buf[i + 5] = RenderLayout.FlagActor;
        buf[i + 6] = s.Number;
        buf[i + 7] = s.Kind + (s.Flag ? 16 : 0) + 32 * s.Phase + 256 * s.Stage;
        i += RenderLayout.PlayerStride;
        n++;
    }

    private static void Actor(Span<double> buf, ref int i, ref int n, Scene sc, Vector2 pos, Vector2 facing, float walk, int kind, int team = 0, int number = 0, int stage = -1, int frame = -1)
    {
        if (n >= RenderLayout.MaxSprites) return;
        buf[i + 0] = pos.X;
        buf[i + 1] = pos.Y;
        buf[i + 2] = team;
        buf[i + 3] = Vec.Dir8(facing);
        buf[i + 4] = frame >= 0 ? frame : (int)(walk * 2.2f) & 3;
        buf[i + 5] = RenderLayout.FlagActor;
        buf[i + 6] = number;
        buf[i + 7] = kind + (sc.Loaded ? 16 : 0) + 32 * sc.Phase + 256 * (stage >= 0 ? stage : (int)sc.Stage);
        i += RenderLayout.PlayerStride;
        n++;
    }
}
