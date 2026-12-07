import './platform.css';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{outcome: string}>;
}
interface OfflineReply {
  ready?: boolean;
  bytes?: number;
  totalBytes?: number;
  error?: string;
}

const dialog = document.createElement('dialog');
dialog.id = 'platform-dialog';
dialog.setAttribute('aria-labelledby', 'platform-title');
dialog.innerHTML = `
  <form method="dialog"><h2 id="platform-title">Install &amp; offline</h2><button aria-label="Close install and offline settings">×</button></form>
  <h3>Install Apex Rush</h3>
  <p id="platform-install-info"></p>
  <button type="button" id="platform-install" hidden>Install game</button>
  <h3>Play offline</h3>
  <p>Save the cars, circuits and sound on this device for offline races.</p>
  <p id="platform-status" role="status" aria-live="polite">Checking offline availability…</p>
  <progress id="platform-progress" aria-label="Offline download progress" hidden></progress>
  <button type="button" id="platform-download" disabled>Download game</button>
  <p id="platform-update" role="status" hidden>A new version is ready. Close all Apex Rush tabs and windows, then reopen to play it.</p>`;
document.body.append(dialog);
const find = <T extends HTMLElement>(id: string) => dialog.querySelector<T>('#platform-' + id)!;
const install = find<HTMLButtonElement>('install');
const installInfo = find('install-info');
const download = find<HTMLButtonElement>('download');
const progress = find<HTMLProgressElement>('progress');
const status = find('status');
const update = find('update');
let prompt: InstallPrompt | undefined;
let registration: ServiceWorkerRegistration | undefined;
let downloading = false;

function installState() {
  const installed = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?: boolean}).standalone;
  installInfo.textContent = installed ? 'Running as an installed app.' : prompt ?
    'Add Apex Rush to your apps and launch it from your home screen.' :
    'In a supported browser, choose Install app or Add to Home Screen from the browser or Share menu.';
  install.hidden = Boolean(installed) || !prompt;
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  prompt = event as InstallPrompt;
  installState();
});
window.addEventListener('appinstalled', () => {
  prompt = undefined;
  install.hidden = true;
  installInfo.textContent = 'Apex Rush has been installed.';
});
install.onclick = async () => {
  const offer = prompt;
  if (!offer) return;
  prompt = undefined;
  try { await offer.prompt(); await offer.userChoice; }
  finally { installState(); }
};
installState();

function askWorker(action: 'status' | 'download') {
  const worker = registration?.active;
  if (!worker || downloading) return;
  const channel = new MessageChannel();
  if (action === 'download') {
    downloading = true;
    download.disabled = true;
    progress.hidden = false;
    status.textContent = 'Downloading game…';
  }
  channel.port1.onmessage = ({data}: MessageEvent<OfflineReply>) => {
    if (data.bytes !== undefined && data.totalBytes) {
      progress.max = data.totalBytes;
      progress.value = data.bytes;
      return;
    }
    channel.port1.close();
    if (action === 'status' && downloading) return;
    downloading = false;
    progress.hidden = true;
    download.disabled = Boolean(data.ready);
    download.textContent = data.ready ? 'Downloaded' : 'Download game';
    status.textContent = data.error || (data.ready ? 'Ready to race offline.' :
      `Full game download · ${((data.totalBytes ?? 0) / 1000000).toFixed(1)} MB`);
  };
  worker.postMessage(action, [channel.port2]);
}
download.onclick = () => askWorker('download');

if (import.meta.env.PROD && import.meta.env.MODE !== 'benchmark' && 'serviceWorker' in navigator && window.isSecureContext) {
  const base = new URL(import.meta.env.BASE_URL, location.href);
  void navigator.serviceWorker.register(new URL('sw.js', base), {scope: base.href, updateViaCache: 'none'}).then(async reg => {
    const showUpdate = () => { update.hidden = !reg.waiting || !reg.active; };
    const watchInstall = () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        showUpdate();
        if (worker.state === 'redundant' && !reg.active) status.textContent = 'Reconnect and reload to enable offline downloads.';
      });
    };
    reg.addEventListener('updatefound', watchInstall);
    watchInstall();
    showUpdate();
    registration = await navigator.serviceWorker.ready;
    askWorker('status');
  }).catch(() => { status.textContent = 'Offline storage is unavailable. Check your browser settings and reload.'; });
} else {
  status.textContent = 'Offline downloads are available in the release on HTTPS or localhost.';
}

document.addEventListener('click', event => {
  if (!(event.target instanceof Element) || !event.target.closest('[data-open-platform]')) return;
  dialog.showModal();
  askWorker('status');
});
// Escape closes this native dialog without also closing the game's Settings.
dialog.addEventListener('keydown', event => event.stopPropagation());

const app = document.querySelector('#app');
if (app) {
  const offerInSettings = () => {
    const credits = document.querySelector('#modal [data-action="credits"]');
    if (!credits || credits.parentElement?.querySelector('[data-open-platform]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.openPlatform = '';
    button.className = 'secondary full-width';
    button.textContent = 'Install & offline';
    credits.before(button);
  };
  const observeUI = () => {
    const ui = app.querySelector('#ui');
    if (!ui) return false;
    new MutationObserver(offerInSettings).observe(ui, {childList: true});
    offerInSettings();
    return true;
  };
  if (!observeUI()) {
    const observer = new MutationObserver(() => { if (observeUI()) observer.disconnect(); });
    observer.observe(app, {childList: true});
  }
}
