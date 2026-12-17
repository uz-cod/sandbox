using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

/// <summary>How the winners celebrate at the final whistle (one at random, for a few seconds).</summary>
public enum PartyKind { None, Jump, Conga, Plane, Bow }

public sealed partial class Match
{
    /// <summary>How long the winners' celebration lasts; then they just stand there, happy.</summary>
    public const float PartyLength = 6.5f;

    /// <summary>The celebration chosen at the final whistle (None after a draw, in training, or once it is over).</summary>
    public PartyKind Party { get; private set; }

    /// <summary>Where the winners celebrate: the camera watches it while it lasts.</summary>
    /// <summary>
    /// Where the camera looks while the winners celebrate: above them, so the party shows in the lower
    /// part of the screen, clear of the "FULL TIME" panel in the middle.
    /// </summary>
    public Vector2? PartyFocus => Party != PartyKind.None && _partyTime < PartyLength + 1f && _partyLine.Count > 0
        ? _partyLine.Aggregate(Vector2.Zero, (s, p) => s + p.Pos) / _partyLine.Count + new Vector2(0f, PartySign * PartyCameraLead)
        : null;

    /// <summary>
    /// The two ends of the stadium are the teams' terraces ("curve"): the blues behind the top goal, the
    /// reds behind the bottom one (where each defends in the first half). The winners celebrate under theirs.
    /// </summary>
    public const int CurvaTopTeam = 1;

    /// <summary>-1 if the winners' terrace is at the top, +1 at the bottom (0 with no party).</summary>
    public float PartySign { get; private set; }

    /// <summary>1 + the team whose terrace is going wild (a goal just scored, or the winners at the end), 0 if none.</summary>
    public int CheeringCurva =>
        Phase == MatchPhase.GoalScored && _scorer != null && !Training ? _scorer.Team.Id + 1
        : Phase == MatchPhase.FullTime && Winner is { } w && !Training ? w.Id + 1
        : 0;

    private static float CurvaSign(Team t) => t.Id == CurvaTopTeam ? -1f : 1f;

    /// <summary>The losers keep out of the way of the party.</summary>
    private bool InThePartyWay(Player p, out Vector2 away)
    {
        away = p.Pos - _partyCentre;
        if (Party == PartyKind.None || _partyTime > PartyLength || away.LengthSquared() > 11f * 11f) return false;
        away = p.Pos + Vec.NormOr(away, Vector2.UnitX) * 4f;
        return true;
    }

    private const float PartyCameraLead = 8f;

    private Vector2 _partyCentre;
    private float _partyTime, _partyRun;

    /// <summary>Seconds into the celebration proper (0 while they are still running to their terrace).</summary>
    public float PartyTime => _partyTime;   // seconds of celebration (after the run to the terrace), of running
    private PartyKind _forceParty;
    private readonly List<Player> _partyLine = new();

    private Team? Winner => ShootoutWinner ?? (Teams[0].Score == Teams[1].Score ? null : Teams.MaxBy(t => t.Score));

    /// <summary>Final whistle: the winners pick a celebration and a spot for it.</summary>
    private void StartParty()
    {
        Party = PartyKind.None;
        PartySign = 0f;
        _partyTime = _partyRun = 0f;
        _partyLine.Clear();
        if (Training || Winner is not { } w) return;
        if (HumanSide(w) && !HumanSide(w.Opponent)) Haptics |= Haptic.Win;
        Party = _forceParty != PartyKind.None ? _forceParty : (PartyKind)(1 + _rng.Next(4));
        _forceParty = PartyKind.None;
        _partyLine.AddRange(w.Players.Where(p => !p.IsKeeper && p.State != PlayerState.Down).OrderBy(p => p.Number));
        // In front of their own terrace, to one side of the goal, a few metres in from the line.
        PartySign = CurvaSign(w);
        float side = _rng.Next(2) == 0 ? -1f : 1f;
        _partyCentre = new Vector2(side * 13f, PartySign * (PitchHalfLength - 4f));
        foreach (var p in _partyLine) { p.Pose = 0; p.SetState(PlayerState.Normal); }
    }

    /// <summary>
    /// The party's clock: first they all run to their terrace (arms up), and the celebration starts once
    /// most of them are there (or after a few seconds anyway).
    /// </summary>
    private void TickParty()
    {
        if (Party == PartyKind.None || _partyLine.Count == 0) return;
        if (_partyTime > 0f) { _partyTime += Dt; return; }
        _partyRun += Dt;
        int there = _partyLine.Count(p => Vector2.Distance(p.Pos, _partyCentre) < 9f);
        if (there * 10 >= _partyLine.Count * 7 || _partyRun > 7f) _partyTime = Dt;
    }

    /// <summary>One frame of the winners' celebration (the losers trudge about meanwhile).</summary>
    private void StepParty(Player p)
    {
        int i = _partyLine.IndexOf(p);
        if (i < 0 || Party == PartyKind.None) { p.Vel *= 0.9f; return; }
        if (_partyTime <= 0f)
        {
            // The run to the terrace, arms in the air.
            float a = i * MathF.Tau / _partyLine.Count;
            RunTo(p, _partyCentre + new Vector2(MathF.Cos(a) * 3f, MathF.Sin(a) * 2f), Player.HumanRunSpeed);
            if (p.Vel.LengthSquared() > 0.2f) p.Facing = Vector2.Normalize(p.Vel);
            p.State = PlayerState.Celebrating;
            p.Pose = 0;
            return;
        }
        if (_partyTime > PartyLength)
        {
            // Done: they stand and face the crowd.
            p.Pose = 0;
            p.State = PlayerState.Normal;
            p.Vel *= 0.85f;
            return;
        }
        int n = _partyLine.Count;
        Vector2 c = _partyCentre;
        switch (Party)
        {
            case PartyKind.Jump:
            {
                // A huddle: they pile in round the centre, then all jump up and down together.
                float a = i * MathF.Tau / n;
                Vector2 spot = c + new Vector2(MathF.Cos(a) * 1.6f, MathF.Sin(a) * 1.1f);
                Arrive(p, spot, 7f, PartyKind.Jump, (c - p.Pos));
                break;
            }
            case PartyKind.Conga:
            {
                // A conga line: the first one jogs round a loop, each one holds on to the one ahead.
                if (i == 0)
                {
                    float ang = _partyTime * 0.55f;
                    Vector2 spot = c - new Vector2(0f, PartySign * 1.5f) + new Vector2(MathF.Cos(ang) * 7f, MathF.Sin(ang) * 2.5f);
                    RunTo(p, spot, 4.5f);
                }
                else
                {
                    var ahead = _partyLine[i - 1];
                    Vector2 d = ahead.Pos - p.Pos;
                    float dist = d.Length();
                    float speed = Math.Clamp((dist - 0.9f) * 5f, 0f, 7.5f);
                    Steer(p, dist > 1e-3f ? d / dist * speed : Vector2.Zero);
                }
                if (p.Vel.LengthSquared() > 0.2f) p.Facing = Vector2.Normalize(p.Vel);
                p.State = PlayerState.Celebrating;
                p.Pose = (int)PartyKind.Conga;
                break;
            }
            case PartyKind.Plane:
            {
                // Aeroplanes: arms out, each one swooping round his own circle.
                float dirSign = i % 2 == 0 ? 1f : -1f;
                float r = 2.5f + (i % 3) * 0.7f;
                float ang = dirSign * _partyTime * 6f / r + i * 1.7f;
                Vector2 hub = c + new Vector2(((i % 5) - 2f) * 4.5f, -PartySign * (i / 5) * 4.5f);   // rows inwards, off the line
                RunTo(p, hub + new Vector2(MathF.Cos(ang), MathF.Sin(ang)) * r, 7f);
                if (p.Vel.LengthSquared() > 0.2f) p.Facing = Vector2.Normalize(p.Vel);
                p.State = PlayerState.Celebrating;
                p.Pose = (int)PartyKind.Plane;
                break;
            }
            case PartyKind.Bow:
            {
                // In a row facing their terrace, arms up together, then a deep bow.
                Vector2 spot = c + new Vector2((i - (n - 1) / 2f) * 1.5f, 0f);
                Arrive(p, spot, 7f, PartyKind.Bow, new Vector2(0f, PartySign));
                break;
            }
        }
    }

    /// <summary>Run to <paramref name="spot"/>; once there, stand facing <paramref name="face"/> doing <paramref name="pose"/>.</summary>
    private void Arrive(Player p, Vector2 spot, float speed, PartyKind pose, Vector2 face)
    {
        if (Vector2.Distance(p.Pos, spot) > 0.35f && p.Pose == 0)
        {
            RunTo(p, spot, speed);
            if (p.Vel.LengthSquared() > 0.2f) p.Facing = Vector2.Normalize(p.Vel);
            p.State = PlayerState.Normal;
            p.Pose = 0;
            return;
        }
        p.Vel *= 0.6f;
        if (face.LengthSquared() > 0.01f) p.Facing = Vector2.Normalize(face);
        p.State = PlayerState.Celebrating;
        p.Pose = (int)pose;
    }

    /// <summary>
    /// Debug: end the match now with a celebration. "party[:kind][:blue]": kind is jump, conga, plane or
    /// bow (random if left out); the reds win one-nil, or the blues with ":blue".
    /// </summary>
    private void DebugParty(string command)
    {
        var parts = command.Split(':');
        _forceParty = parts.Length > 1 && Enum.TryParse<PartyKind>(parts[1], true, out var pk) ? pk : PartyKind.None;
        var w = parts.Contains("blue") ? Teams[1] : Teams[0];
        if (w.Score <= w.Opponent.Score) w.Score = w.Opponent.Score + 1;
        Half = 2;
        EndHalf();
    }
}
