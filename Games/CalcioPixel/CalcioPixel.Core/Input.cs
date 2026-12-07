using System.Numerics;

namespace CalcioPixel.Core;

/// <summary>A digital 8-way joystick with one fire button, as on a 1990 home computer.</summary>
[Flags]
public enum Buttons
{
    None = 0,
    Up = 1,
    Down = 2,
    Left = 4,
    Right = 8,
    Fire = 16,
    Menu = 32,
    Pause = 64,
}

/// <summary>Keeps the current and previous sample so edges (press/release) can be detected per tick.</summary>
public sealed class Pad
{
    public Buttons Now { get; private set; }
    public Buttons Prev { get; private set; }

    public void Push(Buttons b)
    {
        Prev = Now;
        Now = b;
    }

    /// <summary>Sets both samples, so a button already held is not seen as a new press.</summary>
    public void Prime(Buttons b) => Prev = Now = b;

    public bool Held(Buttons b) => (Now & b) != 0;
    public bool Pressed(Buttons b) => (Now & b) != 0 && (Prev & b) == 0;
    public bool Released(Buttons b) => (Now & b) == 0 && (Prev & b) != 0;

    public Vector2 Direction
    {
        get
        {
            float x = (Held(Buttons.Right) ? 1 : 0) - (Held(Buttons.Left) ? 1 : 0);
            float y = (Held(Buttons.Down) ? 1 : 0) - (Held(Buttons.Up) ? 1 : 0);
            var v = new Vector2(x, y);
            return v == Vector2.Zero ? Vector2.Zero : Vector2.Normalize(v);
        }
    }
}
