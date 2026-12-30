# Burst 61B.1 — .NET 10 migration

The migration started from `master` at `d48fa30b6898191ae32aa6e8aad4448a17e8ffc4`. The application targets .NET 10 and uses its existing Interactive Server host, ASP.NET Core Identity and EF Core SQL Server provider. `App.razor` continues to render `/Account` using static SSR and the other existing routes using Interactive Server. Development still loads `ConnectionStrings:DefaultConnection` through the existing user-secrets setup. [ASP.NET Core render modes](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/render-modes?view=aspnetcore-10.0)

## Dependency changes

| Dependency | Migration |
| --- | --- |
| ASP.NET Core QuickGrid EF adapter, EF diagnostics and Identity EF stores | 8.0.2 → 10.0.16 |
| EF Core SQL Server and EF Core Tools | 8.0.2 → 10.0.16 |
| Web CodeGeneration Design | 8.0.1 → 10.0.3 |
| Newtonsoft.Json | 13.0.3 → 13.0.4, the minimum required by EF Core Design 10.0.16 |
| NuGet.Protocol and transitive NuGet.Packaging | The scaffolder selected 6.12.1. Pinning `NuGet.Protocol` at 6.12.5 brings both packages to the patched 6.12 line. |

Restore initially reported the Newtonsoft.Json downgrade and audit warnings for the two NuGet libraries. The final direct and transitive audit reported no vulnerable packages from the configured sources. Restore and the audit completed without NuGet connectivity warnings. Use a current serviced .NET 10 SDK and ASP.NET Core runtime for deployment. [NuGet advisory](https://github.com/advisories/GHSA-g4vj-cjjj-v7hg) · [.NET 10 servicing release](https://github.com/dotnet/core/blob/main/release-notes/10.0/10.0.16/10.0.16.md)

## Verification

| Check | Result |
| --- | --- |
| Builds and test discovery | The .NET 8 baseline Debug build succeeded with 10 nullable warnings. The .NET 10 Debug and Release builds succeeded. The initial .NET 10 builds added 15 `BL0008` warnings. After the form-binding follow-up, non-incremental Debug and Release builds each reported zero errors, zero `BL0008` warnings and the same 10 nullable warnings. `dotnet test` completed and the solution has no test project. |
| Application startup and navigation | Both versions started on loopback using Development configuration. The .NET 10 Release app passed 18 browser and HTTP checks, including framework JavaScript and scoped CSS, Interactive Server markers, Counter parameter and button handling, in-document Weather navigation, and a full document transition to static Account login. |
| Clock and JavaScript | The browser clock showed zero-padded hours, minutes and seconds and advanced across two updates over the `/_blazor` circuit on both versions. The clock uses a server timer and the Blazor JavaScript client to update the document. |
| Calculator and Weather | The Calculator component returned the expected value for valid input, `ERROR` for invalid input and zero after Clear. A recording `IJSRuntime` verified the Calculator's console invocation. The live Weather lookup, unit switch and actual browser interop passed in Edge. |
| Authentication | Login and Register rendered using static SSR with antiforgery. Anonymous requests to protected routes challenged to Login. Normal Login form submissions with blank values returned required-field messages on both versions. |
| SQL Server, Movie and Identity | EF Core reported no difference from the retained migration snapshot. The upgraded SQL Server provider opened the configured connection and ran read-only queries against the Movie and Identity models. The probe recorded success without database or user values. |

The verification machine used SDK `10.0.403` and the installed `10.0.14` runtime for the .NET 10 run.

## Form-binding follow-up

Fourteen Account forms and Movie Create now initialize their bound model with `??= new()` in `OnInitialized` or `OnInitializedAsync`, after Blazor applies the submitted parameters. Delete Personal Data already initialized its model in that lifecycle method. Submitted models keep their values, while absent models start with a default object so the existing validation can run. No warning suppressions were added. Existing redirect handling, authentication, antiforgery and the route-dependent render modes are preserved. [Microsoft guidance for BL0008](https://learn.microsoft.com/en-us/aspnet/core/diagnostics/bl0008?view=aspnetcore-10.0)

The Release app passed 13 focused HTTP checks. Login, Register, Forgot Password, Resend Email Confirmation, Reset Password and Movie Create each handled both an invalid submission with model fields and a submission containing only the form handler and antiforgery token. Both returned HTTP 200 with the expected validation messages. Submitted email and Movie fields were retained, and Reset Password retained its existing query-derived code. A Login POST without the antiforgery token was still rejected with HTTP 400. The pre-fix missing-model Login POST had produced HTTP 500 on both .NET 8 and .NET 10. The follow-up submitted only invalid forms and made no schema or stored-data changes.

In the follow-up Edge comparison, the original and corrected .NET 10 Release builds each passed 17 browser and HTTP checks covering the interactive Counter and Weather, Weather interop, Account navigation, antiforgery and anonymous authorization challenges. The initially formatted clock stopped advancing in both builds during the matched rerun, despite the open Blazor circuit. The initial migration run had observed working clock updates. The shared timeout remains a separate finding, and the Clock source is unchanged.

## Owner retest

Use your existing Development configuration and SQL Server connection. Run these commands from the repository root.

```powershell
dotnet restore BlazorSQLExample.sln --force-evaluate
dotnet build BlazorSQLExample.sln -c Debug --no-restore
dotnet build BlazorSQLExample.sln -c Release --no-restore
dotnet package list --project BlazorSQLExample/BlazorSQLExample.csproj --vulnerable --include-transitive
dotnet run --project BlazorSQLExample/BlazorSQLExample.csproj -c Release --no-build
```

Open the URL printed by the app. Check the Clock display advances in `HH:mm:ss` format, the Counter increments and Weather loads a city and switches units. Verify anonymous Calculator and Movies navigation redirects to Login. Before the form-binding follow-up, the owner confirmed that direct sign-in redirected to the homepage. Retest the updated branch with an existing confirmed account on an approved test database. Open Login directly and confirm sign-in returns to the homepage. Sign out, open Calculator or Movies, and confirm the login redirect returns you to that page after successful sign-in. If Visual Studio pauses on the handled `NavigationException`, continue execution and verify the browser redirect and signed-in navigation.

Open Account Manage and verify the profile and email form values. In Change Password, leave a required field blank to verify validation without changing credentials. If an existing test account uses two-factor authentication, verify the normal authenticator-code prompt and sign-in. Check Calculator input, open and sort the Movie list, and verify Details on an existing movie. In Movie Create, leave Title empty and confirm Genre and Price survive validation. Use the existing account and data for these checks. Review build and audit output against the results above.

## Burst 61B.2 integration considerations

The intended ChronoMetra page will be anonymously accessible and use client-local WebAssembly. `Routes` currently inherits Interactive Server outside `/Account`. The future integration needs an explicit route render-mode boundary that preserves the `/Account` static SSR flow and the existing Interactive Server routes. Keep ChronoMetra's page and worker assets version-matched and preserve their deployment base path. Identity and SQL Server access stay in the existing server application. The 61B.1 app continues to register only Interactive Server.
