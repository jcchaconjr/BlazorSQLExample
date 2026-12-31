import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [edge, privatePort = '8920', publicPort = '8921', output] = process.argv.slice(2);
if (!edge) throw new Error('Usage: node tools/verify-chronometra.mjs <Edge executable> [private port] [public port] [result JSON]');
const local = port => new URL('http://127.0.0.1:' + Number(port));
const origin = local(privatePort);
const publicOrigin = local(publicPort);
const checks = [];
const check = (value, label) => { assert.ok(value, label); checks.push(label); };
const html = (url, path, options) => fetch(new URL(path, url), { redirect: 'manual', ...options });
const get = async (url, path) => {
    const response = await html(url, path);
    assert.equal(response.status, 200, path);
    return response.text();
};

const privatePage = await get(origin, '/chronometra');
check(privatePage.includes('"type":"webassembly"') && !privatePage.includes('"type":"server"') &&
    !privatePage.includes('id="instrument-a"'), 'Anonymous route contains only the non-prerendered WebAssembly instrument boundary');
check((await get(publicOrigin, '/')).includes('"type":"server"') &&
    !(await get(publicOrigin, '/')).includes('href="chronometra"'), 'Public build keeps Interactive Server and omits private navigation');
const privatePaths = [
    '/private-chronometra/chronometra.js', '/private-chronometra/worker/render-worker.js',
    '/browser-resources/catalog.json', '/owner-compact/coverage.a8'
];
for (const path of ['/chronometra', ...privatePaths]) {
    assert.equal((await html(publicOrigin, path)).status, 404, path);
}
for (const path of privatePaths) {
    assert.equal((await html(origin, path, { method: 'HEAD' })).status, 200, path);
}
for (const path of ['/private-chronometra/blazor-reference.js', '/browser-resources/references.json', '/owner-compact/other.a8', '/private-chronometra/worker/appsettings.json']) {
    assert.equal((await html(origin, path)).status, 404, path);
}
assert.equal((await html(origin, privatePaths[2], { method: 'POST' })).status, 405);
check(true, 'Private assets have fixed GET/HEAD routes and the public host exposes none');
const login = await get(origin, '/Account/Login');
const movies = await html(origin, '/movies');
check(login.includes('__RequestVerificationToken') && !login.includes('"type":"server"') &&
    !login.includes('"type":"webassembly"') && movies.status === 302 &&
    new URL(movies.headers.get('location'), origin).pathname === '/Account/Login',
    'Static Account SSR, antiforgery and protected Movies challenge remain active');

const profile = await mkdtemp(join(tmpdir(), 'sandbox-chronometra-'));
const browser = spawn(edge, ['--headless=new', '--edge-skip-compat-layer-relaunch', '--no-first-run',
    '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
    { windowsHide: true, stdio: 'ignore' });
async function until(test, label) {
    const deadline = performance.now() + 16000;
    while (performance.now() < deadline) {
        try { const value = await test(); if (value) return value; } catch { /* Navigation may replace the document. */ }
        await delay(60);
    }
    throw new Error(label);
}
let socket;
let id = 0;
const pending = new Map();
const errors = [];
const consoleErrors = [];
let paused;
const assertFooterHidden = async label => check(
    await run('getComputedStyle(document.getElementById("blazor-error-ui")).display === "none"'),
    label + ' leaves the footer error bar hidden');
const workers = new Map();
let serverConnections = 0;
let serverFrames = 0;
function call(method, params = {}) {
    return new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
    });
}
async function run(expression) {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
}
const click = selector => run('document.querySelector(' + JSON.stringify(selector) + ').click()');
const action = (id, name) => '#' + id + ' [data-action="' + name + '"]';
const select = (id, name, value) => run('(() => { const field = document.querySelector(' +
    JSON.stringify('#' + id + ' [data-field="' + name + '"]') +
    '); field.value = ' + JSON.stringify(value) + '; field.dispatchEvent(new Event("change", { bubbles: true })); })()');
const state = () => run('["instrument-a", "instrument-b"].map(id => {' +
    'const host = document.getElementById(id), canvas = host?.querySelector("canvas");' +
    'return { status: host?.querySelector(".status")?.textContent, error: host?.querySelector(".error")?.textContent,' +
    'name: canvas?.getAttribute("aria-label"), lap: host?.querySelector(".completed")?.textContent,' +
    'width: canvas?.width, height: canvas?.height,' +
    'pixel: canvas && Array.from(canvas.getContext("2d").getImageData(1,1,1,1).data).join(",") }; })');
const isReady = (entry, style) => entry?.status === 'ready | ' + style + ' | display available';

try {
    const debugPort = await until(async () => parseInt(await readFile(join(profile, 'DevToolsActivePort'), 'utf8'), 10), 'Edge did not start');
    const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
    socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        socket.addEventListener('open', resolve, { once: true });
        socket.addEventListener('error', reject, { once: true });
    });
    socket.addEventListener('message', event => {
        const message = JSON.parse(event.data);
        if (message.id) {
            const response = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) response?.reject(new Error(message.error.message));
            else response?.resolve(message.result);
        }
        const data = message.params;
        if (message.method === 'Fetch.requestPaused') paused = data.requestId;
        if (message.method === 'Runtime.consoleAPICalled' && data.type === 'error') {
            consoleErrors.push(data.args.map(entry => entry.value ?? entry.description).join(' '));
        }
        if (message.method === 'Runtime.exceptionThrown') errors.push(data.exceptionDetails.exception?.description ?? data.exceptionDetails.text);
        if (message.method === 'Network.webSocketCreated' && new URL(data.url).pathname === '/_blazor') serverConnections++;
        if (message.method === 'Network.webSocketFrameReceived') serverFrames++;
        if (['Target.targetCreated', 'Target.targetInfoChanged'].includes(message.method) && data.targetInfo.type === 'worker') {
            workers.set(data.targetInfo.targetId, data.targetInfo.url);
        }
        if (message.method === 'Target.targetDestroyed') workers.delete(data.targetId);
    });
    await call('Runtime.enable');
    await call('Network.enable');
    await call('Target.setDiscoverTargets', { discover: true });
    await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });

    await call('Page.navigate', { url: new URL('/', origin).href });
    await until(async () => serverFrames >= 3 && await run('!!document.querySelector(\'a[href="chronometra"]\')'), 'Interactive Server landing page not ready');
    await run('window.sandboxServerDocument = true');
    await call('Fetch.enable', { patterns: [{ urlPattern: '*/browser-resources/catalog.json' }] });
    await click('a[href="chronometra"]');
    await until(() => paused, 'Initial catalog request was not held');
    check(await run('!!document.querySelector(\'a[href="chronometra"] [aria-hidden="true"] svg.bi-stopwatch-fill\')'),
    'ChronoMetra navigation displays the decorative Bootstrap stopwatch icon');
    await click('#toggle-chronometer-peer');
    await until(() => run('!document.querySelector("#instrument-b")'), 'Pending peer host was not removed');
    await call('Fetch.continueRequest', { requestId: paused });
    await call('Fetch.disable');
    await until(async () => isReady((await state())[0], 'classic'), 'A did not finish loading after B was removed');
    await assertFooterHidden('Removing B while the catalog is pending');
    await click('#toggle-chronometer-peer');
    let initial;
    await until(async () => {
        initial = await state();
        return isReady(initial[0], 'classic') && isReady(initial[1], 'modern');
    }, 'Classic and Compact did not become available');
    check(initial.every(entry => entry.name && entry.width && entry.height), 'Both independent displays draw and expose semantic names');
    const contract = await run('globalThis.getDotnetRuntime(0).getAssemblyExports("ChronoMetra.Browser.dll").then(x => x.ChronoMetra.Browser.BrowserExports.Contract())');
    assert.match(contract, /^1\|10\|True\|/);
    assert.ok(await run('globalThis.isSecureContext && !globalThis.getDotnetRuntime(1)'), 'Blazor should own the only page runtime');
    assert.equal(workers.size, 1, 'One dedicated worker target must serve both displays');
    assert.ok(await run('!window.sandboxServerDocument'), 'Expected a fresh document across the route boundary');
    assert.ok(await run('!performance.getEntriesByType("resource").some(entry => new URL(entry.name).pathname.startsWith("/_blazor/"))'),
        'The instrument document should not negotiate a SignalR circuit');
    check(true, 'Compatible page runtime 0, one shared rendering worker and no instrument SignalR circuit');
    check(await run('(() => { const buttons = [...document.querySelectorAll(".chronometra-instrument button[data-action=startStop], .chronometra-instrument button[data-action=lapReset]")];' +
        'return buttons.length === 4 && buttons.every(button => getComputedStyle(button).touchAction === "manipulation"); })()'),
        'Both sets of timing buttons use the scoped touch-action policy');

    await call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    try {
        await click(action('instrument-a', 'startStop'));
        await until(async () => /running/i.test((await state())[0].name), 'Instrument A did not run offline');
        check(await run('(() => { document.querySelector("#instrument-a [data-action=lapReset]").click();' +
            'return document.querySelector("#instrument-a .completed").textContent.startsWith("Lap 1:") &&' +
            '!document.querySelector("#instrument-b .completed").textContent; })()'),
            'Offline Lap synchronously updates A and leaves B untouched');
        await click(action('instrument-a', 'startStop'));
    } finally {
        await call('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    }

    const stoppedLap = (await state())[0].lap;
    check(stoppedLap.startsWith('Lap 2:'), 'Offline Stop synchronously completes A’s final lap');
    await click(action('instrument-b', 'startStop'));
    await click(action('instrument-b', 'startStop'));
    check((await state())[1].lap.startsWith('Lap 1:') && (await state())[0].lap === stoppedLap,
        'Instrument B has independent timing and lap history');

    await select('instrument-b', 'palette', 'paper');
    await select('instrument-b', 'glow', '2');
    await click(action('instrument-b', 'apply'));
    await until(async () => {
        const [a, b] = await state();
        return isReady(b, 'modern') && b.pixel !== initial[1].pixel && a.lap === stoppedLap && !b.error;
    }, 'Modern palette and glow change did not produce the matching presentation');
    await select('instrument-b', 'size', '2');
    await click(action('instrument-b', 'resize'));
    await until(async () => {
        const entry = (await state())[1];
        return isReady(entry, 'modern') && entry.width > initial[1].width;
    }, 'Compact resize did not update geometry');
    check(await run('performance.getEntriesByType("resource").some(entry => new URL(entry.name).pathname === "/browser-resources/moderate.json")'),
        'Compact Paper and Moderate glow load and resize without resetting the Classic peer');
    await select('instrument-a', 'palette', 'grey');
    await click(action('instrument-a', 'apply'));
    await until(async () => {
        const [a, b] = await state();
        return isReady(a, 'classic') && a.pixel !== initial[0].pixel && a.lap === stoppedLap && b.lap.startsWith('Lap 1:');
    }, 'Classic palette change did not preserve the sessions');
    check(true, 'Classic palette changes independently of Compact');

    await run('void (window.savedSandboxRuntime = getDotnetRuntime(0))');
    await click('#toggle-chronometer-peer');
    await until(() => run('!document.querySelector("#instrument-b")'), 'Peer host did not retire');
    await click('#toggle-chronometer-peer');
    await until(async () => isReady((await state())[1], 'modern'), 'Peer did not recreate');
    check(workers.size === 1 && await run('savedSandboxRuntime === getDotnetRuntime(0) && !getDotnetRuntime(1)') &&
        (await state())[0].lap === stoppedLap && !(await state())[1].lap, 'Peer recreation reuses the runtime and starts a fresh session');

    await assertFooterHidden('Removing and adding a ready B');
    paused = undefined;
    await call('Fetch.enable', { patterns: [{ urlPattern: '*/browser-resources/stronger.json' }] });
    await select('instrument-b', 'glow', '4');
    await click(action('instrument-b', 'apply'));
    await until(() => paused, 'New Compact glow request was not held');
    await click('#toggle-chronometer-peer');
    await until(() => run('!document.querySelector("#instrument-b")'), 'B was not removed during acquisition');
    await call('Fetch.disable');
    await assertFooterHidden('Removing B while glow acquisition is pending');
    check((await state())[0].lap === stoppedLap, 'Pending B removal preserves A’s lap history');
    for (let cycle = 0; cycle < 3; cycle++) {
        await click('#toggle-chronometer-peer');
        await until(async () => isReady((await state())[1], 'modern'), 'B did not recreate');
        await click('#toggle-chronometer-peer');
        await until(() => run('!document.querySelector("#instrument-b")'), 'B did not retire');
        await assertFooterHidden('Repeated peer removal ' + (cycle + 1));
    }
    const previousWorker = workers.keys().next().value;
    await click('a[href="Account/Login"]');
    await until(() => run('location.pathname === "/Account/Login" && !document.querySelector("#instrument-a") && !!document.querySelector("input[name=__RequestVerificationToken]")'),
        'Navigation to static Account did not complete');
    await until(() => !workers.has(previousWorker), 'Navigation left the previous worker alive');
    await click('a[href="counter"]');
    await until(() => run('location.pathname === "/counter" && !!document.querySelector("p[role=status]")'), 'Counter return failed');
    for (let attempt = 0; attempt < 8; attempt++) {
        await click('button.btn-primary');
        await delay(250);
        if (await run('/^Current count: [1-9]\\d*$/.test(document.querySelector("p[role=status]")?.textContent ?? "")')) break;
    }
    check(await run('/^Current count: [1-9]\\d*$/.test(document.querySelector("p[role=status]")?.textContent ?? "")'), 'Counter responds after navigating back from Account');
    await click('a[href="chronometra"]');
    await until(async () => isReady((await state())[0], 'classic') && isReady((await state())[1], 'modern'), 'ChronoMetra did not return');
    check(workers.size === 1 && (await state()).every(entry => !entry.lap) && await run('!window.savedSandboxRuntime && !getDotnetRuntime(1)'),
        'Account and Interactive Server navigation retires the old document; return creates fresh independent sessions');
    check(errors.length === 0 && consoleErrors.length === 0, 'No uncaught exceptions or Blazor console errors');
    const result = { checks, consoleErrors, contract, serverConnections, renderingWorkerTargets: workers.size, initial };
    if (output) await writeFile(output, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
} catch (error) {
    console.error(JSON.stringify({ checks, errors, consoleErrors, workerUrls: [...workers.values()], state: await state().catch(() => null) }, null, 2));
    throw error;
} finally {
    socket?.close();
    browser.kill();
}
