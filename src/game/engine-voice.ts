import {MathUtils} from 'three';
import {vehicleAcoustics, type EngineBank, type VehicleAcousticProfile} from './vehicle-acoustics';

export type {EngineBank, VehicleAcousticProfile};
export {vehicleAcoustics};

export function shiftGear(gear: number, speed: number, carId?: string) {
  speed = Math.abs(speed);
  if (carId) {
    const p = vehicleAcoustics(carId);
    const maxGear = p.gearRatios.length;
    gear = MathUtils.clamp(Math.round(gear), 1, maxGear);
    while (gear < maxGear && p.idleRpm + speed * p.finalDrive * p.gearRatios[gear - 1] > p.upshiftRpm) gear++;
    while (gear > 1 && p.idleRpm + speed * p.finalDrive * p.gearRatios[gear - 1] < p.downshiftRpm) gear--;
    return gear;
  }
  while (gear < 7 && speed > gear * 17 + 2) gear++;
  while (gear > 1 && speed < (gear - 1) * 17 - 3) gear--;
  return gear;
}

export const ENGINE_BANKS = {
  v8f: [1000, 3000, 5000, 7000, 9000],
  v12d: [1000, 3000, 5000, 7000, 9000],
  'b-v8': [1000, 2000, 4000, 6000, 7000],
  'b-i6r': [1000, 3000, 5000, 7000, 8000],
} as const;

export function engineBank(id: string): EngineBank {
  return vehicleAcoustics(id).bank;
}

/** Adjacent RPM recordings overlap at constant power; never pitch one sample across the entire range. */
export function engineLayers(bank: EngineBank, rpm: number) {
  const points = ENGINE_BANKS[bank];
  const r = MathUtils.clamp(rpm, points[0], points[points.length - 1]);
  let lower = 0;
  while (lower < points.length - 2 && r > points[lower + 1]) lower++;
  const mix = (r - points[lower]) / (points[lower + 1] - points[lower]);
  return points.map((base, i) => ({
    rpm: base,
    rate: MathUtils.clamp(rpm / base, 0.65, 1.6),
    gain: i === lower ? Math.cos(mix * Math.PI / 2) : i === lower + 1 ? Math.sin(mix * Math.PI / 2) : 0,
  }));
}

/** Shared gear state, per-car RPM ratios, rev-limiter fuel cut, downshift blip and free revs. */
export class EngineVoice {
  gear = 1;
  shiftRemaining = 0;
  rpm = 1000;
  private car = '';
  private blipRemaining = 0;
  private limiterClock = 0;

  update(id: string, speed: number, throttle: number, dt: number, gearOverride?: number, unloaded = false) {
    dt = MathUtils.clamp(dt, 0, 0.1);
    speed = Math.abs(speed);
    throttle = MathUtils.clamp(throttle, 0, 1);
    const profile = vehicleAcoustics(id);
    const maxGear = profile.gearRatios.length;

    if (id !== this.car) {
      this.car = id;
      this.gear = shiftGear(1, speed, id);
      this.shiftRemaining = 0;
      this.blipRemaining = 0;
      this.rpm = profile.idleRpm;
    }

    const previous = this.gear;
    // Use per-car RPM-coupled shifting whenever driving normally; respect explicit override in free-rev/stationary.
    this.gear = unloaded && gearOverride !== undefined
      ? MathUtils.clamp(gearOverride, 1, maxGear)
      : shiftGear(this.gear, speed, id);

    const changed = previous !== this.gear;
    const downshift = previous > this.gear;
    if (changed) {
      this.shiftRemaining = profile.shiftCutSec;
      if (downshift && profile.downshiftBlip > 0) this.blipRemaining = 0.085;
    } else {
      this.shiftRemaining = Math.max(0, this.shiftRemaining - dt);
      this.blipRemaining = Math.max(0, this.blipRemaining - dt);
    }

    const ratio = profile.gearRatios[this.gear - 1] ?? profile.gearRatios[0];
    const bankMax = ENGINE_BANKS[profile.bank].at(-1)!;
    const redline = profile.redline;
    const blipBoost = this.blipRemaining > 0 ? profile.downshiftBlip * (this.blipRemaining / 0.085) : 0;

    const wheelRpm = profile.idleRpm + speed * profile.finalDrive * ratio + throttle * (profile.powertrain === 'ev-quad' ? 350 : 210) + blipBoost;
    const desired = unloaded
      ? profile.idleRpm + throttle * (redline - profile.idleRpm)
      : Math.min(redline * 1.015, Math.max(profile.idleRpm + throttle * 1150, wheelRpm));

    const response = profile.powertrain === 'ev-quad' ? 16 : downshift ? 20 : unloaded ? 11.5 : 11;
    this.rpm += (desired - this.rpm) * (1 - Math.exp(-dt * response));

    // Fuel-cut rev-limiter bounce at redline (combustion engines only, not EV).
    let limiterCut = false;
    if (profile.cylinders > 0 && this.rpm >= redline * 0.988 && throttle > 0.45) {
      this.limiterClock += dt * 19;
      limiterCut = Math.sin(this.limiterClock * Math.PI * 2) > 0.15;
      if (limiterCut) this.rpm = Math.max(redline * 0.962, this.rpm - dt * 2800);
    } else {
      this.limiterClock = 0;
    }

    // Map car RPM into the sample bank's native RPM domain so redline hits the top scream layer cleanly.
    const bankRpm = profile.cylinders > 0
      ? MathUtils.clamp((this.rpm / redline) * bankMax, ENGINE_BANKS[profile.bank][0], bankMax)
      : 1000;

    const cylinders = Math.max(4, profile.cylinders || 6);
    const load = profile.powertrain === 'ev-quad'
      ? 0.12 + Math.sqrt(throttle) * 0.88
      : 0.24 + Math.pow(throttle, 0.85) * 0.76;

    return {
      rpm: this.rpm,
      bankRpm,
      gear: this.gear,
      gearRatio: ratio,
      redline,
      redlineRatio: MathUtils.clamp(this.rpm / Math.max(1, redline), 0, 1.05),
      frequency: (this.rpm / 60) * (cylinders / 2),
      load,
      shift: this.shiftRemaining > 0,
      changed,
      downshift,
      limiterCut,
      profile,
    };
  }
}
