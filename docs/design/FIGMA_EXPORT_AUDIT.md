# Figma Make export audit

**Reviewed:** 2027-01-02; source build and full lockfile metadata checked in this continuation.
**Source:** `design-reference/figma-make-original/` (user-provided Figma Make export)  
**Purpose:** Separate the visual design reference from the functioning product and record what was inspected before aligning the Next.js app.

## Scope and limits

The extracted reference contains 33 tracked files. The source tree includes `App.tsx`, `portal.tsx`, `public.tsx`, `story.tsx`, `theme.tsx`, `ui.tsx`, `index.css`, and `main.tsx`, with Vite, TypeScript, Tailwind and pnpm configuration. The primary source modules and manifest were reviewed; the entire frozen lockfile now has a package-license metadata inventory, and the export production build was run. This is not a full security audit or legal clearance of assets and license obligations. No production service was contacted.

## What the export is

The package is a private Vite/React 19 design prototype. `src/main.tsx` mounts the app with React strict mode; it does not connect to the Venture server. `src/App.tsx` owns the prototype's navigation shell, public story, theme, search/menu interactions and portal selection. `src/public.tsx` contains marketing, sign-in and contact screens. `src/portal.tsx` holds the sample learner/studio screens and demo state. `src/story.tsx` builds the scrolling, code-editor-like landing story. `src/theme.tsx` handles the light/dark theme and animated transition. `src/ui.tsx` provides shared visual controls. `src/index.css` supplies the global visual system and styles.

## Behavior boundary

The export is a **visual interaction prototype**, not the backend contract. The app contains a demo identity (`alex@example.com`) and simulated auth/portal data. Portal actions update in-memory state, so a refresh resets them. The prototype itself warns against using real credentials or private submissions. Invite/contact flows simulate success after a delay. Admin controls, notifications and settings are demo-only. Lab code execution/upload is not implemented; some controls are disabled or present a text-entry placeholder. No application `fetch()` call or real server-backed data workflow was found in the reviewed app modules. These claims describe the exported prototype only; the main Next.js app has separate server-backed workflows.

## Design system recorded

| Token | Light | Dark |
|---|---:|---:|
| Background | `#F4F1E8` | `#0B0F0D` |
| Surface | `#FFFFFF` | `#131917` |
| Main text | `#101412` | `#EEF2EE` |
| Muted text | `#5B635E` | `#98A39C` |
| Border | `#DAD5C8` | `#243029` |
| Accent | `#12B76A` | `#3DDC97` |
| Accent text | `#0A7A47` | `#3DDC97` |
| Highlight | `#FFD23F` | `#FFD23F` |

The type system names Bricolage Grotesque for headings, DM Sans for body text and JetBrains Mono for code. The design uses an editorial, code-console visual language, a responsive sidebar, a seven-chapter scroll story, and a water-wave light/dark transition. The transition is about 1.2 seconds with a reduced-motion path of about 200 ms. These values were read from the export, not measured from a deployed site. Google Fonts are referenced externally; no font files are vendored here.

## How it maps to the product

| Design area | Prototype source | Product implementation boundary |
|---|---|---|
| Story landing and visual language | `src/story.tsx`, `src/App.tsx`, `src/index.css` | Next.js public story and theme live in `app/c2c/story.tsx`, `app/c2c/theme.tsx`, and `app/globals.css`. Preserve the tokens and motion/accessibility intent while the server workflows remain authoritative. |
| Public auth/contact screens | `src/public.tsx` | The product uses real server-auth routes and synthetic hosted auth. Never carry the prototype's demo sign-in behavior into the product. |
| Learner/staff portal | `src/portal.tsx`, `src/App.tsx` | The product uses role-scoped Next.js workflow panels and server commands. Demo arrays/state are not persistence or authorization. |
| Shared controls and responsive shell | `src/ui.tsx`, `src/App.tsx`, `src/index.css` | Product controls must keep keyboard, focus, responsive and reduced-motion behavior and must reflect actual loading, empty, error and permission states. |
| Code lab | `src/portal.tsx` | A text box is not code execution. A secure execution sandbox, resource/time limits, and abuse controls are separate future work; do not imply the prototype runs code. |

## Dependencies and rights still to check

The manifest lists React and React DOM as runtime dependencies and Vite, its React/Tailwind plugins, Tailwind CSS, TypeScript, type packages and Oxfmt as development dependencies. Exact resolved versions are in `pnpm-lock.yaml`. The manifest and lockfile do not declare a project license. The full locked inventory has 104 unique package/version entries: 86 MIT, 12 MPL-2.0, 2 Apache-2.0, 2 ISC, 1 BSD-3-Clause and 1 0BSD according to version-specific npm registry metadata; none were missing a license field or failed metadata lookup. See [the complete dependency-license inventory](FIGMA_EXPORT_DEPENDENCY_LICENSES.md). These metadata values are not legal advice or a review of each license text and notice. In particular, check the MPL-2.0 files and notices before redistributing relevant package code; all such entries are build-tool packages, not runtime app dependencies.

The only exported static image assets are `public/c2c.svg` (332 bytes) and `public/favicon.png` (2,410 bytes); both are present in the user-provided export, and their original creator/rights provenance is not encoded in the files. No remote image asset was found in the reviewed source. `src/index.css` imports Bricolage Grotesque, DM Sans and JetBrains Mono from Google Fonts at runtime. The main Next.js app currently uses the same external font import. Before a real-user launch, decide whether to self-host these fonts and verify font license/notice, privacy and provider terms. Do not treat inclusion in the export as proof of ownership or redistribution rights.

## Verification status

- File inventory: 33 tracked files in the extracted export.
- Main source modules, package manifest and all 104 unique locked package/version license metadata entries: reviewed; no missing metadata fields or failed registry lookups.
- `corepack pnpm install --frozen-lockfile --ignore-scripts`: passed; the lockfile stayed frozen.
- `corepack pnpm build`: passed (Vite 8.1.7; 21 modules transformed; output JS 267.68 kB / 82.91 kB gzip and CSS 33.70 kB / 7.34 kB gzip).
- Original export test: not available; package defines no test script.
- Asset ownership/provenance and full license-text/notice obligations: open. Google Fonts are externally loaded, so provider terms and privacy posture still need review.
- Product app workflow/security claims: governed by the main app, migrations, tests and checkpoint evidence, not by this prototype audit.

