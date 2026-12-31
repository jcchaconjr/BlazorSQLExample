using System.Net;

namespace BlazorSQLExample;

internal sealed class PrivateChronoMetra(string? stage)
{
    public bool Enabled => stage is not null;

    private static readonly string[] ModuleFiles =
    [
        "blazor-reference.js", "browser-client.js", "browser-surface.js", "chronometra.js",
        "demo-resources.js", "foreground-deadline.js", "reference-instrument.js", "render-lane.js",
        "render-protocol.js", "resource-selection.js", "storage-budget.js"
    ];

    private static readonly string[] CatalogFiles =
    [
        "catalog.json", "atlas.json", "profile.json", "cyan.json", "paper.json", "off.json",
        "subtle.json", "moderate.json", "stronger.json"
    ];

    public static PrivateChronoMetra Load(IWebHostEnvironment environment)
    {
        var path = Environment.GetEnvironmentVariable("CHRONOMETRA_STAGE");
#if PRIVATE_CHRONOMETRA
        if (!environment.IsDevelopment() || string.IsNullOrEmpty(path) ||
            !Path.IsPathFullyQualified(path) || !File.Exists(Path.Combine(path, "ready")))
        {
            throw new InvalidOperationException("Start the private build with tools/Start-PrivateChronoMetra.ps1.");
        }

        return new PrivateChronoMetra(path);
#else
        if (!string.IsNullOrEmpty(path))
        {
            throw new InvalidOperationException("The public build has no private dependency. Run tools/Start-PrivateChronoMetra.ps1.");
        }

        return new PrivateChronoMetra(null);
#endif
    }

    public void Configure(WebApplication app)
    {
        if (stage is null)
        {
            return;
        }

        app.Use(async (context, next) =>
        {
            var connection = context.Connection;
            if (connection.LocalIpAddress is null || !IPAddress.IsLoopback(connection.LocalIpAddress) ||
                connection.RemoteIpAddress is null || !IPAddress.IsLoopback(connection.RemoteIpAddress) ||
                context.Request.Host.Host is not ("localhost" or "127.0.0.1" or "[::1]"))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }

            context.Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
            await next(context);
        });

        foreach (var name in ModuleFiles)
        {
            MapFile(app, $"/private-chronometra/{name}", Path.Combine(stage, "assets", name), "text/javascript");
        }

        foreach (var name in CatalogFiles)
        {
            MapFile(app, $"/browser-resources/{name}", Path.Combine(stage, "catalog", name), "application/json");
        }

        foreach (var name in new[] { "coverage.a8", "lcd-inactive.a8" })
        {
            MapFile(app, $"/owner-compact/{name}", Path.Combine(stage, "planes", name), "application/octet-stream");
        }

        var worker = Path.Combine(stage, "worker", "wwwroot");
        foreach (var name in new[] { "render-worker.js", "render-protocol.js" })
        {
            MapFile(app, $"/private-chronometra/worker/{name}", Path.Combine(worker, name), "text/javascript");
        }

        var framework = Path.Combine(worker, "_framework");
        foreach (var file in Directory.EnumerateFiles(framework, "*", SearchOption.TopDirectoryOnly))
        {
            var mime = Path.GetExtension(file) switch
            {
                ".js" or ".mjs" => "text/javascript",
                ".wasm" => "application/wasm",
                ".json" => "application/json",
                ".dat" or ".blat" => "application/octet-stream",
                _ => null
            };
            if (mime is not null)
            {
                MapFile(app, $"/private-chronometra/worker/_framework/{Path.GetFileName(file)}", file, mime);
            }
        }
    }

    private static void MapFile(WebApplication app, string route, string file, string mime)
    {
        if (!File.Exists(file))
        {
            throw new InvalidOperationException($"Missing private staged asset for {route}.");
        }

        app.MapMethods(route, ["GET", "HEAD"], (HttpContext context) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return Results.File(file, mime);
        });
    }
}
