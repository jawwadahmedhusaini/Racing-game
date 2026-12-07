# APEX RUSH 3.9 · Platform and garage review

The garage now offers four S-class cars from the start and two career editions. Orion R is the fallback for a retired selection. Previous ownership, records and upgrade data remain readable, and purchased retired cars and their upgrades receive a one-time credit. The six-opponent grids use the curated roster.

The personal edition adds the Ferrari 575 GTC and Lamborghini Veneno community models. Both are free to select. The Veneno uses separate steering and spin pivots, clearcoat, glazing, independently shaded lamp surfaces and a dedicated race LOD. Both models were loaded in the garage and accelerated on the Pit Loop in Chromium. Public distribution of the two manufacturer designs remains pending written clearance under the project brief. [Car verification](../artifacts/phase7-personal-cars.json) · [Asset licenses](../ASSET_LICENSES.md)

## Changes by system

| System | Source and verification |
| --- | --- |
| Garage, saves and rivals | `content.ts`, `storage.ts`, `rivals.ts`, `garage-studio.ts` and the revised curated-grid deterministic fixture. |
| Offline and installation | `platform.ts`, `build-offline.ts`, `offline-worker.js` and `manifest.webmanifest`. Fetches the title on initial install and a verified complete race pack on request. The browser keeps the previous worker active while its clients are open. |
| Asset delivery | `optimized-assets.ts`, `model-loader.ts`, `materials.ts` and `audio.ts`. Meshopt GLBs, Basis/KTX2, Opus and compatibility formats. Machine-readable asset and license inventories accompany the build. |
| Mobile and diagnostics | `performance.ts`, `renderer.ts`, `local-diagnostics.ts`, `input.ts` and `mobile.css`. Sustained frame-time pressure lowers expensive effects before resolution. Battery saver targets 30 FPS. Diagnostics are opt-in and local. |
| Accessibility | `src/platform/` for navigation, translated labels, captions, large text, reduced flashes and alternate HUD colors. English, Spanish and Brazilian Portuguese are available for covered interface strings. Additional content strings and credits still need translation. |
| Onboarding | `driving-school.ts` in the game and UI layers, linked from Garage. Practice steering, braking, drifting, boosting and jumping without changing career rewards. |

## Browser and package checks

The production preview passed the legacy-save, curated garage, race and keyboard smoke test at the GitHub Pages subpath. Chromium reported zero installability errors in a persistent profile. The offline browser workflow verified download retry, driving offline, a waiting update during a race, and reopening the updated build offline. The accessibility browser workflow exercised controller menu navigation, Spanish and Portuguese settings, and preference persistence. Driving school opened all five exercises, reached its summary, and returned to Garage with unchanged credits. The test suite exercises the actual maneuver completion conditions.

[Public preview smoke](../artifacts/public-preview-smoke.json) · [Installability](../artifacts/phase7-installability.json) · [Offline update workflow](../artifacts/phase7-offline-browser.json) · [Accessibility workflow](../artifacts/phase7-accessibility-browser.json) · [Driving school check](../artifacts/phase7-school-browser.json)

## Performance evidence

| Metric | Phase 6 | Phase 7 final sample |
| --- | ---: | ---: |
| Neon Harbor Low draw calls | 362 peak | 355 peak |
| Estimated active GPU allocations | 194.3 MiB | 173.6 MiB |
| p95 frame time | 4,683 ms | 2,233 ms |
| Cold title | 0.37 s | 0.26 s |
| Cold garage | 19.44 s | 14.70 s |
| Cold race | 21.31 s | 15.45 s |
| Warm race | 9.41 s | 4.66 s |
| Public geometry files before and after compression | 23.92 MB source for the retained set | 17.66 MB Meshopt |
| Nine surface maps | 14.16 MB | 2.83 MB KTX2 |
| 28 tracks, samples and loops | 3.70 MB source | 2.25 MB Opus |

Software WebGL, a small scripted frame sample and shared host load limit the comparison. The final benchmark completed with zero errors, a matching replay hash and 355 calls under the 450-call Low cap. The shaped connection transferred 2.83 MB through the cold garage and 10.97 MB when loading the full race grid. The early run reached 5,583 ms p95 while other software-rendered jobs shared the host. This variance limits browser performance comparisons before physical GPU testing. Downloads include fallback assets for browsers that need them.

The integrated 30-minute Chromium soak ran 1,801 seconds, completed 86 scripted races and restarts, and logged zero page errors. Textures stayed at 37 and geometries at 335–336 on the repeated Low-quality Saltline scene. Measured JS heap varied from 28.0 to 56.6 MB and ended at 29.3 MB. The performance harness records load times, render stats, GPU estimate and frame-time percentiles. [Final software benchmark](../artifacts/phase7-performance-verified.json) · [Early software sample](../artifacts/phase7-performance.json) · [Integrated soak](../artifacts/phase7-integrated-soak.json)

## Review against the flagship gate

The scores below are provisional engineering and product judgments. Hardware tests and blind player review can change them.

| Pillar | Score | Evidence and gap |
| --- | ---: | --- |
| Speed sensation | 7 | Boost effects, chase framing, camera presets and layered wind were implemented. Comparative gameplay footage needs player review. |
| Handling | 7 | Fixed-step contact, wall escape, drifting, airborne control and five drills are covered by automated checks. Real input-device tuning remains open. |
| Visual fidelity | 6 | Detailed and race meshes, PBR lighting, Harbor architecture and garage captures show improvement. Car surface detail and world composition still vary. |
| Tracks | 7 | Six courses with reverse layouts, shortcuts, jump pads, weather and documented route tests. Landmark quality varies across courses. |
| AI and drama | 7 | Six rivals, difficulty bands, overtakes and long-run finish checks. Close-finish pacing needs human playtests. |
| Audio | 7 | Layered engines, score, impact mixes and codec validation. The manufacturer cars use simulated engine banks. |
| Progression | 8 | Five seasons, 40 rounds, challenges, mastery and local records. Campaign economy was simulated in Phase 6. |
| UI and accessibility | 7 | Keyboard, controller, captions, HUD palette and text-scale options. Translation and accessibility coverage still need an exhaustive review. |
| Platform | 6 | Offline pack, safe-area layouts and frame-time quality scaling. Desktop and mobile hardware budgets, install UI on physical phones and cross-browser coverage remain open. |
| Engineering | 8 | Strict TypeScript, deterministic replay, asset validation, CI and repeated-race Chromium results. Hardware load and memory budgets remain open. |

The overall flagship gate stays open pending a named laptop and Android phone benchmark, additional browser checks, first-win and blind comparison playtests, and final license review. Upstream CC BY entries that omit a license version need legal review before commercial distribution. Changes to the Harbor textures retain CC BY-SA 3.0 attribution and terms.

## Manual check

1. Open Garage, then Vehicles. Check the S-class roster and select an available car. The personal ZIP includes the Ferrari and Lamborghini.
2. Start Driving school. Check the control prompts with your current bindings and advance through all five lessons. Exit and confirm that credits stayed the same.
3. Open Settings. Try Spanish or Portuguese, large text, race captions and reduced flashes. Enable Battery saver and look for steady pacing on your device.
4. On the title screen, open Install & offline and download the race pack. After it reports ready, disconnect and reload. Start a race and accelerate. After a release update, close all game windows and relaunch.
5. Compare the low, medium and high presets on the target laptop and phone using the benchmark. Record frame pacing, load times and a short capture on each device.

Run `npm run check`, `npm run perf -- --profile mobile --quality low --frames 120 --hardware`, and `node scripts/verify-offline.mjs` for the corresponding checks. Use the phase patch and editable archive for file-level review.
