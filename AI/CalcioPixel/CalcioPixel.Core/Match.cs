using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

public enum MatchPhase { Play, GoalScored, HalfTime, FullTime, Shootout }

public enum RestartKind { None, KickOff, ThrowIn, Corner, GoalKick, FreeKick, Penalty }

/// <summary>
/// On-screen messages. Save, Post and the mishaps (Dog, Burst, RefKo) are no longer shown (sound and pictures
/// say it); they stay so the numbering matches the texts in i18n.js.
/// </summary>
public enum MatchMessage { None, KickOff, Goal, ThrowIn, Corner, GoalKick, HalfTime, FullTime, Save, Post, Foul, Penalty, HoleGoal, Burnt, Stretcher, Dog, Burst, RefKo, ExtraTime, Shootout }

public enum FireState { None, Smoking, Burning }

/// <summary>
/// A hole in the pitch (the HOLES option): it flashes as a warning, opens, then closes over. The ball
/// magically rolls round it; the player you control falls in if he runs over it, and that is a goal
/// for the other side.
/// </summary>
public sealed class Hole
{
    public const float Warning = 2f, Life = 14f;
    public Vector2 Pos;
    public float Radius = 1.5f;
    public float Age;
    public bool Open => Age >= Warning;
    /// <summary>Radius right now: it closes over in its last second.</summary>
    public float CurrentRadius => Radius * Math.Clamp(Life - Age, 0f, 1f);
}

public enum CardKind { None, Yellow, Red }

/// <summary>Sound cues raised during a tick; the host plays them and clears the flags once per rendered frame.</summary>
[Flags]
public enum Sfx
{
    None = 0,
    Kick = 1,
    Whistle = 2,
    Goal = 4,
    Bounce = 8,
    Post = 16,
    Save = 32,
    LongWhistle = 64,
    Tackle = 128,
    Bang = 256,
    Flair = 512,
}

/// <summary>
/// One match: rules, ball physics, team AI and the humans' controls. Everything runs on a fixed
/// 60 Hz tick (<see cref="Dt"/>) so the simulation is deterministic for a given seed and input.
/// </summary>
public sealed partial class Match
{
    public const float Dt = 1f / 60f;
    private const int BallSubsteps = 4;
    private const float RestartDelay = 0.6f;   // the ball keeps rolling out of play this long before it is placed

    private readonly Random _rng, _refRng;
    private Team _firstKickOff;

    /// <param name="humans">0 = CPU vs CPU (attract mode, soak tests), 1 = you vs CPU, 2 = two players.</param>
    public Match(float halfDurationSeconds, int humans, int seed = 0, MatchOptions? options = null)
    {
        _rng = seed == 0 ? new Random() : new Random(seed);
        // Its own stream, so timing the referee KO does not change what a given seed plays.
        _refRng = seed == 0 ? new Random() : new Random(seed * 7919 + 13);
        Options = options ?? new MatchOptions();
        PitchHalfLength = Options.LongPitch ? LongHalfLength : NormalHalfLength;
        HalfLength = PitchHalfLength;
        HalfDuration = Options.Training ? 1e9f : halfDurationSeconds;

        Teams = [new Team(0, "REDS", attacksUp: true), new Team(1, "BLUES", attacksUp: false)];
        Teams[0].Opponent = Teams[1];
        Teams[1].Opponent = Teams[0];
        if (humans >= 1) Teams[0].Human = new HumanController(0);
        if (humans >= 2) Teams[1].Human = new HumanController(1);

        ApplyWeather();
        if (Options.Traits) AssignTraits();
        if (Options.Training) SetupCones();
        _firstKickOff = Options.Training ? Teams[0] : Teams[_rng.Next(2)];
        SetupKickOff(_firstKickOff);
        SetupPeople();
    }

    public MatchOptions Options { get; }
    /// <summary>This match's half length (see <see cref="Pitch.HalfLength"/>).</summary>
    public float PitchHalfLength { get; }
    public bool Training => Options.Training;
    public Weather Weather => Options.Weather;

    /// <summary>Players' speed on this pitch (mud slows everyone down).</summary>
    private float _ground = 1f;
    /// <summary>Mean wind of the match; it gusts round this.</summary>
    private Vector2 _wind;
    /// <summary>Wet ball: keepers hold fewer shots and spill the rest.</summary>
    private bool Wet => Weather == Weather.Rain;

    private void ApplyWeather()
    {
        switch (Weather)
        {
            case Weather.Rain:
                Ball.Friction = 2.6f;     // skids on wet grass
                Ball.Bounce = 0.35f;      // and stays low
                Ball.BounceKeep = 0.95f;
                break;
            case Weather.Mud:
                Ball.Friction = 7.5f;     // stops dead in the puddles
                Ball.Bounce = 0.2f;
                Ball.BounceKeep = 0.6f;
                _ground = 0.92f;
                break;
            case Weather.Wind:
                float a = _rng.NextSingle() * MathF.Tau;
                _wind = new Vector2(MathF.Cos(a), MathF.Sin(a)) * (4f + 3f * _rng.NextSingle());
                Ball.Wind = _wind;
                break;
        }
    }

    /// <summary>Each side gets a striker who hits it harder, a flying winger and a hard man; some keepers are butterfingers.</summary>
    private void AssignTraits()
    {
        foreach (var t in Teams)
        {
            var style = StyleOf(t);
            if (style?.Bombers >= 2) t.Roster[9].Trait = t.Roster[10].Trait = Trait.Bomber;
            else t.Roster[_rng.Next(2) == 0 ? 9 : 10].Trait = Trait.Bomber;
            t.Roster[_rng.Next(2) == 0 ? 5 : 8].Trait = Trait.Winger;
            int[] backs = [2, 3, 6, 7];
            _rng.Shuffle(backs);
            for (int i = 0; i < Math.Clamp(style?.HardMen ?? 1, 1, backs.Length); i++) t.Roster[backs[i]].Trait = Trait.HardMan;
            if (style?.Butterfingers ?? _rng.NextSingle() < 0.35f) t.Keeper.Trait = Trait.Butterfingers;
        }
    }

    /// <summary>The cup side's character for <paramref name="t"/>, or null in a plain match.</summary>
    internal TeamStyle? StyleOf(Team t) => t.Id == 0 ? Options.StyleA : Options.StyleB;

    /// <summary>The player whose speciality is on screen (just got the ball), or null.</summary>
    public Player? TraitPlayer { get; private set; }
    private float _traitTimer;
    private float _elapsed;

    /// <summary>Knocked players run at this fraction of their speed (see <see cref="Player.Hurt"/>).</summary>
    public const float HurtSpeed = 0.82f;
    private float SpeedFactor(Player p) => (p.Trait == Trait.Winger ? 1.1f : 1f) * (p.Hurt > 0f ? HurtSpeed : 1f)
        * (IsHumanControlled(p) ? 1f : SkillOf(p.Team).Pace);

    // ------------------------------------------------------------------ fire ball

    public const float FireSmoke = 1.6f, FireBurn = 6f;
    public FireState Fire { get; private set; }
    private float _fireTimer = 25f;

    private bool Burning => Fire == FireState.Burning;

    /// <summary>The fireball as a mishap: it starts smoking now, burns once, and that is it.</summary>
    private void LightFireBall()
    {
        if (Fire != FireState.None) return;
        Fire = FireState.Smoking;
        _fireTimer = FireSmoke;
    }

    /// <summary>Now and then the ball smokes, then catches fire for a few seconds: whoever touches it is booked.</summary>
    private void UpdateFire()
    {
        if (Restart != RestartKind.None)
        {
            // Out of play: a new ball comes on.
            if (Fire != FireState.None) { Fire = FireState.None; _fireTimer = Options.FireBall ? 15f + 15f * _rng.NextSingle() : float.MaxValue; }
            return;
        }
        if ((_fireTimer -= Dt) > 0f) return;
        switch (Fire)
        {
            case FireState.None:
                Fire = FireState.Smoking;
                _fireTimer = FireSmoke;
                break;
            case FireState.Smoking:
                Fire = FireState.Burning;
                _fireTimer = FireBurn;
                if (Ball.Owner is { } o) Burn(o);   // too slow to get rid of it
                break;
            default:
                Fire = FireState.None;
                _fireTimer = Options.FireBall ? 18f + 17f * _rng.NextSingle() : float.MaxValue;
                break;
        }
    }

    /// <summary>
    /// <paramref name="p"/> touched the burning ball: it jumps off him, he hops about, and the referee
    /// books him (a second yellow is a red; in practice there is no referee).
    /// </summary>
    private void Burn(Player p)
    {
        Vector2 rel = Ball.Vel - p.Vel;
        Vector2 away = Vec.NormOr(Ball.Pos - p.Pos, Vec.NormOr(-rel, p.Facing));
        if (Ball.Owner == p) Ball.Owner = null;
        Ball.InHands = false;
        Ball.Vel = away * (4f + 0.3f * rel.Length()) + Vec.Perp(away) * ((_rng.NextSingle() - 0.5f) * 4f);
        Ball.Vz = 2f;
        Ball.Spin = 0f;
        Ball.IntendedReceiver = null;
        Ball.LastTouch = p;
        Ball.KickId++;
        Ball.Pos = p.Pos + away * 0.8f;
        p.Stun = 0.8f;
        p.NoTouch = 1.5f;
        Events |= Sfx.Tackle;
        ShowMessage(MatchMessage.Burnt, 2f);
        if (Training) return;

        var card = ++p.Yellows >= 2 ? CardKind.Red : CardKind.Yellow;
        if (card == CardKind.Red && p.Team.Players.Length <= 7) card = CardKind.Yellow;
        Card = card;
        if (card == CardKind.Red) Haptics |= Haptic.Boom;
        CardPlayer = p;
        _cardTimer = 3.2f;
        Events |= Sfx.Whistle;
        if (card == CardKind.Red) SendOff(p);
    }

    /// <summary>The red card being shown is a "criminal foul": the police come for him.</summary>
    public bool CardCriminal { get; private set; }

    /// <summary>
    /// Off he goes: about half the time it is a criminal foul and the police take him away,
    /// otherwise he just walks off.
    /// </summary>
    private void SendOff(Player p, bool? criminal = null)
    {
        RemoveFromPlay(p);
        CardCriminal = criminal ?? _rng.NextSingle() < CriminalChance;
        _scenes.Add(new Scene(CardCriminal ? SceneKind.Arrest : SceneKind.WalkOff, p));
    }

    public const float CriminalChance = 0.5f;

    private void RemoveFromPlay(Player p)
    {
        if (TraitPlayer == p) TraitPlayer = null;
        if (p.Team.Human?.Controlled == p) p.Team.Human.Controlled = null;
        if (Ball.IntendedReceiver == p) Ball.IntendedReceiver = null;
        if (Ball.Owner == p) Ball.Owner = null;
        _wall.Remove(p);
        p.Team.SendOff(p);
        p.Vel = Vector2.Zero;
    }

    /// <summary>CPU players keep away from a burning ball (the keeper included: better a goal than a card).</summary>
    private bool AvoidFire(Player p)
    {
        if (!Burning) return false;
        Vector2 d = p.Pos - Ball.Pos;
        float dist = d.Length();
        if (dist > 5f)
        {
            if (p.IsKeeper) return false;
            AiPosition(p);
            return true;
        }
        RunTo(p, Ball.Pos + Vec.NormOr(d, Vec.Perp(Vec.NormOr(Ball.Vel, Vector2.UnitY))) * 6f, Player.AiRunSpeed);
        return true;
    }

    // ------------------------------------------------------------------ holes

    private readonly List<Hole> _holes = new();
    private float _holeTimer = 8f;
    public IReadOnlyList<Hole> Holes => _holes;

    private void UpdateHoles()
    {
        for (int i = _holes.Count - 1; i >= 0; i--)
            if ((_holes[i].Age += Dt) >= Hole.Life) _holes.RemoveAt(i);

        if (Options.Holes && (_holeTimer -= Dt) <= 0f)
        {
            _holeTimer = 10f + 8f * _rng.NextSingle();
            if (_holes.Count < 3) SpawnHole();
        }

        foreach (var h in _holes)
        {
            if (!h.Open) continue;
            float r = h.CurrentRadius;
            foreach (var p in AllPlayers)
            {
                if (p.State is PlayerState.Down) continue;
                Vector2 d = p.Pos - h.Pos;
                float dist = d.Length();
                if (dist > r + 0.3f) continue;
                if (IsHumanControlled(p) && Restart == RestartKind.None && dist < r - 0.25f)
                {
                    FallInHole(p, h);
                    return;
                }
                // Everyone else walks round the rim.
                if (!IsHumanControlled(p)) p.Pos = h.Pos + Vec.NormOr(d, Vector2.UnitX) * (r + 0.3f);
            }
        }
    }

    /// <summary>The ball rolls round the holes as if the rim pushed it away (magic, it is a cartoon).</summary>
    private void DeflectBallFromHoles()
    {
        if (Ball.Owner != null || Ball.Z > 0.4f) return;
        foreach (var h in _holes)
        {
            if (!h.Open) continue;
            float r = h.CurrentRadius + 0.25f;
            Vector2 d = Ball.Pos - h.Pos;
            float dist = d.Length();
            if (dist >= r) continue;
            Vector2 n = Vec.NormOr(d, Vec.Perp(Vec.NormOr(Ball.Vel, Vector2.UnitY)));
            Ball.Pos = h.Pos + n * r;
            float vn = Vector2.Dot(Ball.Vel, n);
            if (vn < 0f) Ball.Vel -= vn * n;   // keep only the speed along the rim: it curls round
        }
    }

    private void FallInHole(Player p, Hole h)
    {
        p.InHole = true;
        p.Pos = h.Pos;
        p.Vel = Vector2.Zero;
        p.SetState(PlayerState.Down);
        if (Ball.Owner == p)
        {
            Ball.Owner = null;
            Ball.Pos = h.Pos + Vec.NormOr(p.Facing, Vector2.UnitY) * (h.CurrentRadius + 0.4f);
            Ball.Vel = Vec.NormOr(p.Facing, Vector2.UnitY) * 3f;
        }
        Ball.LastTouch = null;
        ScoreGoal(p.Team.Opponent);
        ShowMessage(MatchMessage.HoleGoal, 3.0f);
    }

    private void SpawnHole()
    {
        for (int tries = 0; tries < 20; tries++)
        {
            var at = new Vector2((_rng.NextSingle() * 2f - 1f) * (HalfWidth - 4f), (_rng.NextSingle() * 2f - 1f) * (HalfLength - BoxDepth - 3f));
            if (at.Length() < CentreCircle + 2f || Vector2.Distance(at, Ball.Pos) < 8f) continue;
            if (_holes.Any(h => Vector2.Distance(h.Pos, at) < 8f)) continue;
            _holes.Add(new Hole { Pos = at });
            return;
        }
    }

    /// <summary>CPU players steer round the holes rather than bump along the rim.</summary>
    private void AvoidHoles(Player p)
    {
        foreach (var h in _holes)
        {
            Vector2 d = h.Pos - p.Pos;
            float dist = d.Length();
            if (dist > h.Radius + 4f || dist < 1e-3f) continue;
            float ahead = Vector2.Dot(Vec.NormOr(p.Vel, p.Facing), d / dist);
            if (ahead < 0.2f) continue;
            Vector2 side = Vec.Perp(d / dist);
            if (Vector2.Dot(side, p.Vel) < 0f) side = -side;
            p.Vel = Vec.NormOr(p.Vel + side * (p.Vel.Length() * 1.2f), side) * p.Vel.Length();
        }
    }

    /// <summary>The wind right now: the match's wind with slow gusts.</summary>
    public Vector2 Wind => Ball.Wind;

    public Team[] Teams { get; }
    public Ball Ball { get; } = new();
    public float HalfDuration { get; }

    public MatchPhase Phase { get; private set; }
    public float PhaseTimer { get; private set; }
    public int Half { get; private set; } = 1;
    public float Clock { get; private set; }

    public RestartKind Restart { get; private set; }
    public Team? RestartTeam { get; private set; }
    public Vector2 RestartSpot { get; private set; }
    public Player? Taker { get; private set; }
    public bool RestartLocked { get; private set; }
    private float _restartTimer;

    /// <summary>Index + 1 of the human who has the ball on a set piece and has not taken it yet (0 = none).</summary>
    public int HumanToTakeRestart =>
        Restart != RestartKind.None && RestartLocked && _restartTimer > 1.5f && Taker is { } t && IsHumanControlled(t)
            ? t.Team.Human!.Index + 1
            : 0;

    public MatchMessage Message { get; private set; }
    private float _messageTimer;

    /// <summary>The last card shown, for the HUD (cleared after a few seconds).</summary>
    public CardKind Card { get; private set; }
    public Player? CardPlayer { get; private set; }
    private float _cardTimer;
    public int Fouls;

    /// <summary>Defenders in the wall for the current free kick, and where each one stands.</summary>
    private readonly Dictionary<Player, Vector2> _wall = new();
    private Player? _scorer;

    public Sfx Events;

    public IEnumerable<Player> AllPlayers => Teams[0].Players.Concat(Teams[1].Players);

    /// <summary>Match minute shown on the scoreboard (0-90).</summary>
    public int Minute => Half <= 2
        ? (int)(Math.Min(Clock / HalfDuration, 1f) * 45f) + (Half == 2 ? 45 : 0)
        : (int)(Math.Min(Clock / CurrentHalfDuration, 1f) * 15f) + (Half == 3 ? 90 : 105);

    /// <summary>
    /// Touch controls: a swipe by human <paramref name="human"/> (0 or 1). With the ball it is a shot in
    /// exactly that direction, harder the faster the swipe (<paramref name="power"/> 0-1); a curved
    /// swipe (<paramref name="curl"/> -1..1, positive = bends towards Perp(dir)) sets the ball off to the
    /// other side and spins it back, so it follows the curve drawn with the finger. Without the ball it
    /// is a fire press facing that way: volley or header, slide tackle, or change of player.
    /// </summary>
    public void QueueSwipe(int human, Vector2 dir, float power, float curl)
    {
        var c = Teams[human].Human;
        if (c == null || dir == Vector2.Zero) return;
        c.Swipe = (Vector2.Normalize(dir), Math.Clamp(power, 0f, 1f), Math.Clamp(curl, -1f, 1f));
        c.SwipeAge = 0f;
    }

    public void PrimeInput(Buttons p1, Buttons p2)
    {
        Teams[0].Human?.Pad.Prime(p1);
        Teams[1].Human?.Pad.Prime(p2);
    }

    // ------------------------------------------------------------------ tick

    public void Step(Buttons p1, Buttons p2)
    {
        HalfLength = PitchHalfLength;
        Teams[0].Human?.Pad.Push(p1);
        Teams[1].Human?.Pad.Push(p2);

        if (_messageTimer > 0f && (_messageTimer -= Dt) <= 0f && Phase != MatchPhase.FullTime)
            Message = MatchMessage.None;
        _elapsed += Dt;
        if (_traitTimer > 0f && (_traitTimer -= Dt) <= 0f) TraitPlayer = null;
        if (_cardTimer > 0f && (_cardTimer -= Dt) <= 0f)
        {
            Card = CardKind.None;
            CardPlayer = null;
        }

        PhaseTimer += Dt;
        TickFlair();
        switch (Phase)
        {
            case MatchPhase.Play: StepPlay(); break;
            case MatchPhase.GoalScored: StepGoalScored(); break;
            case MatchPhase.HalfTime: StepHalfTime(); break;
            case MatchPhase.FullTime: StepFullTime(); break;
            case MatchPhase.Shootout: StepShootout(); break;
        }
        UpdatePeople();
        UpdateBurstFuse();
    }

    private void StepPlay()
    {
        if (_scenes.Count > 0) UpdateScenes();
        if (_wind != Vector2.Zero) Ball.Wind = _wind * (0.75f + 0.35f * MathF.Sin(Clock * 0.6f) * MathF.Sin(Clock * 0.23f + 1f));
        UpdateRestart();
        UpdateHumanSelection();
        ComputeChasers();

        foreach (var p in AllPlayers) UpdatePlayer(p);
        ResolveCollisions();
        UpdateBall();
        if (Training) CollideCones();
        UpdateDrill();
        if (Options.Holes || _holes.Count > 0) UpdateHoles();
        if (Options.FireBall || Fire != FireState.None) UpdateFire();

        if (Restart == RestartKind.None && !DogHasBall)   // the ball the dog runs off with is the dog's
        {
            CheckPickup();
            CheckTackles();
            CheckBoundaries();
        }

        if (Phase == MatchPhase.Play && Restart != RestartKind.KickOff && !SceneRunning)
        {
            Clock += Dt;
            CheckEndOfHalf();
        }
    }

    // ------------------------------------------------------------------ restarts

    private void UpdateRestart()
    {
        if (Restart == RestartKind.None) return;
        _restartTimer += Dt;

        // The ball is still rolling out of play: let it go, then place it on the spot.
        if (_restartTimer < 0f) return;
        if (SceneRunning)
        {
            _restartTimer = 0f;   // the referee waits for the stretcher / the police
            return;
        }
        if (RestartLocked) return;

        if (Ball.Pos != RestartSpot || Ball.Owner != null) Ball.Place(RestartSpot);
        if (Restart == RestartKind.Penalty)
        {
            SetupPenalty();
            return;
        }

        var t = Taker!;
        bool arrived = Vector2.Distance(t.Pos, RestartSpot) < 0.6f;
        if (arrived || _restartTimer > 6f)
        {
            // Stand just behind the ball, facing into the pitch.
            Vector2 into = Vec.NormOr(new Vector2(-RestartSpot.X, -RestartSpot.Y * 0.3f), RestartTeam!.OppGoal - RestartSpot);
            if (Restart == RestartKind.ThrowIn) into = Vec.NormOr(new Vector2(-MathF.Sign(RestartSpot.X), 0.25f * MathF.Sign(RestartTeam.OppGoal.Y)), into);
            if (Restart == RestartKind.FreeKick) into = Vec.NormOr(RestartTeam.OppGoal - RestartSpot, into);
            t.Pos = RestartSpot - into * 0.4f;
            t.Vel = Vector2.Zero;
            t.Facing = into;
            t.SetState(PlayerState.Normal);
            Ball.Owner = t;
            RestartLocked = true;
            _restartTimer = 0f;

            // The wall lines up the moment the ball is placed (an arcade referee does not wait).
            foreach (var (p, at) in _wall)
            {
                p.Pos = at;
                p.Vel = Vector2.Zero;
                p.Facing = Vec.NormOr(RestartSpot - at, p.Facing);
                p.SetState(PlayerState.Normal);
            }
        }
    }

    private void AwardRestart(RestartKind kind, Team team, Vector2 spot, MatchMessage msg, bool wall = true)
    {
        if (DrillSwallowsRestart()) return;
        if (Training && team == Teams[1])
        {
            // Practice: every restart is yours. A ball over the goal line comes back as a free kick
            // from 25 m (no wall: the cones are the defence), anything else from the same spot.
            team = Teams[0];
            if (kind == RestartKind.GoalKick)
            {
                kind = RestartKind.FreeKick;
                msg = MatchMessage.Foul;
                spot = new Vector2(Math.Clamp(spot.X * 0.4f, -12f, 12f), Teams[1].OwnGoal.Y - MathF.Sign(Teams[1].OwnGoal.Y) * 25f);
            }
            else if (kind == RestartKind.Corner) kind = RestartKind.ThrowIn;
        }
        Restart = kind;
        RestartTeam = team;
        RestartSpot = spot;
        RestartLocked = false;
        _restartTimer = -RestartDelay;
        Ball.IntendedReceiver = null;
        Ball.Owner = null;
        Ball.InHands = false;

        Taker = kind switch
        {
            RestartKind.GoalKick => team.Keeper,
            RestartKind.Penalty => team.Slot(9).State == PlayerState.Down ? team.Slot(10) : team.Slot(9),
            _ => team.Players.Where(p => !p.IsKeeper && p.State != PlayerState.Down).MinBy(p => Vector2.DistanceSquared(p.Pos, spot))
                 ?? team.Slot(9),
        };

        _wall.Clear();
        if (kind == RestartKind.FreeKick && (!Training || Drill == TrainingDrill.FreeKicks) && wall)
        {
            var def = team.Opponent;
            float dGoal = Vector2.Distance(spot, def.OwnGoal);
            if (dGoal < 32f)
            {
                int n = dGoal < 22f || InDrill ? 4 : 3;
                Vector2 toGoal = Vec.NormOr(def.OwnGoal - spot, Vector2.UnitY);
                // Stand on the line to the near post side of the centre, 9.15 m from the ball.
                Vector2 centre = spot + toGoal * CentreCircle;
                Vector2 side = Vec.Perp(toGoal);
                var men = def.Players.Where(p => !p.IsKeeper).OrderBy(p => Vector2.DistanceSquared(p.Pos, centre)).Take(n).ToArray();
                for (int i = 0; i < men.Length; i++)
                    _wall[men[i]] = centre + side * ((i - (men.Length - 1) * 0.5f) * 0.6f);
            }
        }

        if (msg != MatchMessage.None) ShowMessage(msg, 2f);   // mishaps restart without a caption
        Events |= Sfx.Whistle;
        foreach (var t in Teams) t.Human?.Reset();
    }

    private void ClearRestart()
    {
        Restart = RestartKind.None;
        RestartTeam = null;
        RestartLocked = false;
        Taker = null;
        _wall.Clear();
        foreach (var p in AllPlayers) p.FrozenTimer = 0f;
    }

    /// <summary>
    /// Everyone is put in place at once: taker behind the ball on the spot, keeper on the line, the
    /// rest outside the box and the arc. Nobody moves until the kick.
    /// </summary>
    private void SetupPenalty()
    {
        var team = RestartTeam!;
        var def = team.Opponent;
        float gs = MathF.Sign(def.OwnGoal.Y);   // +1 when the goal is at the bottom
        Vector2 into = new(0f, gs);

        int i = 0;
        var others = AllPlayers.Where(p => p != Taker && p != def.Keeper).ToArray();
        foreach (var p in AllPlayers)
        {
            p.Vel = Vector2.Zero;
            p.SetState(PlayerState.Normal);
            p.Stun = p.NoTouch = 0f;
            if (p == Taker) p.Pos = RestartSpot - into * 0.4f;
            else if (p == def.Keeper) p.Pos = new Vector2(0f, def.OwnGoal.Y - gs * 0.3f);
            else
            {
                float x = -18f + 36f * i / MathF.Max(1, others.Length - 1);
                float back = 21f + (MathF.Abs(x) < 9f ? 1.5f : 0f) + (i % 2) * 1.2f;
                p.Pos = new Vector2(x, def.OwnGoal.Y - gs * back);
                i++;
            }
            p.Facing = p == def.Keeper ? -into : into;
        }

        Ball.Owner = Taker;
        RestartLocked = true;
        _restartTimer = 0f;
    }

    /// <summary>
    /// A foul: free kick where it happened, or a penalty if it was in the offender's box. A tackle from
    /// behind is likely to be booked and can be a straight red; a second yellow is a red.
    /// </summary>
    internal void CommitFoul(Player offender, Player victim, bool fromBehind, CardKind? forceCard = null, bool? criminal = null)
    {
        Fouls++;
        victim.SetState(PlayerState.Down);
        victim.Stun = 0.8f;
        offender.SlideFouled = offender.SlideHit = true;

        float r = _rng.NextSingle();
        // A hard man's reputation goes before him: the referee books him more readily.
        float extra = offender.Trait == Trait.HardMan ? 0.15f : 0f;
        var card = fromBehind
            ? (r < 0.07f ? CardKind.Red : r < 0.07f + 0.45f + extra ? CardKind.Yellow : CardKind.None)
            : (r < 0.15f + extra ? CardKind.Yellow : CardKind.None);
        if (forceCard is { } forced) card = forced;
        if (card == CardKind.Yellow && ++offender.Yellows >= 2) card = CardKind.Red;
        // Never below seven: the match would be abandoned.
        if (card == CardKind.Red && offender.Team.Players.Length <= 7) card = CardKind.Yellow;
        if (card != CardKind.None)
        {
            Card = card;
            if (card == CardKind.Red) Haptics |= Haptic.Boom;
            CardPlayer = offender;
            _cardTimer = 3.2f;
        }

        var team = victim.Team;
        Vector2 spot = new(Math.Clamp(victim.Pos.X, -HalfWidth + 0.5f, HalfWidth - 0.5f),
                           Math.Clamp(victim.Pos.Y, -HalfLength + 0.5f, HalfLength - 0.5f));
        bool penalty = offender.Team.InOwnBox(victim.Pos);
        if (Ball.Owner != null && Ball.Owner.Team != team) Ball.Owner = null;
        if (penalty)
        {
            var goal = offender.Team.OwnGoal;
            AwardRestart(RestartKind.Penalty, team, goal - new Vector2(0f, MathF.Sign(goal.Y) * 11f), MatchMessage.Penalty);
        }
        else AwardRestart(RestartKind.FreeKick, team, spot, MatchMessage.Foul);
        Ball.Vel *= 0.3f;
        _restartTimer = -RestartDelay;

        if (card == CardKind.Red) SendOff(offender, criminal);
        // A nasty one (from behind and booked): he does not get up. Out on a stretcher, and his side
        // plays on a man short.
        // About one in three of those (forced from the debug page): roughly one stretcher a match.
        if (fromBehind && card != CardKind.None && team.Players.Length > 7 && !Training
            && (forceCard != null || _rng.NextSingle() < 0.35f)) Injure(victim);
        // Otherwise he gets up with a knock: a bit slower for a while (8-20 s of play).
        else if (!Training) victim.Hurt = MathF.Max(victim.Hurt, 8f + 12f * _rng.NextSingle());
    }

    // ------------------------------------------------------------------ scenes

    private readonly List<Scene> _scenes = new();
    public IReadOnlyList<Scene> Scenes => _scenes;
    /// <summary>A stretcher or an arrest is still on the spot: the set piece (and the clock) wait for it.</summary>
    public bool SceneRunning => _scenes.Any(s => s.Blocking) || _gags.Any(g => g.Blocking);

    private void Injure(Player victim)
    {
        RemoveFromPlay(victim);
        _scenes.Add(new Scene(SceneKind.Stretcher, victim));
        ShowMessage(MatchMessage.Stretcher, 2.5f);
        if (Taker == victim) Taker = victim.Team.Players.Where(p => !p.IsKeeper).MinBy(p => Vector2.DistanceSquared(p.Pos, RestartSpot)) ?? victim.Team.Keeper;
    }

    /// <summary>Everyone stands back to let the stretcher / the police through.</summary>
    private Vector2 KeepOffScenes(Player p, Vector2 pos)
    {
        foreach (var sc in _scenes)
        {
            if (!sc.Blocking) continue;
            Vector2 away = pos - sc.Spot;
            if (away.Length() < 7f) pos = sc.Spot + Vec.NormOr(away, Vec.NormOr(p.Pos - sc.Spot, Vector2.UnitY)) * 7f;
        }
        foreach (var g in _gags)
        {
            if (!g.Blocking || g.AvoidRadius <= 0f) continue;
            Vector2 away = pos - g.Avoid;
            if (away.Length() < g.AvoidRadius) pos = g.Avoid + Vec.NormOr(away, Vec.NormOr(p.Pos - g.Avoid, Vector2.UnitY)) * g.AvoidRadius;
        }
        return pos;
    }

    private void UpdateScenes()
    {
        for (int i = _scenes.Count - 1; i >= 0; i--)
        {
            _scenes[i].Step(Dt);
            if (_scenes[i].Done)
            {
                if (_scenes[i].Kind == SceneKind.Stretcher) StartSubstitution(_scenes[i].Who);
                _scenes.RemoveAt(i);
            }
        }
    }

    /// <summary>
    /// Practice drill, in the half we attack (distance from the goal line): a slalom down the middle,
    /// two defenders on the edge of the box, two on the wings and one by the near post for crosses.
    /// </summary>
    private static readonly Vector2[] ConeDrill =
    [
        new(-3f, 42.5f), new(3f, 37.5f), new(-3f, 32.5f), new(3f, 27.5f), new(-3f, 22.5f),
        new(-6f, 16.5f), new(6f, 16.5f), new(-20f, 22.5f), new(20f, 22.5f), new(14f, 10.5f),
    ];

    public const float ConeRadius = 0.35f;

    private void SetupCones()
    {
        var goal = Teams[1].OwnGoal;
        float s = MathF.Sign(goal.Y);
        Teams[1].MakeCones(ConeDrill.Select(c => new Vector2(c.X, goal.Y - s * c.Y)).ToArray());
    }

    /// <summary>Players walk round the cones; a ball on the ground (dribbled or loose) bounces off them.</summary>
    private void CollideCones()
    {
        foreach (var c in Teams[1].Cones)
        {
            foreach (var p in AllPlayers)
            {
                Vector2 d = p.Pos - c.Pos;
                float dist = d.Length(), min = ConeRadius + 0.25f;
                if (dist < min && dist > 1e-4f) p.Pos = c.Pos + d / dist * min;
            }

            if (Ball.Z > 0.8f || Ball.InHands) continue;
            Vector2 db = Ball.Pos - c.Pos;
            float bd = db.Length(), bmin = ConeRadius + 0.11f;
            if (bd >= bmin || bd < 1e-4f) continue;
            Vector2 n = db / bd;
            if (Ball.Owner != null)
            {
                // Dribbled into a cone: the ball is knocked off the boot.
                var o = Ball.Owner;
                Ball.Owner = null;
                o.NoTouch = 0.3f;
                Ball.Vel = o.Vel;
            }
            Ball.Pos = c.Pos + n * bmin;
            float vn = Vector2.Dot(Ball.Vel, n);
            if (vn < 0f) Ball.Vel = (Ball.Vel - 2f * vn * n) * 0.6f;
            Ball.Spin *= 0.5f;
            Events |= Sfx.Bounce;
        }
    }

    private void SetupKickOff(Team kicking)
    {
        foreach (var p in AllPlayers) p.InHole = false;
        Phase = MatchPhase.Play;
        PhaseTimer = 0f;
        Ball.Place(Vector2.Zero);
        Ball.LastTouch = null;

        foreach (var t in Teams)
        foreach (var p in t.Players)
        {
            p.Pos = KickOffPosition(p, t == kicking);
            p.Vel = Vector2.Zero;
            p.Facing = Vec.NormOr(t.OppGoal - p.Pos, new(0, -1));
            p.SetState(PlayerState.Normal);
            p.NoTouch = p.Stun = p.HandsTimer = 0f;
            p.Chasing = false;
        }

        var taker = kicking.Slot(9);
        var partner = kicking.Slot(10);
        taker.Pos = new Vector2(0f, kicking.AttacksUp ? 0.5f : -0.5f);
        partner.Pos = new Vector2(kicking.SideX(3f), kicking.AttacksUp ? 1.2f : -1.2f);
        taker.Facing = Vec.NormOr(partner.Pos - taker.Pos, new(1, 0));

        Restart = RestartKind.KickOff;
        RestartTeam = kicking;
        RestartSpot = Vector2.Zero;
        Taker = taker;
        Ball.Owner = taker;
        RestartLocked = true;
        _restartTimer = 0f;

        foreach (var t in Teams)
        {
            t.Human?.Reset();
            if (t.Human != null) t.Human.Controlled = t == kicking ? taker : t.Slot(9);
        }

        ShowMessage(MatchMessage.KickOff, 2f);
        Events |= Sfx.Whistle;

        if (Training)
        {
            // No kick-off in practice: the ball is at your feet and you go.
            ClearRestart();
            Message = MatchMessage.None;
        }
    }

    private static Vector2 KickOffPosition(Player p, bool kicking)
    {
        var t = p.Team;
        float depth = MathF.Min(p.Home.Y * 0.8f, kicking ? 0.47f : 0.44f);
        // Lined up as on a normal pitch, around the centre spot (on the long pitch too); the keeper in goal.
        float y = p.IsKeeper ? t.DepthToY(depth) : (t.AttacksUp ? 1f : -1f) * (NormalHalfLength - depth * 2f * NormalHalfLength);
        var pos = new Vector2(t.SideX(p.Home.X * 26f), y);
        if (!kicking && pos.Length() < CentreCircle + 0.5f)
            pos = Vec.NormOr(pos, new(0, t.AttacksUp ? 1 : -1)) * (CentreCircle + 0.5f);
        return pos;
    }

    // ------------------------------------------------------------------ phases other than play

    private void StepGoalScored()
    {
        if (_scenes.Count > 0) UpdateScenes();
        UpdateBallInNet();
        foreach (var p in AllPlayers)
        {
            TickTimers(p);
            if (p.InHole) continue;
            if (p.Team == _scorer?.Team && !p.IsKeeper)
            {
                if (p == _scorer)
                {
                    var corner = new Vector2(MathF.Sign(p.Pos.X == 0 ? 1 : p.Pos.X) * 26f, p.Team.OppGoal.Y * 0.7f);
                    RunTo(p, corner, 7f);
                    if (Vector2.Distance(p.Pos, corner) < 2f) p.State = PlayerState.Celebrating;
                }
                else
                {
                    RunTo(p, _scorer.Pos, 6.5f);
                    if (Vector2.Distance(p.Pos, _scorer.Pos) < 3f) p.State = PlayerState.Celebrating;
                }
            }
            else
            {
                RunTo(p, KickOffPosition(p, false), 3f);
            }
            Integrate(p);
        }

        if (InDrill)
        {
            if (PhaseTimer > 1.6f) { Phase = MatchPhase.Play; PhaseTimer = 0f; EndDrillAttempt(); }
        }
        else if (PhaseTimer > 3.0f)
            SetupKickOff(Training ? Teams[0] : _scorer?.Team.Opponent ?? _firstKickOff.Opponent);
    }

    private void StepHalfTime()
    {
        foreach (var p in AllPlayers)
        {
            TickTimers(p);
            if (p.State != PlayerState.Normal && p.StateTimer > 0.6f) p.SetState(PlayerState.Normal);
            RunTo(p, KickOffPosition(p, false), 3f);
            Integrate(p);
        }
        UpdateBall();

        if (PhaseTimer > (Half == 1 ? 4f : 3f))
        {
            Half++;
            Clock = 0f;
            _added = -1f;
            foreach (var t in Teams) t.AttacksUp = !t.AttacksUp;
            SetupKickOff(KickOffTeamForHalf(Half));
        }
    }

    private void StepFullTime()
    {
        var winner = Winner;
        TickParty();
        foreach (var p in AllPlayers)
        {
            TickTimers(p);
            if (p.Team == winner && !p.IsKeeper) StepParty(p);
            else
            {
                if (p.State != PlayerState.Normal && p.StateTimer > 0.6f) p.SetState(PlayerState.Normal);
                RunTo(p, InThePartyWay(p, out var away) ? away : new Vector2(p.Pos.X * 0.98f, p.Pos.Y), InThePartyWay(p, out _) ? 4f : 2f);
            }
            Integrate(p);
        }
        UpdateBall();
    }

    private void EndHalf()
    {
        Events |= Sfx.LongWhistle;
        Ball.IntendedReceiver = null;
        _gags.Clear();
        _jackets.Clear();   // picked up at half-time
        _armed = MishapKind.None;
        _burstIn = -1f;
        if (Referee != null) { Referee.Held = false; Referee.State = RefereeState.Normal; }
        if (Ball.Owner != null) { Ball.Owner = null; Ball.InHands = false; }
        ClearRestart();
        foreach (var t in Teams) t.Human?.Reset();
        PhaseTimer = 0f;
        if (Half == 1 || Half == 3)
        {
            Phase = MatchPhase.HalfTime;
            ShowMessage(MatchMessage.HalfTime, Half == 1 ? 4f : 3f);
        }
        else if (Half == 2 && NeedsDecider && Options.StraightToPenalties) StartShootout();   // cup: no extra time
        else if (Half == 2 && NeedsDecider)
        {
            Phase = MatchPhase.HalfTime;   // a short break, then extra time
            ShowMessage(MatchMessage.ExtraTime, 3f);
        }
        else if (Half == 4 && NeedsDecider) StartShootout();
        else
        {
            Phase = MatchPhase.FullTime;
            ShowMessage(MatchMessage.FullTime, float.MaxValue);
            StartParty();
        }
    }

    private void ShowMessage(MatchMessage m, float seconds)
    {
        Message = m;
        _messageTimer = seconds;
    }

    // ------------------------------------------------------------------ ball

    private void UpdateBall()
    {
        Ball.PrevPos = Ball.Pos;
        var o = Ball.Owner;
        if (o != null)
        {
            if (Ball.InHands)
            {
                // A keeper who holds it on (or a dive past) his line has saved it: he steps back onto the
                // pitch with it. Held where he stood, the ball counted as over the line: a corner.
                float lim = HalfLength - KeeperLineMargin;
                if (MathF.Abs(o.Pos.Y) > lim) o.Pos = new Vector2(o.Pos.X, MathF.Sign(o.Pos.Y) * lim);
                Ball.Pos = o.Pos + new Vector2(0f, 0.05f);
                Ball.Z = 1.0f;
            }
            else
            {
                // Glued to the boot. The offset from the feet chases the facing direction quickly, so on
                // a turn the ball swings round the player (a drag-back on a U-turn) instead of
                // teleporting; while running it bobs a few cm with each touch.
                if (Ball.FootOwner != o)
                {
                    Ball.FootOwner = o;
                    Vector2 rel = Ball.Pos - o.Pos;
                    Ball.FootOffset = rel.Length() > 1.5f ? Vec.NormOr(rel, o.Facing) * 1.5f : rel;
                }
                float bob = o.Vel.LengthSquared() > 1f ? 0.09f * MathF.Sin(o.AnimDistance * 2.2f * MathF.PI) : 0f;
                // Turn the offset round the feet (at most ~25 rad/s: a U-turn takes 7-8 ticks) and ease
                // its length towards the touch distance.
                float len = Ball.FootOffset.Length();
                float cur = len > 0.05f ? MathF.Atan2(Ball.FootOffset.Y, Ball.FootOffset.X) : MathF.Atan2(o.Facing.Y, o.Facing.X);
                float diff = MathF.Atan2(o.Facing.Y, o.Facing.X) - cur;
                diff = MathF.IEEERemainder(diff, 2f * MathF.PI);
                float maxTurn = 25f * Dt;
                cur += Math.Clamp(diff, -maxTurn, maxTurn);
                len += (0.4f + bob - len) * (1f - MathF.Exp(-30f * Dt));
                Ball.FootOffset = new Vector2(MathF.Cos(cur), MathF.Sin(cur)) * len;
                Ball.Pos = o.Pos + Ball.FootOffset;
                Ball.Z = 0f;
            }
            Ball.Vel = o.Vel;
            Ball.Vz = 0f;
            Ball.Spin = 0f;
            return;
        }
        Ball.FootOwner = null;

        float h = Dt / BallSubsteps;
        for (int i = 0; i < BallSubsteps; i++)
        {
            Vector2 before = Ball.Pos;
            if (Ball.Integrate(h)) Events |= Sfx.Bounce;
            if (Phase == MatchPhase.Play && Restart == RestartKind.None) CollideGoalFrame(before);
            if (_holes.Count > 0) DeflectBallFromHoles();
            CollideHoardings();
        }
    }

    /// <summary>Advertising boards 5 m outside the lines: the ball thuds into them and drops.</summary>
    private void CollideHoardings()
    {
        const float off = 5f;
        float maxX = HalfWidth + off, maxY = HalfLength + off;
        if (MathF.Abs(Ball.Pos.X) > maxX)
        {
            Ball.Pos = new Vector2(MathF.Sign(Ball.Pos.X) * maxX, Ball.Pos.Y);
            Ball.Vel = new Vector2(-Ball.Vel.X * 0.2f, Ball.Vel.Y * 0.5f);
        }
        if (MathF.Abs(Ball.Pos.Y) > maxY)
        {
            Ball.Pos = new Vector2(Ball.Pos.X, MathF.Sign(Ball.Pos.Y) * maxY);
            Ball.Vel = new Vector2(Ball.Vel.X * 0.5f, -Ball.Vel.Y * 0.2f);
        }
    }

    /// <summary>Posts and crossbar. Returns true on contact.</summary>
    private bool CollideGoalFrame(Vector2 before)
    {
        bool hit = false;
        if (Ball.Z < GoalHeight)
        {
            for (int sy = -1; sy <= 1; sy += 2)
            for (int sx = -1; sx <= 1; sx += 2)
            {
                var post = new Vector2(sx * GoalHalfWidth, sy * HalfLength);
                Vector2 d = Ball.Pos - post;
                float r = Ball.Radius + PostRadius + 0.02f;
                if (d.LengthSquared() >= r * r) continue;
                Vector2 n = Vec.NormOr(d, new(0, -sy));
                Ball.Pos = post + n * (r + 0.01f);
                float vn = Vector2.Dot(Ball.Vel, n);
                if (vn < 0f) Ball.Vel -= 1.6f * vn * n;
                hit = true;
            }
        }

        // Crossbar: the ball crosses the goal line between the posts at the height of the bar.
        float line = HalfLength;
        bool crossed = MathF.Abs(before.Y) <= line && MathF.Abs(Ball.Pos.Y) > line;
        if (crossed && MathF.Abs(Ball.Pos.X) < GoalHalfWidth && MathF.Abs(Ball.Z - GoalHeight) < 0.15f)
        {
            float s = MathF.Sign(Ball.Pos.Y);
            Ball.Pos = new Vector2(Ball.Pos.X, s * (line - 0.05f));
            Ball.Vel = new Vector2(Ball.Vel.X, -Ball.Vel.Y * 0.5f);
            Ball.Vz = MathF.Abs(Ball.Vz) * 0.4f + 1f;
            hit = true;
        }

        if (hit)
        {
            Ball.KickId++;
            Events |= Sfx.Post;
            Haptics |= Haptic.Post;
        }
        return hit;
    }

    private void UpdateBallInNet()
    {
        float h = Dt / BallSubsteps;
        for (int i = 0; i < BallSubsteps; i++)
        {
            Ball.Integrate(h);
            if (MathF.Abs(Ball.Pos.Y) <= HalfLength) continue;
            float s = MathF.Sign(Ball.Pos.Y);
            float back = HalfLength + GoalDepth - 0.15f;
            if (MathF.Abs(Ball.Pos.Y) > back)
            {
                Ball.Pos = new Vector2(Ball.Pos.X, s * back);
                Ball.Vel = new Vector2(Ball.Vel.X * 0.5f, -Ball.Vel.Y * 0.15f);
            }
            float side = GoalHalfWidth - 0.15f;
            if (MathF.Abs(Ball.Pos.X) > side)
            {
                Ball.Pos = new Vector2(MathF.Sign(Ball.Pos.X) * side, Ball.Pos.Y);
                Ball.Vel = new Vector2(-Ball.Vel.X * 0.3f, Ball.Vel.Y);
            }
            if (Ball.Z > GoalHeight - 0.15f)
            {
                Ball.Z = GoalHeight - 0.15f;
                Ball.Vz = -MathF.Abs(Ball.Vz) * 0.3f;
            }
        }
    }

    internal void KickBall(Player by, Vector2 vel, float vz, float spin, Player? receiver)
    {
        if (Burning && Ball.Owner != by)
        {
            Burn(by);   // a header or a volley at a burning ball
            return;
        }
        if (Ball.InHands) Ball.Z = 1.0f;
        Ball.InHands = false;
        Ball.Owner = null;
        Ball.Vel = vel;
        Ball.Vz = vz;
        Ball.Spin = spin;
        Ball.LastTouch = by;
        Ball.IntendedReceiver = receiver;
        Ball.KickId++;
        by.NoTouch = 0.3f;
        Events |= Sfx.Kick;
        // A striker's shot: harder.
        if (by.Trait == Trait.Bomber && receiver == null && vel.LengthSquared() > 21f * 21f) Ball.Vel = vel * 1.12f;
        OnKick(by);
        bool penalty = Restart == RestartKind.Penalty;
        if (Restart != RestartKind.None) ClearRestart();
        if (penalty)
        {
            // The keeper guesses as the ball is struck: left, right or stand still.
            var k = by.Team.Opponent.Keeper;
            int guess = HumanKeeperGuess(k.Team) is { } g ? (int)g : _rng.Next(3) - 1;   // you choose, or he guesses
            if (guess == 0) k.FrozenTimer = 0.7f;
            else
            {
                k.SetState(PlayerState.Diving);
                k.Facing = new Vector2(guess, 0f);
                k.Vel = new Vector2(guess * 7.5f, 0f);
            }
        }
    }

    /// <summary>How far inside his goal line a keeper holding the ball stands, at least, m.</summary>
    public const float KeeperLineMargin = 0.3f;

    private void CheckBoundaries()
    {
        var b = Ball;
        if (MathF.Abs(b.Pos.X) > HalfWidth + Ball.Radius)
        {
            var team = b.LastTouch?.Team.Opponent ?? Teams[0];
            var spot = new Vector2(MathF.Sign(b.Pos.X) * HalfWidth, Math.Clamp(b.Pos.Y, -HalfLength + 1f, HalfLength - 1f));
            DropOwner();
            AwardRestart(RestartKind.ThrowIn, team, spot, MatchMessage.ThrowIn);
            return;
        }

        if (MathF.Abs(b.Pos.Y) <= HalfLength + Ball.Radius) return;

        float end = MathF.Sign(b.Pos.Y);
        var defending = Teams.First(t => MathF.Sign(t.OwnGoal.Y) == end);
        var attacking = defending.Opponent;
        float side = b.Pos.X >= 0f ? 1f : -1f;

        if (MathF.Abs(b.Pos.X) < GoalHalfWidth && b.Z < GoalHeight && b.Owner == null)
        {
            ScoreGoal(attacking);
        }
        else if (b.LastTouch?.Team == defending)
        {
            DropOwner();
            AwardRestart(RestartKind.Corner, attacking, new Vector2(side * (HalfWidth - 0.5f), end * (HalfLength - 0.5f)), MatchMessage.Corner);
        }
        else
        {
            DropOwner();
            AwardRestart(RestartKind.GoalKick, defending, new Vector2(side * 5f, end * (HalfLength - 5.5f)), MatchMessage.GoalKick);
        }
    }

    private void DropOwner()
    {
        Ball.Owner = null;
        Ball.InHands = false;
    }

    private void ScoreGoal(Team team)
    {
        team.Score++;
        _scorer = Ball.LastTouch?.Team == team ? Ball.LastTouch : team.Slot(9);
        Phase = MatchPhase.GoalScored;
        PhaseTimer = 0f;
        Ball.IntendedReceiver = null;
        ClearRestart();
        foreach (var t in Teams) t.Human?.Reset();
        ShowMessage(MatchMessage.Goal, 3.0f);
        Events |= Sfx.Goal | Sfx.Whistle;
        BuzzGoal(team);
        CoachesOnGoal(team);
    }

    // ------------------------------------------------------------------ possession

    private void CheckPickup()
    {
        if (Ball.Owner != null) return;

        Player? best = null;
        float bestD = float.MaxValue;
        foreach (var p in AllPlayers)
        {
            bool diving = p.State == PlayerState.Diving;
            if (p.State != PlayerState.Normal && !diving) continue;
            if (p.NoTouch > 0f || p.Stun > 0f) continue;
            if (p.Team.Human is { FlairArm: > 0f } fc && fc.Controlled == p) continue;   // waiting to strike it

            bool keeperHands = p.IsKeeper && p.Team.InOwnBox(Ball.Pos);
            float reach = keeperHands ? (diving ? 1.7f : 1.05f) : ControlReach(p);
            if (Burning) reach = 0.45f;   // no magnet: only a ball that actually hits you burns you
            float maxZ = keeperHands ? 2.7f : reach > BaseReach ? 1.1f : 0.95f;
            float d = Vector2.Distance(p.Pos, Ball.Pos);
            if (d < reach && Ball.Z < maxZ && d < bestD)
            {
                best = p;
                bestD = d;
            }
        }

        if (best == null)
        {
            TryAiHeaders();
            return;
        }
        if (TryAiFlair(best)) return;   // a CPU striker may hit it first time instead of controlling it
        Gain(best);
    }

    private const float BaseReach = 0.7f;

    /// <summary>
    /// How close the ball must come for <paramref name="p"/> to take it. A "magnet" for whoever should
    /// get it: the man a pass is meant for and the player you control pull in a ball that rolls by
    /// within a step and a half, and team-mates of the passer a little less; opponents need it at their
    /// feet. A ball that is too hot (relative speed) only sticks at the normal reach.
    /// </summary>
    private float ControlReach(Player p)
    {
        if ((Ball.Vel - p.Vel).Length() > 20f) return BaseReach;
        if (Ball.IntendedReceiver == p) return 1.4f;
        if (IsHumanControlled(p)) return 1.3f;
        if (Ball.LastTouch?.Team == p.Team) return 1.0f;
        return 0.8f;
    }

    private void Gain(Player p)
    {
        if (Burning)
        {
            Burn(p);
            return;
        }
        float speed = Ball.Speed;
        if (p.IsKeeper && p.Team.InOwnBox(Ball.Pos))
        {
            if (Ball.KickId != p.SaveRollKick)
            {
                p.SaveRollKick = Ball.KickId;
                bool ownPass = Ball.LastTouch?.Team == p.Team;
                float prob = ownPass ? 1f : Math.Clamp(0.95f - MathF.Max(0f, speed - 16f) * 0.028f - (Ball.Z > 1.9f ? 0.12f : 0f), 0.25f, 0.95f);
                if (Wet && !ownPass) prob -= 0.06f;
                if (p.Trait == Trait.Butterfingers && !ownPass) prob -= 0.12f;
                if (Ball.KickId == _flairKick) prob -= FlairSaveMalus;   // a showpiece is harder to read
                if (Ball.KickId == _freeKick && MathF.Abs(Ball.Pos.X) > FreeKickCornerX) prob -= FreeKickCornerMalus;
                if (Ball.KickId == _curlKick) prob -= CurlSaveMalus;
                if (!ownPass) prob = Math.Clamp(prob + SkillOf(p.Team).Save, 0.15f, 0.97f);
                p.SaveRollOk = _rng.NextSingle() < prob;
            }

            bool fromOpponent = Ball.LastTouch?.Team != p.Team;
            if (p.SaveRollOk)
            {
                Ball.Owner = p;
                Ball.InHands = true;
                Ball.LastTouch = p;
                Ball.IntendedReceiver = null;
                Ball.Spin = 0f;
                p.HandsTimer = 0.9f;
                if (speed > 12f && fromOpponent)
                {
                    Events |= Sfx.Save;
                    BuzzSave(p.Team);
                }
                return;
            }

            p.NoTouch = 0.7f;
            if (_rng.NextSingle() < (Ball.KickId == _flairKick ? FlairParry : 0.5f))
            {
                float away = -MathF.Sign(p.Team.OwnGoal.Y);
                if (Wet || p.Trait == Trait.Butterfingers)
                {
                    // A wet ball (or a butterfingers keeper) slips out of the gloves and drops loose in front of him: a rebound.
                    Ball.Vel = new Vector2((_rng.NextSingle() - 0.5f) * 3f, away * (1.5f + 2f * _rng.NextSingle()));
                    Ball.Vz = 1f;
                }
                else
                {
                    // Parry: push the ball away from goal, out to one side.
                    Ball.Vel = new Vector2((_rng.NextSingle() < 0.5f ? -1f : 1f) * (4f + 5f * _rng.NextSingle()), away * (3f + 4f * _rng.NextSingle()));
                    Ball.Vz = 2.5f;
                }
                Ball.Spin = 0f;
                Ball.LastTouch = p;
                Ball.IntendedReceiver = null;
                Ball.KickId++;
                Events |= Sfx.Save;
                BuzzSave(p.Team);
            }
            return;
        }

        if (speed > 24f && Ball.LastTouch?.Team != p.Team)
        {
            // Too hot to control: it cannons off the player.
            Ball.Vel = -Ball.Vel * 0.25f + Vec.Perp(Vec.NormOr(Ball.Vel, Vector2.UnitY)) * ((_rng.NextSingle() - 0.5f) * 8f);
            Ball.Vz = 1.5f;
            Ball.LastTouch = p;
            Ball.IntendedReceiver = null;
            Ball.KickId++;
            p.NoTouch = 0.35f;
            Events |= Sfx.Bounce;
            return;
        }

        if (p.Team.Human is { } hc && hc.Controlled == p)
        {
            hc.SinceGain = 0f;
            hc.GainFromPass = Ball.LastTouch is { } lt && lt.Team == p.Team && lt != p;
        }
        Ball.Owner = p;
        Ball.LastTouch = p;
        Ball.IntendedReceiver = null;
        Ball.Z = 0f;
        Ball.Vz = 0f;
        Ball.Spin = 0f;
        p.DecisionTimer = (0.15f + 0.2f * _rng.NextSingle()) * SkillOf(p.Team).Think;
        AnnounceTrait(p);
    }

    private void AnnounceTrait(Player p)
    {
        if (p.Trait == Trait.None || _elapsed - p.TraitShownAt < 25f) return;
        p.TraitShownAt = _elapsed;
        TraitPlayer = p;
        _traitTimer = 2.5f;
    }

    private void TryAiHeaders()
    {
        if (Ball.Z < 0.95f || Ball.Z > 2.3f) return;
        foreach (var p in AllPlayers)
        {
            if (p.IsKeeper || IsHumanControlled(p) || p.State != PlayerState.Normal || p.NoTouch > 0f) continue;
            if (Vector2.Distance(p.Pos, Ball.Pos) > 0.85f) continue;

            var goal = p.Team.OppGoal;
            Vector2 dir;
            float speed, vz;
            if (Vector2.Distance(p.Pos, goal) < 18f)
            {
                var aim = new Vector2((_rng.NextSingle() * 2f - 1f) * (GoalHalfWidth - 0.6f), goal.Y);
                dir = Vec.NormOr(aim - p.Pos, Vector2.UnitY);
                speed = 16f;
                vz = 0.5f;
            }
            else
            {
                dir = Vec.Rotate(Vec.NormOr(goal - p.Pos, Vector2.UnitY), (_rng.NextSingle() - 0.5f) * 1.2f);
                speed = 14f;
                vz = 3.5f;
            }
            KickBall(p, dir * speed, vz, 0f, null);
            return;
        }
    }

    private void CheckTackles()
    {
        var o = Ball.Owner;
        if (o == null || Ball.InHands) return;

        foreach (var opp in o.Team.Opponent.Players)
        {
            if (opp.State != PlayerState.Normal || opp.NoTouch > 0f || opp.Stun > 0f) continue;
            if (Vector2.Distance(opp.Pos, Ball.Pos) > 0.6f) continue;

            float chance = IsHumanControlled(opp) ? 0.06f : 0.02f * SkillOf(opp.Team).Tackle;
            if (opp.Trait == Trait.HardMan) chance *= 1.6f;
            if (IsHumanControlled(o)) chance *= 0.7f;
            else chance *= SkillOf(o.Team).Shield;
            if (_rng.NextSingle() >= chance) continue;

            Ball.Owner = null;
            Ball.Vel = opp.Facing * 3f + opp.Vel * 0.6f;
            Ball.LastTouch = opp;
            Ball.IntendedReceiver = null;
            Ball.KickId++;
            o.NoTouch = 0.5f;
            o.Stun = 0.3f;
            Events |= Sfx.Tackle;
            BuzzIfHuman(opp, Haptic.Tackle);   // you nicked it off him
            return;
        }
    }

    // ------------------------------------------------------------------ players

    internal bool IsHumanControlled(Player p) => p.Team.Human?.Controlled == p;

    private void UpdateHumanSelection()
    {
        foreach (var t in Teams)
        {
            var c = t.Human;
            if (c == null) continue;

            c.SinceSwitch += Dt;
            c.SinceGain += Dt;
            if (c.Swipe != null && (c.SwipeAge += Dt) > HumanController.SwipeLifetime) c.Swipe = null;

            // 1) Forced: whoever has the ball, takes the set piece or is receiving your pass.
            Player? want = null;
            if (Ball.Owner?.Team == t) want = Ball.Owner;
            else if (Restart != RestartKind.None && RestartTeam == t) want = Taker;
            else if (Ball.Owner == null && Ball.IntendedReceiver?.Team == t) want = Ball.IntendedReceiver;

            if (want != null && !want.IsKeeper)
            {
                c.SwitchTo(want);
                continue;
            }

            // 2) Automatic: the outfield player best placed to get to the ball (see SwitchCost), with
            //    hysteresis (clearly better, and not too often) so control does not flicker between two
            //    team-mates. Never in the middle of a slide.
            var cur = c.Controlled;
            var owner = Ball.Owner;
            bool turnover = owner != null && owner.Team != t && c.LastBallOwner?.Team != owner.Team;
            c.LastBallOwner = owner ?? c.LastBallOwner;
            if (cur is { State: PlayerState.Sliding or PlayerState.Flair } || c.FlairArm > 0f) continue;
            var best = NearestToBall(t);
            if (cur == null || cur.IsKeeper || cur.State == PlayerState.Down)
            {
                c.SwitchTo(best);
                continue;
            }
            if (best == cur) continue;
            bool defending = Defending(t);
            // Already on top of the ball: about to tackle, leave him be.
            if (defending && Vector2.Distance(cur.Pos, Ball.Pos) < HumanController.TackleLock) continue;
            float interval = turnover ? 0f : defending ? HumanController.DefendSwitchInterval : HumanController.MinSwitchInterval;
            float margin = defending ? HumanController.DefendSwitchMargin : HumanController.SwitchMargin;
            if (c.SinceSwitch >= interval && SwitchCost(best, t) + margin < SwitchCost(cur, t))
                c.SwitchTo(best);
        }
    }

    /// <summary>The other side has the ball, or last touched it and it is loose in our half.</summary>
    private bool Defending(Team t) =>
        Ball.Owner is { } o ? o.Team != t
        : Ball.LastTouch is { } l && l.Team != t && Ball.Pos.Y * t.OwnGoal.Y > 0f;

    /// <summary>
    /// Where a defender should go: not the ball but a little ahead of it, on the carrier's way
    /// (and never past our goal line).
    /// </summary>
    private Vector2 DefendTarget(Team t)
    {
        var o = Ball.Owner;
        if (o == null) return BallTarget();
        Vector2 ahead = Ball.Pos + o.Vel * HumanController.DefendLead;
        float lim = MathF.Abs(t.OwnGoal.Y) - 1f;
        return new Vector2(ahead.X, Math.Clamp(ahead.Y, -lim, lim));
    }

    /// <summary>
    /// How badly placed <paramref name="p"/> is to win the ball, in metres. In attack it is just the distance
    /// to where the ball is going; in defence a player goal-side of the ball (between it and our goal) is
    /// worth more than one who would have to turn round and chase from behind, and one already running
    /// that way a little more.
    /// </summary>
    private float SwitchCost(Player p, Team t)
    {
        if (!Defending(t)) return Vector2.Distance(p.Pos, BallTarget());
        Vector2 target = DefendTarget(t);
        Vector2 to = target - p.Pos;
        float cost = to.Length();
        Vector2 toGoal = Vec.NormOr(t.OwnGoal - Ball.Pos, Vector2.UnitY);
        float goalSide = Vector2.Dot(p.Pos - Ball.Pos, toGoal);
        cost += goalSide < 0f ? MathF.Min(-goalSide, 10f) * 0.7f : -MathF.Min(goalSide, 8f) * 0.3f;
        if (p.Vel.LengthSquared() > 1f && cost > 0.5f)
            cost -= MathF.Max(0f, Vector2.Dot(Vector2.Normalize(p.Vel), to / to.Length())) * 1.5f;
        return cost;
    }

    private Player NearestToBall(Team t) =>
        t.Players.Where(p => !p.IsKeeper && p.State != PlayerState.Down).MinBy(p => SwitchCost(p, t)) ?? t.Slot(9);

    /// <summary>Where players should run to meet the ball.</summary>
    private Vector2 BallTarget()
    {
        if (Ball.Owner != null) return Ball.Pos;
        if (Ball.Airborne) return Ball.LandingPoint();
        float s = Ball.Speed;
        return Ball.Pos + Ball.Vel * MathF.Min(0.6f, s / (2f * Ball.Friction));
    }

    private void ComputeChasers()
    {
        foreach (var p in AllPlayers) p.Chasing = false;
        if (Restart != RestartKind.None || Ball.InHands) return;

        Vector2 target = BallTarget();
        foreach (var t in Teams)
        {
            if (Ball.Owner?.Team == t) continue;

            if (Ball.Owner == null && Ball.IntendedReceiver?.Team == t)
            {
                Ball.IntendedReceiver.Chasing = true;
                continue;
            }

            var ranked = t.Players.Where(p => !p.IsKeeper && p.State == PlayerState.Normal)
                .OrderBy(p => Vector2.DistanceSquared(p.Pos, target)).ToArray();
            int count = Ball.Owner != null && t.YToDepth(Ball.Pos.Y) < 0.35f ? 2 : 1;
            for (int i = 0; i < Math.Min(count, ranked.Length); i++) ranked[i].Chasing = true;

            var k = t.Keeper;
            if (Ball.Owner == null && t.InOwnBox(target) && ranked.Length > 0 &&
                Vector2.Distance(k.Pos, target) < Vector2.Distance(ranked[0].Pos, target))
                k.Chasing = true;
        }
    }

    private void TickTimers(Player p)
    {
        p.NoTouch = MathF.Max(0f, p.NoTouch - Dt);
        p.Stun = MathF.Max(0f, p.Stun - Dt);
        if (p.Hurt > 0f && Phase == MatchPhase.Play) p.Hurt = MathF.Max(0f, p.Hurt - Dt);
        p.StateTimer += Dt;
    }

    private void UpdatePlayer(Player p)
    {
        TickTimers(p);

        switch (p.State)
        {
            case PlayerState.Sliding:
                p.Vel *= 1f - 2.5f * Dt;
                CheckSlideHit(p);
                if (p.StateTimer > 0.45f) p.SetState(PlayerState.Down);
                Integrate(p);
                return;
            case PlayerState.Diving:
                p.Vel *= 1f - 2f * Dt;
                if (p.StateTimer > 0.55f) p.SetState(PlayerState.Down);
                Integrate(p);
                return;
            case PlayerState.Down:
                p.Vel = Vector2.Zero;
                if (p.StateTimer > 0.55f) p.SetState(PlayerState.Normal);
                return;
            case PlayerState.Celebrating:
                p.SetState(PlayerState.Normal);
                break;
            case PlayerState.Flair:
                UpdateFlairPlayer(p);
                return;
        }

        if (p.Stun > 0f)
        {
            p.Vel *= 0.85f;
            Integrate(p);
            return;
        }

        if (SceneRunning && WatchGag(p))
        {
            Integrate(p);
            return;
        }

        if (TakingAnEarful(p))
        {
            Integrate(p);
            return;
        }

        if (p == Taker && !RestartLocked)
        {
            // Walk to the spot; while the ball is still rolling out, just head there at a jog.
            RunTo(p, KeepOffScenes(p, RestartSpot), _restartTimer < 0f || SceneRunning ? 6f : 9.5f);
            Integrate(p);
            return;
        }

        var c = p.Team.Human;
        if (c != null && c.Controlled == p) HumanUpdate(p, c);
        else
        {
            AiUpdate(p);
            if (_holes.Count > 0) AvoidHoles(p);
        }
        Integrate(p);
    }

    private void Integrate(Player p)
    {
        p.Pos += p.Vel * (Dt * _ground * SpeedFactor(p));
        p.Pos = new Vector2(Math.Clamp(p.Pos.X, -HalfWidth - 3f, HalfWidth + 3f), Math.Clamp(p.Pos.Y, -HalfLength - 3f, HalfLength + 3f));
        p.AnimDistance += p.Vel.Length() * Dt;
    }

    private void ResolveCollisions()
    {
        var all = Teams[0].Players.Concat(Teams[1].Players).ToArray();
        const float min = 0.55f;
        for (int i = 0; i < all.Length; i++)
        for (int j = i + 1; j < all.Length; j++)
        {
            Player a = all[i], b = all[j];
            if (a.State is PlayerState.Down or PlayerState.Sliding || b.State is PlayerState.Down or PlayerState.Sliding) continue;
            Vector2 d = b.Pos - a.Pos;
            float dist = d.Length();
            if (dist >= min || dist < 1e-4f) continue;
            Vector2 push = d / dist * (min - dist);
            bool aFixed = a == Taker && RestartLocked, bFixed = b == Taker && RestartLocked;
            if (aFixed) b.Pos += push;
            else if (bFixed) a.Pos -= push;
            else { a.Pos -= push * 0.5f; b.Pos += push * 0.5f; }
        }
    }

    private void Steer(Player p, Vector2 desired, float accel = Player.AiAccel)
    {
        Vector2 dv = desired - p.Vel;
        if (!IsHumanControlled(p)) accel *= SkillOf(p.Team).Accel;
        float max = accel * Dt;
        float l = dv.Length();
        if (l > max) dv *= max / l;
        p.Vel += dv;
        if (!IsHumanControlled(p) && p.Vel.LengthSquared() > 0.36f) p.Facing = Vector2.Normalize(p.Vel);
    }

    private void RunTo(Player p, Vector2 target, float maxSpeed, float accel = Player.AiAccel)
    {
        Vector2 d = target - p.Pos;
        float dist = d.Length();
        float speed = dist < 0.15f ? 0f : dist > 2f ? maxSpeed : maxSpeed * dist / 2f;
        Steer(p, dist > 1e-4f ? d / dist * speed : Vector2.Zero, accel);
    }

    /// <summary>
    /// Where <paramref name="p"/> should stand to take the ball: the point of its path nearest to them
    /// (half a metre towards the ball, to meet it), never past where it stops rolling.
    /// </summary>
    private Vector2 ReceivePoint(Player p)
    {
        if (Ball.KickId == _crossKick && Ball.IntendedReceiver == p && Ball.Airborne) return _crossTarget;   // attack the cross
        if (Ball.Airborne) return Ball.LandingPoint();
        float s = Ball.Speed;
        if (s < 0.5f) return Ball.Pos;
        Vector2 h = Ball.Vel / s;
        float stop = s * s / (2f * Ball.Friction);
        float along = Math.Clamp(Vector2.Dot(p.Pos - Ball.Pos, h) - 0.5f, 0f, stop);
        return Ball.Pos + h * along;
    }

    private void FaceBall(Player p)
    {
        if (p.Vel.LengthSquared() < 1f) p.Facing = Vec.NormOr(Ball.Pos - p.Pos, p.Facing);
    }

    private void StartSlide(Player p, Vector2 dir)
    {
        p.SetState(PlayerState.Sliding);
        p.Facing = Vec.NormOr(dir, p.Facing);
        p.Vel = p.Facing * Player.SlideSpeed;
        p.SlideHit = p.SlideFouled = false;
    }

    private void CheckSlideHit(Player p)
    {
        if (p.SlideHit || Restart != RestartKind.None || Phase != MatchPhase.Play) return;
        Vector2 boot = p.Pos + p.Facing * 0.3f;
        bool ballInReach = Ball.Z <= 0.7f && !Ball.InHands && Ball.Owner?.Team != p.Team && Vector2.Distance(boot, Ball.Pos) <= 0.95f;

        // Man before ball: only when the ball is clearly not there to be won (the dribbler's body is
        // just behind the ball, so brushing it on the way to the ball is fair).
        if (!ballInReach && (Ball.Z > 0.7f || Ball.InHands || Vector2.Distance(boot, Ball.Pos) > 1.5f))
        {
            foreach (var o in p.Team.Opponent.Players)
            {
                if (o.State is PlayerState.Down or PlayerState.Sliding) continue;
                if (Vector2.Distance(boot, o.Pos) > 0.7f) continue;
                CommitFoul(p, o, Vector2.Dot(p.Facing, o.Facing) > 0.5f);
                Events |= Sfx.Tackle;
                return;
            }
            return;
        }
        if (!ballInReach) return;

        var victim = Ball.Owner;
        if (victim != null && Vector2.Dot(p.Facing, victim.Facing) > 0.5f && _rng.NextSingle() < 0.35f)
        {
            // Through the back of the man: the ball was won, but the referee saw it.
            CommitFoul(p, victim, true);
            Events |= Sfx.Tackle;
            return;
        }
        if (victim != null)
        {
            victim.SetState(PlayerState.Down);
            victim.Stun = 0.7f;
            victim.NoTouch = 0.6f;
        }
        KickBall(p, p.Facing * 9f + p.Vel * 0.2f, 0.6f, 0f, null);
        p.NoTouch = 0.2f;
        p.SlideHit = true;
        Events |= Sfx.Tackle;
        BuzzIfHuman(p, Haptic.Tackle);   // a clean slide: the ball won
    }

    // ------------------------------------------------------------------ human control

    private void HumanUpdate(Player p, HumanController c)
    {
        var pad = c.Pad;
        Vector2 dir = pad.Direction;
        bool owns = Ball.Owner == p;
        bool locked = owns && Restart != RestartKind.None && RestartLocked;

        // Aim is what the player faced before this tick: on the release frame the stick may already
        // be moving for aftertouch, and that must bend the shot, not re-aim it.
        Vector2 aim = p.Facing;
        if (dir != Vector2.Zero) p.Facing = dir;
        if (Restart == RestartKind.Penalty && RestartLocked && !owns)
        {
            if (RestartTeam != p.Team) ReadKeeperGuess(c, dir);
            p.Vel = Vector2.Zero;
            return;
        }
        // Assisted reception: control jumps to the man your pass is meant for, but your stick is still
        // where it was for the pass (or let go). Until you move it somewhere else, he goes to meet the
        // ball on its path instead of stopping dead or running away along the line of the pass.
        bool autoReceive = !owns && Ball.Owner == null && Ball.IntendedReceiver == p && (dir == Vector2.Zero || dir == c.SwitchDir)
                           && p.State == PlayerState.Normal;
        if (locked) p.Vel = Vector2.Zero;
        else if (autoReceive)
        {
            RunTo(p, ReceivePoint(p), Player.HumanRunSpeed, Player.HumanAccel);
            p.Facing = Vec.NormOr(Ball.Pos - p.Pos, p.Facing);
        }
        else Steer(p, dir * (owns ? Player.HumanDribbleSpeed : Player.HumanRunSpeed), Player.HumanAccel);

        if (c.AftertouchTimer > 0f)
        {
            c.AftertouchTimer -= Dt;
            if (Ball.Owner == null && Ball.KickId == c.AftertouchKick) ApplyAftertouch(c, dir);
            else c.AftertouchTimer = 0f;
        }

        UpdateFlairArm(p, c);
        if (p.State == PlayerState.Flair) return;

        if (c.Swipe is { } sw && p.State == PlayerState.Normal)
        {
            c.Swipe = null;
            if (owns && TryFirstTimeAfterGain(p, c, sw.Dir)) return;
            if (owns && !Ball.InHands)
            {
                c.Charging = false;
                float charge = HumanController.TapTime + sw.Power * (HumanController.MaxCharge - HumanController.TapTime);
                // Set off to the outside of the curve; the spin brings it back round.
                Vector2 shotAim = Vec.NormOr(sw.Dir - Vec.Perp(sw.Dir) * (sw.Curl * 0.28f), sw.Dir);
                int kick = Ball.KickId;
                HumanKick(p, c, charge, shotAim, exactAim: true);
                if (Ball.KickId != kick && Ball.Owner == null) Ball.Spin = sw.Curl * Ball.MaxSpin;
                return;
            }
            p.Facing = sw.Dir;
            if (FirePressed(p, c, owns)) return;
        }

        if (pad.Pressed(Buttons.Fire) && FirePressed(p, c, owns)) return;

        if (!c.Charging) return;
        if (Ball.Owner != p)
        {
            c.Charging = false;
            return;
        }
        if (pad.Held(Buttons.Fire)) c.ChargeTime += Dt;
        if (!pad.Held(Buttons.Fire) || c.ChargeTime >= HumanController.MaxCharge)
        {
            float charge = c.ChargeTime;
            c.Charging = false;
            HumanKick(p, c, charge, pad.Held(Buttons.Fire) ? p.Facing : aim);
        }
    }

    /// <summary>Fire pressed (or a swipe without the ball). Returns true if control moved to another player.</summary>
    private bool FirePressed(Player p, HumanController c, bool owns)
    {
        if (owns && !Ball.InHands)
        {
            c.Charging = true;
            c.ChargeTime = 0f;
        }
        else if (!owns && TryFlair(p, c, p.Facing)) { }
        else if (!owns && Ball.Owner == null && TryVolley(p, c)) { }
        else if (!owns && Vector2.Distance(p.Pos, Ball.Pos) > HumanController.ManualSwitchDistance)
        {
            // Too far for a tackle: hand control to the team-mate nearest the ball instead.
            var nearest = NearestToBall(p.Team);
            if (nearest != p)
            {
                c.SwitchTo(nearest);
                return true;
            }
        }
        else if (!owns && Restart == RestartKind.None && p.State == PlayerState.Normal)
        {
            StartSlide(p, p.Facing);
        }
        return false;
    }

    /// <summary>
    /// Aftertouch: for half a second after a kick the stick bends the ball. Sideways relative to the
    /// kick adds curl; pulling back lifts it, pushing forward keeps it down.
    /// </summary>
    private void ApplyAftertouch(HumanController c, Vector2 dir)
    {
        if (dir == Vector2.Zero) return;
        Vector2 fwd = c.KickDir;
        Vector2 right = Vec.Perp(fwd);
        float lat = Vector2.Dot(dir, right);
        float along = Vector2.Dot(dir, fwd);
        Ball.Spin = Math.Clamp(Ball.Spin + lat * 6.5f * Dt, -Ball.MaxSpin, Ball.MaxSpin);
        if (Ball.Airborne) Ball.Vz += -along * 8f * Dt;
    }

    private void ArmAftertouch(HumanController c, Vector2 dir)
    {
        c.AftertouchTimer = HumanController.AftertouchWindow;
        c.AftertouchKick = Ball.KickId;
        c.KickDir = dir;
    }

    private bool TryVolley(Player p, HumanController c)
    {
        if (Restart != RestartKind.None || p.NoTouch > 0f || p.State != PlayerState.Normal) return false;
        if (Vector2.Distance(p.Pos, Ball.Pos) > 1.2f || Ball.Z > 2.4f) return false;

        Vector2 dir = Vec.NormOr(p.Facing, Vec.NormOr(p.Team.OppGoal - p.Pos, Vector2.UnitY));
        bool header = Ball.Z > 0.9f;
        KickBall(p, dir * (header ? 17f : 25f), header ? 1.5f : 2.5f, 0f, null);
        ArmAftertouch(c, dir);
        return true;
    }

    /// <param name="exactAim">A touch swipe: aim is a free direction, not one of the 8 stick directions.</param>
    private void HumanKick(Player p, HumanController c, float charge, Vector2 aim, bool exactAim = false)
    {
        Vector2 dir = aim;
        p.Facing = aim;
        bool tap = charge < HumanController.TapTime;
        float pw = Math.Clamp((charge - HumanController.TapTime) / (HumanController.MaxCharge - HumanController.TapTime), 0f, 1f);

        if (Restart == RestartKind.Penalty)
        {
            // The stick picks the side: straight = down the middle, left/right = towards that post.
            var goal = p.Team.OppGoal;
            // Stick: straight = middle, left/right = towards that post. Swipe: where the line of the swipe
            // meets the goal line (so a careless one can go wide).
            float tx = exactAim
                ? Math.Clamp(Ball.Pos.X + aim.X / MathF.Max(MathF.Abs(aim.Y), 0.05f) * MathF.Abs(goal.Y - Ball.Pos.Y), -4.5f, 4.5f)
                : Math.Clamp(aim.X * 2.9f, -2.9f, 2.9f);
            var target = new Vector2(tx, goal.Y);
            dir = Vec.NormOr(target - Ball.Pos, Vector2.UnitY);
            if (tap) KickBall(p, dir * 19f, 0.8f, 0f, null);
            else KickBall(p, dir * (22f + 10f * pw), 1f + 4f * pw, 0f, null);
            ArmAftertouch(c, dir);
            return;
        }

        if (Restart == RestartKind.FreeKick && !tap && Vector2.Distance(p.Pos, p.Team.OppGoal) < 35f)
        {
            // Direct free kick: up and over the wall (it heads anything up to 2.3 m) and down under
            // the bar, from any distance. The swipe's power is the pace and how high it crosses the
            // line; aftertouch bends it round or dips it. (A fixed lift used to send hard ones over
            // the bar and soft ones into the wall: 0-4% scored, now about 20-25%.)
            var goalPoint = new Vector2(Ball.Pos.X + dir.X / MathF.Max(MathF.Abs(dir.Y), 0.2f) * MathF.Abs(p.Team.OppGoal.Y - Ball.Pos.Y), p.Team.OppGoal.Y);
            var (speed, lift) = FreeKickFlight(Vector2.Distance(Ball.Pos, goalPoint), pw);
            KickBall(p, dir * speed, lift, 0f, null);
            _freeKick = Ball.KickId;
            ArmAftertouch(c, dir);
            return;
        }

        if (Restart != RestartKind.None)
        {
            bool throwIn = Restart == RestartKind.ThrowIn;
            if (tap)
            {
                var mate = FindHumanPass(p, dir, throwIn ? 22f : 35f);
                if (mate != null) ExecutePass(p, mate, false);
                else KickBall(p, dir * 12f, throwIn ? 2f : 0f, 0f, null);
            }
            else
            {
                float speed = throwIn ? 11f + 5f * pw : 14f + 12f * pw;
                float vz = throwIn ? 3f + 2f * pw : 4f + 6f * pw;
                KickBall(p, dir * speed, vz, 0f, null);
            }
            ArmAftertouch(c, dir);
            return;
        }

        if (tap)
        {
            var mate = FindHumanPass(p, dir, 40f);
            if (mate != null && IsCross(p, mate)) Cross(p, mate);
            else if (mate != null) ExecutePass(p, mate, false);
            else KickBall(p, dir * 13f, 0f, 0f, null);
        }
        else if (LongBallMate(p, dir) is { } target)
        {
            LongBall(p, target);   // a big hoof from the back: a soft long ball to a man up the pitch instead
            return;
        }
        else
        {
            float speed = 22f + 14f * pw, vz = 1.0f + 6.0f * pw;
            dir = AssistShot(p, dir, pw, speed, exactAim, ref vz);
            KickBall(p, dir * speed, vz, 0f, null);
        }
        ArmAftertouch(c, dir);
    }

    private int _freeKick = -1;   // KickId of the last direct free kick struck by a human

    /// <summary>
    /// A direct free kick placed this far from the middle of the goal (the posts are at 3.66 m) is
    /// that much harder for the keeper to hold: over the wall it comes slowly, and without this he
    /// caught nine in ten.
    /// </summary>
    public const float FreeKickCornerX = 2.2f, FreeKickCornerMalus = 0.4f;

    /// <summary>Height a free kick must pass the wall at: above any header (they reach 2.3 m).</summary>
    public const float WallClear = 2.45f;

    /// <summary>
    /// The upward speed that brings a ball struck at <paramref name="speed"/> down to
    /// <paramref name="atGoal"/> metres high <paramref name="dist"/> metres away (gravity and air drag as
    /// in flight, no spin or wind), but never one that would not clear the wall.
    /// </summary>
    /// <summary>
    /// A direct free kick from <paramref name="dist"/> metres at swipe power <paramref name="pw"/>: pace
    /// 18-28 m/s, crossing the line from 1.1 m (soft) to 1.9 m (hard: under the bar, crossbar included),
    /// over the wall. Close in, a
    /// ball struck too hard cannot drop under the bar after clearing the wall, so the pace is eased
    /// until it can (the top speeds come from 25 m or more).
    /// </summary>
    internal static (float speed, float lift) FreeKickFlight(float dist, float pw)
    {
        float atGoal = 1.1f + 0.8f * pw;
        for (float speed = 18f + 10f * pw; ; speed -= 0.5f)
        {
            float vz = FreeKickLift(dist, speed, atGoal);
            if (speed <= 15f || FreeKickHeight(dist, speed, vz) <= atGoal + 0.15f) return (speed, vz);
        }
    }

    private static float FreeKickHeight(float dist, float speed, float vz)
    {
        var b = new Ball();
        b.Place(Vector2.Zero);
        b.Vel = new Vector2(0f, speed);
        b.Vz = vz;
        for (int i = 0; i < 400; i++)
        {
            b.Integrate(Dt);
            if (b.Pos.Y >= dist) return b.Z;
            if (!b.Airborne && i > 3) return -1f;
        }
        return -1f;
    }

    internal static float FreeKickLift(float dist, float speed, float atGoal)
    {
        static (float wall, float end) Fly(float dist, float speed, float vz)
        {
            var b = new Ball();
            b.Place(Vector2.Zero);
            b.Vel = new Vector2(0f, speed);
            b.Vz = vz;
            float wall = 0f;
            for (int i = 0; i < 400; i++)
            {
                b.Integrate(Dt);
                if (b.Pos.Y < Pitch.CentreCircle) wall = b.Z;
                if (b.Pos.Y >= dist) return (wall, b.Z);
                if (!b.Airborne && i > 3) return (wall, -1f);   // came down short
            }
            return (wall, -1f);
        }
        float lo = 0.5f, hi = 14f;
        for (int k = 0; k < 18; k++)
        {
            float mid = (lo + hi) / 2f;
            // Too low at the line (or down short) when the lift is too little; too high when too much.
            var (_, end) = Fly(dist, speed, mid);
            if (end < atGoal) lo = mid; else hi = mid;
        }
        float vz = (lo + hi) / 2f;
        while (vz < 14f && Fly(dist, speed, vz).wall < WallClear) vz += 0.1f;
        return vz;
    }

    public const float AssistRange = 38f;        // m from goal: closer than this a good shot gets help
    public const float AssistMinPower = 0.3f;    // below it no help; full help from AssistFullPower
    public const float AssistFullPower = 0.55f;

    /// <summary>
    /// Shooting help for a human's open-play shot with decent power, roughly towards goal: the aim is
    /// pulled inside the posts (fully with the 8-way stick, which cannot aim finer; partly with a swipe,
    /// which can) and the lift is capped so the ball arrives under the bar. Aftertouch still bends or
    /// lifts it afterwards, and the keeper still has to be beaten.
    /// </summary>
    private Vector2 AssistShot(Player p, Vector2 dir, float pw, float speed, bool exactAim, ref float vz)
    {
        Vector2 from = Ball.Pos, goal = p.Team.OppGoal;
        float dy = goal.Y - from.Y;
        if (pw < AssistMinPower || MathF.Abs(dy) > AssistRange || MathF.Abs(dy) < 1f) return dir;
        if (MathF.Sign(dir.Y) != MathF.Sign(dy) || MathF.Abs(dir.Y) < 0.3f) return dir;   // not towards goal
        var toGoal = Vector2.Normalize(goal - from);
        if (Vector2.Dot(dir, toGoal) < 0.6f) return dir;   // more than ~53 degrees off: a pass or a clearance

        float hitX = from.X + dir.X * (dy / dir.Y);
        const float inner = Pitch.GoalHalfWidth - 0.7f;
        float targetX = Math.Clamp(hitX, -inner, inner);
        float k = Math.Clamp((pw - AssistMinPower) / (AssistFullPower - AssistMinPower), 0f, 1f)
                  * (exactAim ? 0.6f : 1f)
                  * Math.Clamp((AssistRange - MathF.Abs(dy)) / 8f, 0f, 1f);   // fades in over the last 8 m
        float x = hitX + (targetX - hitX) * k;
        var aimed = Vec.NormOr(new Vector2(x, goal.Y) - from, dir);

        // Under the bar: height at the goal line at most 2.1 m (drag ignored: it only lowers it).
        float dist = Vector2.Distance(from, new Vector2(x, goal.Y));
        float t = dist / speed;
        float cap = (2.1f + 0.5f * Ball.Gravity * t * t) / t;
        vz = MathF.Min(vz, MathF.Max(cap, 0.5f) * k + vz * (1f - k));
        return aimed;
    }

    // ------------------------------------------------------------------ AI

    private void AiUpdate(Player p)
    {
        if (HoldDrillWall(p)) return;
        if (Ball.Owner != p && AvoidFire(p)) return;
        if (Fire == FireState.Smoking && Ball.Owner == p && Restart == RestartKind.None)
        {
            // It is smoking: get rid of it!
            var mate = FindPass(p, null, 40f, out _);
            if (mate != null) ExecutePass(p, mate, false);
            else KickBall(p, Vec.NormOr(p.Team.OppGoal - p.Pos, p.Facing) * 16f, 1f, 0f, null);
            return;
        }
        if (p.IsKeeper)
        {
            KeeperAi(p);
            return;
        }

        if (Ball.Owner == p)
        {
            if (Restart != RestartKind.None) AiTakeRestart(p);
            else AiWithBall(p);
            return;
        }

        if (TryAiFlair(p)) return;
        if (p.Chasing && Phase == MatchPhase.Play) AiChase(p);
        else AiPosition(p);
    }

    private void AiChase(Player p)
    {
        Vector2 target = BallTarget();
        var owner = Ball.Owner;
        if (owner != null)
        {
            // Get goal-side of the man on the ball.
            target = Ball.Pos + Vec.NormOr(p.Team.OwnGoal - Ball.Pos, Vector2.Zero) * 0.3f;
            float d = Vector2.Distance(p.Pos, Ball.Pos);
            bool behind = Vector2.Dot(Vec.NormOr(Ball.Pos - p.Pos, p.Facing), owner.Facing) > 0.5f;
            if (d < 1.8f && d > 0.7f && !Ball.InHands && _rng.NextSingle() < (behind ? 0.001f : 0.012f) * (p.Trait == Trait.HardMan ? 3f : 1f) * SkillOf(p.Team).Tackle)
            {
                StartSlide(p, Ball.Pos - p.Pos);
                return;
            }
        }
        RunTo(p, target, Player.AiRunSpeed);
    }

    private Vector2 TargetPosition(Player p)
    {
        var t = p.Team;
        // Until the kick-off is taken everyone stays in their own half (and out of the circle).
        if (Restart == RestartKind.KickOff) return KickOffPosition(p, t == RestartTeam);
        if (Restart == RestartKind.Penalty && RestartLocked) return p.Pos;
        if (Restart == RestartKind.FreeKick && _wall.TryGetValue(p, out var wallPos)) return wallPos;

        Vector2 ballPos = Restart != RestartKind.None ? RestartSpot : Ball.Pos;
        bool inPossession = Ball.Owner?.Team == t || (Restart != RestartKind.None && RestartTeam == t)
                            || (Ball.Owner == null && Ball.LastTouch?.Team == t);
        float ballDepth = Math.Clamp(t.YToDepth(ballPos.Y), 0f, 1f);

        float depth = p.Home.Y * 0.6f + ballDepth * 0.5f - 0.12f + (inPossession ? 0.1f : -0.06f);
        if (!inPossession && p.Home.Y < 0.3f) depth = MathF.Min(depth, ballDepth - 0.03f);
        depth = Math.Clamp(depth, 0.04f, 0.9f);
        if (PitchHalfLength > NormalHalfLength)
        {
            // Long pitch: the team keeps the shape it would have on a normal one, as a block that
            // travels with the ball (otherwise the lines would be a hundred metres apart).
            const float n = 2f * NormalHalfLength;
            float len = 2f * PitchHalfLength, b = ballDepth * len;
            float m = b + (p.Home.Y * 0.6f - 0.37f + (inPossession ? 0.1f : -0.06f)) * n;
            if (!inPossession && p.Home.Y < 0.3f) m = MathF.Min(m, b - 0.03f * n);
            depth = Math.Clamp(m, 0.04f * n, len - 0.1f * n) / len;
        }

        float x = Math.Clamp(t.SideX(p.Home.X * 26f) + ballPos.X * 0.35f, -HalfWidth + 2f, HalfWidth - 2f);
        var pos = new Vector2(x, t.DepthToY(depth));
        // A team-mate on the ball in open play: get free and show for the pass.
        if (Restart == RestartKind.None && Ball.Owner is { } carrier && carrier.Team == t && carrier != p && !p.IsKeeper && !Ball.InHands)
            pos = SupportSpot(p, pos, carrier);

        pos = KeepOffScenes(p, pos);

        if (Restart != RestartKind.None && RestartTeam != t)
        {
            float keepOff = Restart is RestartKind.Corner or RestartKind.FreeKick ? CentreCircle : 6f;
            Vector2 away = pos - RestartSpot;
            if (away.Length() < keepOff) pos = RestartSpot + Vec.NormOr(away, Vec.NormOr(-RestartSpot, Vector2.UnitY)) * keepOff;
        }
        return pos;
    }

    private void AiPosition(Player p)
    {
        Vector2 target = TargetPosition(p);
        float d = Vector2.Distance(p.Pos, target);
        float speed = d > 4f ? Player.AiRunSpeed * 0.95f : MathF.Min(Player.AiRunSpeed, d * 1.6f);
        // You have the ball: the attackers sprint into their runs.
        if (d > 2f && !p.IsKeeper && p.Home.Y >= 0.35f && OnAttackingRun(p))
            speed = Player.AiRunSpeed * (AttacksBox(p, Ball.Owner!) ? BoxRunSprint : HumanSupportSprint);
        RunTo(p, target, speed);
        FaceBall(p);
    }

    private void AiWithBall(Player p)
    {
        var t = p.Team;
        Vector2 toGoal = t.OppGoal - p.Pos;
        float dGoal = toGoal.Length();

        p.DecisionTimer -= Dt;
        if (p.DecisionTimer <= 0f)
        {
            p.DecisionTimer = (0.3f + 0.25f * _rng.NextSingle()) * SkillOf(t).Think;
            Vector2 fwd = Vec.NormOr(toGoal, Vector2.UnitY);
            float sense = SkillOf(t).Sense;
            bool pressured = t.Opponent.Players.Any(o =>
            {
                Vector2 rel = o.Pos - p.Pos;
                float d = rel.Length();
                return d < sense && Vector2.Dot(rel, fwd) > 0f;
            });

            // Out wide in the last stretch with a team-mate in the box: a cross for him to meet.
            if (MathF.Abs(p.Pos.X) > BoxHalfWidth - 3f && dGoal < 36f && _rng.NextSingle() < SkillOf(t).Cross * 0.6f
                && t.Players.Where(m => m != p && !m.IsKeeper && IsCross(p, m)).MinBy(m => Vector2.Distance(m.Pos, t.OppGoal)) is { } target)
            {
                Cross(p, target);
                return;
            }

            // The final ball: a team-mate free closer in (the better the side, the more they look for him).
            // Over the top when the lane is crowded: that is what a striker can hit first time.
            if (dGoal is > 12f and < 34f && _rng.NextSingle() < SkillOf(t).Cross * 0.35f
                && t.Players.Where(m => m != p && !m.IsKeeper && m.State == PlayerState.Normal
                        && Vector2.Distance(m.Pos, t.OppGoal) is var dm && dm < 20f && dm < dGoal - 3f
                        && MinOpponentDistance(t, m.Pos) > 2f)
                    .MinBy(m => Vector2.Distance(m.Pos, t.OppGoal)) is { } runner)
            {
                if (IsCross(p, runner)) Cross(p, runner);
                else ExecutePass(p, runner, MinOpponentDistanceToLane(t, p.Pos, runner.Pos) < 2f || _rng.NextSingle() < 0.4f);
                return;
            }

            if (dGoal < 28f)
            {
                float chance = dGoal < 13f ? 0.7f : dGoal < 20f ? 0.4f : 0.15f;
                if (pressured) chance += 0.15f;
                // From range, a quicker thinker does not get more goes at it per second: it carries on instead.
                if (dGoal >= 20f) chance *= MathF.Min(1f, SkillOf(t).Think);
                chance = MathF.Min(0.95f, chance * SkillOf(t).Shoot);
                if (_rng.NextSingle() < chance)
                {
                    AiShoot(p);
                    return;
                }
            }

            // Under pressure: get rid of it. Free: now and then a pass that takes the play forward, more
            // often the better the side (Skill.Build), and the passer goes on for the return.
            // Building the play: with somebody coming to close him down (not on him yet), a good side
            // moves the ball on before he arrives instead of running into him; with nobody near, it carries it.
            bool closing = t.Opponent.Players.Any(o => !o.IsKeeper && Vector2.Distance(o.Pos, p.Pos) < 9f);
            bool build = !pressured && closing && dGoal > 45f && _rng.NextSingle() < SkillOf(t).Build * 2.5f;
            if (pressured ? _rng.NextSingle() < 0.6f : build || _rng.NextSingle() < 0.04f)
            {
                var mate = FindPass(p, null, 40f, out float score);
                // A building pass only goes to a man in space down a clear lane: no gifts.
                if (build && mate != null && (MinOpponentDistanceToLane(t, p.Pos, mate.Pos) < 4f || MinOpponentDistance(t, mate.Pos) < 6f))
                    mate = null;
                if (mate != null && score > (pressured ? 0f : build ? 6f : 10f))
                {
                    ExecutePass(p, mate, false);
                    GiveAndGo(p, mate);
                    return;
                }
            }
        }

        // Dribble at goal, steering around whoever is in the way and away from the touchline.
        Vector2 dir = Vec.NormOr(toGoal, Vector2.UnitY);
        Vector2 steer = dir;
        foreach (var o in t.Opponent.Players)
        {
            Vector2 rel = o.Pos - p.Pos;
            float d = rel.Length();
            if (d > 6f || d < 1e-3f) continue;
            if (Vector2.Dot(rel / d, dir) < 0.3f) continue;
            steer -= rel / d * ((6f - d) / 6f) * 1.2f;
        }
        if (MathF.Abs(p.Pos.X) > HalfWidth - 3f) steer.X -= MathF.Sign(p.Pos.X) * 0.8f;
        steer = Vec.NormOr(steer, dir);
        Steer(p, steer * Player.AiDribbleSpeed * SkillOf(t).Dribble, 45f);
    }

    private void AiShoot(Player p)
    {
        var goal = p.Team.OppGoal;
        float aimX = (_rng.NextSingle() < 0.5f ? -1f : 1f) * (1.8f + 1.4f * _rng.NextSingle());
        var target = new Vector2(aimX, goal.Y);
        float dist = Vector2.Distance(p.Pos, target);
        float err = (_rng.NextSingle() - 0.5f) * (0.06f + dist * 0.004f) * SkillOf(p.Team).Aim;
        Vector2 dir = Vec.Rotate(Vec.NormOr(target - p.Pos, Vector2.UnitY), err);

        if (dist > 9f && _rng.NextSingle() < SkillOf(p.Team).Curl)
        {
            AiCurlShot(p, err);
            return;
        }

        float speed = (25f + 7f * _rng.NextSingle()) * SkillOf(p.Team).Power;
        float tFlight = dist / speed;
        float zAtGoal = 0.3f + 1.7f * _rng.NextSingle();
        float vz = Math.Clamp((zAtGoal + 0.5f * Ball.Gravity * tFlight * tFlight) / tFlight, 0f, 8f);
        float spin = (_rng.NextSingle() - 0.5f) * 0.3f;
        KickBall(p, dir * speed, vz, spin, null);
    }

    /// <summary>A curled CPU shot is harder to hold than a straight one (the keeper reads it late).</summary>
    public const float CurlSaveMalus = 0.15f;
    /// <summary>How far a CPU banana bends on its way (radians turned over the flight).</summary>
    public const float CurlBend = 0.45f;
    private int _curlKick = -1;   // KickId of the last curled CPU shot

    /// <summary>
    /// The banana: aimed at the corner away from the keeper, started outside it so the spin bends it
    /// back in, a little softer and lower than a blast (the error still applies, so it can go wide).
    /// </summary>
    internal void AiCurlShot(Player p, float err)
    {
        var goal = p.Team.OppGoal;
        var keeper = p.Team.Opponent.Keeper;
        float side = keeper.Pos.X > 0.3f ? -1f : keeper.Pos.X < -0.3f ? 1f : (_rng.NextSingle() < 0.5f ? -1f : 1f);
        var target = new Vector2(side * (GoalHalfWidth - 0.5f - 0.6f * _rng.NextSingle()), goal.Y);
        float dist = Vector2.Distance(p.Pos, target);
        float speed = (22f + 4f * _rng.NextSingle()) * SkillOf(p.Team).Power;
        float tFlight = dist / speed;
        // Spin turns the velocity by +spin rad/s (and fades by 0.8/s). The path bulges on the side the
        // ball starts towards: outside the far post, so it bends back in. Start half the total turn off.
        Vector2 chord = Vec.NormOr(target - p.Pos, Vector2.UnitY);
        float spin = MathF.Min(Ball.MaxSpin, CurlBend / MathF.Max(tFlight, 0.4f)) * side * MathF.Sign(chord.Y);
        float turned = spin * (1f - MathF.Exp(-0.8f * tFlight)) / 0.8f;
        Vector2 dir = Vec.Rotate(chord, -turned * 0.5f + err);
        float zAtGoal = 0.6f + 1.1f * _rng.NextSingle();
        float vz = Math.Clamp((zAtGoal + 0.5f * Ball.Gravity * tFlight * tFlight) / tFlight, 0f, 8f);
        KickBall(p, dir * speed, vz, spin, null);
        _curlKick = Ball.KickId;
    }

    private void AiTakeRestart(Player p)
    {
        p.Vel = Vector2.Zero;
        if (_restartTimer < (Restart == RestartKind.Penalty ? 1.2f : 0.6f)) return;

        var t = p.Team;
        switch (Restart)
        {
            case RestartKind.Corner:
            {
                var spot = t.OppGoal + new Vector2(0f, -MathF.Sign(t.OppGoal.Y) * 11f);
                var mate = t.Players.Where(m => !m.IsKeeper && m != p).MinBy(m => Vector2.Distance(m.Pos, spot))!;
                ExecutePass(p, mate, true);
                break;
            }
            case RestartKind.ThrowIn:
            {
                var mate = FindPass(p, null, 22f, out _) ?? t.Players.Where(m => !m.IsKeeper && m != p).MinBy(m => Vector2.Distance(m.Pos, p.Pos))!;
                ExecutePass(p, mate, false);
                break;
            }
            case RestartKind.Penalty:
            {
                var goal = t.OppGoal;
                float aimX = _rng.NextSingle() < 0.15f ? 0f : (_rng.NextSingle() < 0.5f ? -1f : 1f) * (2.0f + 1.0f * _rng.NextSingle());
                Vector2 dir = Vec.Rotate(Vec.NormOr(new Vector2(aimX, goal.Y) - Ball.Pos, Vector2.UnitY), (_rng.NextSingle() - 0.5f) * 0.05f);
                KickBall(p, dir * (22f + 7f * _rng.NextSingle()), 0.5f + 1.5f * _rng.NextSingle(), 0f, null);
                break;
            }
            case RestartKind.FreeKick when Vector2.Distance(p.Pos, t.OppGoal) < 28f:
            {
                // Over the wall at a corner, with some curl.
                var goal = t.OppGoal;
                float aimX = (_rng.NextSingle() < 0.5f ? -1f : 1f) * (1.8f + 1.4f * _rng.NextSingle());
                var target = new Vector2(aimX, goal.Y);
                float dist = Vector2.Distance(p.Pos, target);
                Vector2 dir = Vec.NormOr(target - p.Pos, Vector2.UnitY);
                float speed = 22f + 5f * _rng.NextSingle();
                float tFlight = dist / speed;
                float zAtGoal = 1.0f + 1.2f * _rng.NextSingle();
                float vz = Math.Clamp((zAtGoal + 0.5f * Ball.Gravity * tFlight * tFlight) / tFlight, 0f, 10f);
                float spin = (_rng.NextSingle() - 0.5f) * 0.6f;
                KickBall(p, Vec.Rotate(dir, -spin * tFlight * 0.5f) * speed, vz, spin, null);
                break;
            }
            default:
            {
                var mate = FindPass(p, null, 30f, out _) ?? t.Slot(6);
                ExecutePass(p, mate, false);
                break;
            }
        }
    }

    private void KeeperAi(Player k)
    {
        var t = k.Team;
        var goal = t.OwnGoal;
        float gs = MathF.Sign(goal.Y);

        if (Ball.Owner == k)
        {
            k.Vel *= 0.8f;
            if (Restart == RestartKind.GoalKick)
            {
                if (RestartLocked && _restartTimer > 0.7f) AiDistribute(k, true);
                return;
            }
            if (Ball.InHands)
            {
                k.HandsTimer -= Dt;
                if (k.HandsTimer <= 0f) AiDistribute(k, _rng.NextSingle() < 0.6f);
                return;
            }
            AiDistribute(k, false);
            return;
        }

        if (Restart == RestartKind.Penalty && RestartLocked)
        {
            k.Vel = Vector2.Zero;
            return;
        }
        if (k.FrozenTimer > 0f)
        {
            k.FrozenTimer -= Dt;
            k.Vel = Vector2.Zero;
            return;
        }

        if (k.Chasing && Phase == MatchPhase.Play)
        {
            RunTo(k, BallTarget(), 8.5f);
            return;
        }

        // React to a ball heading for goal.
        if (Ball.Owner == null && Ball.Vel.Y * gs > 7f && Restart == RestartKind.None)
        {
            float tHit = (k.Pos.Y - Ball.Pos.Y) / Ball.Vel.Y;
            if (tHit > 0f && tHit < 1.4f)
            {
                float px = Ball.Pos.X + Ball.Vel.X * tHit;
                if (MathF.Abs(px) < GoalHalfWidth + 1.5f)
                {
                    float dx = px - k.Pos.X;
                    if (MathF.Abs(dx) > 1.0f && tHit < 0.5f)
                    {
                        k.SetState(PlayerState.Diving);
                        float sx = MathF.Sign(dx);
                        k.Vel = new Vector2(sx * MathF.Min(10f, MathF.Abs(dx) / MathF.Max(tHit, 0.12f)), 0f);
                        k.Facing = new Vector2(sx, 0f);
                        return;
                    }
                    Steer(k, new Vector2(Math.Clamp(dx * 7f, -8.5f, 8.5f), 0f), 70f);
                    return;
                }
            }
        }

        // Narrow the angle: stand on the line from goal centre to the ball.
        Vector2 toBall = Ball.Pos - goal;
        float d = toBall.Length();
        Vector2 target = goal + Vec.NormOr(toBall, new Vector2(0f, -gs)) * Math.Clamp(d * 0.1f, 1.0f, 3.5f);
        target.X = Math.Clamp(target.X, -GoalHalfWidth + 0.3f, GoalHalfWidth - 0.3f);
        RunTo(k, target, 8f);
        FaceBall(k);
    }

    private void AiDistribute(Player k, bool longBall)
    {
        if (InDrill && k.Team == Teams[1]) return;   // he holds it: the next attempt is being set up
        if (Training && k.Team == Teams[1])
        {
            // Practice: the keeper gives the ball back to you, along the ground if you are close.
            var you = Teams[0].Human?.Controlled ?? Teams[0].Slot(9);
            ExecutePass(k, you, Vector2.Distance(k.Pos, you.Pos) > 25f);
            return;
        }
        var mate = FindPass(k, null, longBall ? 55f : 30f, out _)
                   ?? k.Team.Slot(5 + _rng.Next(4));
        ExecutePass(k, mate, longBall || Ball.InHands);
    }

    // ------------------------------------------------------------------ passing

    private float MinOpponentDistance(Team t, Vector2 at) =>
        t.Opponent.Players.Min(o => Vector2.Distance(o.Pos, at));

    private float MinOpponentDistanceToLane(Team t, Vector2 from, Vector2 to) =>
        t.Opponent.Players.Min(o => Vec.DistToSegment(o.Pos, from, to));

    /// <summary>
    /// Picks a team-mate to pass to. With <paramref name="prefer"/> (a human's stick direction)
    /// only players within ~53° of it are considered and direction dominates; otherwise the AI
    /// weighs forward progress, the receiver's space and how clear the lane is.
    /// </summary>
    internal Player? FindPass(Player from, Vector2? prefer, float maxDist, out float score, float minCos = 0.6f)
    {
        var t = from.Team;
        Player? best = null;
        score = float.MinValue;

        foreach (var m in t.Players)
        {
            // The AI never passes back to its keeper; a human may (the classic back-pass when retreating).
            if (m == from || (m.IsKeeper && prefer is null) || m.State != PlayerState.Normal) continue;
            Vector2 to = m.Pos + m.Vel * 0.5f;
            Vector2 d = to - from.Pos;
            float dist = d.Length();
            if (dist < 4f || dist > maxDist) continue;
            Vector2 dn = d / dist;

            float lane = MinOpponentDistanceToLane(t, from.Pos, to);
            float space = MinOpponentDistance(t, to);
            float s;
            if (prefer is { } pd)
            {
                float cos = Vector2.Dot(dn, pd);
                if (cos < minCos) continue;
                s = cos * 30f - dist * 0.25f + MathF.Min(lane, 4f) * 1.5f + MathF.Min(space, 6f) * 0.5f;
            }
            else
            {
                float progress = (t.YToDepth(to.Y) - t.YToDepth(from.Pos.Y)) * 2f * HalfLength;
                s = progress * 0.7f + MathF.Min(space, 8f) * 1.2f + MathF.Min(lane, 5f) * 2f - dist * 0.12f;
            }

            if (s > score)
            {
                score = s;
                best = m;
            }
        }
        return best;
    }

    /// <summary>
    /// A human pass: the best team-mate within ~53° of the stick, else within ~75°, else nobody
    /// (the ball is played into space).
    /// </summary>
    private Player? FindHumanPass(Player from, Vector2 dir, float maxDist) =>
        FindPass(from, dir, maxDist, out _) ?? FindPass(from, dir, maxDist, out _, minCos: 0.25f);

    /// <summary>
    /// Plays the ball to <paramref name="m"/>, leading the run. On the ground the speed is chosen so the
    /// ball arrives at ~8 m/s (v0² = v1² + 2ad); in the air the loft is chosen so it lands at their feet.
    /// </summary>
    internal void ExecutePass(Player from, Player m, bool forceLoft)
    {
        float dist0 = Vector2.Distance(from.Pos, m.Pos);
        Vector2 to = m.Pos + m.Vel * (dist0 / 22f);
        Vector2 d = to - from.Pos;
        float dist = MathF.Max(d.Length(), 1f);
        Vector2 dir = Vec.NormOr(d, from.Facing);
        float lane = MinOpponentDistanceToLane(from.Team, from.Pos, to);
        bool loft = forceLoft || dist > 30f || lane < 1.2f;

        from.Facing = dir;
        if (!loft)
        {
            float speed = Math.Clamp(MathF.Sqrt(100f + 2f * Ball.Friction * dist), 12f, 30f);
            if (!IsHumanControlled(from)) speed = MathF.Min(32f, speed * SkillOf(from.Team).Pass);
            KickBall(from, dir * speed, 0f, 0f, m);
        }
        else
        {
            float v = Math.Clamp(11f + dist * 0.4f, 13f, 28f);
            float tFlight = dist / v;
            KickBall(from, dir * v, 0.5f * Ball.Gravity * tFlight, 0f, m);
        }
    }

    // ------------------------------------------------------------------ test hooks

    /// <summary>Drops any pending restart and puts the ball in open play (for tests and tooling).</summary>
    // ------------------------------------------------------------------ debug (the ?debug page)

    /// <summary>
    /// Developer shortcuts to see the oddities without waiting for them: "hole" opens a hole ahead of
    /// the player you control, "fire" sets the ball smoking, "foul" is a nasty foul on the nearest blue player (out
    /// on a stretcher), "red" a straight red for the nearest red player (arrested), "sendoff" one that just walks off.
    /// </summary>
    public void Debug(string command)
    {
        if (command.StartsWith("flair:")) { DebugFlair(command[6..]); return; }
        if (Phase != MatchPhase.Play) return;
        var near = (Team t) => t.Players.Where(p => !p.IsKeeper).MinBy(p => Vector2.DistanceSquared(p.Pos, Ball.Pos))!;
        if (command.StartsWith("party")) { DebugParty(command); return; }
        switch (command)
        {
            case "pens":
                // Straight to a penalty shootout (level score first).
                Teams[1].Score = Teams[0].Score;
                ClearRestart();
                StartShootout();
                return;
            case "added":
                ForceClock(CurrentHalfDuration - 2f);
                return;
            case "hole":
                // In front of the player you control (or of the ball), so you can try falling in.
                var me = Teams[0].Human?.Controlled;
                var from = me?.Pos ?? Ball.Pos;
                var dir = me != null ? Vec.NormOr(me.Facing, -Vector2.UnitY) : Vec.NormOr(Ball.Vel, -Vector2.UnitY);
                _holes.Add(new Hole { Pos = from + dir * 5f });
                break;
            case "fire":
                Fire = FireState.Smoking;
                _fireTimer = FireSmoke;
                break;
            case "foul":
            case "red":
            case "sendoff":
                if (Restart != RestartKind.None) return;
                var victim = near(Teams[1]);
                var offender = near(Teams[0]);
                offender.Pos = victim.Pos + new Vector2(0f, victim.Team.AttacksUp ? 1.2f : -1.2f);
                CommitFoul(offender, victim, fromBehind: command == "foul", command == "foul" ? CardKind.Yellow : CardKind.Red,
                    criminal: command == "red");
                break;
            case "shot":
                // A hard shot into the top corner from 14 m, keeper wrong-footed: to watch the net bulge.
                if (Restart != RestartKind.None) return;
                var shooter = Teams[0].Human?.Controlled ?? near(Teams[0]);
                var goal = Teams[0].OppGoal;
                float s = MathF.Sign(goal.Y);
                Teams[1].Keeper.Pos = new Vector2(-3f, goal.Y - s * 1f);
                shooter.Pos = new Vector2(2f, goal.Y - s * 14.6f);
                Ball.Owner = null;
                Ball.Place(new Vector2(2f, goal.Y - s * 14f));
                KickBall(shooter, Vec.NormOr(new Vector2(2.2f, goal.Y + s) - Ball.Pos, Vector2.UnitY) * 30f, 2.6f, 0f, null);
                break;
            // Mishaps, on demand.
            case "dog":
                if (Restart == RestartKind.None && !SceneRunning) StartDog();
                break;
            case "burst":
                _armed = MishapKind.Burst;
                goto case "shot";
            case "refko":
            {
                // A ball smacked straight at him from close range.
                if (Restart != RestartKind.None || Referee == null || SceneRunning) return;
                var kicker = near(Teams[0]);
                Vector2 rp = Referee.W.Pos, back = new(rp.X > 0f ? -1f : 1f, 0f);
                Ball.Owner = null;
                Ball.Place(rp + back * 0.9f);
                Ball.Vel = -back * 17f;
                Ball.Z = 1.2f;
                Ball.LastTouch = kicker;
                HitReferee(Referee);
                break;
            }
            case "mower": StartMishap(MishapKind.Mower); break;
            case "pigeons": StartPigeons(); break;
            case "coach": StartCoachRant(); break;

            case "knock":
                // Your man takes a knock: slower for a while, red cross over his head.
                if (Teams[0].Human?.Controlled is { } kp) kp.Hurt = 15f;
                break;
            case "bar": StartBarPigeon(); break;
            case "barhere":
                // A pigeon on the crossbar of the goal you attack, right where "barshot" aims.
                _gags.Add(new PigeonsGag(Vector2.Zero, _rng, Teams[0].OppGoal.Y, 1.8f));
                break;
            case "barshot":
            {
                if (Restart != RestartKind.None) return;
                var striker = Teams[0].Human?.Controlled ?? near(Teams[0]);
                var g = Teams[0].OppGoal;
                float gs = MathF.Sign(g.Y);
                Teams[1].Keeper.Pos = new Vector2(-3f, g.Y - gs * 1f);
                striker.Pos = new Vector2(1.5f, g.Y - gs * 14.6f);
                Ball.Owner = null;
                Ball.Place(new Vector2(1.5f, g.Y - gs * 14f));
                KickBall(striker, Vec.NormOr(new Vector2(1.8f, g.Y) - Ball.Pos, Vector2.UnitY) * 28f, BarShotVz, 0f, null);
                break;
            }
        }
    }

    private const float BarShotVz = 7.3f;   // reaches the goal line at crossbar height

    /// <summary>Sets the clock of the current half (tests).</summary>
    internal void ForceClock(float seconds) => Clock = seconds;

    internal void ForceOpenPlay()
    {
        ClearRestart();
        Phase = MatchPhase.Play;
        Ball.Owner = null;
        Ball.InHands = false;
        _restartTimer = 0f;
    }
}
