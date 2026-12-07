import {localizeTree} from '../platform/i18n';
import {codeLabel, effectiveCodes, type DriveAction, type DriveBindings} from '../game/drive-controls';
import {DrivingSchool, lessons, type Lesson} from '../game/driving-school';
import type {Difficulty} from '../game/content';

const titles: Record<Lesson, string> = {
  steer: 'Change lanes', brake: 'Brake under control', drift: 'Start a drift', nitro: 'Use nitro', jump: 'Land a jump',
};
const instructions: Record<Lesson, string> = {
  steer: 'Accelerate and steer a lane to the right.',
  brake: 'Build speed to 65 km/h, then brake to 36 km/h.',
  drift: 'Accelerate past 50 km/h. Hold Drift as you steer into a turn.',
  nitro: 'Start moving, then hold Nitro until the boost engages.',
  jump: 'You are lined up for the ramp. Accelerate, hold your line and land.',
};
const hints: Record<Lesson, string> = {
  steer: 'Use short steering inputs. Release as you reach the next lane.',
  brake: 'Release the accelerator before pressing the brake.',
  drift: 'Keep accelerating as you turn. The drift meter shows the slide.',
  nitro: 'Release the brake and keep accelerating while you boost.',
  jump: 'Aim for the middle of the ramp. Release steering as you leave the lip.',
};
const feedback: Record<Lesson, string> = {
  steer: 'You changed lanes and steered back.', brake: 'You slowed the car with the brake.',
  drift: 'Your slide earned drift points.', nitro: 'You used the nitro in your tank.', jump: 'You made a clean landing.',
};
const touchLabels: Partial<Record<DriveAction, string>> = {throttle:'GO', left:'◀', right:'▶', brake:'BRAKE', drift:'DRIFT', nitro:'⚡'};
const padLabels: Partial<Record<DriveAction, string>> = {throttle:'RT', left:'Left stick', right:'Left stick', brake:'LT', drift:'A / Cross', nitro:'B / Circle'};
const controls: Record<Lesson, DriveAction[]> = {
  steer:['throttle','left','right'], brake:['throttle','brake'], drift:['throttle','left','right','drift'],
  nitro:['throttle','nitro'], jump:['throttle','left','right'],
};
const button = (action:string, label:string) => `<button type="button" data-action="${action}">${label}</button>`;

export class SchoolPanel {
  private readonly panel = document.createElement('section');
  private previous = '';
  constructor(root: HTMLElement) {
    this.panel.className = 'school-panel';
    this.panel.setAttribute('aria-label','Driving school');
    this.panel.tabIndex = -1;
    root.querySelector('.race-ui')!.classList.add('school-hud');
    root.append(this.panel);
  }

  update(school: DrivingSchool, bindings: DriveBindings, focus = false) {
    const {lesson,phase} = school;
    this.panel.dataset.phase = phase;
    const touch = matchMedia('(pointer:coarse)').matches;
    let showPad = false;
    try { showPad = !!navigator.getGamepads?.().some(pad => pad?.connected && pad.mapping === 'standard'); } catch { /* Embedded browsers may disable gamepads. */ }
    const codes = controls[lesson].map(action=>touch ? touchLabels[action] : showPad ? padLabels[action] : codeLabel(effectiveCodes(bindings,action)[0]));
    const key = [school.index,phase === 'driving' ? 'ready' : phase,school.hint,school.firstTarget,...codes].join('|');
    if (key === this.previous) {
      if (focus) this.panel.focus({preventScroll:true});
      return;
    }
    this.previous = key;
    if (phase === 'summary') {
      this.panel.innerHTML = `<p>Driving school · Pit Loop</p><h2>Session complete</h2>
        <p role="status">${school.passed.size} / ${lessons.length} maneuvers completed</p>
        <ul>${lessons.map(item=>`<li><span>${titles[item]}</span><strong>${school.passed.has(item)?'Passed':'Skipped'}</strong></li>`).join('')}</ul>
        <div>${button('restart','Repeat school')}${button('garage','Return to garage')}</div>`;
    } else {
      const stage = school.firstTarget && lesson === 'steer' ? 'Steer left to return to the center.'
        : school.firstTarget && lesson === 'brake' ? 'Now brake to 36 km/h.' : instructions[lesson];
      const state = phase === 'passed' ? feedback[lesson] : phase === 'retry' ? 'Try the exercise again from its starting position.' : stage;
      this.panel.innerHTML = `<p>Driving school · ${school.index+1} / ${lessons.length}</p><h2>${titles[lesson]}</h2>
        <p role="status">${state}</p>
        ${phase==='ready'||phase==='driving'?`<p class="school-keys" aria-label="Driving inputs">${[...new Set(codes)].map(code=>`<kbd>${code}</kbd>`).join(' ')}</p>`:''}
        ${(phase==='retry'||school.hint)&&phase!=='passed'?`<p class="school-hint">${hints[lesson]}</p>`:''}
        <div>${phase==='passed'?button('school-next',school.index===lessons.length-1?'View summary':'Next lesson'):button('school-retry','Retry')+button('school-skip','Skip lesson')}${button('garage','Exit school')}</div>`;
    }
    localizeTree(this.panel);
    if (focus || phase === 'summary') this.panel.focus({preventScroll:true});
  }
}

export function showDifficultyTip(root:HTMLElement, difficulty:Difficulty) {
  const tip = document.createElement('aside');
  tip.className = 'school-difficulty';
  tip.innerHTML = `<h2>Suggested rival difficulty</h2><p>${difficulty==='rookie'?'A gentler pace can help you practice racing lines.':difficulty==='expert'?'Your podium finishes suggest you are ready for faster rivals.':'Try Pro for your next race.'}</p>
    <button data-action="school-difficulty" data-value="${difficulty}">Use ${difficulty[0].toUpperCase()+difficulty.slice(1)}</button>
    ${button('dismiss-difficulty','Keep current setting')}`;
  root.querySelector('.result-hero')?.append(tip);
}
