# Phase 0 baseline

The playable baseline is **APEX RUSH 3.2.0**. Source commit `77c1bad3535cc18a52aca704b92761551843bd7c`, Pages commit `71b48ca52147ece14a0670345fb02c1c6cf02cad`. The published play ZIP is 39,871,252 bytes with SHA-256 `3f96571d3d747a43d07735968a13fb194142d26dd955753e470aa2a16c30ecb3`. [Play](https://jawwadahmedhusaini.github.io/Racing-game/preview/) · [ZIP](https://jawwadahmedhusaini.github.io/Racing-game/preview/APEX-RUSH.zip) · [Pinned source](https://github.com/jawwadahmedhusaini/Racing-game/tree/77c1bad3535cc18a52aca704b92761551843bd7c) · [Historical 3.2 test report](../TEST_REPORT.md)

## Commands

| Command | Result |
| --- | --- |
| `npm ci` | Install exact Node dependencies. Node 24 and Python 3 are the verification environment. |
| `npm run check` | ESLint, strict TypeScript and production build, Vitest suite, and Python asset tests. |
| `npm run verify` | Run all of the above plus Playwright browser workflows. Use `CHROMIUM_PATH` for a non-default browser binary. |
| `npm run perf` | Build the isolated benchmark and run Low, Medium and High at desktop and mobile viewport profiles in headless Chromium with SwiftShader. Current branches write `artifacts/local-performance.json`. The pinned Phase 0 branch writes `artifacts/phase0-performance.json`. |
| `npm run perf -- --hardware --headed --profile desktop --quality low,medium,high --frames 900 --output artifacts/desktop-device.json` | Collect a desktop hardware run using the local Chrome/Chromium binary. The command flags identified software renderers. Record the actual laptop, OS, GPU, browser, power mode and display refresh rate with the file. |
| `npm run perf -- --serve --host 0.0.0.0` | Expose the benchmark locally for a browser on the same trusted network. Open `http://<laptop-ip>:5280/scripts/perf/` on the physical Android phone. Stop the server after collecting the report. |

Use the laptop's 1080p display at 60 Hz. The reference desktop is a Lenovo IdeaPad Gaming 3 15ACH6 with GTX 1650 4 GB. The reference phone is a Google Pixel 7a running Chrome in landscape. Record the actual viewport, refresh rate and build. For hardware sign-off, run at least 900 frames per preset, try adaptive resolution enabled and disabled, and repeat the mobile run after 10 minutes of racing to observe heat effects. Physical devices remain required for the acceptance gate.

## Benchmark protocol

- Benchmark bundles are served from `dist-benchmark`, separate from `dist` and the player ZIP. A flag in the benchmark entry allows an isolated Orion R session using a fresh in-memory save. The normal production routes omit the sampling and input hooks.
- The report covers title links available, usable garage, and the starting grid after asset and shader preparation. Cold runs use fresh browser contexts. Manual device runs require a cleared cache before the first run. Warm race preparation uses Restart in the same page and reuses assets and world state. Warm title and garage use repeat navigations. The headless runner limits throughput to 20 Mbps and latency to 40 ms by default. For LAN browser runs record actual shaping or use Chrome remote debugging with a matching profile.
- The browser waits for the title module to run and the garage controls to become usable, then records a separate timing/byte snapshot after document and font completion. Race preparation timing comes from the game's load stages, with the outside observation reported separately. The cloud baseline predates the separate race observation field and reports outside observation times. Opening the garage also transfers benchmark instrumentation and its input tape, about 74 kB of extra uncompressed JS on this build.
- The input tape is 3,600 ticks including countdown, steering, braking, drift and boost. It was captured from the pinned simulation and replayed from an untouched starting state. The canonical hash includes race and all driver state at 8 decimal places, with static route geometry identified by track ID. Changing the braking input changes the hash. This is a phase regression fixture. Cross-engine and cross-machine guarantees require more evidence.
- After the first 720 tape ticks, the harness warms four presented frames and measures the live game rAF loop. It collects frame, CPU, GPU query where available, draw/triangle and JS heap distributions. It also reports simulated ticks and travelled distance, so very low render FPS can't be mistaken for driving through a full track section.
- Allocation figures estimate the active scene and initialized render targets at sample completion, including texture mip chains, geometry, depth and MSAA. Unused cached worlds, browser compositor, driver overhead, transient allocations and full GPU residency are outside the estimate. Chromium's JS heap figure can be bucketed or shared across documents. The report marks unsupported heap/GPU timing metrics unavailable. Budgets of 512 MB desktop and 256 MB mobile require measurement beyond this estimate for release sign-off.
- Resource Timing reports HTTP transfer, encoded body and decoded body sizes separately. The local static server may send uncompressed responses. Gallery selection, audio-bank download and track streaming on the production CDN require separate transfer coverage. Benchmark audio is muted and disabled while timing.
- The Harbor benchmark enforces initial draw-call caps of 450 (Low), 550 (Medium) and 750 (High). These round up the maximum observed in both viewport profiles. Full-route and Ultra budgets require device and route coverage. The user-facing targets are desktop High 60 FPS with p95 ≤20 ms, mobile Low/Medium ≥45 FPS, title ≤3/1 s, and race ≤8/3 s cold/warm respectively.

## Measured 3.2 cloud baseline

Chromium 154 with ANGLE/SwiftShader. 24 rendered intervals per row, 20 Mbps down/up, 40 ms emulated latency, adaptive resolution off. The mobile rows use a landscape viewport and DPR profile on the same Linux host. All six replay hashes matched. These short samples serve as the first diagnostic baseline for this slice.

| Profile | Preset | Frame p50 / p95 / p99 (ms) | Draws p95 / max | Triangles p95 | GPU working set (MiB) | Race cold / repeat (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | Low | 1499.9 / 1750.1 / 1949.9 | 354 / 356 | 162,101 | 189.7 | 14.81 / 3.39 |
| Desktop | Medium | 2500.0 / 2933.2 / 2949.8 | 439 / 443 | 278,692 | 236.5 | 14.36 / 6.83 |
| Desktop | High | 3733.3 / 4349.9 / 4416.5 | 648 / 650 | 478,557 | 526.2 | 17.08 / 5.21 |
| Mobile | Low | 466.6 / 550.0 / 566.7 | 408 / 415 | 181,955 | 152.4 | 13.56 / 1.89 |
| Mobile | Medium | 750.0 / 933.2 / 1033.3 | 493 / 502 | 297,762 | 170.2 | 15.04 / 2.53 |
| Mobile | High | 1550.1 / 1933.3 / 1966.6 | 703 / 708 | 497,594 | 306.5 | 15.46 / 3.35 |

The cold title, Orion garage and seven-car race transferred **0.37 MB**, **3.41 MB**, and **17.66 MB** respectively in this harness. Title controls were observed after 0.11–0.21 s cold. Title repeat/navigation and race readiness on this host were affected by software rendering and teardown. Raw timings include the transport and measurement rules above.

The estimated High working set reached 526.2 MiB at 1080p, with 299.1 MiB in initialized renderer targets. The mobile High profile estimated 306.5 MiB. This identifies render targets as a priority to measure on hardware. Estimates describe the sampled active scene and cannot establish deployment memory usage.

The cloud matrix used the pinned gameplay baseline with the first benchmark implementation. Its benchmark entry SHA-256 is `098230bb0e7f40a8b7cafb438ceb2b5b2ef9c656f7307d6ce46aa68820d58176`. [Raw matrix](../artifacts/phase0-performance.json)

## How to verify manually

1. Open the normal title and garage. Expect the existing pit bay, eight driveable cars, and Neon Harbor Sprint. Choose Tune, change paint, and reload. Expect the existing browser-local progress to reappear.
2. Run the benchmark and export the JSON. Expect seven cars at the starting grid, then automatic recorded driving and a repeat race load. Check adapter, actual view dimensions, `frames`, transfer data and GPU estimate. For a localhost or HTTPS run the replay hash should match. An insecure LAN origin may omit Web Crypto. Use localhost Android forwarding or HTTPS for the hash check.
3. Confirm the game build has no benchmark page or benchmark controls. Run `npm run build` then serve `dist`. The benchmark remains available through its separate command.
4. Keep the device reports for the Phase 0 gate. Repeat the title and warm restart measurements on both devices, check motion during recorded runs, and note stutters and visible thermally induced quality changes.

Review [architecture decisions](architecture-decisions.md) before opening Phase 1. Hardware performance, real user feel, and production license clearance remain open.
