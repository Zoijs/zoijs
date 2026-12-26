# Changelog

All notable changes to Zoijs are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/), and Zoijs follows
[Semantic Versioning](https://semver.org/) (see `VERSIONING.md`).

## [Unreleased]

## [1.12.0] — 2026-12-26

Form edits made before hydration now reach the app. No breaking changes: the nine functions and
every subpath are unchanged, and the new behaviour can be switched off per mount.

### Fixed
- **Edits made before hydration reach the app (ZJ-01).** A form control the user changed before the
  app's JavaScript arrived kept the change on screen, but the app's state still held the server value:
  derived text disagreed with the field, a submit sent what the user had typed over, and a re-render of
  the region put the server value back. Now, once a hydrating `mount()` completes, each such control
  receives the `input` and `change` events the user's edit would have fired, so the app's own handlers
  update its state. The events are synthetic (`isTrusted` is `false`) and run before `mount()` returns.
- **A `<select>` the user changed before hydration keeps the choice.** It was overwritten by the bound
  value at once, because the "did the user change this?" check knew only `defaultValue` /
  `defaultChecked`; a select is now compared with the option it shows untouched.

### Added
- **`mount(…, { hydrate: true, reconcileEdits: false })`** keeps edits on screen without sending the
  events (the 1.11.0 behaviour), and **`unmount.hydration.edited`** counts the controls the user had
  changed. Typed in `MountOptions` and `HydrationResult`.

### Size
- The fix costs the standard build +229 B bundled (minimal app) and +470 B unbundled; the lean entry
  +19 B. Two budgets were raised after review (minimal app 11 → 11.125 KB, unbundled production entry
  36 → 36.5 KB); see `bench/size.mjs`.

### Migration notes
- **Hydration can now fire your `input` and `change` handlers.** When the user changed a form control
  before the app loaded, a hydrating `mount()` sends that control the `input` and `change` events the
  edit would have fired, before `mount()` returns. Handlers that only update state need no change. A
  handler with side effects — autosave, analytics, a `change` that submits or navigates — now runs for
  those edits too; tell them apart with `event.isTrusted === false`, or pass
  `mount(…, { hydrate: true, reconcileEdits: false })` to keep 1.11.0's behaviour (edits stay on screen,
  the app isn't told).
- **A `<select>` changed before hydration keeps the user's choice** instead of snapping back to the
  bound value. Code that relied on the server value winning should read the select after `mount()`.
- **`@zoijs/ssr`:** `hydrate()` accepts `{ reconcileEdits }` from its next release; until then
  `hydrate()` uses core's default (edits reach the app). `unmount.hydration.edited` is available on
  `mount()`'s result now.

## [1.11.0] — 2026-11-02

Hydration that recovers instead of crashing, and a lean entry for apps that never hydrate. No
breaking changes: the nine functions and every subpath are unchanged.

### Added
- **A lean entry without hydration** ([RFC 0011](docs/rfcs/0011-lean-entry.md)). The
  `"zoijs-no-hydration"` export condition (or an import map pointing `"@zoijs/core"` at
  `src/lean-prod.js` / `src/lean.js`) gives the same API without hydration: ~1.07 KB gzipped less
  bundled (10,936 → 9,860 B for a minimal app), ~2.6 KB less unbundled. `mount(…, { hydrate:
  true })` then throws before touching the page. For client-rendered apps; nothing changes for
  apps that don't opt in.
- **`unmount.hydration`** after a hydrating mount: `{ status: "hydrated" | "recovered" |
  "client-rendered", mismatches }`, so an app can tell a full adoption from a recovery. Each
  recovery also logs one development warning naming the kind of difference and the parent element
  (never values); production logs nothing.

### Fixed
- **Hydration no longer crashes on a mismatch.** When the server HTML differed in structure from
  what the component renders, `mount(…, { hydrate: true })` threw
  (`node.removeAttribute is not a function`) after binding part of the page, contrary to the
  documented graceful degradation. Each template is now checked against the server HTML *before*
  anything is bound to it; a template that doesn't match is rendered on the client in place —
  only that template, once, with no duplicate nodes or listeners — and the rest stays adopted.
- **Missing hydration markers no longer leave the page silently static.** HTML rendered without
  `{ hydratable: true }` (or with incomplete or malformed markers) used to hydrate as a no-op: no
  error, and no event handler or binding was ever attached. It is now rendered on the client,
  with a development warning that says how to fix the server render.
- **Form controls keep their state through hydration.** Hydration cleared and re-rendered every
  dynamic region (conditionals, nested templates, `each()` items), so inputs inside them lost
  what the user had typed, ticked or selected, and lost focus. Matching regions are now adopted
  node for node (needs `@zoijs/ssr` from the same release for nested markers), and a control the
  user already changed keeps the user's value — its bound `value` / `checked` isn't written on
  hydration.

### Changed
- **Hydration code moved into `core/hydrate.js`**, reached from the renderer only when a hydrating
  `mount()` begins, so a lean build drops it entirely. Behavior is unchanged. The standard build
  pays for the indirection: +112 B bundled, +766 B unbundled (gzipped), within budget.
- **Size budgets now measure what apps ship** (`bench/size.mjs`, PERF-2E). Instead of one temporary
  budget on all commented source files concatenated, `npm test` checks three: the core bundled with
  the `production` condition, minified and gzipped, for the whole API (11,242 B; budget 11.5 KB) and
  for a minimal app (10,936 B; 11 KB), and the unbundled production entry — every module a no-build
  app loads, each gzipped (35,894 B; 36 KB). The old figure (31,080 B) is still printed, unbudgeted.
  No change to the package.
- **Size.** The hydration fixes above are ~1.85 KB of commented source (~1 KB minified + gzipped);
  apps that don't hydrate can now leave all of it out with the lean entry. The temporary
  commented-source budget they needed (31,232 B) was replaced by the budgets above; its history
  is kept in `bench/size.mjs`.

### Known limitation
- **An edited field and the app's state can disagree after hydration.** The field keeps what the
  user typed, but the bound state still holds the server value until the next `input` event, and
  if that state changes for another reason first, the binding writes it and replaces the user's
  edit. Reconciling user-edited controls back into state is planned SSR follow-up work.

### Migration notes
- **Upgrade `@zoijs/ssr` with core.** Core 1.11.0 adopts nested templates, list items and array
  entries in place only when the server HTML carries the nested markers that `@zoijs/ssr`'s next
  release (0.6.0) emits. With `@zoijs/ssr` 0.5.0 output it adopts the outermost template and
  renders the nested dynamic regions on the client, as 1.10.0 did — the page works, but
  `unmount.hydration.status` is `"recovered"` and development builds log one warning per region
  until `@zoijs/ssr` is upgraded.
- **Mismatches no longer throw.** `mount(…, { hydrate: true })` on server HTML that doesn't match
  now recovers (renders that template on the client) and reports it in `unmount.hydration`
  instead of throwing midway. Code that caught that error to fall back to a fresh `mount()` can
  check `unmount.hydration.status` instead.
- **HTML without markers is rendered, with a warning.** A page rendered without
  `{ hydratable: true }` used to hydrate as a silent no-op (static, no handlers); it is now
  rendered on the client, with a development warning. Render the server HTML with
  `{ hydratable: true }` to adopt it instead.
- **Edited form controls keep the user's value** through hydration (see Known limitation).
- **Opting into the lean entry** (`"zoijs-no-hydration"`, `src/lean-prod.js`, or `@zoijs/build`'s
  `hydration: false`) is only for apps that never hydrate: there, `mount(…, { hydrate: true })`
  and `@zoijs/ssr`'s `hydrate()` throw. The standard entry is unchanged and is the default.

## [1.10.0] — 2026-10-12

### Fixed
Found while building the Zoijs Insight reference app. No API changes.

- **SVG lists and nested templates draw.** A template is parsed once in HTML context, so an
  `each()` item, a nested or conditional template, or a component rendered *inside* an `<svg>`
  came out as HTML elements that don't draw (RFC 0003 §6). Content inserted under an SVG element
  is now parsed in SVG context — keyed insert/move/remove, attributes (including case-sensitive
  ones like `viewBox`) and cleanup work as for HTML; `<foreignObject>` content stays HTML;
  `mount()` into an `<svg>` element parses the component as SVG; and hydrated SVG lists get the
  same fix.
- **`each()` items keep their own function fields.** The item proxy returned every function as
  `fn.bind(item)` — a new function on each read, without the original's own properties
  (`fn.preload`, …). Own function fields are now returned as-is; inherited methods
  (`Date#getTime`, class methods) are still bound to the item.
- **`computed(fn, equals)` never calls `equals` with `undefined` first.** The first value was
  compared against `undefined`, so a comparator reading its arguments
  (`(a, b) => a.page === b.page`) threw. The first value is now stored without a comparison —
  including after a failed first run — and `undefined` is an ordinary value afterwards.
- **List items copy and enumerate like the object.** The `each()` item proxy had an empty target,
  so `{ ...item }`, `Object.keys(item)` and `JSON.stringify(item)` returned `{}` / `[]` —
  `save({ ...todo, done: true })` silently dropped every field. They now see the live item; an
  array item passes `Array.isArray`, and `instanceof` follows the item's class.
- **Items with several root nodes stay together.** A record tracked a snapshot of its root
  nodes, so content a top-level binding added later (a conditional detail row, a nested list)
  stayed behind on a reorder and could be orphaned — duplicate or misplaced rows. Records now
  track their live range of nodes (the audit's deferred "Rn3").
- **MathML context, and `unsafeHTML()` in SVG/MathML.** Content inserted inside `<math>` is
  parsed as MathML (HTML again inside `<mi>`, `<mo>`, `<mn>`, `<ms>`, `<mtext>`), like SVG; and
  `unsafeHTML()` markup inside an `<svg>`/`<math>` is parsed in that namespace (the value is
  parsed in place, never concatenated, so a `TrustedHTML` stays intact).
- **Style bindings work under a strict `style-src` CSP.** `style=${…}` (object, string and mixed
  forms) was applied with `setAttribute("style", …)`, which a policy without `'unsafe-inline'` /
  `style-src-attr` refuses. Bindings now write `el.style.cssText` (the CSSOM, which CSP doesn't
  govern): the same declarations, the same whole-value replacement, the same object-form
  validation; `null`/`false` still remove the attribute. `style-src-attr 'unsafe-inline'` is no
  longer needed for bindings (static `style="…"` in markup still needs it).

### Migration notes
- **`this` in an item's own methods.** `item.method()` inside `each()` now runs with `this` = the
  item proxy (which reads the live item and, new, writes through to it) instead of the raw item.
  Reads and `this.x = …` behave as before. A method that compares `this` by identity, or one
  destructured off the item (`const { method } = item; method()`), no longer gets the item as
  `this` — call it as `item.method()` or use an arrow function field.
- **Strict CSP.** If you added `style-src-attr 'unsafe-inline'` only for `style=${…}` bindings,
  you can remove it after upgrading.
- **Chromium and `style=""`.** Removing a style through a binding removes the attribute in
  every engine (Chromium needed an explicit check: it re-creates a lazily synced `style=""`).
- **`class=${…}` keeps classes added by other code.** After the first render a class binding
  adds and removes only the names it set, instead of rewriting the attribute — so classes a UI
  library or `classList.add` put on the element survive updates. `false`/`null` remove the
  binding's names (and the attribute once it's empty). If you relied on a binding wiping
  classes added elsewhere, remove them where you add them.
- **List items are proxies.** `structuredClone(item)` throws (it always did); clone
  `{ ...item }` instead, which now works.

## [1.9.0] — 2026-10-05

### Migration notes
Security hardening in 1.9.0 can make code that relied on
undocumented, unsafe behavior fail. Documented usage is unchanged — see *Security hardening*
in [`VERSIONING.md`](VERSIONING.md). What to check:

- **`html([...])` throws `ZJS010`.** `html` only accepts a tagged template. Calling it with a
  runtime array used to compile that array as markup. Fix: write `` html`…` `` for your own markup;
  for HTML from users or other systems, use `sanitize()` from `@zoijs/sanitize`; for HTML you
  trust as-is (your CMS, your build), use `unsafeHTML()` from `@zoijs/core/unsafe`.
- **Conditional components: return the component, don't call it.**
  `${() => show.get() ? Child : null}` (or `() => Child(props)` for props) constructs `Child`
  once, untracked — state it reads during setup doesn't rebuild it. `${() => show.get() ? Child() : null}`
  still works but stays tracked: `Child()` runs *inside* the binding, so every signal it reads
  while setting up becomes a dependency of the condition, and any write to one of them disposes
  and rebuilds the child (losing its local state and focus). Change `Child()` to `Child`.
- **Lit-style `.prop=${…}`, `?attr=${…}` and `@event=${…}` are compile errors.** They never
  worked (they threw at render, or `@click` called the handler). Use `onclick=${fn}` for events,
  `disabled=${() => cond}` (`false`/`null` removes the attribute) for boolean attributes, and an
  attribute or a `ref` for properties (`value=${…}` on inputs is kept in sync as a property).
- **A bound `<base>` is refused.** Write `<base href="/app/">` statically. Bound `srcset`,
  meta-refresh `content` and SVG `<animate>`/`<set>` values must now pass the URL check.
- **`target="_blank"` links get `rel="noopener noreferrer"`**, merged into your own `rel`.
  If the opened page relied on `window.opener` or the `Referer` header, that no longer works by
  design — use `postMessage` or explicit parameters instead.
- **`@zoijs/sanitize` namespaces ids** (`id="x"` → `id="user-content-x"`; `name` is removed; with
  `#x` links and ARIA references rewritten). Update links into sanitized content from outside it
  (`#user-content-x`), or pass `{ idPrefix: "" }` if the content is trusted not to clobber.
- **`@zoijs/router`: `go()` throws on absolute and scheme URLs** (`https://…`, `//host`,
  `mailto:`). Pass an app path (`go("/settings")`); use `location.assign()` or a plain `<a>` to
  leave the app.
- **`@zoijs/router`: path-like params.** A param is decoded per segment, so `%2F` becomes `/`.
  If your ids can contain slashes (file paths, S3 keys), create the router with
  `{ decodeSlash: false }` and decode the param yourself.

### Added
- **`@zoijs/core/unsafe` — one explicit raw-HTML opt-in (SEC-3).** `unsafeHTML(value)` renders a
  string or `TrustedHTML` as raw markup in a content position (`${unsafeHTML(trusted)}`, or reactively
  `${() => unsafeHTML(src.get())}`, which replaces and cleans up its nodes). **It bypasses escaping and
  does not sanitize** — only for content you have established as trusted; untrusted HTML still goes
  through `@zoijs/sanitize`. It replaces the unreviewable `ref` + `innerHTML` workaround: it lives only
  on its own subpath (never exported from `@zoijs/core`, never loaded by the default entry), results are
  Symbol-branded (JSON can't forge them; `Symbol.for`, so compatible copies interoperate), it throws in
  any attribute/URL/handler/`ref`/raw-text position and can't be stringified, and `<script>`/`<style>`
  holes stay compile errors. The value goes to the DOM as given — never through the `zoijs` Trusted
  Types policy — so pages enforcing Trusted Types must pass their own `TrustedHTML` (a plain string is
  refused with a clear error). Development mode warns once when a string is passed. `@zoijs/ssr`
  emits it unescaped. Lint rule `zoijs/no-unsafe-html` (warn) flags every use. Default rendering is
  unchanged: data is still always inert.
- **`configure({ onError(error, info) })` — observe errors Zoijs contains (CORE-3).** Failures Zoijs
  catches to keep the page running — a throwing binding, `effect`, `computed` or cleanup, a `boundary`
  child, a failed `@zoijs/resource` fetch or `@zoijs/action` run — were only visible in the console
  (some only in dev mode), so production monitoring never saw them. The hook receives the original
  thrown value and `{ kind, component? }` (`kind`: `binding` | `effect` | `computed` | `cleanup` |
  `boundary` | `resource` | `action`), once per failure, in every mode. Errors that escape still
  escape. The hook is realm-wide (shared by compatible copies); `onError: null` removes it, other
  `configure` calls leave it unchanged. A throwing hook is logged and never re-invoked for its own
  failure. `@zoijs/resource`/`@zoijs/action` report through the shared runtime (no extra import or
  import-map entry), so the hook and its recursion guard are one per realm.
- **Production entry: `@zoijs/core/prod` (SEC-4).** Same API as `@zoijs/core`, but a page that loads
  it starts in production mode — no development warnings, and the devtools hook never attaches.
  Bundlers' production builds select it automatically through a new `"production"` export condition
  on `@zoijs/core`; no-build apps point their import map at `src/prod.js` (or the CDN `/prod`
  subpath) when deploying. Previously every app ran in development mode unless it remembered
  `configure({ dev: false })`. `configure({ dev })` still overrides on either entry. The mode stays one
  setting per realm: the first loaded copy chooses it, later copies join without resetting it.
  In development mode on a non-`localhost` host, Zoijs now warns once that it is running in
  development mode. Security and correctness checks are unaffected by the mode.

### Fixed
- **Template-compiler edge cases (CORE-4).** Each now compiles correctly or fails while compiling
  `html\`…\``, on the client and under `@zoijs/ssr`:
  - `<img src=${url}/>` — the `/` of `/>` was appended to an unquoted binding (`"/x.png/"`; an
    `onclick=${fn}/>` threw). It now self-closes the tag; slashes inside a value are kept.
  - Lit-style `.prop=${…}`, `?attr=${…}` and `@event=${…}` (and other non-HTML names such as
    `[x]=`) compiled, then threw `InvalidCharacterError` at render (`@click` silently *called* the
    handler as a reactive getter; SSR emitted the bogus attribute). They are now refused at compile
    time — in every mode, before any DOM or `<template>` work — with the supported form in the message.
    An invalid template is never cached.
  - Character references in the static text of a mixed attribute (`title="Tom &amp; ${name}"`) were
    set literally (`Tom &amp;amp; Ann`). They are decoded at compile time as the HTML parser does
    (numeric, `&amp; &lt; &gt; &quot; &apos;`, the Latin-1 names, and the no-`;` legacy rules);
    references that can't be decoded exactly (`&hellip;`, `&#0;`, C1 `&#128;`) throw instead of
    being guessed. URL checks see the decoded value.
  - Development mode now warns (once per element) when an array or plain object is bound to an
    ordinary attribute and becomes `"a,b"` / `"[object Object]"`. Rendering is unchanged; `style`
    objects, refs, handlers, and values with their own `toString` (`URL`, `Date`) don't warn.
- **Multiple copies of `@zoijs/core` on one page now share one reactive runtime (CORE-2).** The
  tracking context, owner scope, effect queue, dev flag and devtools inspector were per-module-copy,
  so a second copy (CDN + bundled, an import-map duplicate, a UI kit bundling its own core) silently
  split the graph: state from one copy never updated bindings or effects from the other, and its
  cleanups never ran. They now live on one runtime object per JavaScript realm, keyed by
  `Symbol.for("zoijs.runtime@1")` (runtime protocol 1, new in this release — core 1.8.0 and older
  keep per-copy state and don't join): every protocol-1 copy joins it, the first
  copy's object is never replaced, and `configure({ dev })` is a single realm-wide setting. The runtime
  also holds the `onError` reporter and the `zoijs` Trusted Types policy, so compatible copies create
  that policy once and share it — under `trusted-types zoijs` a second copy renders without
  `'allow-duplicates'`. A copy with a different runtime protocol keeps its own runtime and logs
  `ZJS201` in dev mode instead of mixing. No API changes.
- **A conditionally shown component no longer rebuilds when state read during its setup changes (CORE-1).**
  A live binding can now return a component **uncalled** — `${() => show.get() ? Child : null}`, or
  `() => Child(props)` for props. Zoijs constructs it once, untracked, under the binding's owner, so
  the child's setup reads stay the child's: unrelated writes no longer dispose and re-create it (losing
  local state, DOM identity, focus, in-flight resources). Its own bindings stay live; when the
  condition changes it is disposed and a new one is set up. Previously a returned function rendered as
  its source text. Calling the component *inside* the binding (`? Child() : null`) can't be fixed this
  way — `Child()` then runs as part of the condition and its reads are indistinguishable from the
  condition's — so it is documented as the pattern to avoid. `@zoijs/ssr` renders the new form identically
  (previously it emitted the function's source text).

### Security
- **Wider URL guards and opener protection (SEC-9).** Bound values could still reach navigation and
  resource contexts the URL check didn't cover. Now, in every mode, on the client and under
  `@zoijs/ssr` (one shared decision, `isSafeAttributeValue`):
  - **`<base>`** can't be bound at all — a compile error even for a safe-looking URL, since it
    re-resolves every relative URL on the page. Static `<base href="/app/">` is unchanged.
  - **`<meta http-equiv="refresh">`**: a bound `content` is parsed the way browsers parse a refresh
    (`0;url=…`, `0;URL='…'`, `0 …`) and its URL must pass the URL check; a value that isn't a
    refresh is refused. Binding `http-equiv` is a compile error.
  - **`srcset` / `imagesrcset`**: every candidate URL is checked (HTML's candidate parsing, so
    `data:image/…` commas stay inside their URL); one unsafe candidate refuses the whole value.
    Parsing is linear in the value's length.
  - **SVG `<animate>`/`<set>`**: `from`/`to`/`by`/`values` are checked when the static
    `attributeName` is a URL attribute; binding `attributeName` is a compile error.
  - **`target="_blank"`** on `<a>`/`<area>`/`<form>` — bound or static — always carries
    `rel="noopener noreferrer"`, merged into the app's own tokens (never duplicated, re-applied when
    `rel` updates, dropped when `target` leaves `_blank`), independent of attribute order, and already
    present in server HTML. `noreferrer` also suppresses the Referer header.
  Refused values are not set; the dev warning now names the attribute but not the URL. `unsafeHTML()`
  markup is unaffected (trusted, inserted as written). New `@zoijs/core/server` exports
  `isSafeAttributeValue` and `openerRel` for @zoijs/ssr.
- **Production security checklist (SEC-11, documentation).** The security docs explained safe
  rendering but not how to deploy safely: the recommended CSP lacked `object-src`, `base-uri`,
  `form-action` and `frame-ancestors`, and there was no guidance on CSRF, credentialed requests, where
  `serialize()` output may go, DOM clobbering, encoded router params, or per-host headers. New
  `docs/production-security.md` is the one canonical checklist: production entry, exact versions +
  integrity, a strict baseline CSP (`frame-ancestors 'none'`) with self-hosted vs CDN and import-map
  hash/nonce handling, CSRF and credentials, server-side authorization, `serialize()` (script body
  only), sanitized content, raw DOM sinks, route params, URL validation, secrets and browser storage,
  `onError`, HTTPS, the dev server, compatible versions, and copy-paste headers for Netlify,
  Cloudflare Pages, Vercel, nginx and Apache (and GitHub Pages' limits). It also records two current
  limits a strict policy hits: `style` bindings are attributes (need `style-src-attr 'unsafe-inline'`),
  and under enforced Trusted Types `@zoijs/sanitize` fails. Package READMEs link to it; `npm run test:docs` checks it stays complete and that
  every host recipe matches the canonical policy. No runtime change.
- **Exact, integrity-pinned CDN guidance and truthful peer floors (SEC-7).** Docs and READMEs pointed
  at floating build-service URLs (`esm.sh/@zoijs/core@1`), which can change without a deploy, can't be
  integrity-checked, and contradicted the strict `script-src 'self'` guidance. CDN usage is now exact
  jsDelivr file URLs (the published bytes) with an import-map `integrity` hash for every module — see
  `docs/installation.md` — or vendoring for a strict CSP. `scripts/zoijs-compat.json` records the first
  core version providing each import, and the release check verifies every package's peer floor
  against it (and against the published tarball) and blocks floating CDN URLs. A package that needs
  the still-unpublished next core (`@zoijs/ssr`, and `create-zoijs`, whose import map must point at a
  published core) is reported BLOCKED, not ERROR: core is released first, then those packages' floors
  and maps are raised in one follow-up change (`docs/releasing.md`).
  `scripts/cdn-importmap.mjs` generates import maps from the npm tarball.
- **Hardened release supply chain (SEC-5).** Every package (all 14) now publishes only from CI,
  only when a `<package>-v<version>` tag on `main` is pushed, after the full CI suite passes — no
  more laptop publishing. Publishing uses npm Trusted Publishing (OIDC) from a protected
  `npm-release` environment, so there is no long-lived `NPM_TOKEN`, and every package gets npm
  provenance. Workflows default to `contents: read` (only the publish job can mint an OIDC token);
  third-party actions are pinned to commit SHAs and the Playwright image to a digest, kept current
  by Dependabot; CI installs with `npm ci --ignore-scripts` from the committed lockfiles. A new
  `scripts/release-check.mjs` verifies tag ↔ version, no lifecycle scripts, clean tarball contents,
  and that a package's `@zoijs/core` peer floor provides every core subpath it imports. Maintainer
  setup (npm trusted publishers, environment protection) is in `docs/releasing.md`.
- **`html` now only compiles tagged-template literals (SEC-2).** Calling it as a function —
  `html(["<img src=x onerror=alert(1)>"])` — compiled the array as markup: a hidden `innerHTML` that
  also passed the `zoijs` Trusted Types policy, on the client and under `@zoijs/ssr`. `html` now requires
  the exact strings object the engine passes a tag (a frozen array with an own, non-enumerable, frozen
  `raw`), checked once per call site before parsing, and throws `ZJS010` otherwise. Arrays from data or
  ordinary code (JSON, `split`, spread, hand-assigned `raw`, frozen copies) can't pass. A template object
  rebuilt deliberately with `Object.defineProperty` is indistinguishable at runtime, so the new
  `@zoijs/eslint-plugin` rule `no-html-call` (in `recommended`, error) flags any direct call. Documented
  `html\`…\`` usage is unchanged.
- **Template results and `each()` markers can no longer be forged by data (SEC-1).** Zoijs
  recognized its own result objects by string properties (`__zoijsTemplate: true`,
  `__zoijsEach: true`), which JSON from an API, database, or storage can reproduce. Under
  `@zoijs/ssr` a forged object in a text slot had its `__staticHTML` emitted verbatim —
  stored XSS (`JSON.parse('{"__zoijsTemplate":true,"__staticHTML":"<img src=x onerror=…>"}')`
  rendered a live `<img onerror>`); on the client it crashed the binding. Results are now
  branded with `Symbol.for("zoijs.template")` / `Symbol.for("zoijs.each")`, which no JSON can
  produce, so such objects render as ordinary data (`[object Object]`), on the client and
  server alike. `Symbol.for` keeps results interoperable between compatible copies of the core.
  `mount()` and `each()` render functions now reject a non-template with a clear `TypeError`
  instead of trusting its fields. No documented API changed; code that read the private
  `__zoijsTemplate` / `__zoijsEach` fields should use `isTemplateResult` / `isEachMarker` from
  `@zoijs/core/server`.

## [1.8.0] — 2026-08-06

### Added
- **`${}` inside `<textarea>` and `<title>` now works** when it's the element's sole child.
  `html\`<textarea>${text}</textarea>\`` and `html\`<title>${pageTitle}</title>\`` bind the value as
  the element's content (`<textarea>`'s `value`, `<title>`'s `textContent`) and update reactively when
  the value is a function. Previously any interpolation inside a raw-text element threw.

  A comment marker can't live inside raw text, so this is a property/content binding under the hood,
  which is why it's limited to a **single interpolation with no surrounding text** — mixed content
  (`<textarea>Hi ${x}</textarea>`) still throws with a clear message. `<script>` and `<style>` continue
  to reject interpolation entirely (an injection surface). `@zoijs/ssr` renders the bound content as
  escaped text, so server output and client render match.

## [1.7.0] — 2026-08-06

### Security
- **URL-sanitizer casing bypass fixed.** HTML attribute names are case-insensitive, but the
  URL scheme check (and the `value`/`checked`/`xlink:`/`style` dispatch) compared names
  case-sensitively — so `<a HREF=${url}>` / `<img SRC=${url}>` skipped `isSafeUrl` entirely and
  could set a `javascript:` URL. Attribute names are now normalized for every security/dispatch
  decision; the original casing is preserved for `setAttribute`, so case-sensitive SVG attributes
  (`viewBox`, …) are unaffected. Mirrored in `@zoijs/ssr`.

### Fixed
- **Effect/computed runs are scoped per run.** `onCleanup`, and any `computed()` / `effect()`
  created inside an effect body, are now torn down before the next run (and on dispose) instead
  of accumulating on the enclosing owner for the node's whole lifetime — fixing a leak (e.g. a
  `setInterval` + `onCleanup` inside an effect started a new timer every run). This also makes
  reactive `@zoijs/head` `title()`/`meta()` behave correctly.
- **Disposing a computed unlinks its observers**, so a longer-lived effect can no longer read a
  frozen, stale value from a disposed computed.
- **`onCleanup` under an already-disposed owner** (an async callback that resolves after unmount)
  runs the cleanup immediately instead of leaking it into a drained scope.
- **A runaway effect is disposed** at the flush limit in every mode, instead of being left frozen
  (never re-running yet never updating).
- **`each()` duplicate keys are skipped in production**, not only warned about in dev —
  previously a duplicate key orphaned the first record's DOM node and owner scope (a leak).

No public API changes.

## [1.6.0] — 2026-06-27

### Added
- **Hydration — `mount(component, target, { hydrate: true })`.** The client now
  **adopts** server-rendered DOM in place instead of re-creating it: with `hydrate`,
  `mount` reuses the existing elements inside `target` exactly — never cloning or
  replacing them — and attaches event handlers and reactive attribute bindings to
  those live nodes. Each dynamic child slot's server content is cleared (back to the
  `<!--zoijs:[-->` start marker that [`@zoijs/ssr`](https://www.npmjs.com/package/@zoijs/ssr)
  emits) and re-rendered in place; since the values match the server, there is no
  visible change and no flash. This is the client half of full SSR — pair it with
  `renderToString(component, { hydratable: true })`. The default `mount` path is
  byte-for-byte unchanged (the option is additive), and the nine-function main surface
  is the same. `@zoijs/ssr` re-exports this as `hydrate()`. See
  [RFC 0008](docs/rfcs/0008-ssr.md).

## [1.5.0] — 2026-06-26

### Added
- **DOM-free template compiler + a `@zoijs/core/server` subpath.** `html\`…\`` now
  compiles to a static HTML string + part descriptors **without touching the DOM**;
  the `<template>` element is built lazily on first client render. This means a
  component can be evaluated on a server (no DOM) so [`@zoijs/ssr`](https://www.npmjs.com/package/@zoijs/ssr)
  can render it to a string. The new subpath exposes the building blocks a server
  renderer needs — the static HTML/parts of a result, template/list markers, and the
  **same** security predicates the client uses (`escapeText`, `escapeAttr`,
  `isSafeUrl`, `isSafeAttributeName`, `URL_ATTRS`) so server and client make
  identical safety decisions. Client rendering is byte-for-byte unchanged; the
  learnable nine-function main surface is unchanged. See
  [RFC 0008](docs/rfcs/0008-ssr.md).

## [1.4.0] — 2026-06-26

### Added
- **Devtools inspection hook** (`@zoijs/core/devtools`). A new, dev-only, read-only
  seam that lets an inspector — [`@zoijs/devtools`](https://www.npmjs.com/package/@zoijs/devtools)
  or a browser extension — observe the reactive graph: states, computeds, effects,
  the edges between them, and **which DOM node each binding updates**. It's reached
  through a dedicated subpath (`import { attachInspector } from "@zoijs/core/devtools"`),
  so the learnable **nine-function** main surface is unchanged. The hook is off by
  default (a single null check until something attaches), never instruments the hot
  read path (`.get()`), and is a no-op under `configure({ dev: false })` — so a
  production app pays no measurable cost and exposes nothing. See
  [RFC 0005](docs/rfcs/0005-devtools-hook.md).

## [1.3.2] — 2026-06-26

### Fixed
- **Focus is preserved across a keyed reorder.** The 1.3.1 minimal-move change can
  move the subtree that holds the focused element, which blurs it in browsers.
  `each` now captures focus + caret position before reordering and restores them
  after, so reordering a list never steals focus or selection — whichever nodes
  happen to move. Verified in Chromium, Firefox, and WebKit
  (`browser-tests/regression.spec.js`).

## [1.3.1] — 2026-06-26

### Performance
- **Minimal DOM moves in `each`.** Keyed-list reconciliation now uses a
  longest-increasing-subsequence pass, so a reorder moves the **fewest nodes
  possible** — moving one item across a list is a single DOM move (it could be up
  to N before). No API or behavior change; the final order is identical and reused
  nodes keep their identity (focus, input values, and scroll survive reorders).
  Proven by move-count tests (`tests/lis.test.js`); numbers in `bench/`.

## [1.3.0] — 2026-06-26

### Added
- **`boundary(child, fallback)`.** A render-time error boundary: it renders
  `child`, and if `child` throws **synchronously while building its markup** (a
  setup/render error that would otherwise break the whole `mount`), it disposes the
  partial work — so an `effect` created before the throw can't leak — and renders
  `fallback` (a value, or `(error) => value`) instead. Catches synchronous
  setup/render throws only; errors in reactive *updates* are already contained per
  binding, and *async* errors belong to `@zoijs/resource` / `@zoijs/action`'s
  `error()` state. Logs in dev, silent in production. The public surface is now
  **nine** functions (additive MINOR). See [RFC 0004](docs/rfcs/0004-error-boundary.md).

## [1.2.0] — 2026-06-26

### Added
- **`effect(fn)`.** A public reactive effect — runs a side effect immediately and
  re-runs whenever a reactive value it reads changes (automatic dependency
  tracking, microtask-batched). The function may return a cleanup that runs before
  the next run and on dispose (same convention as a `ref`); `effect` auto-disposes
  with its owner (component / list item) and returns `{ dispose }` for early
  teardown. This is the public completion of the reactive trio (`createState` /
  `computed` / `effect`) — the engine already used it internally for bindings. Use
  it for side effects *outside* the view (persist on change, sync `document.title`,
  drive a non-Zoijs widget); for on-screen content, keep using a binding
  (`${() => …}`). The public surface is now **eight** functions (additive MINOR per
  `VERSIONING.md`). See [RFC 0003](docs/rfcs/0003-effect-and-svg.md).

### Notes
- The **`svg`** helper considered alongside `effect` was **deferred**: templates
  rooted at `<svg>` already render correctly, and only dynamic-SVG *composition* is
  affected — a minority need. See [RFC 0003](docs/rfcs/0003-effect-and-svg.md) §6.

## [1.1.0] — 2026-06-25

### Added
- **Element refs.** A new `ref` binding gives you the rendered DOM element:
  `html\`<input ref=${(el) => el.focus()} />\``. The callback runs once, just after
  the element is inserted (so `focus`/`scroll`/`measure`/`canvas` work), is not
  reactive, and may return a cleanup function that runs on unmount or list-item
  removal. Works inside keyed `each` lists. Non-function values are ignored with a
  dev-mode warning and never become a DOM attribute. No new export — `ref` is a
  binding semantic, so the seven-function public surface is unchanged (additive
  MINOR per `VERSIONING.md`). See [Element refs](docs/concepts/refs.md) and
  [RFC 0001](docs/rfcs/0001-element-refs.md).

## [1.0.0] — 2026-06-24

First stable release. The public API is frozen at seven functions.

### Public API
- `html` — tagged-template renderer (no JSX, no build step).
- `mount(component, target)` → `unmount()`.
- `createState(value)` → `{ get, set, peek }`.
- `computed(fn)` → `{ get, peek }` — lazy, cached, value-gated.
- `each(items, keyFn, renderFn)` — keyed list reconciliation.
- `configure({ dev })` — development/production mode.
- `onCleanup(fn)` — teardown for components and list items.

### Features
- Fine-grained, direct DOM updates (no Virtual DOM); setup runs once.
- Push-pull reactive core with automatic dependency tracking and microtask batching.
- Owner-scoped cleanup; deterministic teardown on unmount and list-item removal.
- Context-aware template parser (quoted/unquoted/partial/multi-hole attributes,
  boolean/URL/aria/data attributes, SVG, nested templates and lists).
- Secure by default: inert text, URL-scheme allowlist (control-char resistant),
  `data:` raster-image rules, `on*`/`srcdoc` blocked, function-only handlers,
  no `eval`, CSP- and Trusted-Types-friendly.
- TypeScript definitions with generics for state/computed/lists.

### Tooling
- 100+ unit/DOM tests (jsdom), real-browser tests on Chromium/Firefox/WebKit
  (Playwright), and TypeScript type tests.
- No build step required at any point.

[1.12.0]: https://github.com/Zoijs/zoijs/releases/tag/core-v1.12.0
[1.11.0]: https://github.com/Zoijs/zoijs/releases/tag/core-v1.11.0
[1.10.0]: https://github.com/Zoijs/zoijs/releases/tag/core-v1.10.0
[1.9.0]: https://github.com/Zoijs/zoijs/releases/tag/core-v1.9.0
[1.1.0]: https://github.com/Zoijs/zoijs/releases/tag/core-v1.1.0
[1.0.0]: https://github.com/Zoijs/zoijs/releases/tag/core-v1.0.0
