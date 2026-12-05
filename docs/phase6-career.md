# Phase 6 career and progression

The championship has five seasons with eight rounds each. Clear every round in a season and meet its star gate to open the next. Early rounds award a star for a reachable finish. Silver and gold ask for stronger positions or cleaner runs. Later rounds use reverse routes, rain, night races, drift scores, takedowns, jumps and elimination. The last round of each season features a named rival.

The first 14 cars remain available. Sirocco Cup opens after 16 clears and 30 stars. Tempest Works opens after 32 clears and 64 stars. The two editions use existing original chassis with their own stats and paint. Credits fund performance parts. Earned tokens buy driver colors, and driver XP and car mastery track play. Challenge rewards and milestone tokens apply when the race ends.

## Offline progression

Daily challenges reset at 00:00 UTC. Weekly challenges reset on Mondays at 00:00 UTC. A date seed gives every player the same challenge selection. Each completion pays once per period and the first daily completion extends the streak once. The game keeps completed periods in order when the clock moves backward.

The save retains version 2 and its existing storage key. A v1 save migrates through the existing v2 reader. Completed legacy rounds and the recorded star total are mapped onto the first four rounds. Older saves store a total, so individual historical star distributions are inferred. New career times are stored by event. Class-filtered lap rankings use the first cleanly recorded lap for a car and route and replace it when a faster eligible lap is set. Previous race-format records remain visible in Records. Pit Loop sessions and replay playback are excluded from race progression.

## Optional services

The local service interface provides a leaderboard query, a personal ghost lookup, and a save export. Supabase would be a low-cost option for authenticated cloud save and asynchronous ghost sharing. It would require connectivity, account consent, access policies, conflicts and validation of submitted records. The current service reads browser-local data and exports a JSON file from the Driver page.

## Validation and source map

| Pillars | Implementation |
| --- | --- |
| Content and progression | `src/game/career.ts` defines the season data and awards. `src/game/progression.ts` handles XP, mastery, currencies, streaks and records. |
| AI and race drama | The five finales select an authored rival through `rivals.ts`, `garage-tuning.ts` and `simulation.ts`. The replay keeps that rival selection. |
| UI and UX | `src/ui/career-board.ts` and `src/career.css` provide the four career views. The garage shows the milestones for championship editions. |
| Engineering and platform | `src/game/storage.ts` validates the additive save fields. `src/game/racing-services.ts` provides the local options. The career overlay skips drawing the covered showroom. |

`npm run check` verifies lint, TypeScript, the build and the unit and asset suites. `npm run test:e2e -- tests/browser/phase6.spec.ts` covers race entry, save migration, named rivals, the first car unlock, record filters and progress export. Run `node scripts/career-lab.mjs` to reproduce the economy simulation.

The economy lab drives a stock Orion R under Rookie rules and assumes 30 seconds of menu time per round. It uses actual results and repeats weak rounds when a gate needs more stars. Both drivers cleared all 40 rounds. The modeled casual driver reached Season 2 in 10.64 minutes, unlocked Sirocco Cup in 25.28 minutes, and earned Tempest Works at 53.68 minutes. The 28.40-minute gap is within the 25–40 minute target. Human playtime and device frame pacing remain open. [Economy and pacing evidence](../artifacts/phase6-career-economy.json)

## Matched software benchmark

| Metric | Phase 5 | Phase 6 |
| --- | ---: | ---: |
| Peak draws | 373 | 362 |
| Peak triangles | 383,738 | 383,674 |
| Estimated GPU allocations | 194.3 MiB | 194.3 MiB |
| p95 frame time | 2,833.2 ms | 4,683.0 ms |
| Cold title | 0.24 s | 0.37 s |
| Cold garage | 24.64 s | 19.44 s |
| Cold race | 29.00 s | 21.31 s |
| Warm race | 3.17 s | 9.41 s |

The pinned replay matched. Peak draws stayed within the 450-call Low budget. The software runs shared Cloud capacity with other jobs. Physical GPU and mobile frame-rate targets remain open. [Benchmark evidence](../artifacts/phase6-performance.json)

## Manual playcheck

1. Open Career and start First Light. Finish within its star criteria and check that Midnight Club becomes available.
2. Open Challenges to inspect the completed race count. Repeat a previously cleared round and check that its first-clear bonus stays paid.
3. Open Driver to inspect XP and car mastery. Spend earned tokens on a color and check that credits stay the same.
4. Open Records and choose the car class and course conditions. Reload and check the career stars, lap time and cosmetic selection.
5. Clear Overboost after 16 qualifying rounds and 30 stars. Return to Garage and select Sirocco Cup.
