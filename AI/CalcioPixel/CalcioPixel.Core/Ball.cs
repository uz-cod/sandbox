using System.Numerics;

namespace CalcioPixel.Core;

/// <summary>
/// The ball: 2D position on the ground plane plus a height (Z). Spin rotates the
/// horizontal velocity (a cheap Magnus effect), which is what aftertouch drives.
/// </summary>
public sealed class Ball
{
    public const float Radius = 0.11f;
    public const float Gravity = 9.81f;
    public const float RollFriction = 4.0f;   // m/s² of deceleration on the ground
    public const float AirDrag = 0.1f;        // fraction of speed lost per second in the air
    public const float Restitution = 0.55f;
    public const float MaxSpin = 1.2f;        // rad/s of heading change

    public Vector2 Pos;
    public Vector2 PrevPos;
    public Vector2 Vel;
    public float Z;
    public float Vz;
    public float Spin;

    public Player? Owner;
    public Player? LastTouch;
    public Player? IntendedReceiver;
    public bool InHands;
    /// <summary>Where the ball sits relative to the dribbler's feet (it swings round on turns).</summary>
    public Vector2 FootOffset;
    internal Player? FootOwner;
    /// <summary>Incremented on every kick or deflection, so per-kick decisions (a keeper's save roll) happen once.</summary>
    public int KickId;

    public float Speed => Vel.Length();
    public bool Airborne => Z > 0f || Vz > 0f;

    /// <summary>Advances free flight by <paramref name="dt"/>. Returns true if the ball bounced.</summary>
    public bool Integrate(float dt)
    {
        bool bounced = false;
        if (Airborne)
        {
            Vz -= Gravity * dt;
            Vel *= 1f - AirDrag * dt;
            if (Spin != 0f) Vel += Vec.Perp(Vel) * (Spin * dt);
        }
        else
        {
            float s = Vel.Length();
            if (s > 0f)
            {
                float ns = MathF.Max(0f, s - RollFriction * dt);
                Vel *= ns / s;
            }
            if (Spin != 0f) Vel += Vec.Perp(Vel) * (Spin * 0.25f * dt);
        }

        Spin *= 1f - 0.8f * dt;
        Pos += Vel * dt;
        Z += Vz * dt;

        if (Z < 0f)
        {
            Z = 0f;
            if (Vz < -1.5f)
            {
                Vz = -Vz * Restitution;
                Vel *= 0.85f;
                Spin *= 0.5f;
                bounced = true;
            }
            else
            {
                Vz = 0f;
            }
        }
        return bounced;
    }

    /// <summary>Where the ball will next touch the ground (ignoring drag and spin).</summary>
    public Vector2 LandingPoint()
    {
        if (!Airborne) return Pos;
        float t = (Vz + MathF.Sqrt(Vz * Vz + 2f * Gravity * Z)) / Gravity;
        return Pos + Vel * t;
    }

    public void Place(Vector2 at)
    {
        Pos = PrevPos = at;
        Vel = Vector2.Zero;
        Z = Vz = Spin = 0f;
        Owner = null;
        InHands = false;
        IntendedReceiver = null;
    }
}
