using System.Net;
using System.Net.Sockets;
using System.Text.Json.Nodes;
using RoboLuki.Desktop;
using RoboLuki.Robot;
using RoboLuki.Storage;
using RoboLuki.Updates;
using RoboLuki.Web;
using Velopack;

// Velopack deve partire per primo: gestisce installazione, disinstallazione e aggiornamenti.
VelopackApp.Build().Run();

// Dati fuori dalla cartella di installazione (Velopack la cancella alla disinstallazione): vedi DataMigration.
var appData = Environment.GetEnvironmentVariable("ROBOLUKI_DATA") ?? DataMigration.DefaultBase;
Directory.CreateDirectory(appData);
var migration = Environment.GetEnvironmentVariable("ROBOLUKI_DATA") is null
    ? DataMigration.MigrateLegacy(appData, DataMigration.LegacyData)
    : null;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    // Con Velopack la cartella corrente non è quella dell'app: i file statici stanno accanto all'exe.
    ContentRootPath = AppContext.BaseDirectory,
});
builder.Logging.AddProvider(new FileLoggerProvider(Path.Combine(appData, "log")));

var url = builder.Configuration["Urls"] ?? "http://localhost:5080";
var port = new Uri(url).Port;

// Un'istanza sola: se RoboLuki è già aperto, si riapre solo la finestra.
if (IsPortInUse(port))
{
    using var lf = LoggerFactory.Create(b => b.AddProvider(new FileLoggerProvider(Path.Combine(appData, "log"))));
    BrowserLauncher.Open(url, appData, lf.CreateLogger("Avvio"));
    return;
}

builder.Services.Configure<RobotOptions>(builder.Configuration.GetSection("Robot"));
builder.Services.Configure<UpdateOptionsConfig>(builder.Configuration.GetSection("Updates"));
builder.Services.AddSingleton<RobotConnection>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<RobotConnection>());
builder.Services.AddSingleton<UpdateService>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<UpdateService>());
builder.Services.AddSingleton<BrowserHub>();
builder.Services.AddSingleton(new DataStore(appData));
builder.Services.AddSingleton<CameraHub>();

var app = builder.Build();

app.UseWebSockets();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    // Dopo un aggiornamento la pagina deve prendere i file nuovi, non quelli in cache.
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-cache",
});

app.Map("/ws", async (HttpContext ctx, BrowserHub hub) =>
{
    if (!ctx.WebSockets.IsWebSocketRequest)
        return Results.BadRequest();
    using var socket = await ctx.WebSockets.AcceptWebSocketAsync();
    await hub.HandleAsync(socket, ctx.RequestAborted);
    return Results.Empty;
});

// Video della camera inoltrato da RoboLuki.
app.MapGet("/camera/stream", (HttpContext ctx, CameraHub camera) => camera.StreamAsync(ctx));

var api = app.MapGroup("/api");

api.MapGet("/camera/test", async (CameraHub camera, CancellationToken ct) => Results.Json(await camera.TestAsync(ct)));
api.MapGet("/camera/status", (CameraHub camera) => Results.Json(camera.Status()));
api.MapPost("/update/check", (UpdateService updates) => { updates.CheckNow(); return Results.Ok(); });

api.MapGet("/info", (UpdateService updates, RobotConnection robot) => Results.Ok(new
{
    version = updates.Status.Current,
    update = updates.Status,
    robot = new { connected = robot.IsConnected, endpoint = robot.Endpoint },
    cameraUrl = "/camera/stream",   // passa da RoboLuki (CameraHub: una sola connessione verso la camera): niente blocchi del browser, errori nel log
}));

api.MapGet("/doc/{name}", (string name, DataStore store) =>
    store.ReadDocument(name) is { } doc ? Results.Json(doc) : Results.NoContent());

api.MapPut("/doc/{name}", (string name, JsonNode doc, DataStore store) =>
    store.WriteDocument(name, doc) ? Results.NoContent() : Results.NotFound());

api.MapGet("/projects", (DataStore store) => Results.Json(store.ListProjects()));

api.MapGet("/projects/{id}", (string id, DataStore store) =>
    store.ReadProject(id) is { } doc ? Results.Json(doc) : Results.NotFound());

api.MapPut("/projects/{id}", (string id, JsonNode doc, DataStore store) =>
    store.WriteProject(id, doc) ? Results.NoContent() : Results.BadRequest());

api.MapDelete("/projects/{id}", (string id, DataStore store) =>
    store.DeleteProject(id) ? Results.NoContent() : Results.NotFound());

app.Lifetime.ApplicationStarted.Register(() =>
{
    app.Logger.LogInformation("RoboLuki {Version} avviato su {Url}, dati in {Dir}",
        app.Services.GetRequiredService<UpdateService>().Status.Current, url, appData);
    if (migration is not null) app.Logger.LogInformation("{Migration}", migration);
    if (app.Configuration.GetValue("OpenBrowser", true))
        BrowserLauncher.Open(url, appData, app.Logger);
});

app.Run();

static bool IsPortInUse(int port)
{
    try
    {
        var listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start();
        listener.Stop();
        return false;
    }
    catch (SocketException)
    {
        return true;
    }
}

public partial class Program;
