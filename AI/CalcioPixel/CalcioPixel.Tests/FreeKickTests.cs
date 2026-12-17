using System.Numerics;
using CalcioPixel.Core;

namespace CalcioPixel.Tests;

public class FreeKickTests
{
    /// <summary>Flies a ball straight up the pitch: its height at the wall (9.15 m) and at <paramref name="dist"/>.</summary>
    private static (float wall, float goal) Fly(float dist, float speed, float vz)
    {
        var b = new Ball();
        b.Place(Vector2.Zero);
        b.Vel = new Vector2(0f, speed);
        b.Vz = vz;
        float wall = -1f;
        for (int i = 0; i < 600; i++)
        {
            b.Integrate(1f / 60f);
            if (wall < 0f && b.Pos.Y >= Pitch.CentreCircle) wall = b.Z;
            if (b.Pos.Y >= dist) return (wall, b.Z);
            if (!b.Airborne && i > 5) return (wall, -1f);
        }
        return (wall, -1f);
    }

    [Theory]
    [InlineData(18f)]
    [InlineData(22f)]
    [InlineData(26f)]
    [InlineData(30f)]
    [InlineData(34f)]
    public void Whatever_the_swipe_a_free_kick_clears_the_wall_and_comes_down_under_the_bar(float dist)
    {
        for (float pw = 0f; pw <= 1.001f; pw += 0.125f)
        {
            var (speed, lift) = Match.FreeKickFlight(dist, pw);
            var (wall, goal) = Fly(dist, speed, lift);
            Assert.True(wall >= Match.WallClear - 0.05f, $"{dist} m, power {pw}: {wall:0.00} m at the wall");
            Assert.InRange(goal, 0.9f, 2.1f);   // under the crossbar, its thickness included
        }
        // A harder swipe is never a slower ball.
        Assert.True(Match.FreeKickFlight(dist, 1f).speed >= Match.FreeKickFlight(dist, 0f).speed);
    }
}
