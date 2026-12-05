# Taste

## UX & Design

- Builds mobile-first UIs that feel native on iOS (e.g. swipe-back gesture support) rather than web-like; when the platform isn't ideal (desktop), prefer a dismissible warning that still lets the user continue over blocking or degrading the experience. Confidence: 0.65

## Workflow & Process

- When a reported bug persists after a fix, expects the underlying mechanism to be re-examined and replaced if the approach itself is wrong — not another round of incremental patches to symptoms. Confidence: 0.6
- Judges web features by cross-browser parity: working in Chrome is not "done" — behaviour must hold on iOS Safari (WebKit) too, and a Safari-only failure is treated as a real defect. Confidence: 0.6

## Code Quality

- Rejects "hacky" workarounds: expects solutions built on standard, compliant web-platform mechanisms (native browser APIs and spec-defined behaviour) rather than hand-rolled tricks or workarounds. Confidence: 0.85

## Tooling & Deployment

- Deploys web projects as static sites on GitHub Pages — expects no backend, no build-time proxy, and everything to work client-side from a repo subpath. Confidence: 0.6
