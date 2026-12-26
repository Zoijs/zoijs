// Edits made before hydration (ZJ-01). A user can type, tick or choose in server-rendered controls before the
// app's JavaScript arrives. Hydration keeps those edits on screen, and — the fix — the app hears about them:
// each edited control receives the `input` and `change` events the edit would have fired, once hydration is
// complete, so the app's own handlers bring its state in line. Before, the state kept the server value: a
// submit sent what the user had typed over, derived text disagreed with the field, and a re-render undid the
// edit; a <select> lost the user's choice at once. (jsdom set up here, as in parity.test.js.)

import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
for (const k of ["Node", "NodeFilter", "Element", "HTMLElement", "Text", "Comment", "DocumentFragment", "Event", "CustomEvent"]) {
  if (dom.window[k]) globalThis[k] = dom.window[k];
}

const { html, createState } = await import("@zoijs/core");
const { renderToString, hydrate } = await import("../src/index.js");
const tick = () => new Promise((r) => setTimeout(r, 0));

// A sign-up form whose state each test creates fresh (server and client each get their own).
function signup() {
  const name = createState("Ada");
  const agree = createState(false);
  const bio = createState("server bio");
  const plan = createState("free");
  const mode = createState("edit");
  const sent = [];
  const events = [];
  const field = (review) => html`<input class="name" value=${() => name.get()} data-review=${review}
    oninput=${(e) => { events.push("name:input"); name.set(e.target.value); }}>`;
  const App = () => html`<form>
    <p class="greeting">Hello ${() => name.get()}</p>
    ${() => (mode.get() === "edit" ? field("no") : field("yes"))}
    <input class="agree" type="checkbox" checked=${() => agree.get()}
      onchange=${(e) => { events.push("agree:change"); agree.set(e.target.checked); }}>
    <textarea class="bio" oninput=${(e) => bio.set(e.target.value)}>${() => bio.get()}</textarea>
    <select class="plan" value=${() => plan.get()} onchange=${(e) => plan.set(e.target.value)}>
      <option value="free">Free</option><option value="pro">Pro</option>
    </select>
    <button type="button" class="send" onclick=${() => sent.push({ name: name.get(), agree: agree.get(), bio: bio.get(), plan: plan.get() })}>Send</button>
  </form>`;
  return { App, name, agree, bio, plan, mode, sent, events };
}

function serve(App) {
  const host = document.createElement("div");
  document.body.append(host);
  host.innerHTML = renderToString(App, { hydratable: true });
  return host;
}

function userEdits(host) {
  host.querySelector(".name").value = "Grace";
  host.querySelector(".agree").checked = true;
  host.querySelector(".bio").value = "typed bio";
  host.querySelector(".plan").value = "pro";
}

test("edits made before hydration reach the app's state, derived text and a submit", async () => {
  const host = serve(signup().App);
  userEdits(host);
  const app = signup();
  const unmount = hydrate(app.App, host);
  await tick();

  assert.deepEqual(unmount.hydration, { status: "hydrated", mismatches: 0, edited: 4 });
  assert.deepEqual([app.name.get(), app.agree.get(), app.bio.get(), app.plan.get()], ["Grace", true, "typed bio", "pro"]);
  assert.equal(host.querySelector(".greeting").textContent.trim(), "Hello Grace");
  host.querySelector(".send").click();
  assert.deepEqual(app.sent, [{ name: "Grace", agree: true, bio: "typed bio", plan: "pro" }]);
  // Each edited control's handler ran once, with the event its edit fires.
  assert.deepEqual(app.events, ["name:input", "agree:change"]);
  unmount();
  host.remove();
});

test("a re-render of the region keeps the edit (the state holds it now)", async () => {
  const host = serve(signup().App);
  userEdits(host);
  const app = signup();
  const unmount = hydrate(app.App, host);
  app.mode.set("review");
  await tick();
  assert.equal(host.querySelector(".name").dataset.review, "yes", "the field was rendered again");
  assert.equal(host.querySelector(".name").value, "Grace");
  unmount();
  host.remove();
});

test("a <select> the user changed keeps the choice (it used to be overwritten at once)", async () => {
  const host = serve(signup().App);
  host.querySelector(".plan").value = "pro";
  const app = signup();
  const unmount = hydrate(app.App, host);
  assert.equal(host.querySelector(".plan").value, "pro");
  assert.equal(app.plan.get(), "pro");
  assert.equal(unmount.hydration.edited, 1);
  unmount();
  host.remove();
});

test("untouched controls: no events, nothing counted, the client's values stand", async () => {
  const host = serve(signup().App);
  const app = signup();
  const unmount = hydrate(app.App, host);
  assert.equal(unmount.hydration.edited, 0);
  assert.deepEqual(app.events, []);
  assert.equal(host.querySelector(".name").value, "Ada");
  assert.equal(host.querySelector(".plan").value, "free");
  unmount();
  host.remove();
});

test("reconcileEdits: false keeps the edits on screen without telling the app (the 1.11.0 behaviour)", async () => {
  const host = serve(signup().App);
  userEdits(host);
  const app = signup();
  const unmount = hydrate(app.App, host, { reconcileEdits: false });
  assert.equal(unmount.hydration.edited, 4, "still counted");
  assert.deepEqual(app.events, []);
  assert.equal(host.querySelector(".name").value, "Grace");
  assert.equal(host.querySelector(".plan").value, "pro");
  assert.equal(app.name.get(), "Ada");
  unmount();
  host.remove();
});

test("a component that throws sends no events", () => {
  const host = serve(signup().App);
  userEdits(host);
  const app = signup();
  const Broken = () => {
    app.App(); // builds the template, then fails before mount() renders anything
    throw new Error("boom");
  };
  assert.throws(() => hydrate(Broken, host), /boom/);
  assert.deepEqual(app.events, []);
  host.remove();
});

test("edits left over from an earlier mount are never sent by a later one", () => {
  const first = serve(signup().App);
  userEdits(first);
  const a = signup();
  const unmountA = hydrate(a.App, first, { reconcileEdits: false }); // recorded, not sent
  assert.equal(unmountA.hydration.edited, 4);
  const second = serve(signup().App);
  const b = signup();
  const unmountB = hydrate(b.App, second);
  assert.equal(unmountB.hydration.edited, 0);
  assert.deepEqual(a.events, [], "the first app's handlers never ran");
  assert.deepEqual(b.events, []);
  unmountA();
  unmountB();
  first.remove();
  second.remove();
});
