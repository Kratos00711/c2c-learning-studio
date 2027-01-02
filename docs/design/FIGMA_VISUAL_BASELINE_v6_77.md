# Figma-to-product visual baseline v6.77

The exported Figma Make source and the current Next.js public home were rendered locally and captured with the same browser, viewport, device scale and page-load procedure. This is a visual reference and a basic responsive-width check, not a full interaction, contrast or cross-device acceptance report.

## Reproduce

1. In `design-reference/figma-make-original`, run `corepack pnpm run preview --host 127.0.0.1 --port 5177 --strictPort` after the frozen Vite build.
2. In the repository root, run `npm start -- --hostname 127.0.0.1 --port 5178` after the Next.js build.
3. Run `npm run capture:design-baselines`.

The script requires both local servers, captures full-page screenshots with Edge/Playwright and checks HTTP 200 plus document-width overflow at desktop 1440×900, tablet 768×1024 and mobile 390×844. Results are saved in [`visual-baseline-v6_77/measurements.json`](visual-baseline-v6_77/measurements.json). All six pages returned HTTP 200 and measured no horizontal overflow.

## Desktop comparison

| Figma Make reference | Current Next.js product |
|---|---|
| [Desktop reference capture](visual-baseline-v6_77/figma-reference-desktop.png) | [Desktop product capture](visual-baseline-v6_77/next-product-desktop.png) |

The Next.js home carries over the cream/charcoal/green palette, c2c mark, display/body/code typography, console illustration, story navigation and scroll layout. The primary CTA goes to the real workspace sign-in. It does not simulate invite success. The Figma prototype's visible development toggle and simulated demo portal state do not grant or represent product access.

## Tablet and mobile comparison

| Viewport | Figma Make reference | Current Next.js product |
|---|---|---|
| Tablet 768×1024 | [Reference](visual-baseline-v6_77/figma-reference-tablet.png) | [Product](visual-baseline-v6_77/next-product-tablet.png) |
| Mobile 390×844 | [Reference](visual-baseline-v6_77/figma-reference-mobile.png) | [Product](visual-baseline-v6_77/next-product-mobile.png) |

Both render without horizontal overflow at these three widths. The screenshots do not prove text zoom, touch target quality, all keyboard paths, screen-reader behavior, low bandwidth, other browsers or every portal screen. Separate Playwright/axe regressions cover selected routes; a broader screen-by-screen accessibility and visual review remains a launch gate.

## Intentional product differences

- Product labels use `c2c`; the original user-supplied reference remains unchanged as an archive of the Figma export.
- Public “Request invite” is not wired to an anonymous intake endpoint. The product's CTA opens the actual workspace flow instead of displaying simulated success.
- The Figma export uses a hard-coded demo identity and in-memory actions. Product student/staff/admin surfaces use server-verified sessions and fixed backend commands.
- The source's “DEV +” portal controls remain only in the archived design reference; they are not a product role switcher.
- The product does not execute student-submitted code. Its saved source editor is separate from the security-gated future runner.
