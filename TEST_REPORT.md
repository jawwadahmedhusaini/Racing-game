# 4.0.0 public release verification

- TypeScript, ESLint, 412 unit regressions and seven asset checks passed.
- A production Chromium workflow verified Ferrari and Lamborghini asset URLs at the Pages subpath, the six-slot roster, Orion retirement, migration credits, the five-season career and keyboard racing.
- A production route sweep reached all six race grids with no page errors.
- Both requested cars rendered and accelerated on the Pit Loop through the production public build.
- The updated forest grid rendered at 346 calls on Low. The Harbor benchmark peaked at 381 calls, matched its replay hash and logged zero errors.
- The current audit records remaining vehicle, map and sound quality work. Hardware performance and human driving preference remain open.

[Audit and screenshots](docs/audits/4.0-review.md)

# 3.9.0 Phase 7 preview verification

- Strict TypeScript and ESLint passed, along with 437 TypeScript tests and seven Python asset checks.
- Chromium rendered both personal-edition cars and drove them on the Pit Loop. The public build passed the legacy-save and curated-garage workflow through Neon Harbor Sprint.
- The web app passed Chromium installability checks. Offline testing completed a race after blocking the server, recovered from an interrupted download and staged an update while a race remained open.
- The final software benchmark matched its fixed-step replay hash and stayed below 450 draw calls on Low. A 30-minute Chromium soak completed 86 scripted races and restarts. Physical frame pacing, thermals and the flagship playtest remain open.

[Phase 7 verification, measurements and ten-pillar review](docs/phase7-platform.md)

# 3.8.0 Phase 6 preview verification

- Strict TypeScript, ESLint, the offline and public builds, 538 TypeScript tests and seven Python asset tests passed. The pinned Harbor replay still matches.
- The 60 Hz economy lab completed two 40-round campaigns. With 30 seconds of modeled menu time per round, the casual driver reached Season 2 in 10.64 minutes and earned Sirocco Cup and Tempest Works at 25.28 and 53.68 minutes. [Economy report](artifacts/phase6-career-economy.json)
- Chromium covered featured-race re-entry, the first career round, old record preservation, desktop and mobile boards, named rival racing, a car unlock, color spending, local lap ranking and save export. A separate replay check confirmed that playback leaves saved rewards untouched. [Browser results](artifacts/phase6-browser.json) · [Replay regression](artifacts/phase6-replay-browser.json)
- The extracted ZIP passed its offline launcher check with an imported v1 save and responsive Career tabs. The exact Pages path passed a separate browser smoke test through Garage, Career and Neon Harbor Sprint. [Offline launch](artifacts/phase6-production-smoke.json) · [Public build smoke](artifacts/public-preview-smoke.json)
- The matched Low software run peaked at 362 draw calls, with the same 194.3 MiB active GPU allocation estimate as Phase 5. Frame times varied under shared Cloud load. Physical desktop and mobile frame pacing remain unmeasured. [Performance results](artifacts/phase6-performance.json)

# 3.7.0 Phase 5 preview verification

- Strict TypeScript, ESLint, production and Pages builds, 500 TypeScript tests, and seven Python asset tests passed. The archived 60-second Harbor input still matches its pinned race-state hash. Both mesh detail levels passed camera-visibility checks for each new car.
- The vehicle lab completed 52 collision-free test laps, 42 PR-matched grids, and all 252 rival finishes. Each car collected the practice pad, completed the jump and earned the clean-landing reward. [Vehicle audit](artifacts/phase5-vehicle-audit.json)
- Three targeted Chromium workflows covered Harbor Sprint re-entry, an older save migrated through vehicle comparison, tuning, photo export and a reward-free practice lap, and a timed race recorded and scrubbed without making a second credit payment. The garage workflow was rerun with an assertion that the credit display updates when a part is installed. [Browser results](artifacts/phase5-browser.json) · [Credit counter retest](artifacts/phase5-credit-browser.json) · [Garage timing and PNG](artifacts/phase5-garage-timing.json)
- The extracted ZIP ran through the Python launcher, served the new vehicle files locally, and started the Pit Loop using keyboard acceleration and pause. [Launcher smoke](artifacts/phase5-production-smoke.json)
- The matched Low mobile-viewport replay peaked at 373 draw calls against the 450-call budget. Its estimated active GPU memory was 194.3 MiB. Physical-device frame pacing and thermals remain unmeasured. [Performance results](artifacts/phase5-performance.json)

# 3.6.0 Phase 4 preview verification

- Strict TypeScript, ESLint, the normal and Pages builds, 400 TypeScript tests, and seven Python asset tests passed. The original 60-second Harbor replay still matches its pinned state hash.
- All six rivals finished in 216 seeded two-lap races spanning six circuits, both directions, three difficulties, and two player behaviors. The lab also recorded 192 completed class Time Attacks and 24 collision-free shortcut runs. [Route audit](artifacts/phase4-route-audit.json)
- The four new scenes passed 21,468 terrain raycasts and 2,732 registered scenery-footprint checks with zero clearance violations. The sampled minimum clearances at three overhead set pieces were 11.22 m, 20.63 m, and 10.05 m. [Terrain and scenery results](artifacts/phase4-scenes.json)
- Three Chromium workflows completed. They cover the existing Harbor Sprint, Glacier Pass Reverse with developer and personal ghosts, and JSON preview, validation and mode switching in the development circuit editor. [Browser results](artifacts/phase4-browser.json)
- The extracted player archive served all twelve developer laps and loaded the Saltline score locally. The rainy reverse preview passed keyboard acceleration, cockpit view, pause, resume and persisted race choice with no external requests. [Production smoke](artifacts/phase4-production-smoke.json)
- The busiest matched Harbor view went from 1,280 to 660 draws on High and from 862 to 447 on Low. Physical frame pacing and thermals remain open. [Harbor measurements](artifacts/phase4-harbor-performance.json)
- All four new-circuit Low landmark samples stayed below 450 draws. The software cold preparations took 10.96–16.30 s. The final race-selection layout also passed the 1160×666 launch visibility check. [New-circuit measurements](artifacts/phase4-route-performance.json)

# 3.5.0 Phase 3 preview verification

- Strict TypeScript, ESLint, the normal and Pages builds, 372 TypeScript tests, and seven Python asset tests passed. The archived 60-second input sequence uses a pinned 3.5 state hash alongside the earlier release hashes.
- All 600 seeded Neon Harbor Sprint simulations finished every driver. The reference pilot won 71.5% on Rookie, 48.5% on Pro, and 20.0% on Expert. The Pro median absolute gap was 2.81 s. The slowest gain of 3 m took 8.93 s on Expert. [Raw difficulty results](artifacts/phase3-rival-balance.json)
- Three targeted Chromium workflows passed. They cover a new player's Sprint and re-entry, a developer ghost followed by the saved personal ghost, Drift Attack results, a completed Head-to-Head, and Takedown Rush setup. [Browser results](artifacts/phase3-browser.json)
- The extracted play ZIP passed through its Python launcher. The smoke test covered four viewport layouts, vehicle selection, all five cameras, acceleration, nitro, pause, resume, reverse, and zero failed or external requests. Both bundled developer recordings were served by the extracted package. [Offline production check](artifacts/phase3-production-smoke.json)
- Both optimized SwiftShader runs matched the 3.5 replay hash. The new race trajectories exceeded the existing draw-call caps. Three additional matched Harbor views produced identical draw and triangle counts in 3.4 and 3.5. [Software comparison and open caps](docs/phase3-rivals.md#340-to-350-software-performance)
- Frame pacing and thermals on the GTX 1650 laptop and Pixel 7a remain unmeasured. [Tuning, measurements and playcheck](docs/phase3-rivals.md)

# 3.4.0 Phase 2 preview verification

- Strict TypeScript, ESLint, normal and Pages production builds, 360 unit tests, and seven Python asset tests passed. The 60-second archived inputs matched their separate 3.4 state hash in Node and Chromium at micro-unit precision. The 3.2 input fixture and hash remain in the repository.
- Four Chromium workflows passed with no failed or flaky workflows. They cover the complete Harbor Sprint and re-entry, saved remapping, timed launch, perfect nitro, the simulated controller and tilt paths, and touch-driven wall impacts and recovery on both circuits. [Browser results](artifacts/phase2-browser.json)
- The angled wall scenarios rotated the Vanta by 30.9–32.6°. Countersteering moved it 1.23–2.06 m inboard from its initial position, and head-on contact followed by held brake reached 36 km/h in reverse. These are controlled scenarios with known starting poses. [Costa report](artifacts/phase2-wall-coast.json) · [Harbor report](artifacts/phase2-wall-city.json)
- The extracted playable ZIP ran through its Python launcher. Four garage viewport layouts, car selection, all five cameras, acceleration, nitro, pause, resume and reverse passed. There were zero external or failed HTTP requests, and the developer controls were absent. [Offline production check](artifacts/phase2-production-smoke.json)
- Three SwiftShader benchmark runs matched the pinned replay and met their draw-call caps. Frame-time and loading results varied by tier. [Performance comparison](docs/phase2-handling.md#330-to-340-software-performance)
- Controller input and orientation events were simulated in Chromium. Physical device frame pacing, thermals, tilt calibration and vibration feel remain unmeasured. [Handling and playcheck](docs/phase2-handling.md)

# 3.3.0 Phase 1 preview verification

- Lint, strict TypeScript, production and Pages builds, 336 TypeScript tests, and seven Python asset tests passed. The race-state hash matched the pinned 3.2 recording.
- Three Chromium workflows passed for complete Sprint and re-entry, five cameras, four graphics tiers, reduced motion, and the direct-render fallback. [Browser results](artifacts/phase1-browser.json)
- The GPU particle stress runs drew 2,048 High or 2,560 Ultra simultaneous particles in one particle draw. Matching Harbor captures used the same selected Orion R, track coordinates, camera transforms, and quality.
- The camera asset regression checks the actual detailed Stratos model and its race LOD for clear mounted views.
- Six Chromium SwiftShader runs matched the replay hash and met the draw-call ceilings. The cloud sample recorded lower High frame times and estimated GPU memory, with slower warm race loading. [Performance comparison](docs/phase1-speed.md#320-to-330-performance-comparison)
- The extracted play ZIP passed a Chromium run through its Python launcher. Four garage layouts, car selection, acceleration, nitro, all five cameras, pause, resume and reverse passed with zero failed or external requests. The device benchmark ZIP served its separate entry and reported version 3.3.0. [Production smoke](artifacts/phase1-production-smoke.json)
- Physical reference-device checks remain pending. [Phase 1 notes](docs/phase1-speed.md)

# Phase 0 verification

- ESLint, strict TypeScript, both normal/Pages production builds, 301 TypeScript tests and seven Python asset tests passed. The one-minute recording matched its pinned state hash, and the altered-input test changed the hash.
- Six Chromium SwiftShader benchmark runs completed at desktop and mobile viewport profiles with the recorded replay hash and within their initial Harbor draw-call ceilings. The smoke test exercised the updated browser form, warm restart, budget check, JSON export, and save isolation. [Protocol and measurements](docs/phase0-baseline.md)
- Five targeted Chromium workflows passed for the title, sprint completion and re-entry, career and settings persistence, tab locking, and blocked storage/audio. [Browser results](artifacts/phase0-browser.json)
- The normal production build has 100 byte-identical web files compared with the published ZIP. The changed drive entry and bundle contain the save scaffolding. The renamed drive bundle grew from 169,674 to 170,468 bytes. The normal and Pages builds route separately from the benchmark.
- Both locally generated ZIPs passed CRC. The hardware acceptance gate remains open for the GTX 1650 laptop and Pixel 7a.

## Historical release evidence

# APEX RUSH 3.2 preview verification

- 293 unit tests passed, including sprint validation, timing, records, recovery, and BMW asset geometry.
- Six targeted Chromium workflows passed across two runs. The garage-to-sprint workflow started directly with the BMW, checked one lap and six rivals, completed a deterministic browser race, saved a sprint best time, restarted, and reopened the event through Continue. The other workflows covered the title, all eight vehicles, Cavallo driving, download retry, and race-loading cancellation and retry.
- Desktop, phone portrait and phone landscape captures verified the full-screen bay, vehicle picker, and visible Race button. Keyboard Escape returned focus to Vehicles. Painting a car updated the selected swatch and kept keyboard focus.
- The course audit covered 5,320 road samples and 341 placements with zero violations and 10 m of underpass clearance. The sprint-specific deterministic BMW run finished in 68.05 seconds.
- The production smoke test passed at the GitHub Pages preview path served locally. It exercised four viewport sizes, Ultra graphics, Cavallo selection, acceleration, nitro, pause, resume, and reverse.
- The published ZIP passed CRC and 102 packaged web files matched the root production build byte for byte. The extracted package opened the garage and vehicle picker through its Python launcher with external HTTP requests blocked.
- Chromium used software WebGL. Physical-device frame pacing, thermal testing, and uncoached player sessions remain pending.

## Historical release evidence

# APEX RUSH 3.1 preview verification

- 286 unit tests passed. Coverage includes preview car selection with zero credits, persistent ownership, Cavallo wheel rigs and cockpit materials, and the existing race and save regressions.
- Four targeted Chromium workflows passed. They selected every vehicle at zero credits, restored the BMW M3 GTR after reload, drove the BMW with sampled engine audio, loaded and drove the dedicated Cavallo race model, and canceled and retried preparation without duplicate model downloads.
- The production smoke test passed acceleration, nitro, pause, resume and reverse in the Cavallo. Browser layout checks verified separate rendering and controls in the garage on desktop, portrait and landscape viewports. Software WebGL was used.
- The offline ZIP passed CRC and 102 packaged web files matched the root production build byte for byte.

## Historical release evidence

# APEX RUSH 3.0 preview verification

- 270 unit tests passed, including mixed driving inputs, isolated race and showroom models, wheel and lamp geometry, revised record keys, legacy saves, and six-rival finishes on both courses.
- Chromium completed the featured race from title to results with the Orion R and six rivals, using the development simulation driver for the full race. The workflow checked best-lap results, restart, Continue and separate Neon Harbor records.
- The circuit audit covered 5,320 road samples and 339 scene placements with zero violations. The underpass has at least 10 m of clearance in the scene audit.
- Four Chromium audio workflows passed, including underpass reflections, sound cues and the Orion engine mix. The production hosting smoke test checked keyboard acceleration, pause, and model delivery with no failed requests.
- The cold desktop title transferred 376,589 bytes of HTTP response bodies before WebGL. The title was captured on desktop, portrait phone and landscape phone viewports. Four garage layouts verified that the upgrade row ends above the performance panel.
- The offline ZIP passes CRC and contains 97 web files with bytes matching the production root build. Production checks used Chromium with software WebGL. Physical-device frame pacing, thermal testing and hands-on play sessions remain pending.

## Historical release evidence

# APEX RUSH 2.7.0 preview verification

The final unit run passed 250 tests. Both touch-driven wall workflows passed on the final physics build. They cover both sides of each circuit, deliberate countersteer, head-on contact, reversing away and lateral motion on the speedometer.

The first 25-workflow Chromium run passed 21 and exposed four failures. The follow-up runs verified career earnings and spending, LF purchase and reverse, cancellation and cache reuse, and the revised wall response. The stereo music test was added afterward and passed along with both existing audio workflows. These counts come from separate runs. The raw full-run browser report retains the original failures.

The production preview passed the hosted-path smoke test for garage navigation, city racing, keyboard acceleration, pause, asset credits, model streaming and track-specific downloads. An earlier production smoke test in this cycle covered four viewport sizes, Ultra garage rendering, nitro, reverse and resume. The final title test measured 630,449 bytes of HTTP response bodies including HTML, artwork, circuit images, fonts and code on the local static server. It ran at 1440×900, 390×844 and 844×390; no horizontal overflow or WebGL canvas on the title. The hero image is a studio render of the actual LF GT mesh.

The ZIP passed CRC and all 92 web files matched the standalone build byte for byte. Software WebGL and simulated touch were used. Sustained frame pacing, thermals on physical hardware, and subjective handling and audio quality still need player testing.

## Historical release evidence

# APEX RUSH 2.6.0 — validation

## Current release gates

- **210 unit tests passed**, no failures or skips.
- **23 Chromium browser workflows passed**, no failures, skips, retries or flaky outcomes; 22.3 minutes. Started 2026-10-27T13:26:39.798Z (UTC).
- TypeScript and root/Pages production builds passed. Final source, public assets and runtime configuration were frozen and fingerprinted before the complete browser run.
- Packaged launcher and `/Racing-game/` production smoke checks passed on 2.6.0, including actual keyboard acceleration, nitro, reverse, pause, four layouts, Ultra rendering and asset paths. Development controls are absent from production.
- No dependencies or external asset sources changed. The retained dependency audit reports zero vulnerabilities.

## Loading and cache

The default cold garage requested only `concept-car.glb`: **6,462,376 bytes** instead of the former six files' **15,578,284 bytes** (58.5% fewer vehicle bytes). This is model transfer volume, not total startup bytes, startup time or FPS. Surface/vegetation preload remains.

Browser checks deliberately fail an optional car download, retry it, hold a response while selecting another car, purchase/reload Solstice, cancel grid preparation during a held BMW LOD download, restart, and switch racing quality. The fresh seven-car grid requested exactly four unique GLBs: the selected detailed model and three LOD families. Unselected detailed BMW/Solstice models were not fetched. Cache tests cover request sharing, retry, idempotent release, in-flight protection, live leases and LRU disposal. Returning from a race leaves at most two idle owners alongside the active garage model.

## New city route and art

Neon Harbor is a 2.71 km route with portside straights, alternating bends and an elevated return. Both tracks pass non-adjacent corridor separation, grid straightness, finite curvature and closed-seam checks. Existing AI completion tests still finish all six opponents on both tracks and all difficulties; the new route exposed and led to a more conservative traffic-braking margin.

Five posed High-preset screenshots at 1280 × 800 were captured and inspected. The whole-city clearance audit sampled **4,520** road points and checked **277** registered scenery footprints with **zero violations**. Minimum registered scenery clearance beyond the road edge was **2.35 m**. The new port and frontage are original modular geometry. No additional third-party car or professional track pack is claimed.

## Retained regression coverage

The 34 wall and 41 ramp cases pass, including rotated impacts, steering/reverse escape, lateral-speed display, partial ramp approaches, jumps and landing. Ten 90-second mixed-input runs cover every car on both tracks. Browser checks retain career rewards, purchases, BMW audio/selection, mobile controls, pause/restart/resource reuse, loading cancellation, second-tab protection, storage/audio failure, missing assets and WebGL context loss. Existing records and garage progress survive v7 record migration.

Seven audio waveform scenarios remain below clipping (maximum sample **0.916**), with mute/pause silence, stereo rivals and failed-download fallback.

## Limits and evidence

Chromium ran with Linux software WebGL. This is not a physical-GPU benchmark. Physical phones, thermals, hardware frame pacing, Safari/Firefox and subjective handling remain unverified. Reflections use static probes; GPU texture compression, full suspension/rollover dynamics, a larger professionally authored garage and extended career remain separate work. No Asphalt-parity or universal FPS claim is made.

Current evidence: `unit-results.json`, `browser-results.json`, `streaming-garage.json`, `streaming-race.json`, `neon-review.json`, `neon-streaming-review.json`, `neon-*.png`, wall/ramp browser JSON/screenshots, `audio-render.json`, `production-smoke.json` and `hosting-smoke.json` in `artifacts/`. Source archives include these records. CRC/SHA and public-download checks remain the final delivery gates.

The older collision/ramp/sound/performance reports retain their original release dates. See [NEON_HARBOR_UPGRADE.md](NEON_HARBOR_UPGRADE.md) for scope and [DEVICE_TESTING.md](DEVICE_TESTING.md) for hardware validation.
