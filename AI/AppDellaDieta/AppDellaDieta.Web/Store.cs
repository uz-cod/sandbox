using AppDellaDieta.Core;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace AppDellaDieta.Web;

/// <summary>
/// The app's single source of truth: the <see cref="AppState"/> kept in localStorage, the clock,
/// and browser notifications. Components derive from <see cref="StoreComponent"/> to re-render on change.
/// </summary>
public sealed class Store(IJSRuntime js, TimeProvider clock)
{
    private const string Key = "appdelladieta.v1";

    public AppState State { get; private set; } = new();

    public event Action? Changed;

    public DateTime Now => clock.GetLocalNow().DateTime;

    public DateOnly Today => DateOnly.FromDateTime(Now);

    public async Task LoadAsync()
    {
        var json = await js.InvokeAsync<string?>("localStorage.getItem", Key);
        var state = AppState.Deserialize(json);
        if (state is null)
        {
            // Never overwrite data we cannot read: keep a copy aside and start over.
            await js.InvokeVoidAsync("localStorage.setItem", $"{Key}.illeggibile.{Now:yyyyMMddHHmmss}", json);
            state = new AppState();
        }
        State = state;
    }

    public async Task SaveAsync()
    {
        await js.InvokeVoidAsync("localStorage.setItem", Key, State.Serialize());
        Changed?.Invoke();
    }

    /// <summary>Replaces everything with an imported state (from an export file).</summary>
    public async Task ReplaceAsync(AppState state)
    {
        State = state;
        await SaveAsync();
    }

    public ValueTask DownloadAsync(string fileName, string content) => js.InvokeVoidAsync("dieta.download", fileName, content);

    public ValueTask<string> NotificationPermissionAsync() => js.InvokeAsync<string>("dieta.permission");

    public ValueTask<string> RequestNotificationsAsync() => js.InvokeAsync<string>("dieta.requestPermission");

    public ValueTask NotifyAsync(string title, string body) => js.InvokeVoidAsync("dieta.notify", title, body);

    /// <summary>
    /// The 101 dish probabilities for a photo, from the on-device model. <paramref name="progress"/> receives
    /// OnModelProgress(0..1) while the model downloads (first use only).
    /// </summary>
    public async Task<double[]> RecognizeFoodAsync<T>(string dataUrl, DotNetObjectReference<T> progress) where T : class =>
        await js.InvokeAsync<double[]>("dieta.recognizeFood", TimeSpan.FromMinutes(5), dataUrl, progress);

    /// <summary>Colour shares of a photo, measured in the browser on a small canvas (a plain array: trimming-safe).</summary>
    public async Task<ColorStats> AnalyzePhotoAsync(string dataUrl)
    {
        var v = await js.InvokeAsync<double[]>("dieta.analyzePhoto", dataUrl);
        return new ColorStats(v[0], v[1], v[2], v[3], v[4], v[5]);
    }
}

/// <summary>Base for components that show the store: they re-render whenever it is saved.</summary>
public abstract class StoreComponent : ComponentBase, IDisposable
{
    [Inject] protected Store Store { get; set; } = default!;

    protected AppState State => Store.State;

    protected override void OnInitialized() => Store.Changed += OnChanged;

    private void OnChanged() => InvokeAsync(StateHasChanged);

    public virtual void Dispose() => Store.Changed -= OnChanged;
}

public static class Fmt
{
    public static string Kg(double kg) => kg.ToString("0.0").Replace('.', ',');
    public static string Kcal(double kcal) => Math.Round(kcal).ToString("#,0").Replace(',', '.');
    public static string Initial(string? name) => string.IsNullOrWhiteSpace(name) ? "?" : name.Trim()[..1].ToUpperInvariant();
    public static string Signed(double kg) => (kg > 0 ? "+" : kg < 0 ? "−" : "") + Kg(Math.Abs(kg));
}
