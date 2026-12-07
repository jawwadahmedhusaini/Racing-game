type MenuCommand = 'previous' | 'next' | 'left' | 'right' | 'activate' | 'back' | 'start';
type MenuPad = Pick<Gamepad, 'buttons' | 'axes'>;

export function gamepadCommand(pad: MenuPad): MenuCommand | undefined {
  const pressed = (button: number) => pad.buttons[button]?.pressed;
  if (pressed(1)) return 'back';
  if (pressed(9)) return 'start';
  if (pressed(0)) return 'activate';
  if (pressed(12) || pad.axes[1] < -.6) return 'previous';
  if (pressed(13) || pad.axes[1] > .6) return 'next';
  if (pressed(14) || pad.axes[0] < -.6) return 'left';
  if (pressed(15) || pad.axes[0] > .6) return 'right';
}

function activeMenu() {
  return document.querySelector<HTMLElement>('.photo-mode, dialog[open]') ??
    [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ??
    document.querySelector<HTMLElement>('.school-panel:is([data-phase="passed"], [data-phase="retry"], [data-phase="summary"]), .screen, .race-loading, .title-page, .fatal');
}

function navigate(menu: HTMLElement, command: MenuCommand) {
  const buttons = [...menu.querySelectorAll<HTMLElement>('button:enabled, a[href], input:enabled, select:enabled, [tabindex="0"]')]
    .filter(element => element.getClientRects().length > 0 && !element.closest('[inert], [hidden], dialog:not([open])'));
  if (!buttons.length) return;
  const active = document.activeElement;
  const index = buttons.indexOf(active as HTMLElement);
  if (command === 'back' || command === 'start') {
    const close = menu.querySelector<HTMLElement>('[data-photo-action="exit"], [data-action="close-modal"], [data-action="resume"], [aria-label][data-action="pause"], [data-action="cancel-load"], form[method="dialog"] button, [data-action="garage"]');
    close?.click();
    return;
  }
  if (index < 0) { buttons[0].focus(); return; }
  if (active instanceof HTMLSelectElement && ['activate','left','right'].includes(command)) {
    const options = [...active.options].filter(option => !option.disabled);
    if (!options.length) return;
    const offset = command === 'left' ? -1 : 1;
    const current = options.indexOf(active.selectedOptions[0]);
    active.value = options[(current + offset + options.length) % options.length].value;
    active.dispatchEvent(new Event('change', {bubbles: true}));
  } else if (active instanceof HTMLInputElement && active.type === 'range' && (command === 'left' || command === 'right')) {
    if (command === 'left') active.stepDown(); else active.stepUp();
    active.dispatchEvent(new Event('input', {bubbles: true}));
    active.dispatchEvent(new Event('change', {bubbles: true}));
  } else if (command === 'activate') buttons[index].click();
  else {
    const offset = command === 'previous' || command === 'left' ? -1 : 1;
    buttons[(index + offset + buttons.length) % buttons.length].focus();
  }
}

export function installMenuNavigation() {
  const arrows: Record<string, MenuCommand> = {ArrowUp:'previous', ArrowDown:'next', ArrowLeft:'left', ArrowRight:'right'};
  window.addEventListener('keydown', event => {
    if (!arrows[event.key] || event.altKey || event.ctrlKey || event.metaKey) return;
    const menu = activeMenu();
    if (!menu || menu.classList.contains('race-loading') || menu.classList.contains('photo-mode')) return;
    if (event.target instanceof Element && event.target.closest('select, input[type="range"], textarea, input[type="text"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    navigate(menu, arrows[event.key]);
  }, true);

  let previous: MenuCommand | undefined;
  let repeatAt = 0;
  return (now: number) => {
    let pad: Gamepad | undefined;
    try { pad = Array.from(navigator.getGamepads?.() ?? []).find(item => item?.connected && item.mapping === 'standard') ?? undefined; }
    catch { /* Gamepad access can be disabled by the browser. */ }
    const command = pad && gamepadCommand(pad);
    const held = previous === command;
    previous = command;
    if (!command || document.hidden) return;
    const changingOption = document.activeElement instanceof HTMLSelectElement &&
      (command === 'left' || command === 'right');
    if (held && (now < repeatAt || changingOption || ['activate','back','start'].includes(command))) return;
    repeatAt = now + (held ? 170 : 420);
    const menu = activeMenu();
    if (!menu) return false;
    navigate(menu, command);
    return true;
  };
}
