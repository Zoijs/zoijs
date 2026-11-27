// hydrate.js — matching server-rendered DOM to a template before adopting it.
//
// @zoijs/ssr brackets each dynamic region: a slot is `<!--zoijs:[-->…<!--zoijs-->` in the
// outermost template and `<!--zoijs:(-->…<!--zoijs:)-->` deeper (so an older core, which only
// adopts the outermost template, ignores them); each list item / array entry gets a `(…)`
// bracket. A bound element carries `data-zoijs-bind` (outermost) or `data-zoijs-h` (deeper).
//
// A template boundary is adopted only if its static skeleton matches the server DOM exactly
// (elements, static attributes, static text, a marker for every part). Otherwise nothing is
// bound to those nodes: the caller renders that one boundary on the client instead.

import { isDev } from "../reactivity/env.js";
import { onCleanup } from "../reactivity/owner.js";
import { toText } from "../utils/security.js";
import { isTemplateResult, isEachResult } from "./brand.js";
import { render, renderChild, insertItems, bindReactiveContent, setupKeyedList, noop, setHydration } from "./renderer.js";

const isStart = (n) => n.nodeType === 8 && (n.data === "zoijs:[" || n.data === "zoijs:(");
const isEnd = (n) => n.nodeType === 8 && (n.data === "zoijs" || n.data === "zoijs:)");
// Not compared: whitespace-only text and plain comments (so indentation around the server
// HTML, e.g. inside the mount target, never forces a re-render).
const ignorable = (n) => (n.nodeType === 3 && !n.data.trim()) || (n.nodeType === 8 && !isStart(n) && !isEnd(n));

/** Nodes strictly between `before` (null = first child) and `end` (null = last child). */
export function regionNodes(parent, before, end) {
  const out = [];
  for (let n = before ? before.nextSibling : parent.firstChild; n && n !== end; n = n.nextSibling) out.push(n);
  return out;
}

// From a start marker, the sibling end marker that closes it (nested brackets skipped).
function closing(s, end) {
  for (let d = 0; s && s !== end; s = s.nextSibling) {
    if (isStart(s)) d++;
    else if (isEnd(s) && !--d) return s;
  }
  return null;
}

/**
 * The `count` item brackets directly inside a slot, as [start, end] pairs. Anything else
 * there (another count, stray content): report, empty the slot, and return null.
 */
export function slotItems(start, anchor, count) {
  let out = [];
  for (let s = start.nextSibling; s !== anchor; s = s.nextSibling) {
    if (ignorable(s)) continue;
    const e = isStart(s) && closing(s, anchor);
    if (!e) {
      out = null;
      break;
    }
    out.push([s, (s = e)]);
  }
  if (out && out.length === count) return out;
  mismatch(anchor.parentNode, false, "different list items");
  for (const n of regionNodes(anchor.parentNode, start, anchor)) n.remove();
  return null;
}

let reason = "";
const fail = (why) => ((reason = why), false);

// Walk template siblings `t` against server siblings `s` (up to `end`), collecting the server
// node for each part in document order: a child part's end marker (its start into `starts`),
// an element part's element.
function match(t, s, end, nodes, starts) {
  for (;; t = t.nextSibling, s = s.nextSibling) {
    while (t && ignorable(t)) t = t.nextSibling;
    while (s && s !== end && ignorable(s)) s = s.nextSibling;
    if (!t) return !s || s === end || fail("extra node");
    if (!s || s === end) return fail("missing node");
    if (t.nodeType === 8) {
      const e = isStart(s) && closing(s, end);
      if (!e) return fail("missing hydration marker");
      starts[nodes.length] = s;
      nodes.push((s = e));
    } else if (t.nodeType !== s.nodeType) return fail("different node");
    else if (t.nodeType === 3) {
      if (t.data !== s.data) return fail("different text");
    } else {
      if (t.localName !== s.localName || t.namespaceURI !== s.namespaceURI) return fail("different element");
      for (const a of t.attributes) if (a.name !== "data-zoijs-bind" && s.getAttribute(a.name) !== a.value) return fail(`different "${a.name}"`);
      if (t.hasAttribute("data-zoijs-bind")) {
        if (!s.hasAttribute("data-zoijs-bind") && !s.hasAttribute("data-zoijs-h")) return fail("missing hydration marker");
        nodes.push(s);
      }
      // Raw-text content (textarea, title, …) is the element's value, not structure.
      if (!/^(textarea|title|script|style)$/.test(t.localName) && !match(t.firstChild, s.firstChild, null, nodes, starts)) return false;
    }
  }
}

/** Match a template's content against the server region: the parts' nodes, or null. */
export function matchTemplate(tpl, parent, before, end) {
  const nodes = [];
  const starts = [];
  return match(tpl.firstChild, before ? before.nextSibling : parent.firstChild, end, nodes, starts) ? { nodes, starts } : null;
}

// ---- outcome of the current mount(…, { hydrate: true }) -----------------------

let status = null;
let edits = new Set(); // controls the user changed before the app loaded (ZJ-01)
export const beginHydration = () => (status = { mismatches: 0, root: false, edited: (edits = new Set()) });
export const endHydration = () => {
  const s = status;
  status = null;
  return { status: s.root ? "client-rendered" : s.mismatches ? "recovered" : "hydrated", mismatches: s.mismatches, edited: s.edited.size };
};
// After a completed render, each edited control fires its edit's events: the app's handlers update its state.
const reconcile = () => {
  const done = edits;
  edits = new Set();
  for (const el of done) if (el.isConnected) for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
};

/** Count a recovered mismatch; in dev, say where and why (names and kinds, never values). */
export function mismatch(parent, root, why = reason) {
  if (status) {
    status.mismatches++;
    status.root ||= root;
  }
  if (isDev())
    console.warn(
      `Zoijs hydration: ${why} in ${parent.nodeType === 1 ? `<${parent.localName}>` : "the mount target"}; the client's version replaced it.` +
        (/marker/.test(why) ? " Render the server HTML with renderToString(…, { hydratable: true })." : "")
    );
}

// ---- hydration: adopting server content in a slot -----------------------------
//
// `start`…`anchor` brackets the slot's server content. Matching content is adopted (same
// nodes, so typed values, focus and selection survive); anything that doesn't match is
// replaced by a client render of just that value. Markers are removed / normalized so the
// DOM ends up exactly as a fresh mount would build it.
function adoptChild(start, anchor, value, ns) {
  anchor.data = "zoijs";
  try {
    if (isEachResult(value)) setupKeyedList(anchor, value, ns, start);
    else if (typeof value === "function") bindReactiveContent(anchor, value, ns, start);
    else ownItems(adoptItems(start, anchor, value, ns));
  } finally {
    start.remove();
  }
}

const isTextValue = (v) => v == null || (typeof v !== "object" && typeof v !== "function");
const textOf = (v) => (v == null || typeof v === "boolean" ? "" : toText(v));

// Adopt one value between `before` and `end`; returns its item ({ nodes, dispose }).
function adoptOne(before, end, value, ns) {
  const parent = end.parentNode;
  if (isTemplateResult(value)) {
    const r = render(value, { parent, before, end }, ns);
    return { nodes: regionNodes(parent, before, end), dispose: r.dispose };
  }
  const region = regionNodes(parent, before, end);
  if (isTextValue(value)) {
    const text = textOf(value);
    let t = region.length === 1 && region[0].nodeType === 3 ? region[0] : null;
    if (t ? t.data !== text : region.length || text) mismatch(parent, false, "different text");
    if (!t) {
      for (const n of region) n.remove();
      t = parent.insertBefore(document.createTextNode(""), end);
    }
    t.data = text; // the client's value wins (in place: same node)
    return { nodes: [t], dispose: noop };
  }
  // A raw DOM node or unsafeHTML can't be compared: always the client's own nodes.
  for (const n of region) n.remove();
  const item = renderChild(value, ns);
  for (const n of item.nodes) parent.insertBefore(n, end);
  return item;
}

// A slot's value: one region, or one bracketed region per array entry.
function adoptItems(start, anchor, value, ns) {
  if (!Array.isArray(value)) return [adoptOne(start, anchor, value, ns)];
  const regions = slotItems(start, anchor, value.length);
  const items = [];
  if (!regions) insertItems(anchor, value, items, ns);
  else for (let i = 0; i < value.length; i++) items.push(unbracket(regions[i], (s, e) => adoptOne(s, e, value[i], ns)));
  return items;
}

// Run `fn` over an item's bracketed region, then drop the bracket.
const unbracket = ([s, e], fn) => {
  const r = fn(s, e);
  s.remove();
  e.remove();
  return r;
};

function ownItems(items) {
  onCleanup(() => {
    for (const it of items) {
      it.dispose();
      for (const n of it.nodes) n.remove();
    }
  });
}

// Has the user changed this server-rendered control? A <select> against the option it shows untouched.
const changed = (el, name) => {
  if (name === "checked") return el.checked !== el.defaultChecked;
  if (name !== "value") return false;
  if (el.localName !== "select") return "defaultValue" in el && el.value !== el.defaultValue;
  const o = [...el.options];
  let i = -1;
  o.forEach((x, j) => x.defaultSelected && (i = j));
  return el.multiple ? o.some((x) => x.selected !== x.defaultSelected) : el.selectedIndex !== (i < 0 ? o.findIndex((x) => !x.disabled) : i);
};
const edited = (el, name) => changed(el, name) && (status?.edited.add(el), true);

// A hydrating mount() calls begin() and end() around its render. begin() hands the renderer its
// hydration functions, in setHydration()'s order. Only index.js's mount() references this.
export const hydrator = {
  begin() {
    setHydration(matchTemplate, mismatch, regionNodes, slotItems, adoptChild, adoptItems, unbracket, edited);
    beginHydration();
  },
  end: endHydration,
  reconcile,
};
