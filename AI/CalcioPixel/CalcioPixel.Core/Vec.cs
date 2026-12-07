using System.Numerics;

namespace CalcioPixel.Core;

/// <summary>Small helpers on top of <see cref="Vector2"/>.</summary>
public static class Vec
{
    /// <summary>Rotates 90° clockwise on screen (Y points down): up (0,-1) becomes right (1,0).</summary>
    public static Vector2 Perp(Vector2 v) => new(-v.Y, v.X);

    public static Vector2 NormOr(Vector2 v, Vector2 fallback)
    {
        float l = v.Length();
        return l > 1e-5f ? v / l : fallback;
    }

    public static Vector2 Rotate(Vector2 v, float radians)
    {
        float c = MathF.Cos(radians), s = MathF.Sin(radians);
        return new(v.X * c - v.Y * s, v.X * s + v.Y * c);
    }

    public static float DistToSegment(Vector2 p, Vector2 a, Vector2 b)
    {
        Vector2 ab = b - a;
        float len2 = ab.LengthSquared();
        if (len2 < 1e-6f) return Vector2.Distance(p, a);
        float t = Math.Clamp(Vector2.Dot(p - a, ab) / len2, 0f, 1f);
        return Vector2.Distance(p, a + ab * t);
    }

    /// <summary>8-way direction index: 0 = right, 2 = down, 4 = left, 6 = up.</summary>
    public static int Dir8(Vector2 f) =>
        (int)MathF.Round(MathF.Atan2(f.Y, f.X) / (MathF.PI / 4f)) & 7;
}
