# Phase 2 handling and controls

## Scope and baseline

The Phase 1 audit checked commit `1f7c25d`, its three Chromium workflows, production ZIP smoke and six benchmark runs. The recorded headless runs expose a warm-start regression. A hardware frame-rate, memory or thermal result requires the physical GTX 1650 laptop and Pixel 7a. The owner approved Phase 2 with those results outstanding.

Use the existing track-space simulation and keep contact integration at 120 Hz. All driving awards and recovery use simulation time. Keep Phase 1 renderer, original roster, licence credits and save compatibility. Give the updated handling a separate record namespace and retain the previous records and their fixtures.

## Implementation and verification order

1. Add deterministic launch, drift and nitro state and tests. Use explicit press/release windows and measure sustained slip quality. Keep the existing brake/reverse and wall contact behavior covered.
2. Add a controlled ramp stunt and contact-qualified takedown with bounded recovery. Verify both directions of player/rival contact, repeated contact, invalid takeoffs and the original wall/ramp cases.
3. Add analog input, remapping, adjustable steering and tilt. Gate sensors behind an in-game calibration action. Keep keyboard and touch defaults, clear buffered input on menu transitions and handle gamepad disconnect.
4. Connect the HUD, sound and camera, replay the fixed input tape twice, compare software benchmarks against Phase 1 and verify the production ZIP.

## Handling and feedback

| Pillars | Changes |
| --- | --- |
| 1 and 2 · Speed and handling | Three boost strengths, a timed launch, tap and hold drift, rail-aware drift assist, marked-ramp rolls, and visible drift quality. |
| 5 · Race drama | High-closing-speed player/rival side and rear takedowns. The wreck slows for 0.78 s and gets 1.25 s of further takedown protection. Same-race contact and finish order still use the track solver. |
| 6 · Audio | Separate perfect-nitro cue and mix, timed-launch feedback and a low hit accent. |
| 8 and 9 · Controls | Steering presets, 65–140% sensitivity, saved keyboard bindings, analog controller triggers and steering, controller haptics, opt-in tilt calibration, and 160 ms button buffering. |
| 10 · Engineering | Fixed ticks and the archived 60 s input tape with a separate 3.4 hash. Version 9 personal times coexist with prior records. |

The timed launch responds to a manual accelerator press from 0.64 to 0.12 s before GO. A clean start gives 4.7 m/s of initial speed and the cue clears at GO. A fresh normal nitro activation opens the second-press window from 0.48 to 0.98 s. Keep the second press down to sustain perfect nitro. A full meter retains shockwave priority. Perfect nitro sits between normal and shockwave in thrust and has the lowest drain rate. Damage and braking clear the timing window.

Tap Drift gives 0.75 s to establish a slide with steering. Holding it extends the slide. Angle, speed and remaining road width drive the score and charge rate. Chain building requires at least 0.28 s of drift and a link within 1.3 s. Clean links add ×0.25 up to ×1.75. Stable increases edge assistance, Direct leaves full yaw authority available, and Balanced is the default. Edge assist acts during drift and leaves straight-ahead input and wheel-steering polarity intact.

The ramp roll requires a real fast takeoff, enough upward speed, and a fresh drift press with strong steering. A clean roll landing gives 24 nitro and 300 technique points. Regular clean landings give 12. Firm side or rear contact can wreck a rival at speed. A takedown awards 22 nitro and 500 technique points. The collision threshold is lower while boosting. Wrecked cars skip car-to-car contact during the slide and return to ordinary contact when steering returns. The short slowdown affects the whole race and its simulation clock. Reduced Camera Motion disables the slowdown and associated camera nudge. A cockpit or bonnet view temporarily uses Chase during the stunt.

The original input recording follows the same opening under both builds and takes a different line after extended drift and wall contact. The archived tape remains available for comparison and the current build has its own expected replay hash. During cross-runtime diagnostics, Node and Chromium differed by one unit in the eighth decimal place for final distance and lateral offset. The benchmark now normalizes numeric fields to six decimal places. Gameplay retains its original numerical precision, and the replay test detects a changed brake input and millimeter-scale lateral movement.

## Per-car tuning

The yaw column is the steady full-lock capacity at 250 km/h before drift, air and release modifiers. The response and recovery entries are exponential rates in inverse seconds. The documented vehicle descriptions are the handling intent. Tests calculate the full-lock band for all eight cars.

| Car | Output speed | Full-lock yaw, rad/s | Peak drift slip | Drift response / recovery | Handling character |
| --- | ---: | ---: | ---: | ---: | --- |
| Vanta GT | 322 km/h | 0.786 | 0.19 rad | 5.6 / 9.4 | Balanced through mixed bends |
| Spectre S | 356 km/h | 0.717 | 0.22 rad | 4.7 / 7.6 | Broader, slower-settling sweepers |
| Stratos R | 338 km/h | 0.847 | 0.17 rad | 6.1 / 10.8 | Sharp turn-in and quick grip recovery |
| Solstice GT | 328 km/h | 0.812 | 0.20 rad | 4.8 / 8.3 | Gradual weight transfer on long corners |
| M3 GTR | 312 km/h | 0.830 | 0.23 rad | 5.4 / 8.1 | Largest slip allowance |
| LF GT | 348 km/h | 0.760 | 0.19 rad | 5.0 / 8.8 | Measured response on fast roads |
| Orion R | 350 km/h | 0.830 | 0.20 rad | 5.7 / 10.0 | Responsive in transitions |
| 575 GTC | 324 km/h | 0.812 | 0.21 rad | 5.1 / 9.2 | Progressive slip and stable recovery |

## Ten-minute playcheck

1. Start Neon Harbor Sprint. Hold throttle early for one start and time it to the cue on another. The timed start should earn the launch callout and an immediate small speed gain.
2. On the first straight, hold nitro and wait for TAP AGAIN, release, then press again. Look for amber flames and the perfect-nitro label. Try an early second press to compare.
3. Enter a wide turn near 120 km/h. Tap Drift, steer through, release and steer out. Check the meter, progress and grip recovery. Then hold Drift through a longer bend.
4. Approach the marked ramp with speed, center the car on it, and tap Drift with left or right steering on ascent. A clean full roll earns the bonus on landing. Repeat without stunt input for the normal landing.
5. Scrape a barrier at an angle and steer away. Stop and hold the brake to reverse off it. With a moving rival, compare a light rub and an intentional boost-assisted side contact.
6. Open Settings → View Controls. Bind Accelerate to I and confirm it drives. With a standard controller, test partial and full trigger travel, center dead zone, stick direction, pause and disconnection. For tilt, use a secure origin that exposes the device sensor, calibrate in the position you will play, and check neutral and both directions.

## Verification commands

- `npm run check` for lint, strict TypeScript, production build, simulation, save, input and asset tests.
- `npm run test:e2e -- --grep 'remapping, launch cues|new player can enter|wall'` for browser input, Sprint, and touch-driven barrier checks.
- `npm run perf -- --frames 12 --output artifacts/phase2-performance.json` for the software comparison. The first 12 seconds use the same earlier input tape, and the remaining replay independently checks the Phase 2 hash.
- `python3 scripts/package-release.py` for the playable archive and editable source.

## 3.3.0 to 3.4.0 software performance

Chromium 154 used SwiftShader, the seven-car Harbor Sprint and Orion R, the same scripted opening, 12 sampled frame intervals per run, and adaptive resolution off. The runner throttled downloads to 20 Mbps with 40 ms latency. Mobile rows use an emulated landscape viewport. The memory estimator covers active geometry, textures and initialized render targets. These short runs are useful for detecting large rendering changes. Physical frame-rate and load budgets require reference-device measurements.

| Viewport and preset | p95 frame, ms | Peak draw calls | GPU estimate, MiB | Cold race, s | Warm race, s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop High | 2,616.6 → 2,466.5 | 657 → 655 | 349.8 → 349.8 | 16.41 → 17.77 | 9.66 → 7.56 |
| Mobile Low | 550.0 → 583.3 | 417 → 417 | 178.4 → 178.4 | 14.07 → 12.70 | 2.91 → 2.63 |
| Mobile Medium | 883.4 → 800.0 | 504 → 504 | 200.0 → 200.0 | 14.64 → 17.55 | 3.00 → 3.04 |

All three runs passed their draw-call caps and matched the 3.4 replay hash. Cold race response bodies totaled 17.66 MB in both builds. Warm desktop High preparation improved in the sampled run and still exceeded the 3 s target. Cold desktop High and mobile Medium took longer. Low mobile p95 frame time rose, while High desktop and Medium mobile p95 frame times fell.

[3.3 raw results](../artifacts/phase1-performance.json) · [3.4 raw results](../artifacts/phase2-performance.json)
