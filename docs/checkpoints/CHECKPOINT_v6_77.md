# Development checkpoint v6.77 — responsive Figma baseline

The user-provided Figma Make export and the current Next.js public home were captured side by side at desktop, tablet and mobile widths. The baseline supports visual comparison while the product remains a real-auth app and the Figma source remains a demo prototype.

## Evidence

- `npm run capture:design-baselines`: passed all six captures.
- Both the Vite reference preview and built Next.js app returned HTTP 200 at 1440×900, 768×1024 and 390×844.
- `document.documentElement.scrollWidth` matched the viewport width in all six cases: no horizontal overflow measured.
- Screenshots and measurements: [`FIGMA_VISUAL_BASELINE_v6_77.md`](../design/FIGMA_VISUAL_BASELINE_v6_77.md) and [`visual-baseline-v6_77/`](../design/visual-baseline-v6_77/).
- The Next.js page title is `c2c`, and the visible product footer/access/studio copy follows c2c-only branding. Its workspace CTA uses the real app flow; no fake invitation success was copied from the reference.

## Limits and remaining scope

These captures cover the public home only. They do not establish full portal visual parity, all interactions, browser coverage, text zoom, touch-target quality, accessibility or launch readiness. Existing Playwright/axe browser regressions cover selected role workflows; compare student, organisation and admin screens against the Figma reference and expand interaction/accessibility coverage. No database or hosted project was changed for this baseline.
