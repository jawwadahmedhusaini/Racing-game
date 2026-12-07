import en from './locales/en.json';
import es from './locales/es.json';
import pt from './locales/pt.json';
import {access, type Language} from './access-preferences';

export const catalogs: Record<Language, Record<keyof typeof en, string>> = {en, es, pt};
const sources = Object.keys(en) as (keyof typeof en)[];
const lookup = new Map(sources.map(key => [key.toLowerCase(), key]));
const patterns = sources.filter(key => key.includes('{')).map(key => {
  const parts = key.split(/(\{\w+\})/);
  const fields = parts.filter(part => part.startsWith('{'));
  const expression = parts.map(part => part.startsWith('{') ? '(.+?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
  return {key, fields, regex:new RegExp('^'+expression+'$', 'i')};
});

export function translate(text: string, locale: Language = access.language): string {
  if (locale === 'en' || !text || !/[a-z]/i.test(text)) return text;
  const value = text.trim();
  const key = lookup.get(value.toLowerCase());
  let result: string | undefined = key ? catalogs[locale][key] : undefined;
  if (!result && value.includes(' · ')) result = value.split(' · ').map(part => translate(part, locale)).join(' · ');
  if (!result) {
    for (const pattern of patterns) {
      const match = pattern.regex.exec(value);
      if (!match) continue;
      result = catalogs[locale][pattern.key];
      pattern.fields.forEach((field, i) => { result = result!.replace(field, match[i + 1]); });
      break;
    }
  }
  if (!result) return text;
  if (value.toUpperCase() === value) result = result.toLocaleUpperCase(locale);
  return text.replace(value, () => result!);
}

const originalText = new WeakMap<Node, string>();
const originalAttributes = new WeakMap<Element, Map<string,string>>();
// Templates and simulation messages share the English source keys in the JSON catalogs.
// Keep original DOM strings so changing languages does not require destroying active controls.
export function localizeTree(root: Element) {
  for (const option of root.querySelectorAll<HTMLOptionElement>('option:not([value])')) option.value = option.text;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.parentElement || node.parentElement.closest('script, style, svg, [translate="no"]')) continue;
    const source = originalText.get(node) ?? node.nodeValue ?? '';
    if (!originalText.has(node)) originalText.set(node, source);
    const value = translate(source);
    if (node.nodeValue !== value) node.nodeValue = value;
  }
  for (const el of root.querySelectorAll('[aria-label], [title], img[alt]')) {
    const saved = originalAttributes.get(el) ?? new Map<string,string>();
    for (const attr of ['aria-label', 'title', 'alt']) {
      if (!el.hasAttribute(attr)) continue;
      const source = saved.get(attr) ?? el.getAttribute(attr)!;
      saved.set(attr, source);
      el.setAttribute(attr, translate(source));
    }
    originalAttributes.set(el, saved);
  }
}
