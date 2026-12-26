// @zoijs/ssr — render Zoijs components to an HTML string, on the server.
//
//   import { renderToString } from "@zoijs/ssr";
//   const html = renderToString(App);   // "<main>…</main>"
//
// It evaluates a component to HTML with no DOM and zero dependencies. Each dynamic
// value is read once (its current value) and serialized: text is escaped, URL
// attributes are scheme-checked, event handlers and refs are dropped (they are
// wired on the client). The SAME security predicates the browser renderer uses are
// reused from `@zoijs/core/server`, so server output and client output make
// identical safety decisions — no second, drifting implementation.
//
// The output is the component's own markup; you place it inside your HTML shell and
// serve it. On the client, `hydrate(App, target)` adopts that server DOM in place —
// reusing its elements and attaching events/reactivity, with no full re-render and
// no flash (render the markup with `{ hydratable: true }` so the markers are kept).

import {
  isTemplateResult,
  isEachMarker,
  templateHTML,
  toText,
  escapeText,
  escapeAttr,
  isSafeAttributeName,
  isSafeAttributeValue,
  openerRel,
  styleObjectToCss,
} from "@zoijs/core/server";
import { mount } from "@zoijs/core";

// unsafeHTML() results (@zoijs/core/unsafe). The Symbol.for key IS the brand protocol, so
// checking it here needs no new core export (and no higher peer floor).
const UNSAFE_HTML = Symbol.for("zoijs.unsafe-html");
const isUnsafeHTML = (v) => v != null && typeof v === "object" && v[UNSAFE_HTML] === true;
const rawInAttr = (name) => {
  throw new TypeError(`Zoijs: unsafeHTML() is content-only — it can't be bound to attribute "${name}"`);
};

const CHILD_MARKER = "<!--zoijs-->";
const ELEMENT_MARKER = " data-zoijs-bind";
const SLOT_START = "<!--zoijs:[-->"; // marks where a child slot's content begins
// Nested templates, list items and array entries are marked too, so the client can adopt
// them in place (typed values, focus and selection survive). They use their own marker
// names: a core that only adopts the outermost template doesn't see them, and clears them
// with the rest of the slot's content as before.
const NESTED = { start: "<!--zoijs:(-->", end: "<!--zoijs:)-->", attr: " data-zoijs-h" };
const OUTER = { start: SLOT_START, end: CHILD_MARKER, attr: ELEMENT_MARKER };

// Set for the duration of a render. When true, the output keeps the markers a
// client needs to hydrate (the slot start/anchor comments and `data-zoijs-bind`);
// when false (the default), markers are stripped for clean static output.
let hydratable = false;
// The outermost template (depth 1) uses the original marker names; deeper ones use NESTED.
let renderDepth = 0;

/**
 * Render a component (a function returning `html\`…\``, or a template result) to an
 * HTML string. Reactive values are read once.
 *
 * Pass `{ hydratable: true }` to keep the markers `mount(..., { hydrate: true })` /
 * `hydrate()` needs to adopt this DOM on the client; omit it for clean static output
 * (SSG) you don't hydrate.
 * @param {Function|object} component
 * @param {{ hydratable?: boolean }} [options]
 * @returns {string}
 */
export function renderToString(component, options) {
  const result = typeof component === "function" ? component() : component;
  hydratable = !!(options && options.hydratable);
  try {
    return renderValue(result);
  } finally {
    // Reset both, so a component that throws mid-render leaves no leaked state.
    hydratable = false;
    renderDepth = 0;
  }
}

// A "value" is anything that can land in a text slot (or be the whole component):
// a template result, an each() list, an array, a primitive, or nothing.
function renderValue(value) {
  if (value == null || value === true || value === false) return ""; // render nothing
  if (isTemplateResult(value)) return renderTemplate(value);
  if (isEachMarker(value)) return renderEach(value);
  // The caller asserted this markup is trusted: the only unescaped output path.
  if (isUnsafeHTML(value)) return String(value.html);
  if (Array.isArray(value)) {
    let out = "";
    for (const v of value) out += renderValue(v);
    return out;
  }
  if (typeof value === "object" && typeof value.nodeType === "number") {
    // A raw DOM Node can't exist (or be serialized) on a server.
    throw new Error("@zoijs/ssr: a raw DOM node can't be server-rendered — return html`…` from components instead.");
  }
  return escapeText(toText(value)); // string / number / bigint → escaped text
}

const bracket = (v) => NESTED.start + renderValue(v) + NESTED.end;
function renderSlot(value) {
  if (isEachMarker(value)) value = itemsOf(value).map((item) => value.renderFn(item));
  return Array.isArray(value) ? value.map(bracket).join("") : renderValue(value);
}
const itemsOf = (marker) => [...((typeof marker.items === "function" ? marker.items() : marker.items) ?? [])];

function renderEach(marker) {
  let out = "";
  for (const item of itemsOf(marker)) out += renderValue(marker.renderFn(item));
  return out;
}

// Walk the static HTML skeleton, injecting values at each marker. The skeleton's
// markers appear in document order, and `parts` is in the same order, so a single
// linear pass with a part cursor stays aligned.
function renderTemplate(result) {
  renderDepth++;
  const mark = hydratable && (renderDepth === 1 ? OUTER : NESTED);
  const skeleton = templateHTML(result);
  const { parts, values } = result;
  let out = "";
  let pos = 0;
  let p = 0;

  while (pos < skeleton.length) {
    const childAt = skeleton.indexOf(CHILD_MARKER, pos);
    const elemAt = skeleton.indexOf(ELEMENT_MARKER, pos);
    if (childAt === -1 && elemAt === -1) {
      out += skeleton.slice(pos);
      break;
    }
    const childNext = elemAt === -1 || (childAt !== -1 && childAt < elemAt);
    if (childNext) {
      out += skeleton.slice(pos, childAt);
      const part = parts[p++]; // { type: "child", hole }
      const raw = values[part.hole];
      let value = typeof raw === "function" ? raw() : raw;
      // Mirror the client: a binding may return a component uncalled
      // (`${() => show.get() ? Child : null}`) — construct it once.
      if (typeof raw === "function" && typeof value === "function") value = value();
      // Hydratable: bracket the content with the slot's start + end markers, and each list
      // item / array entry with its own, so the client can adopt exactly this region.
      out += mark ? mark.start + renderSlot(value) + mark.end : renderValue(value);
      pos = childAt + CHILD_MARKER.length;
    } else {
      // Trailing whitespace here is the separator left where dynamic attributes
      // were sliced out of the skeleton — insignificant intra-tag whitespace. Trim
      // it so the emitted start tag is clean (e.g. `<input value="x"/>`).
      out += skeleton.slice(pos, elemAt).replace(/[ \t\n\r\f]+$/, "");
      const part = parts[p++]; // { type: "element", attrs }
      // Hydratable: mark the element so the client finds it to adopt (attach its events /
      // reactive attributes in place).
      if (mark) out += mark.attr;
      out += renderAttributes(part.attrs, values);
      pos = elemAt + ELEMENT_MARKER.length;
      // Raw-text content binding (<textarea>/<title>): the value is the element's sole content, so
      // emit it right after the ">" as escaped text (the client sets it as a property instead).
      const contentAttr = part.attrs.find((a) => a.content);
      if (contentAttr) {
        const gt = skeleton.indexOf(">", pos);
        out += skeleton.slice(pos, gt + 1); // copy the rest of the open tag, up to and including ">"
        out += escapeText(toText(computeAttribute(contentAttr, values)));
        pos = gt + 1;
      }
    }
  }
  renderDepth--;
  return out;
}

function renderAttributes(attrs, values) {
  let out = "";
  for (const attr of attrs) {
    if (attr.holes.some((h) => isUnsafeHTML(values[h]))) rawInAttr(attr.name); // mirrors the client
    if (attr.event) continue; // event handlers are wired on the client
    if (attr.name === "ref") continue; // ref is a client-only binding
    if (attr.content) continue; // raw-text content binding — emitted as element content below
    if (attr.opener) {
      // target/rel computed together (SEC-9): target="_blank" always carries noopener noreferrer,
      // already in the server HTML — never left for hydration to fix.
      const target = computeAttribute(attr.target, values);
      const rel = attr.rel ? computeAttribute(attr.rel, values) : null;
      if (isUnsafeHTML(target) || isUnsafeHTML(rel)) rawInAttr(attr.name);
      out += serializeAttribute("target", target) + serializeAttribute("rel", openerRel(target, rel));
      continue;
    }
    const value = computeAttribute(attr, values);
    if (isUnsafeHTML(value)) rawInAttr(attr.name);
    out += serializeAttribute(attr.name, value, attr.check);
  }
  return out;
}

function computeAttribute(attr, values) {
  if (attr.whole) {
    const raw = values[attr.holes[0]];
    return typeof raw === "function" ? raw() : raw;
  }
  // static text + one or more holes → a joined string
  let s = attr.strings[0];
  for (let i = 0; i < attr.holes.length; i++) {
    const hv = values[attr.holes[i]];
    s += (typeof hv === "function" ? hv() : hv) + attr.strings[i + 1];
  }
  return s;
}

// Mirror the client renderer's applyAttribute decisions, but emit a string:
// unsafe names dropped, unsafe URLs dropped, value/checked serialized as the
// markup form, false/null omitted, true → bare, otherwise name="escaped".
function serializeAttribute(name, value, check) {
  if (!isSafeAttributeName(name)) return ""; // on*, srcdoc
  // HTML attribute names are case-insensitive — normalize for the security/dispatch checks so
  // `HREF`/`SRC`/`VALUE` can't skip the URL guard or property routing (mirrors the client
  // renderer). Keep the original `name` when emitting so case-sensitive SVG attrs are preserved.
  const lname = name.toLowerCase();
  if (!isSafeAttributeValue(lname, value, check)) return ""; // unsafe URL / srcset / refresh / animation URL
  if (lname === "style" && value !== null && typeof value === "object") {
    // Object form: mirror the client — build the CSS string safely (no breakout).
    const css = styleObjectToCss(value);
    return css ? ` style="${escapeAttr(css)}"` : "";
  }
  if (lname === "checked") return value ? " checked" : "";
  if (lname === "value") {
    return value == null || value === false ? "" : ` value="${escapeAttr(value)}"`;
  }
  if (value === false || value == null) return "";
  if (value === true) return ` ${name}=""`;
  return ` ${name}="${escapeAttr(value)}"`;
}

// ---- data serialization -----------------------------------------------------

/**
 * Serialize a value to a JSON string that is SAFE to embed inside a `<script>` tag.
 * Plain `JSON.stringify` is not: a `</script>` (or `<!--`) inside a string would close
 * the tag early — an injection vector. This escapes `<`, `>`, `&`, and the two line
 * terminators that are legal in JSON but break a JS string literal (U+2028/U+2029).
 * It does NOT escape quotes: the output belongs in a `<script>` body only — never in an
 * HTML attribute, raw HTML, a URL, or a `<style>` block. (`type="application/json"` data
 * blocks need no CSP allowance; an executable inline script needs a nonce.)
 *
 * Use it to hand server-fetched data to the client so a resource doesn't refetch:
 *
 * ```js
 * // server: render with the data, then embed it
 * const data = { user: await getUser() };
 * const body = renderToString(() => App(data), { hydratable: true });
 * const html = `<div id="app">${body}</div>
 *   <script>window.__DATA__ = ${serialize(data)}</script>`;
 *
 * // client: seed the resource with it — no flash, no second fetch
 * const user = resource(() => fetch("/api/user").then(r => r.json()),
 *                       { initial: window.__DATA__.user });
 * ```
 * @param {unknown} value
 * @returns {string}
 */
export function serialize(value) {
  const json = JSON.stringify(value);
  if (json === undefined) return "null"; // undefined / function / symbol → null
  return json
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// ---- hydration (client) -----------------------------------------------------

/**
 * Hydrate a server-rendered page: run `component` and ADOPT the existing DOM inside
 * `target` (from `renderToString(component, { hydratable: true })`) instead of
 * re-creating it. The server's elements are reused exactly and their events +
 * reactive attributes are attached in place — no full re-render, no flash. Returns
 * an `unmount()`. (Thin wrapper over the core's `mount(..., { hydrate: true })`.)
 * A form control the user changed before the app loaded keeps the change and, once hydration is
 * complete, receives the `input` and `change` events their edit would have fired, so the app's own
 * handlers update its state; pass `{ reconcileEdits: false }` to keep the change without telling the app.
 * @param {Function|object} component
 * @param {Element|string} target
 * @param {{ reconcileEdits?: boolean }} [options]
 * @returns {() => void} unmount
 */
export function hydrate(component, target, options) {
  return mount(component, target, { ...options, hydrate: true });
}
