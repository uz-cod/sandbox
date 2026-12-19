using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public sealed partial class Match
{
    // ------------------------------------------------------------------ stoppage time

    /// <summary>Extra-time halves last this fraction of a normal half (short: a few real seconds each).</summary>
    public const float ExtraTimeFraction = 0.33f;
    /// <summary>Added time: 3-8% of the half (1 to 4 minutes on the scoreboard).</summary>
    public const float AddedMin = 0.03f, AddedSpread = 0.05f;
    /// <summary>After the added time the referee lets an attack near a box finish, but not for ever.</summary>
    public const float LetPlayMax = 0.12f;

    private float _added = -1f;   // seconds added to this half (decided when the 45th minute comes up)

    /// <summary>Length of the half being played (extra-time halves are shorter).</summary>
    public float CurrentHalfDuration => Half <= 2 ? HalfDuration : HalfDuration * ExtraTimeFraction;

    /// <summary>Added minutes announced for this half (shown as 45+2'), 0 before the 45th minute.</summary>
    /// <summary>How far into the regular time of this half (0-1), for the HUD's time indicator.</summary>
    public float HalfProgress => Math.Clamp(Clock / CurrentHalfDuration, 0f, 1f);
    /// <summary>How far into the added time (0-1; 0 before it starts).</summary>
    public float AddedProgress => _added <= 0f ? 0f : Math.Clamp((Clock - CurrentHalfDuration) / _added, 0f, 1f);
    public int AddedMinutes => _added < 0f ? 0 : Math.Max(1, (int)MathF.Round(_added / CurrentHalfDuration * (Half <= 2 ? 45f : 15f)));

    /// <summary>
    /// Called as the clock runs. At the end of the half a little time is added at random; once that is
    /// up the referee blows, unless the ball is near either box (an attack that could still produce
    /// something: he lets it finish, up to <see cref="LetPlayMax"/> of a half more), or a corner, free
    /// kick or penalty near goal is about to be taken.
    /// </summary>
    private void CheckEndOfHalf()
    {
        float len = CurrentHalfDuration;
        if (Clock < len) return;
        if (_added < 0f) _added = len * (AddedMin + AddedSpread * _rng.NextSingle());
        if (Clock < len + _added) return;
        if (Clock < len + _added + len * LetPlayMax && InterestingMoment()) return;
        EndHalf();
    }

    /// <summary>Something worth waiting for: the ball near a box, a shot on its way, a set piece near goal.</summary>
    private bool InterestingMoment()
    {
        Vector2 b = Restart != RestartKind.None ? RestartSpot : Ball.Pos;
        if (Restart is RestartKind.Penalty) return true;
        bool nearBox = MathF.Abs(b.X) < BoxHalfWidth + 8f && HalfLength - MathF.Abs(b.Y) < BoxDepth + 10f;
        if (Restart is RestartKind.Corner or RestartKind.FreeKick) return nearBox;
        if (Restart != RestartKind.None) return false;
        bool shot = Ball.Owner == null && Ball.Speed > 12f && MathF.Sign(Ball.Vel.Y) == MathF.Sign(Ball.Pos.Y) && HalfLength - MathF.Abs(Ball.Pos.Y) < 35f;
        return nearBox || shot;
    }

    // ------------------------------------------------------------------ extra time

    /// <summary>The half that just ended was drawn and is decided by more football (or penalties).</summary>
    private bool NeedsDecider => !Training && !Options.Draws && Teams[0].Score == Teams[1].Score;

    /// <summary>The break between halves: who kicks off each one.</summary>
    private Team KickOffTeamForHalf(int half) => half % 2 == 1 ? _firstKickOff : _firstKickOff.Opponent;

    // ------------------------------------------------------------------ penalty shootout

    /// <summary>Penalties so far, per team: how many taken, how many scored, and which (bit i = kick i scored).</summary>
    public int[] ShootKicks { get; } = new int[2];
    public int[] ShootGoals { get; } = new int[2];
    public int[] ShootResults { get; } = new int[2];
    /// <summary>The team whose turn it is (index into <see cref="Teams"/>).</summary>
    public int ShootTurn { get; private set; }
    /// <summary>Winner of the shootout, once decided.</summary>
    public Team? ShootoutWinner { get; private set; }
    /// <summary>Best of this many each, then sudden death.</summary>
    public const int ShootoutRounds = 5;

    private int _shootFirst;
    private float _shootWait;       // pause before the next kick is set up
    private float _shootFlight;     // seconds since the kick
    private bool _shootTaken, _shootDone;

    private void StartShootout()
    {
        Phase = MatchPhase.Shootout;
        PhaseTimer = 0f;
        _shootFirst = _firstKickOff == Teams[0] ? 0 : 1;
        ShootTurn = _shootFirst;
        _shootWait = 2.5f;   // the caption first
        _shootDone = true;
        ShowMessage(MatchMessage.Shootout, 2.5f);
        Events |= Sfx.LongWhistle;
    }

    /// <summary>
    /// The shootout: each kick is a penalty at the top goal (the taker's side "attacks up" for it).
    /// You take yours as in a match (stick or swipe for the side, tap placed, hold hard); when they
    /// shoot, hold left or right (stick, joystick or a swipe) before the kick and your keeper dives
    /// that way, or leave it and he stays in the middle. Rebounds do not count: the kick is over when the
    /// ball crosses the line, the keeper holds it, it goes wide or it stops.
    /// </summary>
    private void StepShootout()
    {
        if (_shootDone)
        {
            foreach (var p in AllPlayers) { TickTimers(p); p.Vel *= 0.8f; Integrate(p); }
            if (_shootTaken) { if (MathF.Abs(Ball.Pos.Y) > HalfLength) UpdateBallInNet(); else UpdateBall(); }
            if ((_shootWait -= Dt) > 0f) return;
            if (ShootoutWinner != null)
            {
                EndShootout();
                return;
            }
            SetupShootKick();
            return;
        }

        var shooter = Teams[ShootTurn];
        var keeper = shooter.Opponent.Keeper;
        UpdateRestart();
        UpdateHumanSelection();
        // Only the taker and the keeper move; a human keeper chooses his dive with the stick.
        if (Restart == RestartKind.Penalty && shooter.Opponent.Human is { } hc) ReadKeeperGuess(hc, hc.Pad.Direction);
        foreach (var p in AllPlayers)
        {
            if (p == Taker || p == keeper) UpdatePlayer(p);
            else
            {
                TickTimers(p);
                p.Vel = Vector2.Zero;
                p.Facing = Vec.NormOr(shooter.OppGoal - p.Pos, p.Facing);
            }
        }
        UpdateBall();

        if (Restart == RestartKind.Penalty) return;   // not struck yet
        CheckPickup();   // the keeper can hold it
        if (!_shootTaken)
        {
            _shootTaken = true;
            _shootFlight = 0f;
            foreach (var p in shooter.Players) p.NoTouch = 10f;   // no follow-ups
        }
        _shootFlight += Dt;
        if (Ball.Owner == keeper && !Ball.InHands) { Ball.Owner = null; Ball.Vel = Vector2.Zero; }

        float goalY = shooter.OppGoal.Y;
        bool overLine = MathF.Abs(Ball.Pos.Y) > HalfLength + Ball.Radius && MathF.Sign(Ball.Pos.Y) == MathF.Sign(goalY);
        if (overLine && MathF.Abs(Ball.Pos.X) < GoalHalfWidth && Ball.Z < GoalHeight)
        {
            ShootResult(true);
            return;
        }
        bool saved = Ball.InHands || (Ball.Owner != null && Ball.Owner.Team != shooter);
        bool dead = overLine || MathF.Abs(Ball.Pos.X) > HalfWidth || _shootFlight > 3f
                    || (_shootFlight > 0.4f && Ball.Speed < 1.5f && !Ball.Airborne)
                    || (_shootFlight > 0.3f && Ball.Vel.Y * MathF.Sign(goalY) < 0f && Ball.Speed > 2f);   // saved, coming back out
        if (saved || dead) ShootResult(false);
    }

    private void SetupShootKick()
    {
        var shooter = Teams[ShootTurn];
        // This kick at the top goal.
        shooter.AttacksUp = true;
        shooter.Opponent.AttacksUp = false;
        var order = shooter.Players.Where(p => !p.IsKeeper)
            .OrderBy(p => p.Slot switch { 9 => 0, 10 => 1, 8 => 2, 7 => 3, 5 => 4, 6 => 5, _ => 10 - p.Slot }).ToArray();
        var taker = order[ShootKicks[ShootTurn] % order.Length];
        foreach (var p in AllPlayers) { p.SetState(PlayerState.Normal); p.NoTouch = p.Stun = 0f; p.FrozenTimer = 0f; }
        Ball.Place(new Vector2(0f, shooter.OppGoal.Y + 11f));
        Ball.LastTouch = null;
        AwardRestart(RestartKind.Penalty, shooter, new Vector2(0f, shooter.OppGoal.Y + 11f), MatchMessage.None);
        Taker = taker;
        _restartTimer = 0f;
        SetupPenalty();
        // The others wait in the centre circle, the keeper who is not involved by the halfway line.
        int i = 0;
        foreach (var p in AllPlayers)
        {
            if (p == taker || p == shooter.Opponent.Keeper) continue;
            float a = MathF.PI * (0.15f + 0.7f * (i++ % 11) / 10f);
            float r = p.Team == shooter ? 7f : 8.5f;
            p.Pos = new Vector2(MathF.Cos(a) * r * (p.Team == Teams[0] ? -1f : 1f), MathF.Sin(a) * 3f - 2f);
            p.Facing = new Vector2(0f, -1f);
        }
        foreach (var t in Teams)
            if (t.Human != null) { t.Human.Reset(); t.Human.KeeperGuess = 0f; t.Human.Controlled = t == shooter ? taker : t.Players.First(p => !p.IsKeeper); }
        _shootTaken = false;
        _shootDone = false;
        Events |= Sfx.Whistle;
    }

    private void ShootResult(bool scored)
    {
        int t = ShootTurn;
        if (scored)
        {
            ShootGoals[t]++;
            ShootResults[t] |= 1 << Math.Min(ShootKicks[t], 30);
            Events |= Sfx.Goal;
            Ball.Vel *= 0.3f;
            BuzzGoal(Teams[t]);
        }
        else
        {
            Events |= Sfx.Save;
            BuzzSave(Teams[1 - t]);
            if (HumanSide(Teams[t]) && !HumanSide(Teams[1 - t])) Haptics |= Haptic.Miss;
        }
        ShootKicks[t]++;
        ClearRestart();
        _shootDone = true;
        _shootWait = 1.6f;
        ShootTurn = 1 - t;
        ShootoutWinner = ShootoutDecided();
    }

    /// <summary>Best of five (stops as soon as one side cannot be caught), then sudden death in pairs.</summary>
    private Team? ShootoutDecided()
    {
        int ka = ShootKicks[0], kb = ShootKicks[1], ga = ShootGoals[0], gb = ShootGoals[1];
        if (ka <= ShootoutRounds && kb <= ShootoutRounds)
        {
            if (ga + (ShootoutRounds - ka) < gb) return Teams[1];
            if (gb + (ShootoutRounds - kb) < ga) return Teams[0];
            if (ka < ShootoutRounds || kb < ShootoutRounds) return null;
        }
        if (ka != kb || ga == gb) return null;
        return ga > gb ? Teams[0] : Teams[1];
    }

    private void EndShootout()
    {
        Phase = MatchPhase.FullTime;
        PhaseTimer = 0f;
        Ball.Owner = null;
        Events |= Sfx.LongWhistle;
        ShowMessage(MatchMessage.FullTime, float.MaxValue);
        StartParty();
    }

    /// <summary>The human defending a penalty: the stick (or a swipe) before the kick picks the dive.</summary>
    private void ReadKeeperGuess(HumanController c, Vector2 dir)
    {
        if (c.Swipe is { } sw) { c.KeeperGuess = MathF.Abs(sw.Dir.X) > 0.3f ? MathF.Sign(sw.Dir.X) : 0f; c.Swipe = null; c.KeeperGuessSet = true; }
        else if (dir.X != 0f) { c.KeeperGuess = MathF.Sign(dir.X); c.KeeperGuessSet = true; }
        else if (c.KeeperGuessSet && c.Pad.Pressed(Buttons.Up)) c.KeeperGuess = 0f;
    }

    /// <summary>A human defends this penalty: returns his dive (-1 left, 0 middle, +1 right), or null.</summary>
    internal float? HumanKeeperGuess(Team defending) => defending.Human is { } c ? c.KeeperGuess : null;

    /// <summary>For the renderer: the human keeper's chosen dive + 2 (1 left, 2 middle, 3 right), 0 if none.</summary>
    public int KeeperGuessCode
    {
        get
        {
            if (Restart != RestartKind.Penalty || RestartTeam is not { } shooter || shooter.Opponent.Human is not { } c) return 0;
            return (int)c.KeeperGuess + 2;
        }
    }

    // ------------------------------------------------------------------ tutorial hooks

    /// <summary>A penalty for <paramref name="shooter"/>, set up at once (HOW TO PLAY).</summary>
    internal void TutorialPenalty(Team shooter)
    {
        var spot = shooter.OppGoal - new Vector2(0f, MathF.Sign(shooter.OppGoal.Y) * 11f);
        Ball.Place(spot);
        AwardRestart(RestartKind.Penalty, shooter, spot, MatchMessage.None);
        _restartTimer = 0f;
        SetupPenalty();
        if (shooter.Human != null) shooter.Human.Controlled = Taker;
    }

    internal void ClearMessage()
    {
        Message = MatchMessage.None;
        _messageTimer = 0f;
    }
}
