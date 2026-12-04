# Phase 4 tracks and world

Base preview 3.5.0, commit `98c38fb`. The implementation keeps the track-relative solver and the established circuit geometry. A complete rigid-body migration would require replacing contact, replay, and AI behavior. A purely cosmetic track variant would offer little driving variety. The alternate corridors, reverse traversal, authored surfaces and race features use one deterministic progress coordinate with separate drivable lanes through junctions.

## Implementation order

1. Validate the 3.5 branch and its archived replay. Add four original spline layouts from JSON, reversible sampling, road corridor metadata and separate timing keys.
2. Connect junction boundaries, ramps and pads to the solver and AI. Reuse one race distance for ordering, lap validation and timing through both paths.
3. Dress the circuits around the authored landmarks, build weather options, and expose both directions through race selection. Keep the garage and career entry points compatible.
4. Measure heavy Harbor viewpoints from Phase 3 and compare draw calls. Keep the separate standard benchmark and record cold/warm loading, frame time and memory.
5. Audit six AI finishes in each direction, deterministic timing, the visual and collision limits of junctions, and representative races through the offline release. Use reference-device data when available and mark software measurements explicitly.

The implementation uses original in-engine landmarks and the project's credited surface library. Quiet ambient lighting changes and camera-space rain effects share the existing render pipeline. Route design picks Glacier Pass, Red Mesa, Blackpine and Saltline for variety in elevation, braking demands and sightlines.

## Circuits

| Circuit | Length | Three authored landmarks | One-lap Class A / S targets |
| --- | ---: | --- | ---: |
| Costa Aurelia | Existing course | Coastal scenery and landmarks | 41 / 39 s |
| Neon Harbor | Existing course | Freight district, Floodgate 01 and waterfront | 62 / 58 s |
| Glacier Pass | 3.22 km | Quarry, snow gallery and summit buildings | 64 / 61 s |
| Red Mesa | 2.96 km | Sandstone mesas, arch and desert settlement | 59 / 56 s |
| Blackpine | 2.78 km | Timber yard, covered bridge and dense spruce grove | 58 / 56 s |
| Saltline | 3.51 km | Solar field, antenna station and observatory | 64 / 59 s |

The targets round up the slower of two stock cars in each class at the lab's 0.65 reference pace. The published values apply to both directions, with four additional pace samples per car in the raw data. Closed roads share the same start line in both directions. Reverse layouts swap the brake and race approach, flip the shortcut entrance, and face ramps and boost pads into the new direction.

Each new circuit has one alternate lane through a bend, two jumps and three nitro pads. The junctions use a shared entry and exit, plus a physical divider that leaves two possible racing lines. The routes use the same race progress for standings and lap validation. Pads award nitro at a forward crossing, once per pad per lap. Reversing through a pad keeps that lap marked as collected. Junction art and barriers match the width used by collision, with amber signs and a marked minimap trace.

Choose **Circuit default**, **Daylight**, **Dusk**, **Night**, or **Rain** in race selection. Selecting Rain builds precipitation and wet grip over the first 14 seconds. Blackpine starts wet under its default conditions. Saltline in Rain has distant lightning. Reduced Camera Motion suppresses lightning and windshield droplets. Best times and personal ghosts record the selected direction and conditions, and the twelve default variants have bundled developer laps.

## Route verification

Run `node scripts/route-lab.mjs` to repeat the seeded test. All six rivals finished in each of 216 two-lap races, including scenarios with a parked player. The lab recorded 1,296 rival finishes, 192 Class A and S Time Attack finishes, 24 collision-free shortcut traversals and 220 rival shortcut commitments. The tested alternate lanes saved 0.317–0.767 seconds in paired sections driven at the same reference speed. A closed corridor test exposed a Blackpine landing that left a rival reversing toward the rail. The recovery fix passed the original race and its mirrored unit scenarios. The archived Harbor replay hash is unchanged.

Open `/drive.html?track-editor=1` on the development server to preview JSON control points, reverse orientation, the branch and markers for features. The editor validates the data before exporting the JSON. Production builds omit the editor.

[Detailed seeded results](../artifacts/phase4-route-audit.json)

## Harbor performance

Harbor frames now reuse geometry batches for freight, city trim and the road, switch distant rivals to a reduced draw mesh, and skip redundant shadow work while generating ambient occlusion. The scene cache retains up to two course variants and releases their scene and reflection resources on eviction. Only the active race's custom score is downloaded.

| Preset | Three matched peak views in 3.5 | Corresponding views with Phase 4 batching | Cap |
| --- | --- | --- | ---: |
| Desktop High | 996 / 1,280 / 1,130 | 594 / 660 / 601 | 750 |
| Mobile Low | 602 / 862 / 704 | 344 / 447 / 379 | 450 |

The matched SwiftShader diagnostic places the seven cars in the same poses before and after. A separate optimized Mobile Low recorded-input run passed at 371 peak draws, compared with 763 in 3.5, and matched the pinned replay. The short software runs happened during other browser work. Their wall-clock frame and loading measurements are recorded separately from the draw comparison. Public release, physical GPU frame-rate and thermal measurements remain open.

[Harbor benchmark evidence](../artifacts/phase4-harbor-performance.json)

## Playcheck

Extract the play ZIP and run its Python launcher. On **Race**, choose Glacier Pass and set **Direction** to **Reverse**. The briefing and the HUD show the direction. Follow the amber sign into the alternate lane, take a green nitro pad and approach a ramp straight to line up the jump. For the storm choose **Saltline → Conditions → Rain**. Cycle to Cockpit with **C** and compare the rain with Reduced Camera Motion on and off. To verify a lap record, use Time Attack and finish without resetting the car.

## New circuit budgets

In Chromium SwiftShader, the mobile landscape Low profile measured twelve stationary frames at a landmark on each new circuit. The grid contained the stock Orion R and six rivals. A fresh browser context and 20 Mbps throttle with 40 ms latency preceded each cold start. A warm restart reused the in-page scene. These are software measurements under the same protocol, with background work and landmark visibility affecting wall-clock times.

| Circuit and sampled landmark | Peak draws | p95 frame, ms | Cold preparation | Warm preparation |
| --- | ---: | ---: | ---: | ---: |
| Glacier Pass snowshed | 444 | 1,466.7 | 10.96 s | 5.24 s |
| Red Mesa arch | 103 | 416.7 | 12.26 s | 2.57 s |
| Blackpine covered bridge | 104 | 1,933.3 | 16.30 s | 4.18 s |
| Saltline observatory | 79 | 1,016.6 | 13.72 s | 2.53 s |

All four sampled views were below 450 draws. Glacier Pass improved from 622 to 444 after increasing the size of authored road and scenery batches. The cold runs exceeded the 8 s target. Two warm runs exceeded 3 s. Physical device throughput, sustained thermal behavior and coverage over a complete camera trajectory remain open. Scenery is built on demand per circuit and culled in spatial batches. Within-race asset streaming remains outstanding.

Run `node scripts/measure-routes.mjs` for the four mobile Low landmarks, or add `--high` to include desktop High. Use `--track desert` to repeat one circuit. The raw measurements include loading stages, JavaScript heap, triangles and frame intervals. [New-circuit measurements](../artifacts/phase4-route-performance.json)
