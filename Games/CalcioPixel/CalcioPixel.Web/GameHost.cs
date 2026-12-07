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

    [JSExport]
    internal static void Frame(double dtMs, int p1, int p2)
    {
        TheGame.Update((float)(dtMs / 1000.0), (Buttons)p1, (Buttons)p2);
        int n = TheGame.WriteRender(Buffer);
        Render(Buffer.AsSpan(0, n));
    }
}
