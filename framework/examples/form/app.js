// A form — submit without reloading the page, validate, and answer on the page.
//
// onsubmit receives the browser event: e.preventDefault() keeps the page from
// reloading, and FormData reads every named field at once. The result is state,
// shown by a live binding (it stays until the next submit), so the person sees
// why the form was refused.

import { html, mount, createState } from "../../src/index.js";

function Subscribe() {
  const result = createState(null); // null | { ok, text }

  const submit = (e) => {
    e.preventDefault();
    const fields = new FormData(e.target);
    const name = String(fields.get("name") ?? "").trim();
    const plan = String(fields.get("plan") ?? "");
    result.set(name.length < 2
      ? { ok: false, text: "Please enter at least 2 characters" }
      : { ok: true, text: `Welcome, ${name} (${plan} plan)!` });
  };

  return html`
    <form class="demo" onsubmit=${submit}>
      <h1>Subscribe</h1>
      <label>Name <input name="name" autocomplete="off" /></label>
      <label>Plan
        <select name="plan">
          <option>monthly</option>
          <option>yearly</option>
        </select>
      </label>
      <button type="submit">Subscribe</button>
      ${() => {
        const r = result.get();
        return r ? html`<p class=${r.ok ? "message" : "message error"}>${r.text}</p>` : null;
      }}
    </form>
  `;
}

mount(Subscribe, document.querySelector("#app"));
