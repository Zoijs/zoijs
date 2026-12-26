# Changelog

All notable changes to `@zoijs/ssr` are documented here.

## Unreleased

## 0.7.0 — 2026-12-26

Form edits made before hydration reach the app — with `@zoijs/core` 1.12.0. No breaking changes.

### Added
- **`hydrate(component, target, { reconcileEdits })`** passes the option to `@zoijs/core`'s `mount()`. With
  core 1.12.0, controls the user changed before hydration tell the app through its handlers
  (ZJ-01); `{ reconcileEdits: false }` keeps the earlier behaviour. `HydrationResult` gains `edited`.

### Upgrading
- **Upgrade `@zoijs/core` to 1.12.0 on the client to get the new behaviour.** Core 1.12.0 makes
  hydration send `input`/`change` to controls the user edited early, whichever `@zoijs/ssr` you use;
  0.7.0 adds the switch to turn that off. With an older core, `reconcileEdits` is ignored and
  `edited` is absent — nothing breaks, so the `@zoijs/core` peer range stays `^1.9.0`.

## 0.6.0 — 2026-11-02

Hydration that adopts nested content in place — with `@zoijs/core` 1.11.0. No breaking changes.

### Changed
- **Hydratable output marks nested templates, list items and array entries**, not only the
  outermost template, so the client can adopt them in place and keep form state and focus. They use
  new marker names (`<!--zoijs:(-->…<!--zoijs:)-->`, `data-zoijs-h`), so this HTML still hydrates
  with an older `@zoijs/core` (which re-renders those regions, as before): no peer-floor change.
  Hydratable HTML is larger before compression (about 6% after gzip on a 200-row list).

### Added
- `hydrate()` returns an `unmount()` that carries `hydration: { status, mismatches }` (with
  `@zoijs/core` 1.11.0+, which adds hydration recovery), and the README documents which
  mismatches recover.

### Upgrading
- **Upgrade `@zoijs/core` to 1.11.0 on the client to get the new adoption.** With an older core
  this output still hydrates, re-rendering nested regions as before (verified against the
  published 1.10.0). Under core 1.11.0, 0.5.0's output reports `"recovered"` with one development
  warning per nested region — upgrading `@zoijs/ssr` removes those.
- **Re-render cached hydratable HTML** after upgrading, so it carries the nested markers.

## 0.5.0 — 2026-10-05

### Security
- **SEC-9 guards in server HTML.** Bound `srcset`/`imagesrcset` candidates, meta-refresh content and
  SVG animation URLs go through the same check as the client (`isSafeAttributeValue` from
  `@zoijs/core/server`), and `target="_blank"` is emitted with `rel="noopener noreferrer"` merged into
  the app's rel — the HTML is safe before hydration. Needs the new `/server` exports in
  core 1.9.0, so the **peer floor is now `@zoijs/core ^1.9.0`** (was `^1.7.0`).

### Added
- **Renders `unsafeHTML()` results (SEC-3).** A result from `@zoijs/core/unsafe` in a content
  position is emitted unescaped — the only unescaped output path; plain strings are still escaped. In
  any attribute (including events and refs, which SSR otherwise drops) it throws, mirroring the client.
  Recognized by its `Symbol.for` brand, so no new core export and no higher peer floor.

### Fixed
- **Uncalled components in reactive bindings render like the client (CORE-1).** A binding that
  returns a component uncalled — `${() => show.get() ? Child : null}`, or `() => Child(props)` —
  renders that component's markup (previously its function source text), matching the client and
  hydrating cleanly.

### Documentation
- **`unsafeHTML()` on the server.** The README now states that its markup is written into the
  response verbatim, that none of the attribute/URL guards apply to it, and that a `<script>` in it
  **executes** when the server-rendered page loads (client-side insertion leaves scripts inert).
- **Install line shows the real peer range** (`^1.7.0`, was `^1.5.0`), and the guards list marks the
  next-release SEC-9 checks.
- **`serialize()` placement is now explicit (SEC-11).** Its output belongs in a `<script>` body only —
  quotes aren't escaped, so never in an attribute, raw HTML, a URL, or `<style>`. The README now leads
  with a `<script type="application/json">` data block (no CSP allowance needed) and notes that the
  executable `window.__DATA__ = …` form needs a per-request nonce under a strict CSP. No behavior change.

### Fixed
- **Peer range now `@zoijs/core ^1.7.0` (was `^1.6.0`) (SEC-7).** ssr imports `styleObjectToCss` from
  `@zoijs/core/server`, which first shipped in core 1.7.0 — under 1.6.0 the module failed to link.

## 0.4.0 — 2026-08-06

### Added
- **Renders `<textarea>`/`<title>` content bindings** (`@zoijs/core` ≥ 1.8.0). A sole-child `${}` in
  `<textarea>`/`<title>` is emitted as the element's escaped text content, matching the client render
  (which sets it as a property). Hydratable output keeps the `data-zoijs-bind` marker so the client
  adopts the element in place.

## 0.3.1 — 2026-08-06

### Security
- **URL-sanitizer casing bypass fixed** in `serializeAttribute` (mirrors `@zoijs/core`): attribute
  names are normalized before the URL scheme check and the `value`/`checked`/`style` dispatch, so
  an uppercase/mixed-case URL attribute (`HREF`, `SRC`, …) can no longer emit a
  `javascript:`/`data:text/html` URL. Original casing is preserved when serializing, so
  case-sensitive SVG attributes are unaffected.

## 0.3.0 — 2026-06-27

### Added
- **`serialize(value)`.** Serialize a value to a JSON string that is safe to embed in a
  `<script>` tag — escapes `<`, `>`, `&`, and the U+2028/U+2029 line terminators, so a
  `</script>` inside your data can't break out. Use it to pass server-fetched data to
  the client so a `@zoijs/resource` started with `{ initial }` doesn't refetch.

## 0.2.0 — 2026-06-27

### Added
- **Hydration — `hydrate(component, target)`.** Full SSR: the client now **adopts** the
  server-rendered DOM in place instead of re-creating it. `hydrate()` reuses the existing
  elements exactly and attaches their events + reactive attributes to those live nodes;
  dynamic content regions re-render into the existing structure with no visible change
  and no flash. It's a thin wrapper over the core's new
  `mount(..., { hydrate: true })` (requires `@zoijs/core` ^1.6.0).
- **`renderToString(component, { hydratable: true })`.** Keeps the markers the client
  needs to hydrate (slot start/anchor comments + `data-zoijs-bind`). The default output
  is unchanged — clean, marker-free HTML for static prerendering you don't hydrate.

See [RFC 0008](https://github.com/Zoijs/zoijs/blob/main/framework/docs/rfcs/0008-ssr.md).

## 0.1.0 — 2026-06-26

Initial release — render Zoijs components to an HTML string on the server.

- **`renderToString(component)`** — evaluate a component (or an `html\`…\`` result) to
  an HTML string with **no DOM and zero dependencies**. Reactive values are read once;
  nested templates, `each` lists, conditionals, and arrays all compose. For SSR (first
  paint + SEO) and static prerendering (SSG).
- **Same security as the client.** Reuses the exact predicates from
  `@zoijs/core/server` (added in core 1.5.0): text and attribute values are escaped, URL
  attributes are scheme-checked, `data:` is raster-image-only, event handlers and `ref`s
  are dropped, and `on*` / `srcdoc` names are refused — so server and client output make
  identical safety decisions.
- The same component code runs on the server and the client; on the client, `mount`
  takes over. Removing `@zoijs/ssr` leaves a working client app. Seamless DOM-adopting
  hydration is a planned future core capability (see RFC 0008).
