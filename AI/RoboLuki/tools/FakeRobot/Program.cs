// Robot finto: imita l'ESP32 + Arduino della ELEGOO V4 su TCP, per provare RoboLuki senza macchinina.
// Uso: dotnet run --project tools/FakeRobot [porta]   (default 1100, come appsettings.Development.json)
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;

var port = args.Length > 0 ? int.Parse(args[0]) : 1100;
var listener = new TcpListener(IPAddress.Loopback, port);
listener.Start();
Console.WriteLine($"Robot finto in ascolto su 127.0.0.1:{port}");
var rnd = new Random();

// Camera finta: MJPEG su 127.0.0.1:<porta camera> (default 81, come l'ESP32), due fotogrammi alternati.
var camPort = args.Length > 1 ? int.Parse(args[1]) : 81;
_ = Task.Run(async () =>
{
    byte[][] frames = [Convert.FromBase64String(Frame1), Convert.FromBase64String(Frame2)];
    TcpListener cam;
    try { cam = new TcpListener(IPAddress.Loopback, camPort); cam.Start(); }
    catch (SocketException e) { Console.WriteLine($"Camera finta non avviata sulla porta {camPort}: {e.Message}"); return; }
    Console.WriteLine($"Camera finta su http://127.0.0.1:{camPort}/stream");
    while (true)
    {
        // Come l'ESP32: un cliente alla volta. Gli altri si collegano ma aspettano senza risposta.
        var c = await cam.AcceptTcpClientAsync();
        Console.WriteLine("Camera: nuovo spettatore");
        await ((Func<Task>)(async () =>
        {
            using var cl = c;
            var ns = cl.GetStream();
            var req = new byte[2048];
            var n = await ns.ReadAsync(req);
            var path = Encoding.ASCII.GetString(req, 0, n).Split(' ').ElementAtOrDefault(1) ?? "/";
            if (path != "/stream")
            {
                await ns.WriteAsync(Encoding.ASCII.GetBytes("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"));
                return;
            }
            const string boundary = "123456789000000000000987654321";
            await ns.WriteAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace;boundary={boundary}\r\n\r\n"));
            try
            {
                for (var i = 0; ; i++)
                {
                    var f = frames[i % 2];
                    // Formato della camera ELEGOO (non standard): «Len: N» e subito il JPEG, senza righe di boundary.
                    await ns.WriteAsync(Encoding.ASCII.GetBytes($"Len: {f.Length}\r\n"));
                    await ns.WriteAsync(f);
                    await Task.Delay(500);
                }
            }
            catch (IOException) { /* il browser ha chiuso */ }
            Console.WriteLine("Camera: spettatore uscito");
        }))();
    }
});

while (true)
{
    using var client = await listener.AcceptTcpClientAsync();
    Console.WriteLine("Client collegato");
    var stream = client.GetStream();
    var lastHeartbeatReply = DateTime.UtcNow;
    using var cts = new CancellationTokenSource();

    // Come l'ESP32: {Heartbeat} ogni secondo; senza risposta per 3 s chiude la connessione.
    var heartbeat = Task.Run(async () =>
    {
        while (!cts.IsCancellationRequested)
        {
            await Task.Delay(1000, cts.Token);
            if (DateTime.UtcNow - lastHeartbeatReply > TimeSpan.FromSeconds(3))
            {
                Console.WriteLine("Heartbeat mancante: chiudo");
                client.Close();
                return;
            }
            await stream.WriteAsync(Encoding.ASCII.GetBytes("{Heartbeat}"), cts.Token);
        }
    });

    var buf = new byte[1024];
    var pending = new StringBuilder();
    try
    {
        while (true)
        {
            int n = await stream.ReadAsync(buf);
            if (n == 0) break;
            pending.Append(Encoding.ASCII.GetString(buf, 0, n));
            string text;
            int end;
            while ((end = (text = pending.ToString()).IndexOf('}')) >= 0)
            {
                var frame = text[..(end + 1)];
                pending.Remove(0, end + 1);
                if (frame.EndsWith("{Heartbeat}")) { lastHeartbeatReply = DateTime.UtcNow; continue; }
                var start = frame.IndexOf('{');
                if (start < 0) continue;
                using var doc = JsonDocument.Parse(frame[start..]);
                var nCmd = doc.RootElement.GetProperty("N").GetInt32();
                var h = doc.RootElement.TryGetProperty("H", out var hv) ? hv.GetString() : "";
                var d1 = doc.RootElement.TryGetProperty("D1", out var d) ? d.GetInt32() : 0;
                string reply = nCmd switch
                {
                    21 when d1 == 2 => $"{{{h}_{rnd.Next(20, 120)}}}",
                    21 => $"{{{h}_false}}",
                    22 => $"{{{h}_{rnd.Next(40, 900)}}}",
                    23 => $"{{{h}_false}}",
                    100 or 101 or 105 or 106 => "{ok}",
                    102 => "",
                    _ => $"{{{h}_ok}}",
                };
                Console.WriteLine($"<- {frame[start..]}  -> {reply}");
                if (reply.Length > 0) await stream.WriteAsync(Encoding.ASCII.GetBytes(reply));
            }
        }
    }
    catch (Exception ex) when (ex is IOException or ObjectDisposedException) { }
    cts.Cancel();
    Console.WriteLine("Client scollegato");
}

partial class Program
{
    const string Frame1 = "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";
    const string Frame2 = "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";
}
