# Phase 5 vehicles, garage and replay

Base preview 3.6.0, commit `49e9bde`. Phase 5 keeps all cars available in the preview and adds six independently modeled vehicles to the eight carried over from 3.6.

## Implementation plan

1. Add six original geometry and driving profiles, with separate showroom and race models. Keep the original eight stock tuning profiles and the pinned replay.
2. Add four five-stage performance parts and a rating shared by the garage and rival selection. Carry previously purchased legacy performance into the new save format. Persist a selected finish, base paint, stripes, wheel paint, and decal per car.
3. Present the collection, comparison, turntable, paint and tuning in the 3D garage. Add an independent short test-drive loop using the normal race physics.
4. Record fixed-step input and recovery actions for a deterministic session replay. Expose playback, seek and camera controls without changing the original result or paying rewards a second time. Add photo framing, focus, grading and PNG export.
5. Verify all car and camera rigs, migration, purchase and replay behavior. Run class and per-car driving targets, warm vehicle loads, an offline archive smoke test, and the unchanged Harbor benchmark.

## Vehicles and tuning

| Class | Vehicle | Character | Recommended course |
| --- | --- | --- | --- |
| D | Velora Rill | Quick turn-in and strong front grip | Blackpine |
| D | Novara Sirocco | Light roadster that rotates into linked corners | Costa Aurelia |
| C | Kairos Ember RS | Rear-drive rotation and firm trail braking | Blackpine |
| C | Aurel Argent C | Stable launches and steady grip | Saltline Rain |
| B | Velora Tempest R | Short gearing and quick grip recovery | Glacier Pass |
| B | Novara Peregrine RR | Low-slung grip and late braking | Saltline |
| A | Aurel Vanta GT | Direct steering with balanced power | Red Mesa |
| S | Kairos Stratos R | Wide stance and fast steering | Neon Harbor |
| A | Velora Solstice GT | Stable under power on long climbs | Glacier Pass |
| A | BMW M3 GTR | Consistent braking and road placement | Neon Harbor |
| S | Aurel Spectre S | High terminal speed | Saltline |
| S | MasterLife LF GT | Strong boost through long sweepers | Costa Aurelia |
| S | Aurel Orion R | Precise high-revving V12 | Neon Harbor |
| A | Cavallo 575 GTC | Planted endurance chassis | Red Mesa |

Stage prices start at 900 credits for top speed, 850 for acceleration, 750 for handling and 800 for nitro. Each successive stage costs 575 credits more. The menu shows factory and current PR, with a preview of each next stat. Existing legacy upgrades continue to affect speed and acceleration. PR matching applies to the new cars and any car with installed performance parts. The stock legacy roster uses its authored rival grids and keeps its archived race hash.

The new cars have separate geometry and calibrated chassis parameters. All cars reuse the credited engine sample families. Wheel or caliper color responds to installed parts where the rig supports it. Saved liveries can override the wheel color. Replay keeps up to five minutes of fixed-step input in memory for the most recent completed race. A new race or returning to the garage releases that recording.

## Driving and save audit

The deterministic lab finished 52 timed laps with zero impacts and all 252 rival starts across 42 matched grids. All 14 cars collected the Pit Loop pad, jumped and earned the clean-landing award. Each of five part stages improved its measured metric. The fixture and audit contain a separate handling and braking record for every car. [Raw vehicle audit](../artifacts/phase5-vehicle-audit.json)

| Class | Costa Aurelia lap | Saltline lap | Pit Loop lap |
| --- | ---: | ---: | ---: |
| D | 44.950–46.879 s | 63.931–66.991 s | 20.992–21.643 s |
| C | 40.860–41.831 s | 57.857–59.322 s | 19.524–19.926 s |
| B | 39.166–39.642 s | 55.321–56.251 s | 18.848–18.996 s |
| A | 38.510–38.862 s | 53.817–54.726 s | 18.436–18.673 s |
| S | 38.200–38.332 s | 52.538–53.271 s | 18.105–18.221 s |

Run the lab with `node scripts/vehicle-lab.mjs`. Run lint, strict TypeScript, unit tests and asset checks with `npm run check`. Run the new Chromium workflows with `npm run test:e2e -- tests/browser/phase5.spec.ts`.

## Manual playcheck

1. From Garage, open **Vehicles**, filter **Class D**, choose Rill and compare it with Sirocco. Both cars should be available at zero credits.
2. Open **Tune** and change the finish, stripe and wheels. Switch to **Performance** to view the next stage and its price. Reload to verify the installed stage, paint and selection carry forward.
3. Use **Test drive** to reach Pit Loop. Drive over the boost pad and take the marked jump. Finish the lap and check that the credit balance and race records stay the same.
4. Complete a normal race and choose **Watch Replay**. Pause, seek forward and backward, then change camera mode. Exit to the original result and check that the credit award appears only once.
5. Open **Photo mode** from Garage or the results. Use **Orbit** or **Free**, then set the filter and focus. **Save PNG** exports the rendered scene.

## Matched Harbor performance

The Low mobile viewport benchmark replayed the same Orion R inputs and matched the pinned state hash. The peak of 373 draw calls clears the 450-call gate. The cloud runs used SwiftShader and ran under different workloads. The frame-time differences cannot establish how the update performs on a physical GPU.

| Metric | 3.6.0 | 3.7.0 |
| --- | ---: | ---: |
| Peak draws | 371 | 373 |
| Peak triangles | 383,802 | 383,738 |
| Estimated active GPU allocations | 194.3 MiB | 194.3 MiB |
| Frame-time p95 | 8,299.6 ms | 2,833.2 ms |
| Cold title | 0.15 s | 0.24 s |
| Cold garage | 21.91 s | 24.64 s |
| Warm garage reload | 31.61 s | 8.15 s |
| Cold start race | 23.73 s | 29.00 s |
| Warm start race | 21.85 s | 3.17 s |

The garage reload row measures page navigation. Two separate Rill warm-switch checks took 0.67 s and 1.62 s including browser automation scheduling. That range leaves the 1.5 s goal unverified. [Benchmark measurements](../artifacts/phase5-performance.json) · [Garage switch measurements](../artifacts/phase5-garage-timing.json)

## Source changes by pillar

| Pillars | Source |
| --- | --- |
| Visual fidelity and progression | `garage-cars.ts` defines the chassis profiles. The Blender builders and asset manifests accompany both mesh variants. `car.ts`, `livery.ts` and `livery-shaders.ts` apply finish, graphics and hardware colors to the existing car rig. |
| Handling and AI | `garage-tuning.ts` supplies build ratings, stage costs and rival matching. `simulation.ts` applies the authored chassis and installed parts. `test-drive.ts`, `track.ts` and `world.ts` provide the standalone practice course. |
| UI and player experience | `garage-studio.ts`, `ui.ts` and `garage.css` implement the showroom and tuning panels. `photo-mode.ts`, `photo-lens.ts` and `photo-mode.css` create the replay and photo controls and rendering effects. |
| Engineering and platform | `replay.ts` records deterministic simulation inputs. `storage.ts` migrates existing saves. `main.ts` coordinates media, garage, practice, race loading and results. The new tests and lab exercise the systems through their normal entry points. |

The physical desktop and Android frame-time targets remain open. The local preview carries over the existing branded community cars and their credit records. Manufacturer clearance remains open for public distribution.
