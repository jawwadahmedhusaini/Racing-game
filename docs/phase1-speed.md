# Phase 1 speed and visual preview

Version 3.3.0, based on the pinned 3.2.0 baseline. Orion R and Neon Harbor are the visual reference.

| Pillars | Changes |
| --- | --- |
| 1 · Speed sensation | Up to 75° shockwave chase FOV, speed response, edge-weighted radial/directional blur, nitro chroma, streaks, and speed-sensitive wind. |
| 3 · Visual fidelity | Cool Harbor and warm Coast grading, one-pass spatial antialiasing with dithering, restrained bloom, track-space lighting pools, and stable directional shadows. |
| 6 · Audio | Dynamic wind filtering, a softer cockpit mix, and separate normal/shockwave boost envelopes and cues. |
| 8 · UI and access | Bonnet and Cockpit with model-specific driver eyes, a keyboard and touch-accessible camera switch, short grid and finish shots, and system plus in-game reduced motion. |

## Rendering decisions

- Low renders directly with native antialiasing and moderate in-world effects. Medium races use the combined speed and output pass. High and Ultra add GTAO and bloom where the browser supports HDR render targets. High uses a 42% AO buffer and Ultra uses 64%. The scene compositor uses a single-sample target. The final pass handles spatial antialiasing in the same draw. This avoids the separate edges and weights buffers of SMAA and temporal history for TAA. Without float render-target support, all tiers use direct lighting and the browser framebuffer.
- Wet-road reflections are local specular projections of the active lamp and selected fixtures onto the road surface. They are enabled on High and Ultra. The shader limits coverage by distance and surface angle. This version reflects those light sources and uses the existing environment probe for broader ambient reflections.
- Particle motion, lifetime and color are evaluated in one instanced draw. High supports 2,048 live particles and Ultra supports 2,560. The stress scene fills those capacities. Normal emissions follow the car's surface, slip and contact.
- The weather and time of day are the authored circuit presets. Wet spray is attached to the existing Harbor asphalt, and Coast shoulder dust comes from its dry edge. Reduced Camera Motion removes generated shakes, dynamic speed blur, streaks, shockwave ring and camera sweeps while retaining road-level feedback and cockpit/bonnet access.

## Checks

- `npm run check` builds and runs the unit and asset suite. The Phase 0 recorded-race state remains the deterministic comparison.
- `npm run test:e2e -- --grep 'Harbor camera controls|devices without float|new player can enter'` checks camera controls, tier switching, reduced motion, the direct-render fallback and a complete Sprint.
- Start the Phase 0 and 3.3 developer servers on ports 5340 and 5341, or set `BASELINE_URL` and `CANDIDATE_URL`. Run `node scripts/phase1-captures.mjs` for identical-pose Harbor comparisons and separate camera samples.
- Run `npm run perf` for the existing matrix. For physical runs follow the laptop and Android procedure in [Phase 0](phase0-baseline.md).

## 3.2.0 to 3.3.0 performance comparison

Chromium 154 with SwiftShader rendered the same scripted seven-car Harbor Sprint at 1920×1080 desktop and an emulated 851×393 mobile viewport. Adaptive resolution was off and the network was throttled to 20 Mbps and 40 ms latency. The candidate collected 12 frame intervals per run and the baseline collected 24. These short samples, and the changed chase framing, limit direct comparison. GPU memory is an active-scene estimate that excludes driver overhead and inactive caches. Race times use the runner's observed load time through the starting grid.

| Viewport and preset | p95 frame, ms | Peak draw calls | GPU estimate, MiB | Cold race, s | Warm race, s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop Low | 1,750 → 1,600 | 356 → 360 | 189.7 → 207.2 | 14.81 → 14.87 | 3.39 → 4.69 |
| Desktop Medium | 2,933 → 2,217 | 443 → 447 | 236.5 → 277.8 | 14.36 → 17.06 | 6.83 → 7.22 |
| Desktop High | 4,350 → 2,617 | 650 → 657 | 526.2 → 349.8 | 17.08 → 16.41 | 5.21 → 9.66 |
| Mobile Low | 550 → 550 | 415 → 417 | 152.4 → 178.4 | 13.56 → 14.07 | 1.89 → 2.91 |
| Mobile Medium | 933 → 883 | 502 → 504 | 170.2 → 200.0 | 15.04 → 14.65 | 2.53 → 3.00 |
| Mobile High | 1,933 → 1,283 | 708 → 713 | 306.5 → 262.2 | 15.46 → 14.61 | 3.35 → 4.37 |

All six runs matched the pinned replay hash and stayed below the recorded draw-call caps. Cold race response bodies totaled 17.66 MB for both builds. The largest frame-time and memory improvements appeared on High. Estimated texture memory rose on both Low and Medium, and warm race loading was slower in all six cloud runs. Desktop High warm loading showed the largest change. The race-load budget and the reference device frame-time, memory and thermal budgets still need physical measurements.

[3.2 raw report](../artifacts/phase0-performance.json) · [3.3 raw report](../artifacts/phase1-performance.json)

## Manual visual checks

1. Start Neon Harbor Sprint in Orion R. The grid view should move into the chosen racing view before launch. Scan the underpass and waterfront lights for abrupt changes, dark flicker, banding or broken shadows.
2. Use C or the camera button to reach Bonnet and Cockpit. Check visibility through the windshield and road markings during boost, braking and a jump. The start and finish camera should ease into view without a hard cut.
3. Boost and drift on the straight. Watch the road edge for streaks and the exhaust for tapered blue or purple trails. Braking should illuminate the nearby asphalt with a restrained red pool. Compare High against Medium for local reflections.
4. Enable Reduced Camera Motion while paused and resume. Expect a stable view with speed blur and camera shake suppressed. Repeat with the OS preference on and the in-game switch off.
5. Review the same checklist on both physical reference devices. Record sustained frame pacing, viewport, quality, render scale, heat and loading. Phase 1 acceptance includes the reference hardware measurements and the owner's artifact checklist.
