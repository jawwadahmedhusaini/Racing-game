# Phase 3 rivals and race formats

Base release 3.4.0, commit `ca2c5ff`. The Phase 2 play ZIP, wall tests and software comparisons are the baseline. This phase uses the existing fixed steering and contact solver. Difficulty changes decision timing, pace, risk and mistake probability through rival controls. Catch-up can make only a small, local adjustment to a target speed. It cannot move a car or raise its engine or nitro ceiling.

## Implementation

1. Give eight rivals their own braking, overtaking, nitro, drift and aggression profiles. Keep six rivals on a standard grid. Use physical clearance for passes and defences, bounded contact and recovery, and a seeded race planner with measurable fairness.
2. Add one-lap Drift Attack, Takedown Rush, and Head-to-Head. Time Attack gains an offline developer ghost and a personal ghost recorded from a completed clean lap. Store separate scores where an event rewards technique.
3. Show rival identity and current event objectives at race setup, on the HUD and in results. Use the existing demand-loaded vehicles and add one small non-colliding render object for the ghost.
4. Run regression tests, finish-rate and difficulty simulations, browser and package checks. Keep reference-device performance findings separate from software measurements.

The default circuits and vehicle assets are used throughout. Traffic requires lane and spawn authoring and remains optional follow-up work.

## Rival roster and fairness

| Rival | Avatar | Behaviour |
| --- | --- | --- |
| M. Kova | MK | Late braking and firm corner approach |
| J. Santos | JS | Clean overtaking and low aggression |
| R. Wolff | RW | Defensive line choice against a faster car |
| A. Rivera | AR | Drift on clear, medium-radius bends |
| K. Mori | KM | Nitro reserve and timed second press |
| L. Costa | LC | Attacks passing opportunities on clear sections |
| S. Chen | SC | Short reaction delay at launch and a balanced line |
| N. Dakar | ND | More aggressive fights and longer slides |

Eight identities rotate across six-rival grids. Head-to-Head features Kova on Costa and Wolff at Harbor. Individual liveries and monogram avatars identify drivers. Nearby tactical states appear below the minimap. Rookie, Pro and Expert differ in reaction time, mistake frequency, willingness to attack and pace. A driver's target can move by at most 3.7%, 2.4% or 1.3% respectively when the two cars are close and the player is moving at racing speed. The modifier fades to zero by 180 m. The engine and boost ceilings come from the underlying car. Recovery uses throttle, braking, and a short reverse in a clear corridor. Ordinary bumper contact still goes through the 120 Hz solver.

## 600-race validation

`npm run balance:rivals -- --output artifacts/phase3-rival-balance.json` runs 200 seeded Harbor Sprints per difficulty. The same Orion R reference driver and pace distribution run against each tier. The field continues after the reference pilot finishes during the audit so every rival's finish is observable. Gaps compare the pilot with the fastest rival, measured in simulation seconds.

| Difficulty | Pilot wins | Median absolute gap | Unfinished grids | Longest interval to gain 3 m |
| --- | ---: | ---: | ---: | ---: |
| Rookie | 143/200 · 71.5% | 4.13 s | 0 | 1.73 s |
| Pro | 97/200 · 48.5% | 2.81 s | 0 | 7.73 s |
| Expert | 40/200 · 20.0% | 4.56 s | 0 | 8.93 s |

No contestant exceeded its sampled physical boost ceiling. The stationary-at-rail measure stayed at zero across this sample. The forward-progress measure includes reversing, yielding and turning. The slowest recoveries remain noticeable. The final run recorded 567 rival entries drifting, 908 using perfect nitro, and 30 rival takedowns. The difficulty ranges and Pro gap apply to this scripted pilot and route. [Raw race results](../artifacts/phase3-rival-balance.json)

## Events and saved records

- **Time Attack.** Select a ghost in Race. The personal option uses the developer lap until a clean personal run is available. The ghosts advance on the race clock and are outside the contact, drafting and standings systems. Resetting the car disqualifies that lap from the ghost record. Both bundled laps are small, original captures from the game. Regenerate them with `npm run balance:rivals -- --ghosts`.
- **Drift Attack.** Build points while progressing through new sections of the lap. Finish before 155 seconds for a medal. Bronze, silver and gold thresholds are 650, 1,150 and 1,700 points.
- **Takedown Rush.** Finish inside 145 seconds. One, two or three distinct rivals earn bronze, silver or gold. Repeated hits on a single rival still work physically and award ordinary nitro when eligible.
- **Head-to-Head.** Complete the one-lap event against its featured rival. The two cars use the normal contact and finish-line rules.
- New versus times use version 10 and technique challenges store separate scores. The 3.5 replay compares the old input tape against a new hash because an identical steering sequence encounters different traffic.

## Commands and playcheck

Run `npm run check`, then `npm run test:e2e -- tests/browser/phase3.spec.ts tests/browser/featured-race.spec.ts`. In a build, start Time Attack and confirm the ghost identity and gap. Complete a timed lap, then run it again with the personal ghost. Select Drift Attack and verify the score changes only as distance is gained. Enter the duel and compare the named rival on the grid and standings. Takedown Rush shows the number of distinct rivals you have wrecked and the current medal threshold.

## 3.4.0 to 3.5.0 software performance

Chromium 154 ran both releases on SwiftShader with adaptive resolution off, a seven-car Harbor Sprint, 20 Mbps bandwidth, 40 ms latency and 12 measured frame intervals per profile. The reported memory covers the active scene and initialized render targets. Both 3.5 runs matched the pinned replay hash and transferred 17.66 MB of cold race response bodies, as in 3.4.

| Viewport and preset | p95 frame, ms | p95 simulation CPU per frame, ms | Peak draws / cap | GPU estimate, MiB | Cold race, s | Warm race, s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop High | 2,466.5 → 3,216.6 | 2.5 → 1.7 | 655 → 1,123 / 750 | 349.8 → 358.9 | 17.77 → 17.22 | 7.56 → 8.53 |
| Mobile Low | 583.3 → 1,166.7 | 1.8 → 1.0 | 417 → 763 / 450 | 178.4 → 178.9 | 12.70 → 13.01 | 2.63 → 3.30 |

Both sampled views exceeded the existing draw caps. The identical archived controls put the 3.4 player at 394 m and about 200 km/h, while the 3.5 player was at 306 m and about 12 km/h after contact, angled 27.6° against the road heading. Visibility and speed differ between those samples. Cold race loads exceeded the 8 s target in both software profiles, and 3.5 also exceeded the 3 s warm target in both. Sustained frame pacing and thermals on the physical reference devices remain open.

A separate 1080p High diagnostic set the same player pose, rival positions and chase camera on both versions. At the three matched poses, both versions recorded 966, 1,284 and 1,143 draw calls with identical triangle counts. The 1,284-draw pose faces across the city at 306 m. This reproduces the Harbor rendering cost in 3.4 and isolates the higher recorded-input count to the change in race trajectory for these samples. The raw report includes the pose and pass counts. The draw caps remain open.

Run `npm run perf -- --profile desktop --quality high --frames 12` and `npm run perf -- --profile mobile --quality low --frames 12` to repeat the software checks. The runner reports a failing exit status when an existing draw cap is exceeded. [3.4 raw report](../artifacts/phase2-performance.json) · [3.5 raw report](../artifacts/phase3-performance.json)
