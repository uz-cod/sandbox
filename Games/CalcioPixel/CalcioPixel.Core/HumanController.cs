using System.Numerics;

namespace CalcioPixel.Core;

/// <summary>State of one human at the joystick: who they control, the kick being charged, the aftertouch window.</summary>
public sealed class HumanController
{
    public const float TapTime = 0.15f;     // shorter press = pass
    public const float MaxCharge = 0.6f;    // the shot goes off by itself at full power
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

    public float Power => Charging ? Math.Clamp((ChargeTime - TapTime) / (MaxCharge - TapTime), 0f, 1f) : 0f;

    public void Reset()
    {
        Charging = false;
        ChargeTime = 0f;
        AftertouchTimer = 0f;
    }
}
