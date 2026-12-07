import './platform/access.css';
import {applyPreferences} from './platform/access-preferences';
import {localizeTree} from './platform/i18n';
import {installMenuNavigation} from './platform/access-menu';
import {readRaceChoice} from './game/race-choice';

const featured = document.querySelector<HTMLAnchorElement>('#featured-race')!;
if (readRaceChoice()) {
  featured.firstChild!.textContent = 'Continue ';
  featured.href = 'drive.html?view=continue';
}

const help = document.querySelector<HTMLDialogElement>('#driving-help')!;
document.getElementById('help')!.addEventListener('click', () => help.showModal());
help.addEventListener('click', event => {
  if (event.target !== help) return;
  const box = help.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) help.close();
});

applyPreferences();
localizeTree(document.body);
const pollMenu = installMenuNavigation();
function menuFrame(now: number) {
  pollMenu(now);
  requestAnimationFrame(menuFrame);
}
requestAnimationFrame(menuFrame);
