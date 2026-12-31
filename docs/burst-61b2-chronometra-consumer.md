# Burst 61B.2 — Local ChronoMetra consumer

The sandbox started from the approved PR #3 merge, `9222a63`. The owner-local dependency came from ChronoMetra `main` after the approved 61A integration merged. The launcher archives the selected local `main` tree and builds the managed browser adapter, Core and AOT worker with the same source revision. The embedded module validates that build identity and the worker protocol at runtime. The public repository contains the sandbox adapter and verification code.

## Run the private consumer on Windows

Use the existing .NET 10 SDK, SQL Server Development connection in user secrets, Git, and the .NET 10 `wasm-tools` workload. Use the approved expanded Compact export described in the private ChronoMetra repository's browser demo guide. It includes the planes, Cyan and Paper palettes, and Off, Subtle, Moderate and Stronger glow resources. The launcher discovers the standard exports in the owner's user TEMP. Supply `-CompactDirectory` and `-CatalogDirectory` if they are elsewhere.

From the BlazorSQLExample repository root:

```powershell
$chronometra = Read-Host 'Enter the path to your local ChronoMetra checkout'
.\tools\Start-PrivateChronoMetra.ps1 -ChronoMetraRepository $chronometra
```

Open [the anonymous ChronoMetra page](http://127.0.0.1:8920/chronometra). Use `-Port` to select a different loopback port, `-Configuration Debug` for a Debug build, or `-PrepareOnly` to stage without opening a listener. The initial run builds the AOT worker. Later runs reuse that build for the same ChronoMetra revision and refresh the selected local artwork and metadata. Stop the listener with Ctrl+C.

Source, binaries, worker output, catalog, artwork and the private SDK build outputs are staged under `%LOCALAPPDATA%\BlazorSQLExample\ChronoMetra`. The launcher sets the stage variable only for its invocation. Use the unchanged normal sandbox launch command for public development:

```powershell
dotnet run --project BlazorSQLExample/BlazorSQLExample.csproj -c Release
```

The public build hides the private navigation entry and returns 404 for the route and private assets. The private build restricts requests to loopback and approved local hostnames, serves known assets through explicit GET/HEAD routes, and rejects startup outside Development. Publishing with the private dependency enabled fails at build time. The anonymous route is for local testing. The sandbox does not stage certificates or serve the private repository tree.

## Design

The top-level sandbox router keeps its Interactive Server mode and the existing static SSR policy for Account. The ChronoMetra route opts out of interactive routing. Its Bootstrap layout renders on the server, and only the two instrument hosts activate in Interactive WebAssembly, with prerendering disabled. Navigation across those hosting boundaries performs a full document load. Removing an instrument inside the page disposes that session, and adding it again reuses the same page runtime and shared renderer.

The sandbox bridge uses the approved 61A component, catalog loader and native controls. Timing commands, committed callbacks and readback run on the browser page. Both mounts use the initialized Blazor client runtime and the independent AOT worker. The host uses the 61A controls, and the sandbox CSS applies `touch-action: manipulation` to each instrument's Start/Stop and Lap/Reset buttons. The existing trusted catalog and managed resource validation handle Compact selection and acquisition.

## Focused verification

| Check | Result |
| --- | --- |
| Build matrix | Public and private Debug and Release all passed with zero errors and the 10 existing nullable warnings. |
| Dependency audit | NuGet reported no vulnerable direct or transitive packages from the configured sources for either sandbox project. |
| Private Chrome and Edge interaction | 24 checks passed in each browser. Anonymous Classic and genuine Compact drew at 204×152 and 326×170 nominal. The page reused Blazor runtime 0, used one matching AOT worker, and opened no SignalR circuit. Offline Lap and Stop delivered synchronous callbacks, both instruments retained independent laps, Classic Grey and Compact Paper/Moderate applied, and Compact resized to 652×340. |
| Lifetime and navigation | Removing and recreating the peer reused the same runtime and worker. The footer stayed hidden with the catalog or a new glow request pending, after normal removal and during three additional remove/recreate cycles. Neither browser logged Blazor disposal errors. Navigation to static Account retired the previous worker. Counter remained interactive, and returning to ChronoMetra created fresh sessions with one page runtime and one worker. |
| Private serving | Public route and asset requests returned 404. Unknown private assets returned 404, a private resource POST returned 405 and a non-loopback Host request returned 403. Private Production startup and publish were rejected. |
| Public sandbox regression | 18 Edge and HTTP checks passed, including the advancing `HH:mm:ss` clock, Counter, live Weather and unit switching, Account static SSR and the protected-route challenge. |
| Data and source boundaries | Verification did not apply migrations or change stored data. The ChronoMetra checkout remained clean. Git whitespace and tracked-file inspection covered the public adapter, tools and documentation. |

To rerun the focused browser test, leave the private instance running on its chosen port and start a public Release instance on a second port in another terminal.

```powershell
$env:ASPNETCORE_ENVIRONMENT = 'Development'
dotnet run --project BlazorSQLExample/BlazorSQLExample.csproj -c Release --no-launch-profile -- --urls http://127.0.0.1:8921
```

In a third terminal, run the dependency-free Node smoke test with Edge. It uses Node's native WebSocket support and temporary browser profiles.

```powershell
$edge = Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe'
node tools/verify-chronometra.mjs $edge 8920 8921
```

## Peer-removal correction

Removing Instrument B exposed a Blazor disposal error in the footer. Holding the initial catalog response reproduced it and captured `The value 'dispose' is not a function` in the browser console. The standalone reference helper returned an already wrapped JavaScript object reference. The sandbox requested an `IJSObjectReference` result, so Blazor wrapped that return value and resolved `dispose` against the outer object. The original smoke test checked the DOM and uncaught browser exceptions. The corrected test also checks the footer and Blazor console errors.

The sandbox now returns a plain disposable handle for Blazor to wrap once. The same shared worker and 61A controls are used, and avoiding a late mount still depends on both the handle's retirement state and the host's connectivity. The ChronoMetra repository was left unchanged. The ChronoMetra navigation entry includes the owner-supplied Bootstrap stopwatch icon, marked decorative for assistive technology.

## Owner retest

1. Open ChronoMetra while signed out. Confirm both instruments draw. Start both using their native buttons, then take a lap on one. Check the named display and committed lap announcement with keyboard and a screen reader if available.
2. Change the Classic palette and apply it. On Compact, try Paper and each glow preset. Resize or choose a larger preset, then return to nominal size. Confirm elapsed time and lap history survive appearance changes.
3. Stop and restart the private launcher after updating the branch. Remove and add instrument B. Confirm the footer stays hidden and B starts fresh while A retains its history. Visit Counter and Account Login, then return to ChronoMetra. Both instruments start fresh after the full navigation.
4. With both displays loaded, use the browser's offline option and try Start/Stop and Lap/Reset. Restore connectivity before navigating or selecting an uncached resource. Test the existing signed-in sandbox routes using your approved test account if desired.

The offline run covers already mounted instruments. Device and assistive-technology qualification, broader lifecycle testing and performance under realistic consumer workloads remain for subsequent qualification. The tests did not exercise signed-in SQL write paths.
