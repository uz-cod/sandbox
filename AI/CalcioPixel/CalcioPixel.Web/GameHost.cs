using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using CalcioPixel.Core;

namespace CalcioPixel.Web;

/// <summary>
/// The WASM side of the bridge. JavaScript owns the requestAnimationFrame loop and calls
/// <see cref="Frame"/>; C# steps the game and hands back the whole frame in a single
/// <see cref="Render"/> call. The span is passed as a MemoryView over WASM memory, so nothing
/// is marshalled per sprite.
/// </summary>
[SupportedOSPlatform("browser")]
public static partial class GameHost
{
    public const string Module = "calcio";

    private static readonly Game TheGame = new();
    private static readonly double[] Buffer = new double[RenderLayout.Capacity];

    [JSImport("start", Module)]
    internal static partial Task StartAsync();

    [JSImport("render", Module)]
    internal static partial void Render([JSMarshalAs<JSType.MemoryView>] Span<double> frame);

    /// <summary>Version line for the menu, e.g. "v1.0.12 2026-12-07" (see the csproj).</summary>
    [JSExport]
    internal static string Version() => $"{BuildInfo.Version}  {BuildInfo.Date}";

    /// <summary>Touch swipe for player 1: direction in screen/world axes (y down), power 0-1, curl -1..1.</summary>
    [JSExport]
    internal static void TouchSwipe(double dx, double dy, double power, double curl) =>
        TheGame.TouchSwipe(new System.Numerics.Vector2((float)dx, (float)dy), (float)power, (float)curl);

    /// <summary>Visible metres either side of the camera, from the renderer's current resolution.</summary>
    [JSExport]
    internal static void SetView(double halfWidth, double halfHeight) => TheGame.SetView((float)halfWidth, (float)halfHeight);

    /// <summary>Tap on a menu row (0-4) of the current page; side -1/+1 = left/right half of the row.</summary>
    [JSExport]
    internal static void MenuTouch(int item, int side) => TheGame.MenuTouch(item, side);

    /// <summary>Training tab: 0 match against cones, 1 penalties, 2 free kicks.</summary>
    [JSExport]
    internal static void SetDrill(int drill) => TheGame.SetDrill(drill);

    /// <summary>Language 0 Italian, 1 English, 2 Spanish; ask = first run, show the language page.</summary>
    [JSExport]
    internal static void SetLanguage(int language, bool ask) => TheGame.SetLanguage(language, ask);

    /// <summary>Settings saved by the browser on a previous visit.</summary>
    [JSExport]
    internal static void SetOptions(int weather, bool longPitch, bool holes, bool fireBall, int durationMinutes, int mishaps, bool vibrate, int difficulty) =>
        TheGame.SetOptions(weather, longPitch, holes, fireBall, durationMinutes, mishaps, vibrate, difficulty);

    /// <summary>Tap on a cup page: 0 team card (index), 1 big button, 2 second button, 3 corner MENU.</summary>
    [JSExport]
    internal static void CupTouch(int kind, int index) => TheGame.CupTouch(kind, index);

    /// <summary>The cup and the league saved by the browser ("" for none).</summary>
    [JSExport]
    internal static void SetSaves(string cup, string league)
    {
        TheGame.SetCup(cup);
        TheGame.SetLeague(league);
    }

    /// <summary>The cup to save, whenever RenderLayout.CupSaves changes.</summary>
    [JSExport]
    internal static string CupState() => TheGame.CupState();

    /// <summary>The league to save, whenever RenderLayout.CupSaves changes.</summary>
    [JSExport]
    internal static string LeagueState() => TheGame.LeagueState();

    /// <summary>Developer shortcuts for the ?debug page: "hole", "fire", "foul", "red".</summary>
    [JSExport]
    internal static void Debug(string command) => TheGame.Debug(command);

    /// <summary>System back button (the Android app calls it); true = close the app.</summary>
    [JSExport]
    internal static bool Back() => TheGame.Back();

    [JSExport]
    internal static void Frame(double dtMs, int p1, int p2)
    {
        TheGame.Update((float)(dtMs / 1000.0), (Buttons)p1, (Buttons)p2);
        int n = TheGame.WriteRender(Buffer);
        Render(Buffer.AsSpan(0, n));
    }
}
