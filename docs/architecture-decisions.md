# APEX RUSH architecture and flagship decisions

Baseline [3.2.0 source](https://github.com/jawwadahmedhusaini/Racing-game/tree/77c1bad3535cc18a52aca704b92761551843bd7c). Start each phase after its acceptance evidence and owner approval.

| Responsibility | Source |
| --- | --- |
| Title and entry | HTML title, `src/title.ts`, and `src/game/race-choice.ts` route into `src/main.ts`. |
| Race lifecycle | `src/main.ts` stages world and grid preparation, steps at 60 Hz, and dispatches views, results, and persistence. `src/game/preparation.ts` handles abortable waits. |
| Driving and rivals | `simulation.ts`, `contact.ts`, `opponents.ts`, and `ramp.ts` share road-relative position, constraints, and contacts. Presentation reads the simulation. |
| Courses and props | `track.ts` supplies Three.js spline samples. `world.ts`, `harbor.ts`, `imported-city.ts`, `road-space.ts`, and `heightfield.ts` place scenery, road surfaces and lights. |
| Presentation | `renderer.ts`, `camera.ts`, `effects.ts`, and `car.ts` draw the race. `pit-bay.ts`, `src/ui/ui.ts`, and the CSS files build the garage and interface. |
| Audio and input | `audio.ts` and `engine-voice.ts` handle cues and mixing. `input.ts` translates keyboard and touch to controls. |
| Persisted state | `storage.ts` owns field validation and v1 persistence. `save-migrations.ts` inspects source versions and runs pure migrations. `session.ts` owns the tab lock. |
| Delivery | `public/` supplies bundled art and provenance. Vite builds the two normal entry points. `scripts/package-release.py` builds the offline and source packages. The benchmark uses its own build and output directory. |

## ADR 1 · Fixed-step track space

**Decision** Retain the existing 60 Hz driver ticks and bounded contact substeps. Introduce a numeric course interface before graph edges, merges, per-edge checkpoints and set pieces. Use world-space separation at overpasses and nearby branches. Keep the main thread simulation until profiled sim work exceeds 2 ms p95 per presented frame on the reference phone. Compare a Worker prototype with the same workload before moving it.

**Risk** Float differences, graph discontinuities, false contacts and finish exploits.

**Test** The pinned 3,600-tick input trace yields the canonical state hash on repeated runs and supported engines. Existing routes retain their crossing and recovery behavior. Graph fixtures cover legal branch/merge, reverse, airborne crossings and stacked roads. A rigid-body proposal needs a concrete failure case and a measured prototype.

## ADR 2 · Post-processing by tier

**Decision** Low uses direct rendering and native AA with world-space speed cues. Medium adds a single combined speed and color pass with spatial AA if needed. High and Ultra add measured GTAO and bloom with MSAA where affordable. Cap local road reflections to proven High/Ultra draw and memory budgets. Apply reduced-motion options to the camera and speed cues.

**Risk** Additional overdraw, multisample allocations, shader stalls, reduced road legibility, and transient artifacts.

**Test** Repeat the same frames with and without the effect on the reference devices. High desktop delivers 60 FPS at 1080p and p95 ≤20 ms. Low or Medium mobile delivers ≥45 FPS. Review flicker, ghosting, banding, tunnel exposure and readability with the owner's visual checklist.

## ADR 3 · Reproducible asset preparation

**Decision** Start with Meshopt geometry, KTX2/Basis textures, mip and LOD budgets, and loudness-normalized Opus/Ogg with codec fallback verified on supported browsers. Pin tools and editable inputs. Generate hashes, format/size counts, provenance, and license data for redistributable files. Generate credits from that manifest before release.

**Risk** Decoder startup, broken normals and rigs, renamed assets breaking cached builds, and unsuitable redistribution terms.

**Test** Two clean builds produce matching manifests. Visual and rig checks pass, with offline loading and seamless audio loops. Enforce compressed ≤5 MB through first usable garage and ≤25 MB for a track and player car, and report full-grid transfer separately. Confirm estimated texture and geometry footprint against reference devices.

## ADR 4 · Optional online services

**Decision** Keep offline saves, local scores and ghosts self-contained. Use IndexedDB for recordings and portable saves. If the owner enables online services, use Supabase Auth, Postgres, Storage, and an Edge Function for validated, idempotent submissions. Limit access per account and keep public scores distinct from local times.

**Risk** Browser-originated scores are untrusted. Sync and storage bring availability costs, data handling, and abuse costs.

**Test** An external-network block preserves the full race/reward/ghost/export flow. Later service tests cover duplicate submissions, cross-user isolation, score validation and retention/deletion. An unavailable service leaves the local race flow operational.

## ADR 5 · Save migration and recovery

**Decision** Retain v1 during Phase 0. Keep schema validation separate from pure, incremental migration steps. Before activating v2, add revisioned last-known-good recovery, explicit import confirmation, staged validation, and durable export. Preserve unsupported/newer originals and extend the existing Web Lock and stale-write protection.

**Risk** Stale tabs, partial writes, unsupported input, and deleted asset IDs can lose progress.

**Test** Fixtures cover the original Vanta save, its known record versions, malformed and future input, and migrations that throw or return wrong versions. Later persistence tests exercise quota, rejected imports, interrupted commits, concurrent tabs, and complete round trips.

## License review gates

- BMW M3 GTR has documented CC0 model provenance. Manufacturer name, marks and design clearance is unresolved. Use the original Orion R as the Phase 1 reference. Obtain written permission or ship an original replacement before the next public release.
- Cavallo is Ferrari 575 GTC-derived and the mesh is distributed under LAL 1.3. Preserve authorship, adaptation notices, compatible derivative terms and access to standalone files. Review LAL §4 before changing packaging. Manufacturer rights require separate clearance or replacement.
- LF GT and raytrace architecture carry source credits with an unspecified CC BY version. Confirm precise rights and version. The embedded adapted Calinou façade textures remain CC BY-SA 3.0 and require preserved license and attribution. Review the resulting architecture GLB and its derivative materials.
- Third-party audio, fonts, software and surface credits remain in `public/licenses/`. Every modified or added asset gets provenance at intake. [Existing asset inventory](../ASSET_LICENSES.md)
