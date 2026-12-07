import manifest from './credits.json';
import personalEdition from './private-credits.json';
import { PUBLIC_PREVIEW } from '../game/content';
import { publicUrl } from '../game/urls';

const escape = (text:string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function assetCredits(){
  const entries = PUBLIC_PREVIEW ? manifest : [...manifest, ...personalEdition];
  return entries.map(item => {
    const terms = item.name === 'Car Concept'
      ? '<a href="'+publicUrl('licenses/CC-BY-4.0.txt')+'" target="_blank" rel="noopener">CC BY 4.0</a>'
      : escape(item.license);
    const details = item.file ? ' <a href="'+publicUrl('licenses/'+encodeURIComponent(item.file))+'" target="_blank" rel="noopener">Credits and terms</a>.' : '';
    return '<p><b>'+escape(item.name)+'</b> — '+escape(item.by)+'. '+terms+'. '+escape(item.notes)+details+'</p>';
  }).join('');
}
