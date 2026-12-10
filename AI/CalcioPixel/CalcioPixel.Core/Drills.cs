using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

/// <summary>What TRAINING practises: open play against cones, penalties, or free kicks over a wall.</summary>
public enum TrainingDrill { Match, Penalties, FreeKicks }

/// <summary>
/// The training tabs. Penalties and free kicks come one after another: each attempt ends with a
/// goal, the ball out, the keeper or the wall holding it, or after a few seconds, and the next
/// one is set up (a free kick from a new spot, 18-30 m out, with a four-man wall that stands still).
/// The cones are stacked by the touchline meanwhile.
/// </summary>
public sealed partial class Match
{
    public TrainingDrill Drill { get; private set; }
    /// <summary>Attempts taken in the current drill (the HUD shows goals out of attempts).</summary>
    public int DrillShots { get; private set; }

    private bool _drillSetting;      // AwardRestart is ours: do not treat it as the end of an attempt
    private bool _drillKicked;       // the ball has been struck since the attempt was set up
    private float _drillSince;       // seconds since it was struck
    private readonly List<Player> _drillWall = new();


    private bool InDrill => Training && Drill != TrainingDrill.Match;

    /// <summary>Switches the drill (a tab tap): the score starts again and so does the play.</summary>
    public void SetDrill(TrainingDrill drill)
    {
        if (!Training) return;
        Drill = drill;
        Teams[0].Score = 0;
        DrillShots = 0;
        _gags.Clear();
        ClearRestart();
        Message = MatchMessage.None;
        SetupCones();
        _drillWall.Clear();
        if (drill == TrainingDrill.Match)
        {
            SetupKickOff(Teams[0]);
            return;
        }
        // Cones out of the way, in a row along the touchline of the half we attack.
        var cones = Teams[1].Cones;
        float s = MathF.Sign(Teams[1].OwnGoal.Y);
        for (int i = 0; i < cones.Length; i++)
            cones[i].ConePos = cones[i].Pos = new Vector2(-HalfWidth - 1.6f, Teams[1].OwnGoal.Y - s * (6f + 2.2f * i));
        if (drill == TrainingDrill.FreeKicks)
        {
            // Four of them get up and make the wall.
            _drillWall.AddRange(Teams[1].Roster.Skip(1).Take(4));
            Teams[1].Uncone(_drillWall);
        }
        foreach (var p in AllPlayers) { p.SetState(PlayerState.Normal); p.Vel = Vector2.Zero; p.InHole = false; }
        Phase = MatchPhase.Play;
        PhaseTimer = 0f;
        NextDrillKick();
    }

    private void NextDrillKick()
    {
        _drillKicked = false;
        _drillSince = 0f;
        _drillSetting = true;
        var goal = Teams[1].OwnGoal;
        float s = MathF.Sign(goal.Y);
        Ball.Place(Vector2.Zero);
        Ball.LastTouch = null;
        if (Drill == TrainingDrill.Penalties)
            AwardRestart(RestartKind.Penalty, Teams[0], goal - new Vector2(0f, s * 11f), MatchMessage.None);
        else
        {
            float dist = 18f + 12f * _rng.NextSingle();
            float x = (_rng.NextSingle() * 2f - 1f) * MathF.Min(16f, dist * 0.6f);
            var spot = new Vector2(x, goal.Y - s * MathF.Sqrt(MathF.Max(dist * dist - x * x, 16f * 16f)));
            // Everyone else steps back a little, as they would before a free kick.
            foreach (var p in Teams[0].Players)
                if (!p.IsKeeper) p.Pos = spot + new Vector2((p.Slot - 5) * 3f, -s * 6f);
            AwardRestart(RestartKind.FreeKick, Teams[0], spot, MatchMessage.None);
        }
        _drillSetting = false;
        Teams[0].Human?.SwitchTo(Taker!);
    }

    /// <summary>A restart is about to be given: in a drill it just ends the attempt.</summary>
    private bool DrillSwallowsRestart()
    {
        if (!InDrill || _drillSetting) return false;
        EndDrillAttempt();
        return true;
    }

    private void EndDrillAttempt()
    {
        if (_drillKicked) DrillShots++;
        NextDrillKick();
    }

    /// <summary>Every tick of play in a drill: notice the kick, end the attempt when it is over.</summary>
    private void UpdateDrill()
    {
        if (!InDrill || Phase != MatchPhase.Play) return;
        if (!_drillKicked)
        {
            if (Restart == RestartKind.None) _drillKicked = true;   // the taker has struck it
            return;
        }
        _drillSince += Dt;
        bool held = Ball.Owner?.Team == Teams[1];               // keeper or wall has it
        if ((held && _drillSince > 1.0f) || _drillSince > 4.5f) EndDrillAttempt();
    }

    /// <summary>The wall stands still and faces the ball, after the kick too.</summary>
    private bool HoldDrillWall(Player p)
    {
        if (!InDrill || !_drillWall.Contains(p)) return false;
        p.Vel = Vector2.Zero;
        p.Facing = Vec.NormOr(Ball.Pos - p.Pos, p.Facing);
        return true;
    }
}
