# Vendored: `avataaars` SVG avatar library

This folder is a **vendored copy** of a pure-SVG avatar component library, used to
power the "build your character" avatar system (see `../AvatarBuilder.tsx`).

## Provenance & licence

- Upstream: [`myc42/svgcreator`](https://github.com/myc42/svgcreator) → `avataaars/` package,
  a fork of [`fangpenlin/avataaars`](https://github.com/fangpenlin/avataaars)
  (itself based on Pablo Stanley's **Avataaars** illustration set).
- Licence: **MIT**. The original copyright and permission notice is included
  in [third-party-licenses.txt](../../../../public/third-party-licenses.txt).
- It is a set of ~140 React components that each render one static SVG piece
  (hair, eyes, clothes, …) and compose them into one `<svg>`. The fork also
  swaps in a custom character style.

## Why it is vendored (not an npm dependency)

- The upstream package is published for **React 17** (legacy context API) and is
  not React-19 compatible as-is.
- Vendoring keeps ArcaTV **self-contained** (no runtime npm dependency, no
  supply-chain surface) — consistent with the project's avatar decisions.

## Security review

Reviewed before vendoring: the code is **pure client-side SVG rendering** — no
network calls, `eval`, `new Function`, `fetch`, `innerHTML`,
`dangerouslySetInnerHTML`, `localStorage`, cookies, or `process.env` access. The
only `http://` occurrences are the standard SVG XML namespace URIs.

## Local modifications

1. **React 19 compatibility** — replaced the removed legacy context API
   (`childContextTypes` / `getChildContext` / `static contextTypes`) with a
   modern `React.createContext` in `options/context.ts`, wired up in `index.tsx`
   (providers) and `options/Selector.tsx` (consumer). Nothing else changed.
2. **Dropped dependencies** — replaced `lodash.uniqueId` with a tiny local
   `uniqueId.ts`, and removed the `prop-types` usage. The library therefore pulls
   in **no** third-party packages.
3. `// @ts-nocheck` headers keep this verbatim third-party code out of the app's
   strict typecheck; the folder is also ESLint-ignored. The typed, app-facing
   boundary is `../AvataaarsAvatar.tsx`.
