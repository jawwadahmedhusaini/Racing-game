import { expect, it } from 'vitest';
import { CARS, STARTER_CAR_ID } from '../src/game/content';
import { RaceSimulation, NO_INPUT } from '../src/game/simulation';
import { Track } from '../src/game/track';

const car = CARS.find(spec => spec.id === STARTER_CAR_ID)!;
const forestRace = () => new RaceSimulation({
  track:new Track('forest'), car, mode:'quick', difficulty:'expert', upgrade:0, seed:1, finishField:true,
});

for (const side of [-1, 1]) {
  it(`steers a wrong-way rival's rear away from the ${side < 0 ? 'left' : 'right'} rail`, () => {
    const sim = forestRace();
    const rival = sim.drivers[4];
    sim.drivers = [sim.player, rival];
    sim.elapsed = 20;
    rival.distance = 265;
    rival.lateral = 6.8 * side;
    rival.heading = 2.8 * side;
    rival.strategy!.motionAt = 18;
    rival.strategy!.motionDistance = rival.distance;

    const input = sim.aiInput(rival);
    expect(input.recoverReverse).toBe(true);
    expect(input.steer * side).toBeGreaterThan(0);
  });
}

it('lets all Blackpine rivals finish after a ramp launch sends one into the rail', () => {
  const sim = forestRace();
  const rivals = sim.drivers.slice(1);
  for (let frame = 0; frame < 150 * 60 && rivals.some(driver => driver.finishTime === null); frame++) {
    sim.step(1 / 60, NO_INPUT);
  }
  expect(rivals.every(driver => driver.finishTime !== null)).toBe(true);
});
