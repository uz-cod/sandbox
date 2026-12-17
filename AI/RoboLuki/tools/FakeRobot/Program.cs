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
