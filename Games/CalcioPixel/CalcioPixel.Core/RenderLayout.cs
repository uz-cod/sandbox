namespace CalcioPixel.Core;

/// <summary>
/// Layout of the per-frame buffer handed to the JavaScript renderer. One flat array of doubles
/// crosses the WASM/JS boundary once per frame as a MemoryView (no per-sprite interop calls).
/// Keep in sync with wwwroot/js/game.js.
/// </summary>
public static class RenderLayout
{
    public const int Screen = 0;        // 0 menu, 1 match
    public const int CamX = 1;
    public const int CamY = 2;
    public const int ScoreA = 3;
    public const int ScoreB = 4;
    public const int Minute = 5;
    public const int Message = 6;
    public const int MenuIndex = 7;
    public const int DurationMinutes = 8;
    public const int Half = 9;
    public const int Phase = 10;
    public const int PlayerCount = 11;
    public const int BallX = 12;
    public const int BallY = 13;
    public const int BallZ = 14;
    public const int Power1 = 15;
    public const int Power2 = 16;
    public const int Humans = 17;
    public const int Events = 18;
    public const int Paused = 19;
    public const int TeamAAttacksUp = 20;
    public const int Time = 21;
    public const int WaitingTaker = 22;  // 0, or 1/2 = that human should take the set piece
    public const int Card = 23;          // 0 none, 1 yellow, 2 red (shown for a few seconds)
    public const int CardTeam = 24;
    public const int CardNumber = 25;

    public const int PlayersStart = 28;
    public const int PlayerStride = 8;  // x, y, team, dir8, animFrame, flags, number, marker (0 none, 1 P1, 2 P2)

    public const int Capacity = PlayersStart + 22 * PlayerStride;

    // Player flags
    public const int FlagKeeper = 1;
    public const int FlagSliding = 2;
    public const int FlagDown = 4;
    public const int FlagDiving = 8;
    public const int FlagHasBall = 16;
    public const int FlagCelebrating = 32;
}
