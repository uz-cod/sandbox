using System.Numerics;

namespace CalcioPixel.Core;

public enum PlayerState { Normal, Sliding, Down, Diving, Celebrating }

public sealed class Player
{
    public const float HumanRunSpeed = 7.0f;
    public const float HumanDribbleSpeed = 6.3f;
    public const float AiRunSpeed = 6.6f;
    public const float AiDribbleSpeed = 6.2f;
    public const float SlideSpeed = 9.5f;

    public Player(Team team, int slot, int number, Vector2 home)
    {
        Team = team;
        Slot = slot;
        Number = number;
        Home = home;
    }

    public Team Team { get; }
    public int Slot { get; }
    public int Number { get; }
    public bool IsKeeper => Slot == 0;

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

    public int AnimFrame => (int)(AnimDistance * 2.2f) & 3;

    public void SetState(PlayerState s)
    {
        State = s;
        StateTimer = 0f;
    }
}
