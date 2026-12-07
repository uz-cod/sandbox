using CalcioPixel.Web;
using Microsoft.AspNetCore.Components.WebAssembly.Hosting;

var builder = WebAssemblyHostBuilder.CreateDefault(args);
builder.RootComponents.Add<GameCanvas>("#app");
await builder.Build().RunAsync();
