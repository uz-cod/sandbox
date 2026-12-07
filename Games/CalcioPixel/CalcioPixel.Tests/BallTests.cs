using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

public class BallTests
{
    private const float Dt = 1f / 240f;

    [Fact]
    public void Lofted_ball_lands_and_bounces_lower()
    {
        var b = new Ball { Vz = 8f };
        float peak = 0f;
        bool bounced = false;
        for (int i = 0; i < 240 * 3 && !bounced; i++)
        {
            bounced = b.Integrate(Dt);
            peak = MathF.Max(peak, b.Z);
        }

        Assert.True(bounced);
        Assert.InRange(peak, 3.1f, 3.4f);          // v²/2g = 3.26 m
        Assert.InRange(b.Vz, 8f * Ball.Restitution * 0.9f, 8f * Ball.Restitution * 1.1f);
    }

    [Fact]
    public void Rolling_ball_stops_where_friction_says()
    {
        var b = new Ball { Vel = new Vector2(0f, -10f) };
        for (int i = 0; i < 240 * 5; i++) b.Integrate(Dt);

        Assert.Equal(0f, b.Speed, 3);
        Assert.InRange(-b.Pos.Y, 12.1f, 12.9f);    // v²/2a = 12.5 m
    }

    [Fact]
    public void Positive_spin_curls_to_the_right_of_travel()
    {
        var b = new Ball { Vel = new Vector2(0f, -25f), Vz = 4f, Spin = 0.6f };
        for (int i = 0; i < 240; i++) b.Integrate(Dt);

        Assert.True(b.Pos.X > 3f, $"expected a curl to the right, got x = {b.Pos.X}");
    }

    [Fact]
    public void Landing_point_matches_simulation()
    {
        var b = new Ball { Vel = new Vector2(10f, 0f), Vz = 5f, Z = 1f };
        Vector2 predicted = b.LandingPoint();
        while (!b.Integrate(Dt)) { }

        // The prediction ignores drag (10%/s), so over a ~1.2 s flight it overshoots by a few percent.
        Assert.InRange(predicted.X - b.Pos.X, 0f, 1.0f);
    }
}
