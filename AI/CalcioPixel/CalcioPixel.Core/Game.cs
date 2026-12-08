using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public enum GameScreen { Menu, Match }

/// <summary>
/// Top level: menu, the fixed-timestep loop around <see cref="Match"/>, and the camera.
/// The host calls <see cref="Update"/> once per animation frame with the raw input, then
/// <see cref="WriteRender"/> to fill the buffer the renderer draws.
/// </summary>
public sealed class Game
{
    public static readonly int[] Durations = [2, 4, 6, 10];   // real minutes per match
    /// <summary>Metres visible either side of the camera; the renderer sets them (4:3 on a PC, wider on a phone).</summary>
    public float ViewHalfWidth { get; private set; } = 32f;
    public float ViewHalfHeight { get; private set; } = 24f;

    private readonly Pad _menuPad = new();
    private Buttons _pending1, _pending2;
    private float _accumulator;
    private float _time;

    public GameScreen Screen { get; private set; } = GameScreen.Menu;
    public int MenuIndex { get; private set; }
    public int DurationIndex { get; private set; } = 1;
    public int Humans { get; private set; } = 1;
    public bool Paused { get; private set; }
    public Match? Match { get; private set; }
    /// <summary>CPU vs CPU match that plays behind the menu.</summary>
    public Match Demo { get; private set; } = new(90f, 0);
    public Vector2 Camera { get; private set; }

    public void Update(float dt, Buttons p1, Buttons p2)
    {
        // A press shorter than a tick must not be lost on high refresh-rate screens: latch it
        // until at least one tick has seen it.
        _pending1 |= p1;
        _pending2 |= p2;
        _accumulator += Math.Min(dt, 0.1f);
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
            TickMenu();
            Demo.Step(Buttons.None, Buttons.None);
            Demo.Events = Sfx.None;   // the demo plays silently
            if (Demo.Phase == MatchPhase.FullTime && Demo.PhaseTimer > 3f) Demo = new Match(90f, 0);
            FollowBall(Demo);
            return;
        }

        var m = Match!;
        if (_menuPad.Pressed(Buttons.Menu))
        {
            Screen = GameScreen.Menu;
            Paused = false;
            return;
        }
        if (_menuPad.Pressed(Buttons.Pause)) Paused = !Paused;
        if (Paused) return;

        // With one human, either keyboard half (or either pad) drives the red team.
        Buttons h1 = Humans == 1 ? a | b : a;
        m.Step(h1, b);
        FollowBall(m);

        if (m.Phase == MatchPhase.FullTime && m.PhaseTimer > 2f && _menuPad.Pressed(Buttons.Fire))
            Screen = GameScreen.Menu;
    }

    private void TickMenu()
    {
        if (_menuPad.Pressed(Buttons.Up)) MenuIndex = (MenuIndex + 2) % 3;
        if (_menuPad.Pressed(Buttons.Down)) MenuIndex = (MenuIndex + 1) % 3;
        if (MenuIndex == 2)
        {
            if (_menuPad.Pressed(Buttons.Left)) DurationIndex = (DurationIndex + Durations.Length - 1) % Durations.Length;
            if (_menuPad.Pressed(Buttons.Right) || _menuPad.Pressed(Buttons.Fire)) DurationIndex = (DurationIndex + 1) % Durations.Length;
            return;
        }
        if (_menuPad.Pressed(Buttons.Fire)) StartMatch(MenuIndex + 1);
    }

    /// <summary>Touch swipe for player 1 (see <see cref="Match.QueueSwipe"/>). Ignored outside a running match.</summary>
    public void TouchSwipe(Vector2 dir, float power, float curl)
    {
        if (Screen == GameScreen.Match && !Paused) Match?.QueueSwipe(0, dir, power, curl);
    }

    /// <summary>
    /// A tap on a menu row: rows 0 and 1 start the match, row 2 changes the duration
    /// (<paramref name="side"/> -1 = left half of the row, shorter; +1 = longer).
    /// </summary>
    public void MenuTouch(int item, int side)
    {
        if (Screen != GameScreen.Menu || item < 0 || item > 2) return;
        MenuIndex = item;
        if (item == 2) DurationIndex = (DurationIndex + (side < 0 ? Durations.Length - 1 : 1)) % Durations.Length;
        else StartMatch(item + 1);
    }

    /// <summary>The visible area changed (window resized, phone layout on or off).</summary>
    public void SetView(float halfWidth, float halfHeight)
    {
        ViewHalfWidth = Math.Clamp(halfWidth, 10f, 60f);
        ViewHalfHeight = Math.Clamp(halfHeight, 10f, 60f);
    }

    public void StartMatch(int humans, int seed = 0)
    {
        Humans = humans;
        float half = Durations[DurationIndex] * 60f / 2f;
        Match = new Match(half, humans, seed);
        Match.PrimeInput(_menuPad.Now, _menuPad.Now);
        Screen = GameScreen.Match;
        Paused = false;
        Camera = Vector2.Zero;
    }

    private void FollowBall(Match m)
    {
        var ball = m.Ball;
        Vector2 target = ball.Owner?.Pos ?? ball.Pos + ball.Vel * 0.35f;
        Vector2 cam = Camera + (target - Camera) * MathF.Min(1f, 8f * Match.Dt);
        const float margin = 6f;
        // A view wider than the pitch (phone layout) just stays centred on that axis.
        float maxX = MathF.Max(0f, HalfWidth + margin - ViewHalfWidth);
        float maxY = MathF.Max(0f, HalfLength + margin - ViewHalfHeight);
        Camera = new Vector2(Math.Clamp(cam.X, -maxX, maxX), Math.Clamp(cam.Y, -maxY, maxY));
    }

    /// <summary>Fills <paramref name="buf"/> (at least <see cref="RenderLayout.Capacity"/> long), returns the used length, clears the sound events.</summary>
    public int WriteRender(Span<double> buf)
    {
        buf[..RenderLayout.Capacity].Clear();
        buf[RenderLayout.Screen] = Screen == GameScreen.Menu ? 0 : 1;
        buf[RenderLayout.CamX] = Camera.X;
        buf[RenderLayout.CamY] = Camera.Y;
        buf[RenderLayout.MenuIndex] = MenuIndex;
        buf[RenderLayout.DurationMinutes] = Durations[DurationIndex];
        buf[RenderLayout.Humans] = Humans;
        buf[RenderLayout.Paused] = Paused ? 1 : 0;
        buf[RenderLayout.Time] = _time;

        var m = Screen == GameScreen.Menu ? Demo : Match!;

        buf[RenderLayout.ScoreA] = m.Teams[0].Score;
        buf[RenderLayout.ScoreB] = m.Teams[1].Score;
        buf[RenderLayout.Minute] = m.Minute;
        buf[RenderLayout.Message] = (int)m.Message;
        buf[RenderLayout.Half] = m.Half;
        buf[RenderLayout.Phase] = (int)m.Phase;
        buf[RenderLayout.BallX] = m.Ball.Pos.X;
        buf[RenderLayout.BallY] = m.Ball.Pos.Y;
        buf[RenderLayout.BallZ] = m.Ball.Z;
        buf[RenderLayout.Power1] = m.Teams[0].Human?.Power ?? 0;
        buf[RenderLayout.Power2] = m.Teams[1].Human?.Power ?? 0;
        buf[RenderLayout.Events] = (int)m.Events;
        buf[RenderLayout.TeamAAttacksUp] = m.Teams[0].AttacksUp ? 1 : 0;
        buf[RenderLayout.WaitingTaker] = Screen == GameScreen.Match ? m.HumanToTakeRestart : 0;
        buf[RenderLayout.Card] = (int)m.Card;
        buf[RenderLayout.CardTeam] = m.CardPlayer?.Team.Id ?? 0;
        buf[RenderLayout.CardNumber] = m.CardPlayer?.Number ?? 0;
        m.Events = Sfx.None;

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

            int marker = 0;
            if (p.Team.Human?.Controlled == p) marker = p.Team.Human.Index + 1;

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
        buf[RenderLayout.PlayerCount] = n;
        return i;
    }
}
