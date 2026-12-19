namespace CalcioPixel.Core;

/// <summary>
/// Layout of the per-frame buffer handed to the JavaScript renderer. One flat array of doubles
/// crosses the WASM/JS boundary once per frame as a MemoryView (no per-sprite interop calls).
/// Keep in sync with wwwroot/js/game.js.
/// </summary>
public static class RenderLayout
{
    public const int Screen = 0;        // 0 menu, 1 match, 2 cup pages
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
    public const int MenuPage = 26;      // 0 main, 1 options, 2 language
    public const int OptWeather = 27;    // Weather enum chosen in the options (0 = random)
    public const int OptLong = 28;
    public const int OptHoles = 29;
    public const int OptFire = 30;
    public const int Training = 31;
    public const int PitchHalfLength = 32;
    public const int Weather = 33;       // the weather of the match on screen (never Random)
    public const int WindX = 34;
    public const int WindY = 35;
    public const int FireX = 36;
    public const int FireY = 37;
    public const int FireState = 38;     // 0 none, 1 warning (about to appear), 2 on the pitch
    public const int HoleCount = 39;
    public const int HolesStart = 40;
    public const int HoleStride = 4;     // x, y, radius, state (0..1 warning, 1 open)
    public const int MaxHoles = 6;
    public const int TraitKind = 64;     // Trait of the player who just got the ball (0 none)
    public const int TraitTeam = 65;
    public const int TraitNumber = 66;
    public const int Language = 67;      // 0 Italian, 1 English, 2 Spanish
    public const int FeedbackRequests = 68;   // bumps when FEEDBACK is chosen in the menu
    public const int TwoPlayers = 69;    // 1 if the main menu shows 2 PLAYERS
    public const int OptMishaps = 70;    // Mishaps enum chosen in the options
    public const int FlairKind = 71;     // FlairKind of a showpiece just struck (0 none / over)
    public const int FlairX = 72;        // where it was struck (x, y, height) and how long ago, s
    public const int FlairY = 73;
    public const int FlairZ = 74;
    public const int FlairAge = 75;
    public const int ExitAsk = 76;       // seconds left on the main menu's "back again to quit" prompt
    public const int FlairReady = 77;    // a showpiece is on now: bit 1 for player 1, bit 2 for player 2 (ring flashes gold)

    public const int KeeperGuess = 78;   // penalty against a human: his dive + 2 (1 left, 2 middle, 3 right), 0 none
    public const int AddedMinutes = 79;  // added time announced for this half (0 = not yet)
    public const int ShootKicksA = 80;   // penalty shootout: kicks taken, goals, bitmask of scored kicks, per team
    public const int ShootGoalsA = 81;
    public const int ShootResultsA = 82;
    public const int ShootKicksB = 83;
    public const int ShootGoalsB = 84;
    public const int ShootResultsB = 85;
    public const int ShootTurn = 86;     // whose kick (0/1); ShootWinner 87: 0 none, 1 team A, 2 team B
    public const int ShootWinner = 87;
    public const int TutorialStep = 88;  // HOW TO PLAY: step (1-based, 0 = not running), seconds into it, number of steps
    public const int TutorialTime = 89;  // (fraction of the current scene done, 0-1)
    public const int TutorialSteps = 90;
    public const int PenaltyKick = 91;   // 1 while a penalty is waiting to be taken
    public const int HalfProgress = 92;  // 0-1 through the regular time of the half (HUD time indicator)
    public const int AddedProgress = 93; // 0-1 through the added time

    public const int SubsUsedA = 94;     // substitutes used by each side (the bench shows the rest)
    public const int SubsUsedB = 95;

    public const int CurvaTop = 96;      // team whose terrace is behind the top goal (the other one has the bottom)
    public const int CurvaCheer = 97;    // 1 + team whose terrace is going wild (goal, or winners at the end), 0 none
    public const int TeaserClip = 98;    // HOW TO PLAY teaser: shot on screen (1-based, 0 = none) and seconds into it
    public const int TeaserTime = 99;
    public const int Haptics = 100;      // Haptic flags of this tick (the phone vibrates), cleared once sent
    public const int OptVibrate = 101;   // 1 if the phone vibrates on the big moments (options)
    public const int OptDifficulty = 102;   // CPU level: 0 easy, 1 normal, 2 hard, 3 mega hard
    public const int Drill = 103;   // training tab + 3 * attempts taken in it (penalties, free kicks)
    // The cup (COPPA DELLE SCHIAPPE). Team indices as in Cup.Styles.
    public const int CupPage = 104;      // CupPage enum: 0 none, 1 pick a side, 2 chalkboard, 3 knocked out, 4 champions
    public const int CupCursor = 105;    // team card / button under the cursor
    public const int CupPlayer = 106;    // the player's side
    public const int CupRound = 107;     // 0 quarter-finals, 1 semi-finals, 2 final, 3 over
    public const int CupAppeal = 108;    // 1 if the appeal (ricorso al TAR) is still there to use
    public const int CupSaves = 109;     // bumps on every cup change (a won cup goes in the roll of honour)
    public const int CupId = 110;        // fixed for a cup (the roll of honour records each one once), 0 = none
    public const int CupKitA = 111;      // in a cup match: 1 + the side in red's index, and the side in blue's (0 = the usual kits)
    public const int CupKitB = 112;
    public const int CupStatus = 113;    // 1 + CupStatus (Playing, Out, Won, Over), 0 = no cup
    public const int CupLast = 114;      // the player's last match (index into the results), -1 none
    public const int CupDraw = 115;      // 8 team indices: quarter-final k = draw[2k] v draw[2k+1]
    public const int CupResults = 123;   // 7 matches x (goals A, goals B, pens A, pens B), -1 = not played; then the sides
    public const int CupResultStride = 4;
    public const int CupSides = 151;     // 7 matches x (side A, side B), -1 = not known yet (ends at 165)
    public const int Forfeit = 166;      // 1 in a cup or league match: walking off loses it 0-3 (the pause says so)
    // The league (CAMPIONATO). Team ids as in League (0-7 the cup's sides, 8 the player's, 9-23 the rest).
    public const int LeaguePage = 167;   // LeaguePage enum: 0 none, 1 table, 2 end of the season, 3 pick a side
    public const int LeagueDivision = 168;   // 0 SCHIAPPE, 1 MEDIOCRI, 2 QUASI BRAVI
    public const int LeagueRound = 169;      // matchday to play next (0-6), 7 = season over
    public const int LeagueSeason = 170;
    public const int LeagueOpponent = 171;   // next opponent, -1 none
    public const int LeagueLevel = 172;      // the CPU level the opponent plays at (Difficulty)
    public const int LeagueOutcome = 173;    // SeasonOutcome: 0 none, 1 champions, 2 promoted, 3 stayed, 4 relegated
    public const int LeagueId = 174;         // fixed for a season (the roll of honour records each title once)
    public const int LeaguePosition = 175;   // the player's place, 1-8
    public const int LeagueTable = 176;      // 8 rows, best first, x (team, P, W, D, L, GF, GA, points)
    public const int LeagueRowStride = 8;
    public const int LeagueLast = 240;       // the last matchday: 4 x (home, away, goals, goals), -1 = none (ends at 255)
    public const int LeagueMe = 256;
    public const int CardCriminal = 257;   // 1: the red is a criminal foul (the police come)         // the player's side (team id)
    public const int PlayersStart = 264;
    public const int PlayerStride = 8;  // x, y, team, dir8, animFrame, flags, number, marker (0 none, 1 P1, 2 P2)

    public const int MaxSprites = 56;   // 22 players + cones, scene actors, referee, coaches, pigeons...
    public const int Capacity = PlayersStart + MaxSprites * PlayerStride;

    // Player flags
    public const int FlagKeeper = 1;
    public const int FlagSliding = 2;
    public const int FlagDown = 4;
    public const int FlagDiving = 8;
    public const int FlagHasBall = 16;
    public const int FlagCelebrating = 32;
    public const int FlagCone = 64;
    public const int FlagInHole = 128;
    /// <summary>Doing a showpiece: marker slot = human (0-2) + 4 * FlairKind + 64 * animation stage (0-3).</summary>
    public const int FlagFlair = 512;
    /// <summary>Took a knock from a foul: a little red cross over his head while he is slower.</summary>
    public const int FlagHurt = 2048;
    /// <summary>Players: the marker slot carries the final-whistle celebration pose (PartyKind) times this.</summary>
    public const int PoseUnit = 256;
    /// <summary>ActorCoach with this phase is a flung jacket: number = height in decimetres, flag = landed, stage = tumble frame.</summary>
    public const int CoachJacket = 7;
    /// <summary>
    /// A scene actor, not a player: the kind is in the marker slot (low 4 bits), plus 16 when the
    /// injured man is on the stretcher / the player is in handcuffs, plus 32 * the scene phase.
    /// </summary>
    public const int FlagActor = 256;
    /// <summary>Chaser stages past the stretcher's: a substitute walking from the bench, warming up.</summary>
    public const int StageSubWalk = 4, StageWarmUp = 5;
    /// <summary>Chaser stage: sent off without the police, stomping off (loaded = stopped to protest).</summary>
    public const int StageWalkOff = 6;
    public const int ActorMonkey = 1, ActorStretcher = 2, ActorInjured = 3, ActorCop = 4, ActorArrested = 5, ActorChaser = 6, ActorVan = 7;
    /// <summary>
    /// Referee: flag = holding up a card (number = 1 yellow, 2 red), phase = <see cref="RefereeState"/>.
    /// Coach: team, phase = <see cref="CoachMood"/>. Dog: flag = ball in its mouth, phase 1 = sitting.
    /// Steward: flag = flat on the ground. Ball boy: phase 0 new ball, 1 empty-handed, 2 the burst ball.
    /// Mower: team slot = the x it started from (the mown stripe). Pigeon and burst ball: number = height
    /// in tenths of a metre; pigeon phase 1 = flying; burst ball phase 0 flying, 1 flat, 2 BANG.
    /// </summary>
    public const int ActorReferee = 8, ActorCoach = 9, ActorDog = 10, ActorSteward = 11, ActorBallBoy = 12, ActorMower = 13, ActorPigeon = 14, ActorBurstBall = 15;
    // Actor marker slot: kind + 16 * loaded + 32 * phase (0-3) + 256 * stretcher stage (0-3).
}
