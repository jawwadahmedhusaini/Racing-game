import {MathUtils, PerspectiveCamera, Vector3} from 'three';
import {groundSpeed} from './contact';
import {rampHeight} from './ramp';
import type {Driver} from './simulation';
import type {Track, TrackSample} from './track';

export interface RaceCameraOptions {
  contact?:number;
  /** Normalized progress. Supply only while the corresponding shot is active. */
  intro?: number;
  finish?: number;
  /** Positions and direction in world space. */
  bonnet?: Vector3;
  cockpit?: Vector3;
  bumper?: Vector3;
  bodyForward?: Vector3;
  /** Hold rearward view to check chasing rivals. */
  lookBack?: boolean;
  /** 0..1 transient upshift kick impulse. */
  shiftKick?: number;
}

const _roadOffset = new Vector3();

function keepLensInsideRoad(point: Vector3, track: Track, distance: number, sample: TrackSample, clearance: number, driverLateral:number) {
  // Project the final lens onto the nearby road in plan view. This works for chase,
  // mounted, and orbiting views, including when smoothing or shake shifts the lens.
  for (let i = 0; i < 2; i++) {
    _roadOffset.copy(point).sub(sample.position);
    _roadOffset.y = 0;
    distance += _roadOffset.dot(sample.tangent) / (1 - sample.tangent.y ** 2);
    sample = track.sample(distance);
  }
  const side = _roadOffset.copy(point).sub(sample.position).dot(sample.right);
  const branch=!!track.shortcut&&driverLateral*track.shortcut.side>track.width/2;
  const road=track.laneBounds(distance,branch);
  const lateral = MathUtils.clamp(side,road.left+.9,road.right-.9);
  point.addScaledVector(sample.right, lateral - side);
  point.y = Math.max(point.y, sample.position.y + rampHeight(track, distance, lateral) + clearance);
}

/** Stateful race camera. The driver and car transforms are read-only inputs. */
export class RaceCamera {
  focus = new Vector3();
  lastPosition = new Vector3();
  forward = new Vector3(0, 0, 1);
  initialized = false;
  acceleration = 0;
  compression = 0;
  roll = 0;
  boost = 0;
  driftSwing = 0;
  headLook = 0;
  private lens = new Vector3();
  private mounted = false;
  private reducedMotion = false;
  private wasLookBack = false;
  private readonly _heading = new Vector3();
  private readonly _right = new Vector3();
  private readonly _desired = new Vector3();
  private readonly _focus = new Vector3();
  private readonly _travel = new Vector3();
  private readonly _orbit = new Vector3();
  private readonly _hero = new Vector3();
  private readonly _lookDir = new Vector3();
  private readonly _bodyRight = new Vector3();

  reset() {
    this.initialized = false;
    this.acceleration = this.compression = this.roll = this.boost = this.driftSwing = this.headLook = 0;
    this.wasLookBack = false;
  }

  update(camera: PerspectiveCamera, track: Track, driver: Driver, position: Vector3, dt: number, time: number,
    mode: number, moving: boolean, reducedMotion = false, options: RaceCameraOptions = {}) {
    dt = MathUtils.clamp(dt, 0, .1);
    const blend = (rate: number) => 1 - Math.exp(-rate * dt);
    const road = track.sample(driver.distance);
    const yaw = road.yaw + driver.heading;
    const speed = groundSpeed(driver);
    const reverse = driver.speed < -.1;
    const lookBack = !!options.lookBack && options.intro === undefined && options.finish === undefined;
    const heading = this._heading.set(Math.sin(yaw), road.tangent.y, Math.cos(yaw)).normalize();
    const reset = !this.initialized || position.distanceToSquared(this.lastPosition) > 2500;
    const motionStopped = reducedMotion && !this.reducedMotion;
    if (reset || motionStopped) this.forward.copy(heading);
    else if (moving) this.forward.lerp(heading, blend(reverse ? 10 : Math.abs(driver.drift) > .1 ? 4.2 : 8)).normalize();

    this.acceleration = MathUtils.lerp(this.acceleration, MathUtils.clamp(moving ? driver.acceleration : 0, -40, 35), blend(5.5));
    this.compression = MathUtils.lerp(this.compression, Math.max(0, moving ? driver.landingImpact : 0), blend(16));
    const energy = reducedMotion ? 0 : 1;
    const shiftKick = moving && !reducedMotion ? MathUtils.clamp(options.shiftKick ?? 0, 0, 1) : 0;
    const boost = moving && !reverse && !reducedMotion ? (driver.boost === 2 ? 1 : driver.boost===3?.76:driver.boost ? .58 : 0) : 0;
    this.boost = reducedMotion ? 0 : MathUtils.lerp(this.boost, boost, blend(boost > this.boost ? 7 : 4));
    this.driftSwing = reset || reducedMotion ? 0 : MathUtils.lerp(this.driftSwing, moving && !reverse ? driver.drift : 0, blend(4.6));
    const targetHeadLook = moving && !reducedMotion && !lookBack && !reverse
      ? MathUtils.clamp(driver.steer * .11 + driver.drift * .14, -.18, .18) : 0;
    this.headLook = reset || reducedMotion ? 0 : MathUtils.lerp(this.headLook, targetHeadLook, blend(8));

    const braking = Math.max(0, -this.acceleration) * .025 * energy;
    const right = this._right.set(-this.forward.z, 0, this.forward.x).normalize();
    const bonnet = mode === 3;
    const cockpit = mode === 4;
    const bumper = mode === 5;
    const mounted = bonnet || cockpit || bumper;
    const bodyForward = options.bodyForward?.lengthSq() ? options.bodyForward : heading;
    const desired = this._desired;
    const focus = this._focus;
    let fov: number;

    if (mounted) {
      const socket = bonnet ? options.bonnet : cockpit ? options.cockpit : options.bumper;
      if (socket) desired.copy(socket);
      else {
        desired.copy(position).addScaledVector(heading, bonnet ? 1.3 : bumper ? 2.45 : -.35);
        desired.y += bonnet ? 1.18 : bumper ? .52 : 1.38;
      }
      const lookDir = this._lookDir.copy(bodyForward);
      if (lookBack) lookDir.negate();
      else if ((bonnet || cockpit) && Math.abs(this.headLook) > 1e-4) {
        const bodyRight = this._bodyRight.set(-bodyForward.z, 0, bodyForward.x).normalize();
        lookDir.addScaledVector(bodyRight, this.headLook).normalize();
      }
      focus.copy(desired).addScaledVector(lookDir, 25);
      fov = bonnet ? 60 : bumper ? 64 : 55;
      if (!reducedMotion && !reverse) fov += Math.min(bumper ? 8 : 5, speed * (bumper ? .09 : .07));
    } else {
      const chase = reverse ? 11 : mode === 1 ? 5.7 : mode === 2 ? 11 : 7.4;
      const height = reverse ? 5.5 : mode === 1 ? 1.65 : mode === 2 ? 5.1 : 2.65;
      const accelPullback = energy * (Math.max(0, this.acceleration) * .022 + shiftKick * .24);
      const distance = chase + speed * .009 + accelPullback + this.boost * .78 - braking * .55;
      if (lookBack) {
        desired.copy(position).addScaledVector(this.forward, chase * .92);
        desired.y += height * .92;
        focus.copy(position).addScaledVector(this.forward, -22);
        focus.y += .75;
        fov = reducedMotion ? 58 : 58 + Math.min(8, speed * .08);
      } else {
        // Outward drift swing frames the sliding flank while keeping focus pulled toward the apex.
        const driftLateral = energy * (driver.drift * .65 - this.driftSwing * 1.15);
        desired.copy(position).addScaledVector(this.forward, -distance).addScaledVector(right, driftLateral);
        desired.y += height - energy * this.compression * .54 + braking * .22 + (driver.airborne > 0 ? .25 : 0);
        const lookAhead = reverse ? 1 : 12 + speed * .065;
        focus.copy(position).addScaledVector(heading, lookAhead);
        if (!reverse) {
          const ahead = track.sample(driver.distance + lookAhead);
          focus.lerp(ahead.position.addScaledVector(ahead.right, driver.lateral), .26 * energy);
        }
        focus.addScaledVector(right, energy * (driver.drift * 1.55 + this.driftSwing * .45));
        focus.y += .6 - braking * .18;
        fov = reverse ? 55 : reducedMotion ? 58 : 55 + Math.min(11, speed * .12) + shiftKick * .65;
      }
    }
    if (!reducedMotion && !reverse && !lookBack) fov = MathUtils.lerp(fov - braking * 1.15, 75, this.boost);

    if (reset || motionStopped || mounted || this.mounted || lookBack !== this.wasLookBack) {
      this.lens.copy(desired);
      this.focus.copy(focus);
    } else {
      // Use measured displacement to follow the car without creeping when physics pauses.
      if (moving) {
        const travel = this._travel.copy(position).sub(this.lastPosition);
        this.lens.add(travel);
        this.focus.add(travel);
      }
      this.lens.lerp(desired, blend(8));
      this.focus.lerp(focus, blend(7));
    }

    desired.copy(this.lens);
    focus.copy(this.focus);
    const intro = reducedMotion ? undefined : options.intro;
    const finish = reducedMotion ? undefined : options.finish;
    let cinematic = 0;
    if (intro !== undefined || finish !== undefined) {
      const finishing = finish !== undefined;
      const progress = MathUtils.clamp(finish ?? intro ?? 0, 0, 1);
      cinematic = finishing ? MathUtils.smoothstep(progress, 0, .35) : 1 - MathUtils.smoothstep(progress, .38, 1);
      const sweep = finishing ? MathUtils.smoothstep(progress, 0, 1) : MathUtils.smoothstep(progress, 0, .88);
      const angle = finishing ? MathUtils.lerp(2.4, .76, sweep) : MathUtils.lerp(.76, 2.5, sweep);
      const orbit = this._orbit.copy(position)
        .addScaledVector(road.tangent, Math.cos(angle) * 7.2)
        .addScaledVector(road.right, Math.sin(angle) * 6.1);
      orbit.y += finishing ? 2.85 - progress * .65 : 2.2 + progress * 1.45;
      desired.lerp(orbit, cinematic);
      const hero = this._hero.copy(position).addScaledVector(road.tangent, .6);
      hero.y += .8;
      focus.lerp(hero, cinematic);
      fov = MathUtils.lerp(fov, finishing ? 54 : 51, cinematic);
    }

    if(!reducedMotion)fov-=3.5*(options.contact??0);
    // Apply shake only to the rendered pose so it never feeds back into damping.
    const aeroBuffet = moving && speed > 75 && !mounted ? MathUtils.clamp((speed - 75) / 45, 0, 1) * .014 : 0;
    const curbShake = moving ? (driver.curbRumble ?? 0) * (mounted ? .012 : .022) : 0;
    const impactShake = moving ? driver.collision * Math.min(1, .30 + driver.impact * 1.45) * .085 : 0;
    const shake = moving ? energy * (1 - cinematic) * Math.max(impactShake, this.boost * .024, aeroBuffet, curbShake) : 0;
    camera.position.copy(desired).addScaledVector(right, Math.sin(time * 57) * shake + Math.sin(time * 113) * aeroBuffet * .5 * energy * (1 - cinematic));
    camera.position.y += Math.cos(time * 71) * shake * .6 + Math.cos(time * 97) * curbShake * .45 * energy * (1 - cinematic);
    const clearance = mounted ? MathUtils.lerp(.45, 1.1, cinematic) : 1.1;
    keepLensInsideRoad(camera.position, track, driver.distance, road, clearance,driver.lateral);
    if (mounted && cinematic === 0) {
      const lookDir = this._lookDir.copy(bodyForward);
      if (lookBack) lookDir.negate();
      else if ((bonnet || cockpit) && Math.abs(this.headLook) > 1e-4) {
        const bodyRight = this._bodyRight.set(-bodyForward.z, 0, bodyForward.x).normalize();
        lookDir.addScaledVector(bodyRight, this.headLook).normalize();
      }
      focus.copy(camera.position).addScaledVector(lookDir, 25);
    }
    camera.lookAt(focus);
    const roll = energy * (1 - cinematic) * (lookBack ? 0 : MathUtils.clamp(-driver.drift * .018 - driver.yawVelocity * .009, -.025, .025));
    this.roll = reducedMotion ? 0 : MathUtils.lerp(this.roll, roll, blend(5));
    camera.rotateZ(this.roll);
    const nextFov = reset || reducedMotion ? fov : MathUtils.lerp(camera.fov, fov, blend(4));
    if (camera.fov !== nextFov) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
    this.initialized = true;
    this.mounted = mounted;
    this.reducedMotion = reducedMotion;
    this.wasLookBack = lookBack;
    this.lastPosition.copy(position);
  }
}
