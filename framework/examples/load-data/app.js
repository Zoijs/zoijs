// Loading data — the three states of a request: loading, loaded, failed.
//
// fetch() starts once, when the component is created, and the state it sets drives
// three live bindings. fetch() does NOT throw when the server answers an error status
// (404, 503 …): check response.ok, and show what went wrong. An error answer often says
// why in its own JSON body ({"error": "maintenance"}): read it instead of throwing it away.

import { html, mount, each, createState } from "../../src/index.js";

function Books() {
  const status = createState("loading"); // "loading" | "ready" | "failed"
  const books = createState([]);
  const problem = createState("");

  async function load(url) {
    status.set("loading");
    try {
      const response = await fetch(url);
      const body = await response.json().catch(() => null); // an error answer may have no JSON body
      if (!response.ok) throw new Error(body?.error ?? `the server answered ${response.status}`);
      books.set(body);
      status.set("ready");
    } catch (error) {
      books.set([]);
      problem.set(error.message);
      status.set("failed");
    }
  }

  load("./books.json");

  return html`
    <div class="demo">
      <h1>Books</h1>
      ${() => (status.get() === "loading" ? html`<p class="loading">Loading…</p>` : null)}
      ${() => (status.get() === "failed" ? html`<p class="error">Could not load the books: ${problem.get()}</p>` : null)}
      <ul>${each(
        () => books.get(),
        (b) => b.id,
        (book) => html`<li>${book.title}</li>`
      )}</ul>
      <button onclick=${() => load("./books.json")}>Reload</button>
      <button onclick=${() => load("./missing.json")}>Load a missing file</button>
    </div>
  `;
}

mount(Books, document.querySelector("#app"));
