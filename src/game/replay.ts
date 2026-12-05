import {canRaceModeOnTrack, isRaceWeather, isTrackId, raceFormats} from './content';
import {rivals} from './rivals';
import {steeringPresets} from './drive-controls';
import {upgradeStageLimit, upgradeStats} from './garage-tuning';
import {RaceSimulation, type Controls, type RaceOptions} from './simulation';
import {Track} from './track';

export const REPLAY_RATE_HZ = 60;
export const MAX_REPLAY_TICKS = 5 * 60 * REPLAY_RATE_HZ;
const checkpointTicks = 2 * REPLAY_RATE_HZ;
const stepSeconds = 1 / REPLAY_RATE_HZ;

type ReplayOptions = Readonly<Omit<Required<RaceOptions>, 'track' | 'upgradeStages' | 'boss'> & Pick<RaceOptions, 'upgradeStages' | 'boss'> & {
  track: Readonly<Pick<Track, 'id' | 'reverse' | 'weather'>>;
}>;

interface InputRun {
  untilTick: number;
  controls: Readonly<Controls>;
}

interface Recovery {
  tick: number;
  count: number;
}

export interface RaceReplay {
  readonly version: 1;
  readonly rateHz: typeof REPLAY_RATE_HZ;
  readonly options: ReplayOptions;
  readonly tickCount: number;
  readonly inputs: readonly Readonly<InputRun>[];
  readonly recoveries: readonly Readonly<Recovery>[];
}

function captureRace(race: RaceSimulation) {
  const {track: _track, ...state} = race;
  // Clone the entire state together so driver-keyed maps still refer to the cloned drivers.
  return structuredClone(state);
}

type Checkpoint = ReturnType<typeof captureRace>;
const liveCheckpoints = new WeakMap<RaceReplay, readonly Checkpoint[]>();

function validControls(input: Controls) {
  const unit = (value: number) => typeof value === 'number' && value >= 0 && value <= 1;
  return unit(input.throttle) && unit(input.brake) && typeof input.steer === 'number' && unit(Math.abs(input.steer)) &&
    typeof input.drift === 'boolean' && typeof input.nitro === 'boolean' &&
    (input.manualThrottle === undefined || unit(input.manualThrottle)) &&
    (input.recoverReverse === undefined || typeof input.recoverReverse === 'boolean') &&
    (input.steeringAssist === undefined || steeringPresets.includes(input.steeringAssist));
}

function sameControls(a: Controls, b: Controls) {
  return a.throttle === b.throttle && a.brake === b.brake && a.steer === b.steer &&
    a.drift === b.drift && a.nitro === b.nitro && a.manualThrottle === b.manualThrottle &&
    a.recoverReverse === b.recoverReverse && a.steeringAssist === b.steeringAssist;
}

export class RaceReplayRecorder {
  private readonly options: ReplayOptions;
  private inputs: InputRun[] = [];
  private recoveries: Recovery[] = [];
  private checkpoints: Checkpoint[] = [];
  private tick = 0;
  private recoveryCount = 0;
  private failed = false;
  private tape: RaceReplay | null | undefined;

  constructor(private readonly race: RaceSimulation, options: RaceOptions) {
    const {id, reverse, weather} = race.track;
    this.options = {
      car: structuredClone(options.car), track: {id, reverse, weather},
      mode: race.mode, difficulty: race.difficulty, upgrade: race.upgrade,
      laps: race.laps, seed: race.seed, finishField: options.finishField ?? false,
      ...(options.boss && {boss: options.boss}),
      ...(options.upgradeStages && {upgradeStages: {...options.upgradeStages}}),
    };
    this.checkpoints.push(captureRace(race));
  }

  get dropped() { return this.failed; }

  invalidate() {
    if (this.tape !== undefined) return;
    this.failed = true;
    this.inputs = [];
    this.recoveries = [];
    this.checkpoints = [];
  }

  step(input: Controls) {
    if (this.race.status === 'finished') return;
    if (!this.failed && this.tape === undefined) {
      if (this.tick >= MAX_REPLAY_TICKS || !validControls(input)) this.invalidate();
      else {
        this.tick++;
        const last = this.inputs.at(-1);
        if (last && sameControls(last.controls, input)) last.untilTick = this.tick;
        else this.inputs.push({untilTick: this.tick, controls: {...input}});
      }
    }
    this.race.step(stepSeconds, input);
    this.saveCheckpoint();
  }

  recover() {
    if (this.race.status === 'finished') return;
    if (!this.failed && this.tape === undefined) {
      if (++this.recoveryCount > MAX_REPLAY_TICKS) this.invalidate();
      else {
        const last = this.recoveries.at(-1);
        if (last?.tick === this.tick) last.count++;
        else this.recoveries.push({tick: this.tick, count: 1});
      }
    }
    this.race.recover();
    this.saveCheckpoint();
  }

  private saveCheckpoint() {
    if (!this.failed && this.tape === undefined && this.tick % checkpointTicks === 0) {
      this.checkpoints[this.tick / checkpointTicks] = captureRace(this.race);
    }
  }

  finish(): RaceReplay | null {
    if (this.tape !== undefined) return this.tape;
    if (this.failed || !this.tick) return this.tape = null;
    this.tape = {
      version: 1, rateHz: REPLAY_RATE_HZ, tickCount: this.tick, options: this.options,
      inputs: this.inputs, recoveries: this.recoveries,
    };
    liveCheckpoints.set(this.tape, this.checkpoints);
    return this.tape;
  }
}

function assertReplay(replay: RaceReplay) {
  const {version, rateHz, tickCount, inputs, recoveries, options} = replay;
  if (version !== 1 || rateHz !== REPLAY_RATE_HZ || !Number.isInteger(tickCount) ||
    tickCount < 1 || tickCount > MAX_REPLAY_TICKS) throw new Error('Unsupported race replay.');
  if (!options || !isTrackId(options.track?.id) || !isRaceWeather(options.track.weather) ||
    typeof options.track.reverse !== 'boolean' ||
    !(options.mode === 'career' || raceFormats.includes(options.mode)) ||
    !canRaceModeOnTrack(options.mode, options.track.id) ||
    !['rookie', 'pro', 'expert'].includes(options.difficulty) ||
    !Number.isFinite(options.seed) || !Number.isFinite(options.upgrade) ||
    !Number.isInteger(options.laps) || options.laps < 1 || typeof options.finishField !== 'boolean' ||
    (options.boss !== undefined && !rivals.some(rival => rival.id === options.boss))) {
    throw new Error('Invalid race replay options.');
  }
  const stages = options.upgradeStages;
  if (stages !== undefined && (!stages || !upgradeStats.every(stat => {
    const stage = stages[stat];
    return Number.isInteger(stage) && stage >= 0 && stage <= upgradeStageLimit;
  }))) throw new Error('Invalid race replay tuning.');
  const car = options.car;
  if (!car || typeof car.id !== 'string' ||
    ![car.topSpeed, car.acceleration, car.handling, car.nitro].every(value => Number.isFinite(value) && value > 0) ||
    !['wedge', 'flow', 'track', 'grandtourer'].includes(car.shape) ||
    (car.collision && ![car.collision.halfWidth, car.collision.halfLength].every(value => Number.isFinite(value) && value > 0))) {
    throw new Error('Invalid race replay car.');
  }
  if (!Array.isArray(inputs) || !Array.isArray(recoveries) || inputs.length > tickCount || recoveries.length > tickCount + 1) {
    throw new Error('Invalid race replay timeline.');
  }
  let lastTick = 0;
  for (const input of inputs) {
    if (!input || !Number.isInteger(input.untilTick) || input.untilTick <= lastTick ||
      input.untilTick > tickCount || !input.controls || !validControls(input.controls)) {
      throw new Error('Invalid race replay input.');
    }
    lastTick = input.untilTick;
  }
  if (lastTick !== tickCount) throw new Error('Incomplete race replay input.');
  lastTick = -1;
  let total = 0;
  for (const action of recoveries) {
    const {tick, count} = action ?? {};
    if (!Number.isInteger(tick) || tick <= lastTick || tick > tickCount ||
      !Number.isInteger(count) || count < 1 || (total += count) > MAX_REPLAY_TICKS) {
      throw new Error('Invalid race replay recovery.');
    }
    lastTick = tick;
  }
}

function indexAfter<T>(items: readonly T[], tick: number, boundary: (item: T) => number) {
  let low = 0, high = items.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (boundary(items[middle]) <= tick) low = middle + 1;
    else high = middle;
  }
  return low;
}

export class RaceReplayPlayer {
  readonly race: RaceSimulation;
  private readonly checkpoints: Checkpoint[];
  private position = 0;
  private inputIndex = 0;
  private recoveryIndex = 0;

  constructor(readonly replay: RaceReplay, track?: Track) {
    assertReplay(replay);
    const {track: course, ...options} = replay.options;
    if (track && (track.id !== course.id || track.reverse !== course.reverse || track.weather !== course.weather)) {
      throw new Error('Replay course does not match the race track.');
    }
    this.race = new RaceSimulation({...options, car: structuredClone(options.car),
      track: track ?? new Track(course.id, course.reverse, course.weather)});
    this.applyRecoveries();
    this.checkpoints = liveCheckpoints.get(replay)?.slice() ?? [captureRace(this.race)];
  }

  get tick() { return this.position; }
  get duration() { return this.replay.tickCount / REPLAY_RATE_HZ; }

  advance(ticks = 1) {
    const start = this.position;
    const end = Math.min(this.replay.tickCount, start + Math.trunc(ticks));
    while (this.position < end) {
      const input = this.replay.inputs[this.inputIndex];
      this.race.step(stepSeconds, input.controls);
      this.position++;
      if (this.position === input.untilTick) this.inputIndex++;
      this.applyRecoveries();
      if (this.position % checkpointTicks === 0) {
        this.checkpoints[this.position / checkpointTicks] ??= captureRace(this.race);
      }
    }
    return this.position - start;
  }

  seek(seconds: number) { return this.seekTick(Math.round(seconds * REPLAY_RATE_HZ)); }

  seekTick(tick: number) {
    if (Number.isNaN(tick)) return this.position;
    const target = Math.max(0, Math.min(this.replay.tickCount, Math.trunc(tick)));
    const checkpoint = Math.min(this.checkpoints.length - 1, Math.floor(target / checkpointTicks));
    const checkpointTick = checkpoint * checkpointTicks;
    if (target < this.position || checkpointTick > this.position) {
      Object.assign(this.race, structuredClone(this.checkpoints[checkpoint]));
      this.position = checkpointTick;
      this.inputIndex = indexAfter(this.replay.inputs, checkpointTick, run => run.untilTick);
      this.recoveryIndex = indexAfter(this.replay.recoveries, checkpointTick, action => action.tick);
    }
    this.advance(target - this.position);
    return this.position;
  }

  private applyRecoveries() {
    const action = this.replay.recoveries[this.recoveryIndex];
    if (action?.tick !== this.position) return;
    this.recoveryIndex++;
    for (let count = 0; count < action.count; count++) this.race.recover();
  }
}
