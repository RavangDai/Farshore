import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { ARCADE_PREFS, ARCADE_SAVE, newArcade } from "../src/lib/arcade/arcade.ts";

const origin = process.env.FARSHORE_HUD_TEST_URL || "http://localhost:53173";
const output = path.resolve(process.env.FARSHORE_HUD_TEST_OUTPUT || ".tmp/phase2-visual");
await mkdir(output, { recursive: true });
const profile = await mkdtemp(path.join(output, "browser-"));
const chrome = spawn(process.env.FARSHORE_TEST_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--disable-background-networking", "--disable-sync", "--no-first-run", "--mute-audio",
  "about:blank",
], { stdio: "ignore", windowsHide: true });
const wait = async (fn, label, checks = 180) => {
  let last;
  for (let i = 0; i < checks; i++) {
    try { if (await fn()) return; } catch (error) { last = error; }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${label}`, { cause: last });
};
let socket;
try {
  let port;
  await wait(async () => { port = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/)[0]; return port; }, "isolated Chrome");
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    if (message.error) call.reject(new Error(message.error.message));
    else call.resolve(message.result);
  });
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const visible = async (sel) => await evaluate(`Boolean(document.querySelector(${JSON.stringify(sel)})?.getClientRects().length)`);
  const until = (sel) => wait(() => visible(sel), sel);
  const click = async (sel) => {
    await until(sel);
    await evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
  };
  const styles = async (sel) => {
    await until(sel);
    return evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
      const css = getComputedStyle(el), r = el.getBoundingClientRect();
      return { background: css.backgroundColor, backdrop: css.backdropFilter, width: Math.round(r.width), height: Math.round(r.height) }; })()`);
  };
  const capture = async (name, target) => {
    await until(target);
    await sleep(520);
    const actual = await styles(target);
    const image = await command("Page.captureScreenshot", { format: "png" });
    await writeFile(path.join(output, name + ".png"), Buffer.from(image.data, "base64"));
    console.log(name, JSON.stringify(actual));
  };
  const metrics = async (width, height, mobile = false) => {
    await command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    await command("Emulation.setTouchEmulationEnabled", { enabled: mobile });
  };
  await command("Page.enable");
  await command("Network.enable");
  await command("Emulation.setFocusEmulationEnabled", { enabled: true });
  await command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await command("Browser.setPermission", { origin, permission: { name: "fullscreen", allowWithoutGesture: true }, setting: "granted" });
  const read = expr => evaluate(`(() => {const s = window.__round.state(); return ${expr};})()`);
  const ekey = (key, type, autoRepeat = false) => command("Input.dispatchKeyEvent", {
    type, key, autoRepeat, code: key === " " ? "Space" : /^[a-z]$/.test(key) ? "Key" + key.toUpperCase() : key === "]" ? "BracketRight" : key,
    ...(/^[a-z]$/.test(key) && type === "keyDown" ? { text: key, unmodifiedText: key } : {}),
    ...(key === "Enter" ? { windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r", unmodifiedText: "\r" } : {}) } : {}),
  });
  const press = async key => { await ekey(key, "keyDown"); await sleep(90); await ekey(key, "keyUp"); };
  const openGallery = async () => {
    await until(".cn-menu");
    await evaluate("[...document.querySelectorAll('.cn-menu-item')].find(b => b.textContent.trim() === 'How to Play').click()");
    await until(".cn-demo-grid");
    await until(".cn-backdrop .cn-art-img");
    await evaluate("Promise.all([...document.querySelectorAll('.cn-backdrop .cn-art-img, .cn-demo-card img')].map(img => img.decode()))");
  };
  const enter = async id => {
    await click("#cn-demo-" + id);
    await until('.fs-demo-ui[data-status="playing"]');
    assert.equal(await read("s.id"), id);
    assert.equal(await read("s.practice"), true);
    assert.equal(await read("s.difficulty"), "easy");
    await until(".fh-dock");
    await wait(() => evaluate("(() => {const s=document.querySelector('.fh-panel > .glass-backdrop');return s?.getBoundingClientRect().width > 0 && getComputedStyle(document.querySelector('.fh-dock')).position === 'absolute';})()"), id + " HUD styles");
  };
  const leave = async (id, keyboard = false) => {
    if (keyboard) await press("Escape");
    else await click(".fs-demo-actions button:last-child");
    await until(".cn-demo-grid");
    await wait(() => evaluate(`document.activeElement.id === 'cn-demo-${id}'`), "gallery focus returns to " + id);
  };
  const pressed = code => evaluate('document.querySelector(\'.fh-key[data-code="' + code + '"]\')?.dataset.pressed');
  const glass = selector => evaluate("getComputedStyle(document.querySelector(" + JSON.stringify(selector + " > .glass-backdrop") + ")).backdropFilter");
  const inFrame = () => evaluate("(() => {const p=document.querySelector('.fh-panel'), f=p.closest('.fs-stage-canvas'), a=p.getBoundingClientRect(), b=f.getBoundingClientRect();return a.width>0 && a.height>0 && a.left>=b.left-1 && a.right<=b.right+1 && a.top>=b.top-1 && a.bottom<=b.bottom+1;})()");
  const clearOf = selector => evaluate("(() => {const p=document.querySelector('.fh-panel').getBoundingClientRect(); return [...document.querySelectorAll(" +
    JSON.stringify(selector) + ")].every(e=>{const b=e.getBoundingClientRect();return !b.width || !b.height || b.left>=p.right-1 || b.right<=p.left+1 || b.top>=p.bottom-1 || b.bottom<=p.top+1;});})()");
  const mode = expected => wait(() => evaluate("document.querySelector('.fh-dock')?.dataset.mode === " + JSON.stringify(expected)), expected);
  const clickReal = async selector => {
    await until(selector);
    const pos = await evaluate("(() => { const r=document.querySelector(" + JSON.stringify(selector) + ").getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()");
    await command("Input.dispatchMouseEvent", { ...pos, type: "mousePressed", button: "left", clickCount: 1 });
    await command("Input.dispatchMouseEvent", { ...pos, type: "mouseReleased", button: "left", clickCount: 1 });
  };
  const save = newArcade();
  save.started = true;
  await command("Page.addScriptToEvaluateOnNewDocument", { source:
    "if (location.origin === " + JSON.stringify(origin) + ' && !sessionStorage.testSeeded) {' +
    "localStorage.setItem(" + JSON.stringify(ARCADE_SAVE) + "," + JSON.stringify(JSON.stringify(save)) + ");" +
    "localStorage.setItem(" + JSON.stringify(ARCADE_PREFS) + ', JSON.stringify({revision:2,difficulty:"easy",still:false,sound:false}));' +
    'localStorage.setItem("farshore-graphics-v1","balanced");localStorage.setItem("farshore-transparency-v1","glass");sessionStorage.testSeeded="yes";}' +
    "window.testPad=null; navigator.getGamepads=()=>[window.testPad];"
  });
  await metrics(1440, 900);
  await command("Page.navigate", { url: origin });
  await openGallery();
  await enter("cyclops");
  await mode("expanded");
  assert.ok(await inFrame(), "the controls are contained by the actual gameplay frame");
  const frost = await glass(".fh-panel");
  assert.match(frost, /blur\(25\./, "the frosted panel samples the live game");
  const capSize = await styles('.fh-key[data-code="KeyW"]');
  assert.ok(capSize.width >= 32 && capSize.width <= 42, "the desktop key top is keyboard-sized");
  assert.equal(await evaluate("document.querySelector('.fh-alternate').textContent"), "or");
  const frameHeight = await evaluate("document.querySelector('.fs-stage-frame').getBoundingClientRect().height");
  const up = await evaluate("(() => { const r=code=>document.querySelector('.fh-key[data-code=\"'+code+'\"]').getBoundingClientRect(); return {w:r('KeyW').y,a:r('KeyA').y,u:r('ArrowUp').y,l:r('ArrowLeft').y}; })()");
  assert.ok(up.w < up.a && up.u < up.l, "both four-key layouts have a physical upper row");
  await ekey("ArrowLeft", "keyDown");
  await wait(() => read("s.lane === 0"), "lane change");
  assert.equal(await pressed("ArrowLeft"), "true");
  assert.equal(await pressed("KeyA"), "false");
  await ekey(" ", "keyDown");
  await wait(() => read("s.jump > 0"), "jump");
  assert.equal(await pressed("Space"), "true");
  assert.equal(await pressed("ArrowLeft"), "true");
  await capture("after-cyclops-desktop", ".fh-panel > .glass-backdrop");
  assert.ok(await evaluate("(() => {const k=document.querySelector('.fh-key[data-code=\"Space\"]');return k.firstElementChild.getBoundingClientRect().y-k.getBoundingClientRect().y >= 2;})()"), "the physical face remains depressed");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.fh-key[data-code=\"KeyW\"] .fh-key-face')).transform"), "none");
  await ekey(" ", "keyUp");
  await ekey("ArrowLeft", "keyUp");
  assert.equal(await pressed("Space"), "false");
  await wait(() => read("s.grounded"), "return to ground");
  await press("s");
  assert.ok(await read("s.slide > 0"), "slide reaches Phase 1 movement state");
  await click(".fh-button[aria-label='Collapse controls']");
  await mode("compact");
  assert.equal(await evaluate("document.querySelector('.fs-stage-frame').getBoundingClientRect().height"), frameHeight, "the HUD does not resize the camera");
  await click(".fh-button[aria-label='Expand controls']");
  await mode("expanded");
  await evaluate("(() => {const el=document.querySelector('.fs-stage'), request=el.requestFullscreen.bind(el); el.requestFullscreen=(...args)=>{window.fullscreenAttempt='called';return request(...args).catch(e=>{window.fullscreenAttempt=e.name+': '+e.message;throw e;});};})()");
  await clickReal("button[aria-label='Play fullscreen']");
  const fullscreen = await wait(() => evaluate("document.fullscreenElement ? 'entered' : window.fullscreenAttempt?.includes(':') ? window.fullscreenAttempt : ''"), "fullscreen request", 35)
    .then(() => evaluate("document.fullscreenElement ? 'entered' : window.fullscreenAttempt"))
    .catch(() => evaluate("({attempt:window.fullscreenAttempt, enabled:document.fullscreenEnabled, active:navigator.userActivation.isActive})"));
  assert.equal(fullscreen, "entered", "the fullscreen button enters fullscreen");
  assert.ok(await inFrame(), "fullscreen contains the controls");
  await capture("after-cyclops-fullscreen", ".fh-panel > .glass-backdrop");
  await clickReal("button[aria-label='Leave fullscreen']");
  await wait(() => evaluate("!document.fullscreenElement"), "windowed");
  await evaluate("document.querySelector('.fs-arena').focus()");
  await ekey("ArrowRight", "keyDown");
  await evaluate("window.dispatchEvent(new Event('blur'))");
  await until(".fs-demo-ui[data-status='paused']");
  assert.equal(await visible(".fh-dock"), false);
  await evaluate("window.dispatchEvent(new Event('focus'))");
  await ekey("ArrowRight", "keyUp");
  await click(".fs-demo-hint button");
  await mode("expanded");
  assert.equal(await pressed("ArrowRight"), "false");
  await leave("cyclops", true);
  console.log("Cyclops keycaps, jump, slide, compact, expanded, fullscreen and blur passed");

  await metrics(390, 844, true);
  await enter("lotus");
  await capture("after-lotus-mobile", ".fh-panel > .glass-backdrop");
  assert.ok(await inFrame(), "phone controls remain in the garden viewport");
  assert.ok(await clearOf(".sc-lotus .sc-dpad button"), "the Lotus touch compass has its own area");
  await leave("lotus", true);
  await metrics(1440, 900);

  const trials = [
    ["lotus", "ArrowUp", "s.player.y", (a,b) => b < a],
    ["aeolus", "w", "s.steer", (_,b) => b === -1],
    ["circe", "ArrowLeft", "s.column", (a,b) => b < a],
    ["sirens", "a", "!!s.judge", (_,b) => b === true],
    ["scylla", "ArrowUp", "s.guard", (a,b) => b < a],
    ["calypso", " ", "s.row", (a,b) => b !== a],
    ["bow", " ", "s.drawing", (_,b) => b === true],
  ];
  for (const [id, key, expr, changed] of trials) {
    await enter(id);
    assert.ok(await inFrame(), id + " controls stay in the viewport");
    assert.match(await glass(".fh-panel"), /blur\(/, id + " uses shared frosted glass");
    await capture("after-" + id + "-desktop", ".fh-panel > .glass-backdrop");
    const before = await read(expr);
    await ekey(key, "keyDown");
    await wait(async () => changed(before, await read(expr)), id + " action");
    await ekey(key, "keyUp");
    if (id === "circe") {
      const column = await read("s.column");
      await ekey("d", "keyDown");
      await ekey("d", "keyDown", true);
      await ekey("d", "keyUp");
      assert.equal(await read("s.column"), column + 1, "repeat does not select an extra column");
    }
    await leave(id, true);
    console.log(id + " gameplay input passed");
  }

  if (process.env.FARSHORE_HUD_VISUAL_GRID) {
    await metrics(390, 844, true);
    for (const id of ["cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"]) {
      await enter(id);
      assert.ok(await inFrame(), id + " controls stay inside the phone viewport");
      await capture("after-" + id + "-mobile", ".fh-panel > .glass-backdrop");
      const touch = { cyclops: ".fs-touch-pad button", aeolus: ".aeo-touch button", circe: ".sc-circe-pad button", scylla: ".st2-controls button", calypso: ".sc-dpad button", bow: ".fs-hall-draw" }[id];
      if (touch) assert.ok(await clearOf(touch), id + " native buttons are clear of the HUD");
      if (id === "bow") assert.ok(await evaluate("document.querySelector('.fh-panel').getBoundingClientRect().bottom <= document.querySelector('.fs-hall-canvas').getBoundingClientRect().bottom + 1"), "Ithaca's controls sit over the rendered hall");
      if (["cyclops", "circe", "sirens", "scylla", "calypso", "bow"].includes(id)) await mode("contextual");
      if (id === "bow") {
        await click(".fh-button[aria-label='Expand controls']");
        await mode("expanded");
        assert.ok(await clearOf(touch), "Ithaca's expanded controls keep Draw visible");
      }
      await leave(id, true);
    }
    await metrics(1440, 900);
  }

  await command("Page.reload");
  await until(".cn-menu");
  await click("button[aria-label='Settings']");
  await click("#gs-tab-controls");
  await evaluate("(() => { const s=document.querySelector('.fh-bindings select'); s.value='cyclops'; s.dispatchEvent(new Event('change',{bubbles:true})); })()");
  await click("button[aria-label^='Leap primary binding']");
  await evaluate("document.querySelector('[data-key-capture]').focus()");
  await press("d");
  assert.match(await evaluate("document.querySelector('.fh-binding-status').textContent"), /already assigned/);
  await press("Escape");
  assert.ok(await visible("#gs-tab-controls"));
  assert.equal(await visible("[data-key-capture]"), false);
  await click("button[aria-label^='Leap primary binding']");
  await evaluate("document.querySelector('[data-key-capture]').focus()");
  await press("j");
  assert.match(await evaluate("document.querySelector('.fh-binding-status').textContent"), /bound to J/);
  await click("#gs-tab-hud");
  await until(".fh-preview");
  const slider = (label, value) => evaluate("(() => {const x=document.querySelector('input[aria-label=\"'+" + JSON.stringify(label) + "+'\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x," + value + "); x.dispatchEvent(new Event('input',{bubbles:true}));})()");
  const previewTint = () => evaluate("getComputedStyle(document.querySelector('.fh-preview .fh-panel > .glass-tint')).backgroundImage");
  const defaultTint = await previewTint();
  await click(".fh-material-settings");
  await until("#gs-glass-title");
  await slider("Frost intensity", 1);
  await slider("Glass transparency", .4);
  await click("#gs-tab-hud");
  await until(".fh-preview .fh-panel");
  assert.match(await glass(".fh-preview .fh-panel"), /^blur\(32px\)/);
  assert.notEqual(await previewTint(), defaultTint);
  const maxFrost = await glass(".fh-preview .fh-panel");
  const materialBefore = await evaluate("getComputedStyle(document.querySelector('.fh-preview .fh-panel > .glass-tint')).backgroundColor");
  await slider("Panel opacity", 66);
  assert.equal(await glass(".fh-preview .fh-panel"), maxFrost);
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.fh-preview .fh-panel > .glass-tint')).backgroundColor"), materialBefore);
  const beforeSize = (await styles(".fh-preview .fh-key")).height;
  await slider("HUD scale", 125);
  assert.ok((await styles(".fh-preview .fh-key")).height >= beforeSize * 1.2);
  const keyFace = () => evaluate("getComputedStyle(document.querySelector('.fh-preview .fh-key-face')).backgroundImage");
  const beforeBrightness = await keyFace();
  await slider("Keycap brightness", 92);
  assert.notEqual(await keyFace(), beforeBrightness);
  await capture("after-hud-settings-desktop", ".fh-preview");
  await click(".fh-material-settings");
  await until("#gs-glass-title");
  await slider("Frost intensity", 0);
  await click("#gs-tab-hud");
  await until(".fh-preview .fh-panel");
  assert.equal(await glass(".fh-preview .fh-panel"), "none");
  await evaluate("(() => {const x=document.querySelector('.fh-setting-select select'); x.value='contextual';x.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait(() => evaluate("document.querySelector('.fh-preview')?.dataset.mode === 'contextual'"), "contextual preview");
  await evaluate("(() => {const x=document.querySelector('.fh-setting-select select'); x.value='hidden';x.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await until(".fh-preview-hidden");
  await click(".gs-done");
  await command("Page.reload");
  await openGallery();
  await click("#cn-demo-cyclops");
  await until(".fs-demo-ui[data-status='playing']");
  assert.equal(await visible(".fh-dock"), false);
  assert.equal(await evaluate("document.documentElement.dataset.glassUnfrosted"), "");
  await press("h");
  await mode("expanded");
  await ekey("j", "keyDown");
  await wait(() => read("s.jump > 0"), "remapped leap");
  assert.equal(await pressed("KeyJ"), "true");
  await ekey("j", "keyUp");
  assert.equal(await pressed("KeyJ"), "false");
  await evaluate("(() => { const host=document.createElement('section'); host.setAttribute('aria-modal','true'); host.innerHTML='<textarea aria-label=\"Ask the Oracle\"></textarea>'; document.body.append(host); host.firstChild.focus(); })()");
  const lane = await read("s.lane");
  await press("a");
  assert.equal(await read("s.lane"), lane);
  assert.equal(await evaluate("document.querySelector('textarea[aria-label=\"Ask the Oracle\"]').value"), "a");
  await evaluate("document.querySelector('textarea[aria-label=\"Ask the Oracle\"]').parentElement.remove(); document.querySelector('.fs-arena').focus()");
  await evaluate("window.testPad={index:0,id:'Xbox test device',mapping:'standard',connected:true,axes:[0,0],buttons:Array.from({length:17},()=>({pressed:false}))}; window.dispatchEvent(new Event('gamepadconnected'));");
  await until(".fh-glyph");
  await evaluate("window.testPad.axes[0] = -1");
  await wait(() => read("s.lane === 0"), "gamepad stick");
  assert.equal(await pressed("pad:left"), "true");
  await evaluate("(() => { const e=new Event('gamepaddisconnected'); Object.defineProperty(e,'gamepad',{value:window.testPad}); window.testPad=null; window.dispatchEvent(e); })()");
  await wait(async () => !await visible(".fh-glyph"), "keyboard layout after disconnect");
  assert.equal(await pressed("KeyA"), "false");
  await command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  assert.match(await evaluate("getComputedStyle(document.querySelector('.fh-key-face')).transitionDuration"), /^0s/);
  console.log("Conflict, rebinding, cancellation, frost, scale, hidden restore, modal isolation, simulated pad and OS reduced motion passed");
  const performance = await evaluate("new Promise(resolve => {const times=[]; let last=0; const loop=now=>{if(last)times.push(now-last);last=now;if(times.length<120)return requestAnimationFrame(loop);times.sort((a,b)=>a-b);resolve({samples:times.length, medianMs:times[60], p95Ms:times[113], averageFps:1000/(times.reduce((a,b)=>a+b,0)/times.length)});}; requestAnimationFrame(loop);})");
  await writeFile(path.join(output, "phase2-browser-report.json"), JSON.stringify(performance, null, 2));
  console.log("Cave browser frame intervals", JSON.stringify(performance));

  // A saved voyage uses the same input session, the real pause dialog, and the real settings.
  await evaluate("localStorage.removeItem('farshore-hud-preferences-v1')");
  await command("Page.reload");
  // The main menu leads with The Odyssey (Phase 5); the arcade voyage is its own entry.
  await click('.cn-menu-item[data-menu="arcade"]');
  await wait(() => evaluate("document.querySelector('.cn-cta-begin')?.textContent.includes('Begin')"), "voyage briefing ready");
  await click(".cn-cta-begin");
  await until(".fs-tut-skip");
  await click(".fs-tut-skip");
  await mode("expanded");
  await until(".hud2-lotus-mission");
  await ekey("ArrowUp", "keyDown");
  await press("Escape");
  await until("[data-input-pause]");
  const time = await read("s.elapsed");
  await sleep(240);
  assert.equal(await read("s.elapsed"), time, "the real pause freezes the game clock");
  assert.equal(await visible(".fh-dock"), false);
  await ekey("ArrowUp", "keyUp");
  await click("[data-input-pause] .a-primary");
  await mode("expanded");
  assert.equal(await pressed("ArrowUp"), "false");
  await mode("compact");
  console.log("Voyage pause, resume and automatic minimization passed");
} finally {
  socket?.close();
  chrome.kill();
}






