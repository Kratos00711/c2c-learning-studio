# Figma Make export audit

**Reviewed:** 2027-01-02  
**Source:** `design-reference/figma-make-original/` (user-provided Figma Make export)  
**Purpose:** Separate the visual design reference from the functioning product and record what was inspected before aligning the Next.js app.

## Scope and limits

The extracted reference contains 33 files. The source tree includes `App.tsx`, `portal.tsx`, `public.tsx`, `story.tsx`, `theme.tsx`, `ui.tsx`, `index.css`, and `main.tsx`, with Vite, TypeScript, Tailwind and pnpm configuration. This is a source-level review of the main application modules and package manifest. It is not a full security audit, a clean-room reproduction, a dependency license audit, or proof that the original prototype builds today. No production service was contacted and the export was not run as an application during this audit.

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

The manifest lists React and React DOM as runtime dependencies and Vite, its React/Tailwind plugins, Tailwind CSS, TypeScript, type packages and Oxfmt as development dependencies. It has no test script. The manifest and lockfile do not declare a project license. This audit did not enumerate and classify every transitive package license, validate export asset rights, or review Google Fonts terms/availability. Keep the export as a reference unless repository policy and the relevant rights are checked before copying source or assets into the product.

## Verification status

- File inventory: 33 files in the extracted export.
- Main source-module and package-manifest review: complete for the scope stated above.
- Original export build and test: not run; the package defines no test script.
- Full dependency/license and asset-rights review: open.
- Product app workflow/security claims: governed by the main app, migrations, tests and checkpoint evidence, not by this prototype audit.

