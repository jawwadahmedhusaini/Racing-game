import {CARS, OPEN_GARAGE, PAINTS, type CarSpec} from '../game/content';
import {describeCar, emptyStages, garageStats, upgradePrice, upgradeStageLimit, upgradeStats, type UpgradeStat} from '../game/garage-tuning';
import {defaultLivery, liveryDecals, liveryFinishes, liveryStripes, type Livery} from '../game/livery';
import {canDriveCar, type SaveData} from '../game/storage';
import {publicUrl} from '../game/urls';
import {icon} from './icons';

const performanceLabels: Record<UpgradeStat, string> = {speed: 'Top speed', acceleration: 'Acceleration', handling: 'Handling', nitro: 'Nitro'};
const paintOptions = PAINTS.map((value, index) => ({
  value,
  label: ['Solar orange', 'Glacier blue', 'Acid yellow', 'Arctic white', 'Ultraviolet', 'Midnight'][index],
  accessible: ['orange', 'blue', 'yellow', 'white', 'purple', 'black'][index],
}));
const stripeColors = [
  {value: '#f2f1eb', label: 'Chalk'}, {value: '#15181c', label: 'Carbon'},
  {value: '#ff552b', label: 'Solar orange'}, {value: '#e7f069', label: 'Acid yellow'},
  {value: '#b8dce0', label: 'Glacier blue'},
];
const wheelColors = [
  {value: 'stock', label: 'Factory'}, {value: '#a7adb3', label: 'Silver'},
  {value: '#26272a', label: 'Graphite'}, {value: '#937044', label: 'Bronze'}, {value: '#eaebdf', label: 'Ivory'},
];
const classFilters = ['all', ...[...new Set(CARS.map(car => car.class))].sort()];
const titleCase = (value: string) => value[0].toUpperCase() + value.slice(1);
const textOptions = (values: readonly string[]) => values.map(value => ({value, label: titleCase(value)}));
const carStats = (save: SaveData, car: CarSpec) => garageStats(car, save.upgrades[car.id], save.upgradeStages[car.id]);
const statsValue = (stats: ReturnType<typeof garageStats>, stat: UpgradeStat) => Math.round(stats[stat === 'speed' ? 'topSpeed' : stat]);
const unit = (stat: UpgradeStat) => stat === 'speed' ? ' km/h' : '';
const pill = (car: CarSpec) => `<span class="pit-class">Class ${car.class}</span>`;

export type TunePage = 'livery' | 'performance';

export function garageStage(turntable: boolean) {
  return `<div class="pit-stage" aria-label="Live 3D vehicle preview">
    <button class="pit-audition school-entry" data-action="school">Driving school</button>
    <div class="pit-stage-controls">
      <span class="pit-drag-hint">Drag to rotate</span>
      <div class="pit-orbit" role="group" aria-label="Rotate car">
        <button data-action="orbit" data-value="-1" aria-label="Rotate car left">${icon('back', 17)}</button>
        <button data-action="orbit" data-value="1" aria-label="Rotate car right">${icon('arrow', 17)}</button>
        <button data-action="turntable" aria-label="Turntable" aria-pressed="${turntable}" title="Turntable">${icon('reset', 18)}</button>
        <button data-action="photo" aria-label="Photo mode" title="Photo mode">${icon('camera', 18)}</button>
      </div>
      <button class="pit-audition" data-action="rev">${icon('sound', 17)} Hear engine</button>
    </div>
  </div>`;
}

export function garageConsole(save: SaveData, car: CarSpec, raceLabel = 'Race Neon Harbor sprint') {
  const stats = carStats(save, car);
  const available = canDriveCar(save, car.id, OPEN_GARAGE);
  const {personality, recommended} = describeCar(car);
  return `<div class="pit-console">
    <div class="pit-identity">
      <p>${car.maker} ${pill(car)}</p>
      <h1 aria-label="${car.maker} ${car.name}">${car.name}</h1>
      <p class="pit-character" title="${recommended}">${personality}</p>
    </div>
    <dl class="pit-overview" aria-label="Current performance">
      <div><dt><abbr title="Performance rating">PR</abbr></dt><dd data-garage-pr>${stats.pr}</dd></div>
      <div class="pit-overview-speed"><dt>Top speed</dt><dd><span data-garage-speed>${statsValue(stats, 'speed')}</span> <small>km/h</small></dd></div>
    </dl>
    <div class="pit-actions">
      <button class="pit-secondary" data-action="vehicles" aria-haspopup="dialog">Vehicles</button>
      <button class="pit-secondary" data-action="tune" aria-haspopup="dialog">Tune</button>
      <button class="pit-secondary pit-test" data-action="test-drive" ${available?'':'disabled'}>${icon('play', 15)} Test drive</button>
      <button class="pit-primary" data-action="${available ? 'featured-race' : car.careerUnlock ? 'career' : 'buy'}" data-value="${car.id}">
        <span>${available ? raceLabel : car.careerUnlock ? 'View career unlock' : `Unlock · ${car.price.toLocaleString()} C`}</span>${icon(available ? 'arrow' : 'lock', 19)}
      </button>
    </div>
  </div>`;
}

export function updateGarageConsole(root: HTMLElement, save: SaveData, car: CarSpec) {
  const stats = carStats(save, car);
  const credits = root.querySelector('[data-credits]');
  if (credits) credits.textContent = save.credits.toLocaleString();
  const overview = root.querySelector('.pit-overview');
  const pr = overview?.querySelector('[data-garage-pr]');
  const speed = overview?.querySelector('[data-garage-speed]');
  if (pr) pr.textContent = String(stats.pr);
  if (speed) speed.textContent = String(statsValue(stats, 'speed'));
}

function sheetHeading(title: string, subtitle: string, closeLabel: string) {
  return `<div class="pit-sheet-heading"><div><h2>${title}</h2><p>${subtitle}</p></div>
    <button class="pit-sheet-close" data-action="close-modal" aria-label="${closeLabel}">${icon('close', 20)}</button></div>`;
}

function comparison(save: SaveData, car: CarSpec, candidate?: CarSpec) {
  const select = `<div class="pit-compare-select"><label for="pit-comparison">Compare to</label>
    <select id="pit-comparison" data-garage-compare>
      <option value="">Choose a car</option>${CARS.filter(option => option !== car).map(option =>
        `<option value="${option.id}" ${candidate === option ? 'selected' : ''}>${option.maker} ${option.name}</option>`).join('')}
    </select></div>`;
  if (!candidate) return select;
  const current = carStats(save, car);
  const rival = carStats(save, candidate);
  return `${select}<table class="pit-comparison" aria-label="Vehicle performance comparison">
    <thead><tr><th scope="col">Current builds</th><th scope="col">${car.name}</th><th scope="col">${candidate.name}</th></tr></thead>
    <tbody>
      <tr><th scope="row"><abbr title="Performance rating">PR</abbr></th><td>${current.pr}</td><td>${rival.pr}</td></tr>
      ${upgradeStats.map(stat => `<tr><th scope="row">${performanceLabels[stat]}</th><td>${statsValue(current, stat)}${unit(stat)}</td><td>${statsValue(rival, stat)}${unit(stat)}</td></tr>`).join('')}
    </tbody></table>`;
}

export function vehicleRoster(save: SaveData, viewed: number, filter: string, compareId: string) {
  const current = CARS[viewed];
  const compare = CARS.find(car => car.id === compareId && car !== current);
  return `${sheetHeading('Vehicles', `${CARS.filter(car=>canDriveCar(save,car.id,OPEN_GARAGE)).length} / ${CARS.length} available`, 'Close vehicles')}
    <div class="pit-sheet-content">
      <div class="pit-segments" role="group" aria-label="Vehicle class">
        ${classFilters.map(value => `<button data-action="garage-filter" data-value="${value}" aria-pressed="${filter === value}">${value === 'all' ? 'All classes' : `Class ${value}`}</button>`).join('')}
      </div>
      ${comparison(save, current, compare)}
      <div class="pit-roster">
        ${CARS.map((car, index) => {
          if (filter !== 'all' && car.class !== filter) return '';
          const available = canDriveCar(save, car.id, OPEN_GARAGE);
          return `<button class="pit-car" data-action="car" data-value="${index}"
            aria-label="View ${car.name}" aria-pressed="${index === viewed}">
            <span class="pit-car-meta">${pill(car)} <span><abbr title="Performance rating">PR</abbr> ${carStats(save, car).pr}</span></span>
            <img src="${publicUrl(`assets/garage/${car.asset ?? car.id}.webp`)}" alt="" width="150" height="64" decoding="async">
            <span class="pit-car-name"><small>${car.maker}</small><strong>${car.name}</strong></span>
            ${available ? '' : icon('lock', 13)}
          </button>`;
        }).join('')}
      </div>
    </div>`;
}

function liverySetting(label: string, field: keyof Livery, current: string, options: {value: string; label: string}[]) {
  const entries = options.some(option => option.value === current) ? options : [...options, {value: current, label: 'Custom'}];
  return `<div class="pit-livery-setting"><label for="pit-${field}">${label}</label>
    <select id="pit-${field}" data-setting="livery-${field}">${entries.map(({value, label}) =>
      `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`).join('')}</select></div>`;
}

function liveryPanel(save: SaveData, car: CarSpec) {
  const livery = save.liveries[car.id] ?? defaultLivery(save.paints[car.id] ?? car.color);
  const paints = paintOptions.some(option => option.value === car.color)
    ? paintOptions : [{value: car.color, label: 'Factory paint', accessible: 'factory'}, ...paintOptions];
  const colorName = paints.find(option => option.value.toLowerCase() === livery.color.toLowerCase())?.label ?? 'Custom paint';
  return `<div class="pit-livery">
    <div class="pit-finish"><span>Body color</span><span>${colorName}</span></div>
    <div class="pit-paints" role="group" aria-label="Paint color">${paints.map(({value, label, accessible}) =>
      `<button data-action="livery" data-value="color:${value}" aria-label="Paint ${accessible}" title="${label}"
        aria-pressed="${value.toLowerCase() === livery.color.toLowerCase()}" style="--paint:${value}"></button>`).join('')}</div>
    <div class="pit-livery-fields">
      ${liverySetting('Finish', 'finish', livery.finish, textOptions(liveryFinishes))}
      ${liverySetting('Stripe', 'stripe', livery.stripe, textOptions(liveryStripes))}
      ${liverySetting('Stripe color', 'stripeColor', livery.stripeColor, stripeColors)}
      ${liverySetting('Wheels', 'wheelColor', livery.wheelColor ?? 'stock', wheelColors)}
      ${liverySetting('Decal', 'decal', livery.decal, textOptions(liveryDecals))}
    </div>
  </div>`;
}

function performancePanel(save: SaveData, car: CarSpec) {
  const legacy = save.upgrades[car.id] ?? 0;
  const stages = save.upgradeStages[car.id] ?? emptyStages;
  const current = carStats(save, car);
  const factory = garageStats(car);
  const {recommended} = describeCar(car);
  return `<div class="pit-performance">
    <div class="pit-pr"><div><span>Factory PR</span><strong>${factory.pr}</strong></div>
      ${icon('arrow', 18)}<div><span>Current PR</span><strong>${current.pr}</strong></div></div>
    <p class="pit-build-advice">${recommended}</p>
    <div class="pit-upgrades">${upgradeStats.map(stat => {
      const stage = stages[stat] ?? 0;
      const max = stage >= upgradeStageLimit;
      const next = max ? current : garageStats(car, legacy, {...stages, [stat]: stage + 1});
      const cost = max ? 0 : upgradePrice(stat, stage);
      const costLabel = `${cost.toLocaleString()} C`;
      const statLabel = performanceLabels[stat];
      const nextStat = statsValue(next, stat);
      return `<div class="pit-upgrade-row" data-stat="${stat}">
        <div class="pit-upgrade-primary"><h3>${statLabel}</h3><div class="pit-upgrade-stages" role="img" aria-label="Stage ${stage} of ${upgradeStageLimit}">
          ${Array.from({length: upgradeStageLimit}, (_, index) => `<i class="${index < stage ? 'installed' : index === stage ? 'next' : ''}"></i>`).join('')}
        </div></div>
        <div class="pit-upgrade-delta" aria-label="Current ${statsValue(current, stat)}${unit(stat)}${max ? '' : `, next ${nextStat}${unit(stat)}`}>
          <span>${statsValue(current, stat)}${unit(stat)}</span>${max ? '' : `${icon('arrow', 13)} <strong>${nextStat}${unit(stat)}</strong>`}</div>
        <button class="pit-install" data-action="upgrade-stat" data-value="${stat}" ${max || !canDriveCar(save,car.id,OPEN_GARAGE) ? 'disabled' : ''}
          aria-label="${max ? `${statLabel} maxed` : `Install ${statLabel.toLowerCase()} stage ${stage + 1} for ${costLabel}`}">
          ${max ? 'Maxed' : `${icon('bolt', 14)} ${costLabel}`}</button>
      </div>`;
    }).join('')}</div>
  </div>`;
}

export function tuningSheet(save: SaveData, car: CarSpec, page: TunePage) {
  return `${sheetHeading('Tune', `${car.maker} ${car.name}`, 'Close tuning')}
    <div class="pit-sheet-content">
      <div class="pit-segments" role="group" aria-label="Tuning category">
        <button data-action="garage-tune-page" data-value="livery" aria-pressed="${page === 'livery'}">Livery</button>
        <button data-action="garage-tune-page" data-value="performance" aria-pressed="${page === 'performance'}">Performance</button>
      </div>
      ${page === 'livery' ? liveryPanel(save, car) : performancePanel(save, car)}
      <div class="pit-tools">
        <button data-action="rev" aria-label="Rev selected car">${icon('sound', 17)} Hear engine</button>
        <button data-action="test-drive" aria-label="Test drive selected car" ${canDriveCar(save,car.id,OPEN_GARAGE)?'':'disabled'}>${icon('play', 17)} Test drive</button>
      </div>
    </div>`;
}
