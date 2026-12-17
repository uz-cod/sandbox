using System.Numerics;

namespace CalcioPixel.Core;

public enum PlayerState { Normal, Sliding, Down, Diving, Celebrating, Flair }

public sealed class Player
{
    // Arcade pace: quicker than real footballers, and the ball barely slows you down.
    public const float HumanRunSpeed = 8.0f;
    public const float HumanDribbleSpeed = 7.4f;
    public const float AiRunSpeed = 7.4f;
    public const float AiDribbleSpeed = 6.8f;
    public const float SlideSpeed = 11f;
    /// <summary>Acceleration of a human-controlled player: high enough that the stick feels instant.</summary>
    public const float HumanAccel = 140f;
    public const float AiAccel = 55f;

    public Player(Team team, int slot, int number, Vector2 home)
    {
        Team = team;
        Slot = slot;
        Number = number;
        Home = home;
    }

    public Team Team { get; }
    public int Slot { get; }
    public int Number { get; internal set; }
    public bool IsKeeper => Slot == 0;

    /// <summary>Training: an opponent replaced by a cone that stands at <see cref="ConePos"/>.</summary>
    public Trait Trait;
    /// <summary>Match time the trait was last announced (so it is not shown on every touch).</summary>
    internal float TraitShownAt = -99f;
    /// <summary>Fell down a hole (HOLES option): out of sight until the next kick-off.</summary>
    public bool InHole;
    public bool IsCone;
    public Vector2 ConePos;

    /// <summary>Formation spot: X in [-1, 1] from the team's own point of view, Y = depth (0 own goal line, 1 opponent's).</summary>
    public Vector2 Home { get; }

    public Vector2 Pos;
    public Vector2 Vel;
    public Vector2 Facing = new(0, -1);

    public PlayerState State;
    public float StateTimer;
    public float NoTouch;        // cannot take the ball while > 0 (just kicked it, or was beaten)
    public float Stun;
    public float DecisionTimer;
    public float HandsTimer;
    public float AnimDistance;
    public bool Chasing;
    public bool SlideHit;
    public int SaveRollKick = -1;
    public bool SaveRollOk;
    public bool SlideFouled;
    public float FrozenTimer;   // keeper rooted to the spot (a penalty guess "stay in the middle")
    public int Yellows;
    /// <summary>The showpiece being performed (state <see cref="PlayerState.Flair"/>).</summary>
    public FlairKind Flair;
    internal Vector2 FlairAim;
    internal bool FlairPending;
    /// <summary>Off the ball: where he shows for the pass, for whom, and until when (see Match.SupportSpot).</summary>
    internal Vector2 SupportSpot;
    internal Player? SupportFor;
    internal float SupportTimer;
    internal bool SupportBoost;   // making an attacking run (see Match.SupportSpot)
    public bool SentOff;
    /// <summary>Seconds left of a knock from a foul: a bit slower meanwhile (a red cross over his head).</summary>
    public float Hurt;
    /// <summary>Final-whistle celebration pose (a <see cref="PartyKind"/>), 0 when not celebrating.</summary>
    public int Pose;

    public int AnimFrame => (int)(AnimDistance * 2.2f) & 3;

    public void SetState(PlayerState s)
    {
        State = s;
        StateTimer = 0f;
    }
}
