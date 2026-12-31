import { initialize } from "./private-chronometra/chronometra.js";
import { loadCompactSource } from "./private-chronometra/demo-resources.js";
import { mountInstrument } from "./private-chronometra/reference-instrument.js";

let compactCatalog;

export function mountInstrumentHost(host, kind) {
    if (!host?.isConnected) return null;

    const runtime = globalThis.getDotnetRuntime?.(0);
    if (!runtime) throw new Error("The Blazor client runtime is unavailable.");

    let retired = false;
    let instrument;
    const active = () => host.isConnected && !retired;

    function showMessage(text, role) {
        const message = host.appendChild(document.createElement("p"));
        message.setAttribute("role", role);
        message.textContent = text;
    }

    async function start() {
        compactCatalog ??= loadCompactSource().then(resources => ({ resources }), error => ({ error }));
        await initialize({ runtime });
        const { resources, error } = await compactCatalog;
        if (!active()) return;

        if (error && kind === "modern") showMessage("Classic available. " + error.message, "status");
        instrument = mountInstrument(host, { kind: resources ? kind : "classic", resources, nominal: true });
    }

    void start().catch(error => {
        if (active()) showMessage(error.message, "alert");
    });

    // IJSObjectReference wraps this plain object when Blazor receives it.
    return {
        dispose() {
            retired = true;
            return instrument?.dispose();
        }
    };
}
