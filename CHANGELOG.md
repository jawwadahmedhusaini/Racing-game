# Changelog

## 4.0.0 public car release

- Published the Ferrari 575 GTC and Lamborghini Veneno at the existing play URL.
- Retired Orion R and Orion Cup from the garage and race grids, with one-time upgrade credits.
- Fixed compact landscape garage framing and added model-specific camera mounts.
- Imported photographic road textures and improved terrain projection.
- Updated the title artwork and made all six circuits discoverable.

## 3.9.0 Phase 7 preview

- Curated the garage and race grids around S-class cars. Legacy ownership and records remain readable, and paid retired vehicles and upgrades receive a one-time credit.
- Added playable Ferrari 575 GTC and Lamborghini Veneno community recreations to the personal ZIP.
- Added an opt-in offline race pack, installable web manifest and a staged update flow.
- Introduced Driving School, controller menu navigation, three interface languages, captions, text scaling and alternate HUD colors.
- Added battery saver, adaptive graphics, local diagnostics and compressed production assets.

## 3.8.0 Phase 6 preview (2026-12-06)

- Five seasons with 40 rounds, three-star objectives and five named rival finales.
- Career-earned Sirocco Cup and Tempest Works editions, driver XP, car mastery and cosmetic profiles.
- Offline daily and weekly goals, streaks and milestone awards.
- Ranked local lap records by circuit, class, direction and weather, plus save export.

## 3.7.0 Phase 5 preview (2026-12-05)

- Six original cars with distinct handling profiles, bringing the open roster to 14 cars across five performance classes.
- A live showroom with a turntable, class filters, comparisons, five performance stages per stat, and saved liveries.
- A timed Pit Loop test drive with a jump and boost pad.
- Fixed-step race replay with scrubbing and playback speeds, plus photo controls and PNG export.
- Save v2 migration retains credits, ownership, previous upgrades, paint and records.

## 3.6.0 Phase 4 preview (2026-12-04)

- Four original circuits with shortcuts, jumps, boost pads and landmarks, plus reverse directions and twelve default Time Attack ghosts.
- Selectable lighting conditions, wet-road grip, rain, spray and Saltline lightning.
- Original stereo scores for each new circuit, loaded during its race.
- Batched Harbor scenery and rival LODs, depth work scoped to nearby objects and a bounded scene cache.

## 3.5.0 Phase 3 preview (2026-12-03)

- Eight rival identities with tactical passing, defending, skid recovery, and difficulty-specific behaviour.
- Drift Attack, Takedown Rush, and Head-to-Head courses with event results and offline score records.
- Developer and personal Time Attack ghosts on both circuits.
- Version 10 race times coexist with older race records and saved progress.

## 3.4.0 Phase 2 preview (2026-12-03)

- Timed starts, tap and hold drift with chain scoring, and a timed second nitro press.
- Ramp barrel rolls and high-relative-speed takedowns with short protected recovery.
- Standard gamepad driving and rumble, keyboard remapping, calibrated tilt, and steering tuning.
- Version 9 records for the updated handling. Legacy times, credits and garage progress remain in the save.

## 3.3.0 Phase 1 preview (2026-11-30)

- Added Bonnet and Cockpit views, cinematic grid and finish cameras, and reduced-motion coverage.
- Added tiered speed effects, wet-asphalt light reflections, stabilized shadows, and speed-linked audio.
- Replaced the multisampled race post-processing chain with a single-sample color path and a combined speed/grade pass.

## 3.2.0 preview (2026-11-28)

- Neon Harbor pit bay with vehicle and tuning sheets, updated BMW material and wheel detail, and an open roster.
- One-lap Neon Harbor Sprint against six opponents, direct garage entry, separate records, and new braking and apex markers.

## 3.1.0 preview

- Open preview roster, dedicated studio garage, and the Ferrari 575 GTC-derived Cavallo 575 GTC.

## 3.0.0 preview

- Original Orion R starter, revised Neon Harbor circuit, and separate city-v8 records.

## 2.7.0

- LF GT and four artist-authored Harbor building designs. See [imported art notes](IMPORTED_ART_UPGRADE.md).

## 2.6.0 — Neon Harbor and demand-loaded cars (2026-10-27)

- Redesigned the city into a 2.71 km port, downtown and elevated-road circuit; preserved Coast.
- Exposed harbor water and added original port structures, illuminated frontage, landmark towers and portal frames, batched in spatial cells.
- Added deduplicated on-demand vehicle loading, retryable optional failures, stale-selection protection and reference-counted cache eviction.
- Improved wet-road roughness and sign emission; corrected rival braking on the longer circuit.
- Preserved garage progress and old records; new times use v7. See NEON_HARBOR_UPGRADE.md and TEST_REPORT.md.

## 2.5.2 — wall and vehicle contact (2026-10-27)

- Added contact-point yaw impulses, damped impact spin, near-flush contact stability and wall friction based on the full normal impulse.
- Fixed zero speed displayed during lateral sliding and cleared residual motion at race completion/recovery.
- Blocked boost into contacting walls and expanded rivals' traffic lookahead/braking envelope at racing speeds.
- Preserved prior saves and records; new handling uses v6 times. Added wall/traffic regressions and mobile touch workflows. See COLLISION_FIXES.md and TEST_REPORT.md.

## 2.5.1 — ramp edge and escape fixes (2026-10-26)

- Fixed cars getting permanently stuck when straddling a ramp edge. Partial-width approaches now climb and launch.
- Replaced whole-movement rollback with directional contact response, allowing forward/reverse escape and glancing slides along raised faces.
- Constrained ramp contact after rival pushes; corrected direction-sensitive takeoff, landing impact and chassis slope orientation.
- Added full approach, stop/restart, boost, reverse, traffic and browser regressions. See RAMP_FIXES.md and TEST_REPORT.md.

## 2.5.0 — sound, contact and BMW import (2026-10-26)

- Added four licensed engine sample banks with RPM blending, load/shift response, garage rev previews, braking/tire feedback, metal impacts and stereo nearby opponents.
- Imported a CC0 BMW M3 community model with an independent body/interior, animated wheel rig, lights and two geometry detail levels. Existing cars and circuits remain available.
- Added lateral collision momentum, 120 Hz contact substeps and angle-sensitive barrier response. Resting overlaps no longer trigger repeated loud impacts.
- Preserved airborne momentum, reduced air steering, separated nitro thrust from tire traction and corrected clean-landing rewards after collisions.
- Added waveform, imported-asset and physics regressions; bundled immutable source manifests and reproducible audio/model preparation scripts. See TEST_REPORT.md for current validation and SOUND_AND_CONTACT.md for limits.

## 1.0.0 — initial playable release

- Created a maintainable TypeScript/Three.js/Vite project in the previously empty repository.
- Implemented the complete garage → track/mode selection → race → results → rewards → garage loop.
- Added two circuits, six-driver races, a four-event career, time attack and elimination.
- Added three tuned vehicle variants, six paint finishes, unlocks, upgrades and persistent progress.
- Integrated and optimized a licensed, detailed concept-car asset; included attribution and licenses.
- Added drift, nitro, shockwave, ramps, contact response, camera options, touch input and synthesized audio.
- Added quality settings, asset-local production delivery, simulation tests and browser workflow tests.
