import { Euler, MathUtils, Spherical, Vector3, type PerspectiveCamera } from 'three';
import { photoFilters, type PhotoFilter, type PhotoLensSettings } from '../game/photo-lens';
import { icon } from './icons';
import '../photo-mode.css';

type CameraMode = 'follow' | 'orbit' | 'free';
const replaySpeeds = [.25, .5, 1, 2] as const;
export type ReplaySpeed = typeof replaySpeeds[number];

interface ReplayControls {
  state: () => { time: number; duration: number; playing: boolean; speed: number };
  toggle: () => void;
  seek: (seconds: number) => void;
  speed: (rate: ReplaySpeed) => void;
}

export interface PhotoModeOptions {
  mode: 'photo' | 'replay';
  title: string;
  camera: PerspectiveCamera;
  target: () => Vector3;
  onExit: () => void;
  capture: () => HTMLCanvasElement;
  onLens: (lens: PhotoLensSettings | null) => void;
  replay?: ReplayControls;
}

const photoKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract']);
const limitAngle = (angle: number) => MathUtils.clamp(angle, -Math.PI / 2 + .05, Math.PI / 2 - .05);
const focusFromSlider = (value: number) => .5 * 500 ** (value / 100);
const focusToSlider = (distance: number) => 100 * Math.log(distance / .5) / Math.log(500);

class PhotoCamera {
  mode: CameraMode = 'follow';
  private readonly orbit = new Spherical(7, 1.27, 0);
  private readonly origin = new Vector3();
  private readonly offset = new Vector3();
  private readonly freePosition = new Vector3();
  private readonly freeRotation = new Euler(0, 0, 0, 'YXZ');
  private readonly temp = new Vector3();
  private readonly direction = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly original: { position: Vector3; rotation: Euler; up: Vector3; fov: number };
  private fieldOfView = 55;

  constructor(private readonly camera: PerspectiveCamera, private readonly target: () => Vector3, private readonly defaultMode: CameraMode) {
    this.original = { position: camera.position.clone(), rotation: camera.rotation.clone(), up: camera.up.clone(), fov: camera.fov };
    this.setMode(defaultMode);
  }

  get fov() { return this.mode === 'follow' ? this.camera.fov : this.fieldOfView; }

  setMode(mode: CameraMode) {
    if (mode === this.mode) return;
    this.fieldOfView = MathUtils.clamp(this.camera.fov, 20, 90);
    this.freePosition.copy(this.camera.position);
    this.freeRotation.setFromQuaternion(this.camera.quaternion, 'YXZ');
    if (mode === 'orbit') {
      this.offset.set(0, 0, 0);
      this.orbit.setFromVector3(this.temp.copy(this.camera.position).sub(this.target()));
      this.orbit.radius = MathUtils.clamp(this.orbit.radius, 4.5, 75);
      this.orbit.phi = MathUtils.clamp(this.orbit.phi, .09, 1.77);
    }
    this.mode = mode;
  }

  setFov(fov: number) { this.fieldOfView = MathUtils.clamp(fov, 20, 90); }

  zoom(amount: number) { this.setFov(this.fieldOfView + amount); }

  rotate(x: number, y: number) {
    if (this.mode === 'orbit') {
      this.orbit.theta -= x;
      this.orbit.phi = MathUtils.clamp(this.orbit.phi - y, .09, 1.77);
    } else if (this.mode === 'free') {
      this.freeRotation.y -= x;
      this.freeRotation.x = limitAngle(this.freeRotation.x - y);
    }
  }

  pan(x: number, y: number, forward = 0) {
    const target = this.mode === 'orbit' ? this.offset : this.freePosition;
    this.right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    target.addScaledVector(this.right, x).addScaledVector(this.up, y);
    if (this.mode === 'orbit') this.offset.clampLength(0, 80);
    else target.addScaledVector(this.camera.getWorldDirection(this.direction), forward);
  }

  drag(dx: number, dy: number, pan: boolean) {
    if (pan) {
      const scale = this.mode === 'orbit' ? this.orbit.radius * .0016 : .025;
      this.pan(-dx * scale, dy * scale);
    } else this.rotate(dx * .006, dy * .006);
  }

  apply() {
    if (this.mode === 'follow') return;
    const camera = this.camera;
    camera.up.set(0, 1, 0);
    if (this.mode === 'orbit') {
      this.origin.copy(this.target()).add(this.offset);
      camera.position.copy(this.origin).add(this.temp.setFromSpherical(this.orbit));
      camera.position.y = Math.max(camera.position.y, this.origin.y - .8);
      camera.lookAt(this.origin);
    } else {
      camera.position.copy(this.freePosition);
      camera.rotation.copy(this.freeRotation);
    }
    if (camera.fov !== this.fieldOfView) {
      camera.fov = this.fieldOfView;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  autoFocusDistance() {
    const direction = this.camera.getWorldDirection(this.direction);
    const distance = this.temp.copy(this.target()).sub(this.camera.position).dot(direction);
    return MathUtils.clamp(distance, .5, 250);
  }

  reset() {
    const mode = this.mode;
    this.restore();
    this.mode = 'follow';
    this.setMode(mode === 'follow' ? this.defaultMode : mode);
    this.apply();
  }

  restore() {
    const camera = this.camera;
    camera.position.copy(this.original.position);
    camera.rotation.copy(this.original.rotation);
    camera.up.copy(this.original.up);
    camera.fov = this.original.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}

const cameraControls = (replay: boolean) => `
  <fieldset class="photo-fieldset">
    <legend>Camera</legend>
    <div class="photo-segmented" role="group" aria-label="Camera mode">
      ${replay ? '<button type="button" data-camera="follow" aria-pressed="true">Follow</button>' : ''}
      <button type="button" data-camera="orbit" aria-pressed="${!replay}">Orbit</button>
      <button type="button" data-camera="free" aria-pressed="false">Free</button>
    </div>
    <div class="photo-range">
      <label for="photo-fov">Field of view</label><span data-value="fov" aria-hidden="true"></span>
      <input type="range" id="photo-fov" data-setting="fov" min="20" max="90" step="1">
    </div>
  </fieldset>`;

const lensControls = `
  <fieldset class="photo-fieldset">
    <legend>Lens</legend>
    <div class="photo-select"><label for="photo-focus-mode">Focus</label>
      <select id="photo-focus-mode" data-setting="focus-mode"><option value="auto">Track car</option><option value="manual">Manual</option></select>
    </div>
    <div class="photo-range" data-manual-focus hidden>
      <label for="photo-focus">Focus distance</label><span data-value="focus" aria-hidden="true"></span>
      <input type="range" id="photo-focus" data-setting="focus" min="0" max="100" step="1">
    </div>
    <div class="photo-range">
      <label for="photo-depth">Depth of field</label><span data-value="depth" aria-hidden="true">Off</span>
      <input type="range" id="photo-depth" data-setting="depth" min="0" max="100" step="1" value="0" aria-valuetext="Off">
    </div>
    <div class="photo-select"><label for="photo-filter">Filter</label>
      <select id="photo-filter" data-setting="filter">${photoFilters.map(name => `<option>${name}</option>`).join('')}</select>
    </div>
  </fieldset>`;

const timeline = `
  <footer class="photo-timeline" aria-label="Replay controls">
    <button type="button" class="photo-button photo-play" data-photo-action="play" aria-label="Play replay">${icon('play')}</button>
    <div class="photo-timeline-position">
      <label class="photo-visually-hidden" for="photo-replay-position">Replay position</label>
      <input id="photo-replay-position" type="range" data-replay-position min="0" max="0" step="0.001" value="0">
      <span class="photo-time" data-replay-time aria-hidden="true">0:00.00 / 0:00.00</span>
    </div>
    <label class="photo-select photo-speed"><span>Speed</span>
      <select data-replay-speed>${replaySpeeds.map(speed => `<option value="${speed}"${speed === 1 ? ' selected' : ''}>${speed}×</option>`).join('')}</select>
    </label>
  </footer>`;

function overlay(replay: boolean) {
  const element = document.createElement('section');
  element.className = 'photo-mode';
  element.dataset.mode = replay ? 'replay' : 'photo';
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.setAttribute('aria-labelledby', 'photo-mode-title');
  element.innerHTML = `
    <div class="photo-stage" tabindex="0" role="group" aria-label="Camera view" aria-describedby="photo-camera-help"></div>
    <div class="photo-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <header class="photo-header">
      <div class="photo-heading">${icon(replay ? 'play' : 'camera', 25)}<div>
        <h1 id="photo-mode-title">${replay ? 'Race replay' : 'Photo mode'}</h1><p data-photo-title></p>
      </div></div>
      <div class="photo-actions">
        <button type="button" class="photo-button photo-hide" data-photo-action="visibility" aria-label="Hide controls" title="Hide controls (H)">${icon('expand')}</button>
        <button type="button" class="photo-button photo-save" data-photo-action="save">${icon('camera', 17)} Save PNG</button>
        <button type="button" class="photo-button" data-photo-action="exit" title="Exit (Esc)">${icon('close', 16)} Exit</button>
      </div>
    </header>
    <aside class="photo-inspector" aria-label="Photo settings">
      ${cameraControls(replay)}${lensControls}
      <p id="photo-camera-help" class="photo-camera-help"></p>
      <button type="button" class="photo-button photo-reset" data-photo-action="reset">${icon('reset', 17)} Reset camera</button>
    </aside>
    ${replay ? timeline : ''}
    <p class="photo-status" role="status" aria-live="polite"></p>`;
  return element;
}

type Point = { x: number; y: number };

interface PhotoSession {
  options: PhotoModeOptions;
  root: HTMLElement;
  stage: HTMLElement;
  lifecycle: AbortController;
  previousFocus: HTMLElement | null;
  camera: PhotoCamera;
  lens: PhotoLensSettings;
  focusMode: 'auto' | 'manual';
  heldKeys: Set<string>;
  pointers: Map<number, Point>;
  replaySeekPointer?: number;
  lastPlayState?: boolean;
  lastTimeline?: string;
  statusTimer?: number;
}

function formatTime(seconds: number) {
  const centiseconds = Math.round(seconds * 100);
  const remainder = centiseconds % 6000;
  return `${Math.floor(centiseconds / 6000)}:${String(Math.floor(remainder / 100)).padStart(2, '0')}.${String(remainder % 100).padStart(2, '0')}`;
}

function photoFilename(title: string) {
  const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
  const now = new Date().toISOString().replace(/[:.]/g, '-');
  return `apex-rush-${slug || 'race'}-${now}.png`;
}

export class PhotoMode {
  private session?: PhotoSession;

  constructor(private readonly host: HTMLElement) {}

  get active() { return this.session !== undefined; }
  get cameraMode() { return this.session?.camera.mode; }

  open(options: PhotoModeOptions) {
    this.close();
    const root = overlay(options.mode === 'replay');
    const stage = root.querySelector<HTMLElement>('.photo-stage')!;
    const session: PhotoSession = {
      options, root, stage, lifecycle: new AbortController(),
      previousFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      camera: new PhotoCamera(options.camera, options.target, options.mode === 'replay' ? 'follow' : 'orbit'),
      lens: { filter: 'Original', focusDistance: 8, depthOfField: 0 },
      focusMode: 'auto', heldKeys: new Set(), pointers: new Map(),
    };
    this.session = session;
    root.querySelector('[data-photo-title]')!.textContent = options.title;
    this.host.append(root);
    this.bind(session);
    this.syncCameraControls(session);
    this.update(0);
    stage.focus({ preventScroll: true });
  }

  close() {
    const session = this.session;
    if (!session) return;
    this.session = undefined;
    session.lifecycle.abort();
    session.heldKeys.clear();
    session.pointers.clear();
    window.clearTimeout(session.statusTimer);
    session.camera.restore();
    session.options.onLens(null);
    session.root.remove();
    if (session.previousFocus?.isConnected) session.previousFocus.focus({ preventScroll: true });
  }

  update(dt: number) {
    const session = this.session;
    if (!session) return;
    this.moveWithKeys(session, MathUtils.clamp(dt, 0, .1));
    session.camera.apply();
    if (session.focusMode === 'auto' && session.lens.depthOfField > 0) {
      session.lens.focusDistance = session.camera.autoFocusDistance();
    }
    session.options.onLens(session.lens);
    this.syncFov(session);
    this.syncReplay(session);
  }

  private bind(session: PhotoSession) {
    const { root, stage, lifecycle } = session;
    const signal = lifecycle.signal;
    root.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>('button');
      if (!button) return;
      const mode = button.dataset.camera as CameraMode | undefined;
      if (mode) {
        session.camera.setMode(mode);
        session.camera.apply();
        this.syncCameraControls(session);
      }
      switch (button.dataset.photoAction) {
        case 'exit': session.options.onExit(); break;
        case 'visibility': this.toggleControls(session); break;
        case 'save': this.save(session, button); break;
        case 'play': session.options.replay?.toggle(); this.syncReplay(session); break;
        case 'reset': session.camera.reset(); this.syncCameraControls(session); break;
      }
    }, { signal });

    root.addEventListener('input', event => this.changeControl(session, event), { signal });
    root.querySelector('[data-replay-position]')?.addEventListener('pointerdown', event => {
      session.replaySeekPointer = (event as PointerEvent).pointerId;
    }, { signal });
    const stopSeeking = (event: PointerEvent) => {
      if (session.replaySeekPointer === event.pointerId) session.replaySeekPointer = undefined;
    };
    window.addEventListener('pointerup', stopSeeking, { signal });
    window.addEventListener('pointercancel', stopSeeking, { signal });

    stage.addEventListener('pointerdown', event => {
      if (session.camera.mode === 'follow' || (event.button !== 0 && event.button !== 2)) return;
      if (session.pointers.size >= 2) return;
      event.preventDefault();
      stage.focus({ preventScroll: true });
      stage.setPointerCapture(event.pointerId);
      session.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      stage.dataset.dragging = '';
    }, { signal });
    stage.addEventListener('pointermove', event => this.drag(session, event), { signal });
    const stopDrag = (event: PointerEvent) => {
      session.pointers.delete(event.pointerId);
      if (session.pointers.size === 0) delete stage.dataset.dragging;
    };
    stage.addEventListener('pointerup', stopDrag, { signal });
    stage.addEventListener('pointercancel', stopDrag, { signal });
    stage.addEventListener('lostpointercapture', stopDrag, { signal });
    stage.addEventListener('contextmenu', event => event.preventDefault(), { signal });
    stage.addEventListener('wheel', event => {
      if (session.camera.mode === 'follow') return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1);
      session.camera.zoom(MathUtils.clamp(delta * .034, -10, 10));
    }, { passive: false, signal });

    window.addEventListener('keydown', event => this.keyDown(session, event), { capture: true, signal });
    window.addEventListener('keyup', event => session.heldKeys.delete(event.code), { capture: true, signal });
    window.addEventListener('blur', () => {
      session.heldKeys.clear();
      session.replaySeekPointer = undefined;
      for (const id of session.pointers.keys()) if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
      session.pointers.clear();
      delete stage.dataset.dragging;
    }, { signal });
  }

  private changeControl(session: PhotoSession, event: Event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement)) return;
    const value = Number(input.value);
    switch (input.dataset.setting) {
      case 'fov': session.camera.setFov(value); break;
      case 'depth':
        session.lens.depthOfField = value / 100;
        this.setSliderText(input, value === 0 ? 'Off' : `${value}%`);
        break;
      case 'focus-mode': {
        session.focusMode = input.value === 'manual' ? 'manual' : 'auto';
        const manual = session.root.querySelector<HTMLElement>('[data-manual-focus]')!;
        manual.hidden = session.focusMode === 'auto';
        if (!manual.hidden) {
          session.lens.focusDistance = session.camera.autoFocusDistance();
          const slider = manual.querySelector<HTMLInputElement>('input')!;
          slider.value = String(Math.round(focusToSlider(session.lens.focusDistance)));
          this.setSliderText(slider, `${session.lens.focusDistance.toFixed(1)} m`);
        }
        break;
      }
      case 'focus':
        session.lens.focusDistance = focusFromSlider(value);
        this.setSliderText(input, `${session.lens.focusDistance.toFixed(1)} m`);
        break;
      case 'filter': session.lens.filter = input.value as PhotoFilter; break;
    }
    if (Object.hasOwn(input.dataset, 'replayPosition')) session.options.replay?.seek(value);
    if (input instanceof HTMLSelectElement && Object.hasOwn(input.dataset, 'replaySpeed')) {
      session.options.replay?.speed(value as ReplaySpeed);
    }
    this.update(0);
  }

  private setSliderText(input: HTMLInputElement | HTMLSelectElement, text: string) {
    const output = input.parentElement!.querySelector('[data-value]');
    if (output && output.textContent !== text) output.textContent = text;
    if (input.getAttribute('aria-valuetext') !== text) input.setAttribute('aria-valuetext', text);
  }

  private syncFov(session: PhotoSession) {
    const input = session.root.querySelector<HTMLInputElement>('[data-setting="fov"]')!;
    const fov = String(Math.round(session.camera.fov));
    if (input.value !== fov) input.value = fov;
    this.setSliderText(input, `${fov}°`);
  }

  private syncCameraControls(session: PhotoSession) {
    const { root, camera } = session;
    root.dataset.camera = camera.mode;
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-camera]')) {
      button.setAttribute('aria-pressed', String(button.dataset.camera === camera.mode));
    }
    root.querySelector<HTMLInputElement>('[data-setting="fov"]')!.disabled = camera.mode === 'follow';
    const help = root.querySelector('#photo-camera-help')!;
    const touch = matchMedia('(pointer: coarse)').matches;
    help.textContent = camera.mode === 'follow' ? 'Switch to Orbit or Free to move the camera.' : touch
      ? 'Drag to look. Use two fingers to pan or pinch to zoom.'
      : `Drag to look · Shift + drag to pan · Scroll to zoom${camera.mode === 'free' ? ' · WASD to move · Q / E to change height' : ''}`;
    this.syncFov(session);
  }

  private syncReplay(session: PhotoSession) {
    const state = session.options.replay?.state();
    if (!state) return;
    const { time, duration, playing, speed } = state;
    const { root } = session;
    const position = root.querySelector<HTMLInputElement>('[data-replay-position]')!;
    const speedSelect = root.querySelector<HTMLSelectElement>('[data-replay-speed]')!;
    const durationValue = String(duration);
    if (position.max !== durationValue) position.max = durationValue;
    if (session.replaySeekPointer === undefined) position.value = String(time);
    if (speedSelect.value !== String(speed)) speedSelect.value = String(speed);
    const timeLabel = `${formatTime(time)} / ${formatTime(duration)}`;
    if (session.lastTimeline !== timeLabel) {
      session.lastTimeline = timeLabel;
      root.querySelector('[data-replay-time]')!.textContent = timeLabel;
      position.setAttribute('aria-valuetext', timeLabel);
    }
    if (session.lastPlayState !== playing) {
      session.lastPlayState = playing;
      const button = root.querySelector<HTMLButtonElement>('[data-photo-action="play"]')!;
      button.innerHTML = icon(playing ? 'pause' : 'play');
      button.setAttribute('aria-label', playing ? 'Pause replay' : 'Play replay');
      button.title = playing ? 'Pause replay (Space)' : 'Play replay (Space)';
    }
  }

  private drag(session: PhotoSession, event: PointerEvent) {
    const point = session.pointers.get(event.pointerId);
    if (!point) return;
    const other = [...session.pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
    const dx = event.clientX - point.x;
    const dy = event.clientY - point.y;
    if (other) {
      const previousDistance = Math.hypot(point.x - other.x, point.y - other.y);
      const distance = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      session.camera.zoom((previousDistance - distance) * .12);
      session.camera.drag(dx * .5, dy * .5, true);
    } else session.camera.drag(dx, dy, event.shiftKey || event.buttons === 2);
    point.x = event.clientX;
    point.y = event.clientY;
  }

  private keyDown(session: PhotoSession, event: KeyboardEvent) {
    const { code } = event;
    const consume = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    if (code === 'Escape') {
      consume();
      if (!event.repeat) session.options.onExit();
      return;
    }
    if (code === 'Tab') {
      this.trapFocus(session, event);
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input,select,textarea,[contenteditable="true"]')) return;
    if (code === 'KeyH') {
      consume();
      if (!event.repeat) this.toggleControls(session);
    } else if (code === 'Space' && session.options.replay && !target?.closest('button,a[href]')) {
      consume();
      if (!event.repeat) session.options.replay.toggle();
    } else if (session.camera.mode !== 'follow' && (photoKeys.has(code) || code === 'ShiftLeft' || code === 'ShiftRight')) {
      if (photoKeys.has(code)) consume();
      session.heldKeys.add(code);
    }
  }

  private trapFocus(session: PhotoSession, event: KeyboardEvent) {
    const focusable = [...session.root.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),input:not(:disabled),[tabindex="0"]')]
      .filter(element => element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (!session.root.contains(active) || (event.shiftKey ? active === first : active === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  private moveWithKeys(session: PhotoSession, dt: number) {
    const { camera, heldKeys: keys } = session;
    if (keys.size === 0 || camera.mode === 'follow') return;
    const axis = (negative: string, positive: string) => Number(keys.has(positive)) - Number(keys.has(negative));
    const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const x = axis('ArrowLeft', 'ArrowRight');
    const y = axis('ArrowUp', 'ArrowDown');
    if (shift) camera.pan(x * dt * 8, -y * dt * 8);
    else camera.rotate(x * dt * 1.4, y * dt * 1.4);
    const strafe = axis('KeyA', 'KeyD');
    const travel = axis('KeyS', 'KeyW');
    const rise = axis('KeyQ', 'KeyE');
    if (camera.mode === 'free') camera.pan(strafe * dt * 12, rise * dt * 12, travel * dt * 12);
    else camera.pan(strafe * dt * 8, (travel + rise) * dt * 8);
    const zoom = Number(keys.has('Minus') || keys.has('NumpadSubtract')) - Number(keys.has('Equal') || keys.has('NumpadAdd'));
    if (zoom) camera.zoom(dt * zoom * 36);
  }

  private toggleControls(session: PhotoSession) {
    const { root } = session;
    const hidden = root.toggleAttribute('data-controls-hidden');
    const button = root.querySelector<HTMLButtonElement>('[data-photo-action="visibility"]')!;
    const label = hidden ? 'Show controls' : 'Hide controls';
    button.setAttribute('aria-label', label);
    button.title = `${label} (H)`;
    if (hidden && document.activeElement !== session.stage) button.focus({ preventScroll: true });
  }

  private status(session: PhotoSession, message: string) {
    const output = session.root.querySelector('.photo-status')!;
    output.textContent = message;
    window.clearTimeout(session.statusTimer);
    session.statusTimer = window.setTimeout(() => { output.textContent = ''; }, 3500);
  }

  private save(session: PhotoSession, button: HTMLButtonElement) {
    button.disabled = true;
    const failure = () => {
      button.disabled = false;
      this.status(session, 'The PNG could not be saved. Try again.');
    };
    try {
      this.update(0);
      const canvas = session.options.capture();
      if (!canvas.width || !canvas.height) { failure(); return; }
      canvas.toBlob(blob => {
        if (!blob?.size) { failure(); return; }
        let url: string;
        try {
          url = URL.createObjectURL(blob);
          const download = document.createElement('a');
          download.href = url;
          download.download = photoFilename(session.options.title);
          document.body.append(download);
          try { download.click(); } finally { download.remove(); }
          button.disabled = false;
          if (this.session === session) this.status(session, 'PNG download started.');
        } catch {
          failure();
        } finally {
          if (url!) window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
        }
      }, 'image/png');
    } catch {
      failure();
    }
  }
}
