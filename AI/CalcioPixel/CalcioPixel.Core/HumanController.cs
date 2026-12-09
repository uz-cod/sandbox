using System.Numerics;

namespace CalcioPixel.Core;

/// <summary>State of one human at the joystick: who they control, the kick being charged, the aftertouch window.</summary>
public sealed class HumanController
{
    public const float TapTime = 0.2f;      // shorter press = pass (a keyboard tap often lasts 100-150 ms)
    public const float MaxCharge = 0.65f;   // the shot goes off by itself at full power
    public const float MinSwitchInterval = 0.5f;   // automatic changes of player at most this often
    public const float SwitchMargin = 2.5f;        // another player must be this much closer to the ball
    public const float ManualSwitchDistance = 6f;  // fire without the ball farther than this = change player
    public const float DefendSwitchInterval = 0.25f; // in defence control follows play faster...
    public const float DefendSwitchMargin = 1.5f;    // ...and needs a smaller edge (in SwitchCost metres)
    public const float DefendLead = 0.4f;            // aim this many seconds ahead of the carrier
    public const float TackleLock = 3.5f;            // this close to the ball in defence, no automatic change (even on a turnover)
    public const float AftertouchWindow = 0.5f;

    public HumanController(int index) => Index = index;

    public int Index { get; }
    public Pad Pad { get; } = new();
    public Player? Controlled;
    public bool Charging;
    public float ChargeTime;
    public float AftertouchTimer;
    public int AftertouchKick = -1;
    public Vector2 KickDir;
    /// <summary>Seconds since the controlled player last changed.</summary>
    public float SinceSwitch;
    /// <summary>The stick direction when control last changed (see the assisted first touch in Match).</summary>
    public Vector2 SwitchDir;
    /// <summary>The last player seen on the ball, to spot the moment it is lost (an instant change).</summary>
    public Player? LastBallOwner;
    /// <summary>A showpiece booked by a swipe just before the ball arrives: seconds left, and the swipe's direction.</summary>
    public float FlairArm;
    public Vector2 FlairDir;
    /// <summary>Seconds since the controlled player took the ball, and whether it came from a team-mate.</summary>
    /// <summary>Defending a penalty: the dive chosen with the stick or a swipe (-1 left, 0 stay, +1 right).</summary>
    public float KeeperGuess;
    public bool KeeperGuessSet;
    public float SinceGain = 99f;
    public bool GainFromPass;

    internal void SwitchTo(Player p)
    {
        if (Controlled == p) return;
        Controlled = p;
        Charging = false;
        SinceSwitch = 0f;
        SwitchDir = Pad.Direction;
    }

    /// <summary>
    /// A touch-screen swipe waiting for the next tick: exact direction (unit vector), power 0-1 and
    /// curl -1..1 (sign = which way it bends, see <see cref="Match.QueueSwipe"/>). Dropped if it is not
    /// used within <see cref="SwipeLifetime"/> (the player was on the floor, the half ended...).
    /// </summary>
    public (Vector2 Dir, float Power, float Curl)? Swipe;
    public float SwipeAge;
    public const float SwipeLifetime = 0.25f;

    public float Power => Charging ? Math.Clamp((ChargeTime - TapTime) / (MaxCharge - TapTime), 0f, 1f) : 0f;

    public void Reset()
    {
        Swipe = null;
        Charging = false;
        ChargeTime = 0f;
        AftertouchTimer = 0f;
        KeeperGuess = 0f;
        KeeperGuessSet = false;
    }
}
