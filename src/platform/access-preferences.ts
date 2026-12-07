export const languages = ['en', 'es', 'pt'] as const;
export type Language = typeof languages[number];
export const accessKey = 'apex-rush-accessibility-v1';
export interface AccessPreferences {
  language: Language;
  textScale: '100' | '115' | '130';
  colorblind: boolean;
  reducedFlashing: boolean;
  captions: boolean;
}

export function readPreferences(value: unknown): AccessPreferences {
  const data = (value && typeof value === 'object' ? value : {}) as Partial<AccessPreferences>;
  return {
    language: languages.find(language => language === data.language) ?? 'en',
    textScale: data.textScale === '115' || data.textScale === '130' ? data.textScale : '100',
    colorblind: data.colorblind === true,
    reducedFlashing: data.reducedFlashing === true,
    captions: data.captions === true,
  };
}

function loadPreferences() {
  try { return readPreferences(JSON.parse(localStorage.getItem(accessKey) ?? '{}')); }
  catch { return readPreferences({}); }
}

export const access = loadPreferences();

export function applyPreferences() {
  const root = document.documentElement;
  root.lang = access.language;
  root.style.setProperty('--access-scale', String(Number(access.textScale) / 100));
  root.dataset.textScale = access.textScale;
  root.toggleAttribute('data-colorblind', access.colorblind);
  root.toggleAttribute('data-reduced-flashing', access.reducedFlashing);
}

export function updatePreference(input: HTMLSelectElement | HTMLInputElement) {
  const key = input.dataset.access;
  if (!key || !Object.hasOwn(access, key)) return;
  const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input.value;
  Object.assign(access, readPreferences({...access, [key]: value}));
  applyPreferences();
  try { localStorage.setItem(accessKey, JSON.stringify(access)); } catch { /* Apply for this session. */ }
}

export function accessSettings() {
  const choices = (key: 'language' | 'textScale', items: [string, string][]) => items.map(([value,label]) =>
    `<option value="${value}" ${access[key] === value ? 'selected' : ''}>${label}</option>`).join('');
  const toggle = (key: 'colorblind' | 'reducedFlashing' | 'captions', label: string, detail: string) =>
    `<div class="setting-row"><label for="${key}">${label}<small>${detail}</small></label>
      <input id="${key}" type="checkbox" data-access="${key}" ${access[key] ? 'checked' : ''}></div>`;
  return `<div class="setting-row"><label for="language">Language</label><select data-access="language" id="language">
    ${choices('language', [['en','English'],['es','Español'],['pt','Português']])}</select></div>
    <div class="setting-row"><label for="textScale">Text size</label><select data-access="textScale" id="textScale">
    ${choices('textScale', [['100','100%'],['115','115%'],['130','130%']])}</select></div>
    ${toggle('reducedFlashing','Reduced flashing','Suppress boost flashes and animated HUD highlights.')}
    ${toggle('colorblind','Colorblind HUD','Use blue and yellow markers with patterned boost states.')}
    ${toggle('captions','Race captions','Show captions for countdown tones, boost, impacts and laps.')}`;
}
