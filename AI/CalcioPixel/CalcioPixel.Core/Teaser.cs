using System.Numerics;

namespace CalcioPixel.Core;

/// <summary>
/// HOW TO PLAY opens with a teaser of the mishaps: a quick cut of real gags, each one fast-forwarded to
/// its best moment and shown for a couple of seconds under a big caption, like a trailer.
/// </summary>
public sealed partial class Tutorial
{
    /// <summary>
    /// One shot of the teaser: the debug command that starts the gag, seconds simulated off screen to get
    /// to the good bit (or until <see cref="Ready"/>), and seconds on screen.
    /// </summary>
    private sealed record Clip(string Command, float Preroll, float Show, bool GiveBall = false, Func<Match, bool>? Ready = null);

    private static readonly Clip[] Clips =
    [
        new("dog", 1.4f, 2.4f),
        new("hole", 1.5f, 2.3f),
        new("fire", 1.1f, 2.2f, GiveBall: true),
        new("burst", 0.1f, 2.0f),
        new("foul", 6.2f, 2.6f),
        new("red", 2.4f, 2.6f),
        new("coach", 2.6f, 2.4f),
        new("party:jump", 12f, 2.8f, Ready: m => m.PartyTime > 0.6f),
    ];

    /// <summary>The whole teaser, in seconds.</summary>
    public const float TeaserLength = 2.4f + 2.3f + 2.2f + 2.0f + 2.6f + 2.6f + 2.4f + 2.8f;

    /// <summary>Teaser: which shot (0-based) and seconds into it.</summary>
    public int ClipIndex { get; private set; }
    public float ClipTime { get; private set; }
    public static int ClipCount => Clips.Length;

    /// <summary>Teaser: where the camera looks (the gag, wherever the ball is), or null.</summary>
    public Vector2? Focus =>
        Current != Lesson.Surprises ? null
        : Match.SceneFocus
          ?? (Match.PartyFocus is { } pf ? pf + new Vector2(0f, Match.PartySign * CaptionMetres) : (Vector2?)null)   // the terrace clear of the caption
          ?? (Match.Gags.Count > 0 ? Match.Gags[0].Focus : null);

    /// <summary>Metres of screen the caption panel at the bottom covers (the camera may go that much further).</summary>
    public const float CaptionMetres = 8f;

    private Vector2 _runTo;

    private void StartClip(int i)
    {
        ClipIndex = i;
        ClipTime = 0f;
        var clip = Clips[i];
        Match = new Match(1e6f, 1, 41 + i, new MatchOptions { Weather = Weather.Sunny });
        Match.ForceOpenPlay();
        Match.ClearMessage();
        _up = 0f;   // no leaning towards a goal: the camera watches the gag
        var me = Us.Human!.Controlled ?? Us.Players[9];
        if (clip.GiveBall || clip.Command == "hole")
        {
            Us.Human!.Controlled = me;
            Match.Ball.Owner = me;
            Match.Ball.Place(me.Pos + me.Facing * 0.5f);
            Match.Ball.Owner = me;
        }
        _runTo = me.Pos + Vec.NormOr(me.Facing, -Vector2.UnitY) * 5f;   // the hole opens there
        Match.PrimeInput(Buttons.None, Buttons.None);
        Match.Debug(clip.Command);
        int max = (int)(clip.Preroll / Match.Dt);
        for (int f = 0; f < max && !(clip.Ready?.Invoke(Match) ?? false); f++)
        {
            Match.Step(Buttons.None, Buttons.None);
            if (clip.Ready == null && f + 1 >= max) break;
        }
        Match.Events = Sfx.None;
        Match.ClearMessage();
    }

    private void TickTeaser(float dt)
    {
        Time += dt;
        ClipTime += dt;
        var b = Buttons.None;
        // The hole: your man runs straight at it.
        if (Clips[ClipIndex].Command == "hole" && ClipTime > 0.3f && Us.Human!.Controlled is { } me) b = Towards(me.Pos, _runTo);
        Match.Step(b, Buttons.None);
        Match.Events &= ~Sfx.Whistle;
        if (ClipTime >= Clips[ClipIndex].Show)
        {
            if (ClipIndex + 1 < Clips.Length) StartClip(ClipIndex + 1);
            else Next();
        }
    }
}
