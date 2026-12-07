import type {Difficulty} from './content';
import {RaceSimulation, type Controls, type RaceOptions} from './simulation';

export const lessons = ['steer', 'brake', 'drift', 'nitro', 'jump'] as const;
export type Lesson = typeof lessons[number];
type Phase = 'ready' | 'driving' | 'passed' | 'retry' | 'summary';

export class DrivingSchool {
  index = 0;
  phase: Phase = 'ready';
  passed = new Set<Lesson>();
  hint = false;
  firstTarget = false;
  race: RaceSimulation;
  private inputTime = 0;
  private launchInput = false;

  constructor(private readonly options: RaceOptions) {
    this.race = this.reset();
  }

  get lesson() { return lessons[this.index]; }

  reset() {
    this.phase = 'ready';
    this.hint = false;
    this.firstTarget = false;
    this.inputTime = 0;
    this.launchInput = false;
    const race = new RaceSimulation(this.options);
    const car = race.player;
    race.status = 'racing';
    race.countdown = 0;
    car.distance = 15;
    car.lateral = 0;
    if (this.lesson === 'jump') {
      const ramp = race.track.ramps[0];
      car.distance = ramp.fraction * race.track.length - 12;
      car.lateral = (ramp.left + ramp.right) / 2;
      // Aim down the right-hand ramp on the curved Pit Loop approach.
      car.heading = -.09;
      car.speed = 24;
    }
    this.race = race;
    return race;
  }

  next() {
    if (this.index === lessons.length - 1) this.phase = 'summary';
    else {
      this.index++;
      this.reset();
    }
  }

  step(dt: number, input: Controls) {
    if (this.phase === 'ready' && (input.manualThrottle ?? input.throttle) > .1) this.phase = 'driving';
    if (this.phase !== 'driving') return;
    const race = this.race;
    const car = race.player;
    const priorSpeed = car.speed;
    race.step(dt, input);
    this.hint ||= race.elapsed >= 9;
    let success = false;
    switch (this.lesson) {
      case 'steer':
        this.firstTarget ||= input.steer > .1 && car.lateral >= 1.5 && car.speed > 4;
        success = this.firstTarget && input.steer < -.1 && car.lateral <= .5 && car.speed > 4;
        break;
      case 'brake':
        this.firstTarget ||= car.speed >= 18;
        if (this.firstTarget && input.brake > .1 && car.speed < priorSpeed && !car.collision) {
          this.inputTime += dt;
          success = this.inputTime >= .18 && car.speed <= 10;
        }
        break;
      case 'drift':
        success = input.drift && car.handling.driftQuality > 0 && car.handling.driftScore >= 12;
        break;
      case 'nitro':
        if (input.nitro && car.boost > 0) this.inputTime += dt;
        success = this.inputTime >= .35;
        break;
      case 'jump':
        this.launchInput ||= input.throttle > .1 && car.rampLift > 0;
        success = this.launchInput && car.jumpTotal > 0 && car.landingSerial > 0 && race.lastEvent.startsWith('CLEAN LANDING');
        if (!success && (car.landingSerial || !car.jumpTotal && car.distance > race.track.length * race.track.ramps[0].fraction + 30)) this.phase = 'retry';
        break;
    }
    if (success) {
      this.passed.add(this.lesson);
      this.phase = 'passed';
    } else if (race.status === 'finished' || race.elapsed >= 45) this.phase = 'retry';
  }
}

export function suggestedDifficulty(races: number, podiums: number, position: number, field: number, current: Difficulty): Difficulty | null {
  if (races < 2 || races > 4 || field < 2) return null;
  if (podiums >= 2 && position === 1 && current !== 'expert') return current === 'rookie' ? 'pro' : 'expert';
  if (position === field && podiums === 0 && current !== 'rookie') return current === 'expert' ? 'pro' : 'rookie';
  return null;
}
