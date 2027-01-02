// Two title bar buttons that extensions can't add here: open a folder in a new
// window, and the launcher, a small panel with the tracker, whiteboard, Snow,
// Obsidian, the pet and the theme. Each presses a keybinding (keybindings.json, or
// the Coordinator extension's own), which runs the real command.
(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const STROKE = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.25,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

  const BUTTONS = [
    {
      id: 'ag-open-folder',
      label: 'Open Folder in New Window',
      keyCode: 130, key: 'F19', // ctrl+shift+alt+f19
      icon: [
        { d: 'M1.75 4.5c0-.97.78-1.75 1.75-1.75h2.3c.4 0 .78.16 1.06.44l.9.9c.28.28.66.44 1.06.44h3.68c.97 0 1.75.78 1.75 1.75v5.22c0 .97-.78 1.75-1.75 1.75h-9c-.97 0-1.75-.78-1.75-1.75z', ...STROKE },
        { d: 'M8 7.4v3.6M6.2 9.2h3.6', ...STROKE },
      ],
    },
    {
      id: 'ag-launcher',
      label: 'Workspace',
      icon: [
        { d: 'M3.4 2.4h2.400a1 1 0 0 1 1 1v2.400a1 1 0 0 1-1 1h-2.400a1 1 0 0 1-1-1v-2.400a1 1 0 0 1 1-1zM3.4 9.200h2.400a1 1 0 0 1 1 1v2.400a1 1 0 0 1-1 1h-2.400a1 1 0 0 1-1-1v-2.400a1 1 0 0 1 1-1zM10.2 9.200h2.400a1 1 0 0 1 1 1v2.400a1 1 0 0 1-1 1h-2.400a1 1 0 0 1-1-1v-2.400a1 1 0 0 1 1-1z', ...STROKE },
        { d: 'M11.4 2.100a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z', ...STROKE },
      ],
      open: (button, typed) => (panel ? closePanel() : openPanel(button, tools, typed)),
    },
  ];

  // what the launcher holds. the ones marked mine need the coordinator extension
  const TOOLS = [
    { label: 'Everything', hint: 'Ctrl+Alt+M', mine: true, keyCode: 133, key: 'F22', shift: false, icon: [
      { d: 'M2.6 4.3h10.8M2.6 8h10.8M2.6 11.7h6.6', ...STROKE },
    ] },
    { label: 'Tracker', hint: 'Ctrl+Alt+T', mine: true, keyCode: 131, key: 'F20', shift: false, icon: [
      { d: 'M2.2 6.5l3.1 1.8v5.4l-3.1-1.8z', ...STROKE, fill: 'currentColor' },
      { d: 'M7.3 11.3l1.1.65v-5.4l-3.1-1.8v1.3M10.4 9.5l1.1.65v-5.4l-3.1-1.8v1.3', ...STROKE },
    ] },
    { label: 'Whiteboard', hint: 'Ctrl+Alt+W', mine: true, keyCode: 132, key: 'F21', shift: false, icon: [
      { d: 'M1.9 11.3c2.2-6.8 6.3-9.7 7.5-7.9 1.5 2.3-5.2 8.2-3.2 9.7 1.5 1.1 3.8-3 5.9-5.9', ...STROKE },
      { d: 'M12.9 4.4a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z', fill: 'currentColor' },
    ] },
    { label: 'Snow', hint: 'Ctrl+Alt+A', mine: true, keyCode: 129, key: 'F18', shift: false, icon: [
      { d: 'M8 2.2l5.8 2.9L8 8 2.2 5.100zM2.2 8L8 10.9 13.8 8M2.2 10.900L8 13.800l5.8-2.9', ...STROKE },
    ] },
    { label: 'Obsidian', hint: 'This project\'s graph', mine: true, keyCode: 130, key: 'F19', shift: false, icon: [
      { d: 'M9.4 1.9L5.2 5.2l-.4 3.2-2 3.3 3.9 2.5 4.5-.6 2.2-4-1.3-3.3z', ...STROKE },
      { d: 'M4.8 8.4c2.3.5 3.3 2.3 1.9 5.8M4.8 8.4c2.5-1.3 4.2-3.3 4.6-6.5', ...STROKE },
    ] },
    { label: 'Pet', hint: 'Who keeps you company', mine: true, pets: true, icon: [
      { d: 'M8 7.6c-1.9 0-3.9 2.1-3.9 3.9 0 1.1.8 1.7 1.8 1.7.8 0 1.3-.4 2.1-.4s1.3.4 2.1.4c1 0 1.8-.6 1.8-1.7 0-1.8-2-3.9-3.9-3.900z', ...STROKE },
      { d: 'M3.1 6.3v.7M6.1 3.2v1M9.9 3.2v1M12.9 6.3v.7', ...STROKE, 'stroke-width': 2.3 },
    ] },
    { label: 'Theme', hint: 'White or pure black', keyCode: 129, key: 'F18', icon: [
      { d: 'M8 2.9a5.1 5.1 0 1 0 0 10.2a5.1 5.1 0 1 0 0-10.2z', ...STROKE },
      { d: 'M8 2.9a5.1 5.1 0 0 1 0 10.2z', fill: 'currentColor' },
    ] },
  ];

  // built with DOM calls: the workbench enforces trusted types, so innerHTML throws
  function makeIcon(cls, shapes) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', cls);
    svg.setAttribute('width', 16);
    svg.setAttribute('height', 16);
    svg.setAttribute('viewBox', '0 0 16 16');
    for (const shape of shapes) {
      const path = document.createElementNS(SVG, 'path');
      for (const k in shape) path.setAttribute(k, shape[k]);
      svg.appendChild(path);
    }
    return svg;
  }

  function press({ key, keyCode, ctrl = true, shift = true, alt = true }) {
    const target = document.activeElement || document.body;
    const ev = new KeyboardEvent('keydown', {
      key, code: key, ctrlKey: ctrl, shiftKey: shift, altKey: alt,
      bubbles: true, cancelable: true,
    });
    // windows resolves keybindings from keyCode, which the constructor can't set
    Object.defineProperty(ev, 'keyCode', { get: () => keyCode });
    Object.defineProperty(ev, 'which', { get: () => keyCode });
    target.dispatchEvent(ev);
  }

  const run = (spec, button, typed) => (spec.open ? spec.open(button, typed) : press(spec));

  function makeButton(spec) {
    const li = document.createElement('li');
    li.className = 'action-item ' + spec.id;
    li.setAttribute('role', 'presentation');
    const a = document.createElement('a');
    a.className = 'action-label';
    a.setAttribute('role', 'button');
    a.setAttribute('aria-label', spec.label);
    a.title = spec.label;
    a.tabIndex = 0;
    a.appendChild(makeIcon('ag-icon', spec.icon));
    // keep focus where it is so the shortcut lands in the workbench
    a.addEventListener('mousedown', e => e.preventDefault());
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); run(spec, a); });
    a.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); run(spec, a, true); }
    });
    li.appendChild(a);
    return li;
  }

  function mount() {
    const search = document.querySelector(".part.titlebar .action-item:has([aria-label='Quick Open'])");
    const bar = search ? search.parentElement
      : document.querySelector('.part.titlebar .titlebar-right .action-toolbar-container .actions-container');
    if (!bar) return;
    for (const spec of BUTTONS) {
      if (!bar.querySelector('.' + spec.id)) bar.appendChild(makeButton(spec));
    }
  }

  // the pet: who it is and what it does, for every Claude chat and Coordinator.
  // the extension keeps the choice as a picture, since pictures are all this page may load:
  // its width says who, its height says how
  const ANIMALS = [
    ['snow', 'White wolf'], ['wolf', 'Gray wolf'], ['fox', 'Fox'], ['corgi', 'Corgi'],
    ['volt', 'Volt the spark gecko'], ['polar', 'Polar bear'], ['bear', 'Brown bear'], ['panda', 'Panda'],
    ['redpanda', 'Red panda'], ['capybara', 'Capybara'], ['cat', 'Cat'], ['tiger', 'Tiger'],
    ['lion', 'Lion'], ['elephant', 'Elephant'], ['deer', 'Deer'], ['rabbit', 'Rabbit'],
    ['hedgehog', 'Hedgehog'], ['owl', 'Owl'], ['duck', 'Duckling'], ['penguin', 'Penguin'],
    ['frog', 'Frog'], ['turtle', 'Turtle'], ['axolotl', 'Axolotl'], ['whale', 'Whale'],
    ['', 'None'],
  ];
  const HABITS = ['Follows the work', 'Calm', 'Playful', 'Asleep'];
  const home = globalThis.vscode?.context?.configuration?.()?.homeDir;
  const picture = name => `vscode-file://vscode-app/${encodeURI(home.replace(/\\/g, '/')).replace(/^\//, '')}/.coordinator/pets/${name}`;

  let there = false; // the extension, once it has left its pictures
  let chosen = { animal: 0, habit: 0 };
  let panel = null;
  let catcher = null;
  let before = null; // what had the focus

  function readChoice() {
    return new Promise(done => {
      const img = new Image();
      img.onload = () => done({ animal: img.naturalWidth - 1, habit: img.naturalHeight - 1 });
      img.onerror = () => done(null);
      img.src = picture(`chosen.svg?${Date.now()}`);
    });
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function choice(cls, label, content, pick) {
    const button = el('button', cls);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(content);
    button.addEventListener('mousedown', e => e.preventDefault());
    button.addEventListener('click', e => { e.stopPropagation(); pick(); mark(); setTimeout(closePanel, 160); });
    return button;
  }

  function mark() {
    if (panel) {
      panel.querySelectorAll('.ag-animal').forEach((b, i) => b.setAttribute('aria-pressed', i === chosen.animal));
      panel.querySelectorAll('.ag-habit').forEach((b, i) => b.setAttribute('aria-pressed', i === chosen.habit));
      panel.classList.toggle('ag-nobody', chosen.animal === ANIMALS.length - 1);
    }
  }

  function tools(button) {
    const grid = el('div', 'ag-tools');
    for (const tool of TOOLS) {
      if (tool.mine && !there) continue;
      const tile = el('button', 'ag-tool');
      tile.type = 'button';
      tile.title = tool.hint;
      tile.append(makeIcon('ag-icon', tool.icon), el('span', '', tool.label));
      tile.addEventListener('mousedown', e => e.preventDefault());
      tile.addEventListener('click', async e => {
        e.stopPropagation();
        if (tool.pets) {
          chosen = (await readChoice()) ?? chosen;
          return openPanel(button, pets, !e.detail);
        }
        closePanel();
        press(tool);
      });
      grid.append(tile);
    }
    return ['Workspace', grid];
  }

  function pets() {
    const animals = el('div', 'ag-animals');
    ANIMALS.forEach(([file, label], i) => {
      const face = el('span', file ? 'ag-face' : 'ag-none', file ? '' : label);
      if (file) face.style.backgroundImage = `url("${picture(`${file}.png`)}")`;
      animals.append(choice('ag-animal', label, face, () => {
        chosen.animal = i;
        // f13 to f24 with ctrl+shift, then with shift+alt, then with all three
        press({ key: `F${13 + (i % 12)}`, keyCode: 124 + (i % 12), ctrl: i < 12 || i > 23, alt: i > 11 });
      }));
    });
    const habits = el('div', 'ag-habits');
    HABITS.forEach((label, i) => habits.append(choice('ag-habit', label, label, () => {
      chosen.habit = i;
      press({ key: `F${13 + i}`, keyCode: 124 + i, shift: false }); // ctrl+alt+f13 to f16
    })));
    return ['Pet', animals, habits];
  }

  function openPanel(button, fill, typed) {
    if (panel) closePanel();
    before = document.activeElement;
    const [name, ...parts] = fill(button);
    panel = el('div', 'ag-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', name);
    panel.tabIndex = -1;
    panel.append(...parts);
    // chats are frames of their own and keep their clicks, so an unseen sheet over them catches
    // the one that closes the panel
    catcher = el('div', 'ag-catcher');
    catcher.addEventListener('pointerdown', e => { e.preventDefault(); closePanel(); });
    catcher.addEventListener('mousedown', e => e.preventDefault());
    (document.querySelector('.monaco-workbench') ?? document.body).append(catcher, panel);
    const at = button.getBoundingClientRect();
    panel.style.top = `${at.bottom + 6}px`;
    panel.style.left = `${Math.max(8, Math.min(at.left, innerWidth - panel.offsetWidth - 8))}px`;
    panel.style.transformOrigin = `${at.left + at.width / 2 - panel.offsetLeft}px top`;
    button.setAttribute('aria-expanded', 'true');
    mark();
    const shown = panel;
    requestAnimationFrame(() => shown.classList.add('ag-in'));
    // a ring on the first tile is for those who came by keyboard
    const first = panel.querySelector('[aria-pressed="true"]') ?? panel.querySelector('button');
    (typed && first ? first : panel).focus();
    addEventListener('keydown', keys, true);
    addEventListener('blur', closePanel);
  }

  // escape closes, arrows walk by where things are, tab stays inside
  function keys(e) {
    if (!panel) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closePanel(); }
    const all = [...panel.querySelectorAll('button')];
    const now = all.indexOf(document.activeElement);
    let to = null;
    if (e.key === 'Tab') to = e.shiftKey ? all.at(now > 0 ? now - 1 : -1) : all[(now + 1) % all.length];
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!to && !way) return;
    e.preventDefault();
    e.stopPropagation();
    if (way && now < 0) to = all[0];
    else if (way) {
      const mid = b => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      const [x, y] = mid(all[now]);
      let best = Infinity;
      for (const b of all) {
        const [dx, dy] = [mid(b)[0] - x, mid(b)[1] - y];
        const along = dx * way[0] + dy * way[1];
        const off = Math.abs(dx * way[1]) + Math.abs(dy * way[0]);
        if (along > 4 && along + off * 3 < best) { best = along + off * 3; to = b; }
      }
    }
    to?.focus();
  }

  function closePanel() {
    removeEventListener('keydown', keys, true);
    removeEventListener('blur', closePanel);
    const old = [panel, catcher];
    if (panel?.contains(document.activeElement)) before?.focus();
    panel?.classList.remove('ag-in');
    panel = catcher = null;
    document.querySelector('.ag-launcher .action-label')?.setAttribute('aria-expanded', 'false');
    setTimeout(() => old.forEach(node => node?.remove()), 140);
  }

  async function findPet() {
    const now = home ? await readChoice() : null;
    if (!now) return setTimeout(findPet, 5000);
    chosen = now;
    there = true;
  }

  // sidebar nav: the count sits inside the bar instead of being cut off by its 28px buttons
  const style = document.createElement('style');
  style.textContent = `
    .monaco-workbench .part.sidebar>.header-or-footer .composite-bar .action-item.icon .badge.compact { overflow: visible !important; }
    .monaco-workbench .part.sidebar>.header-or-footer .composite-bar .action-item.icon .badge.compact .badge-content {
      top: 16px !important; right: -3px !important; height: 12px !important; min-width: 12px !important;
      line-height: 12px !important; font-size: 8px !important; padding: 0 3px !important;
    }
    .monaco-workbench .part.titlebar .action-item.ag-launcher { order: 10 !important; }
    .ag-launcher .action-label { cursor: pointer; }
    .ag-launcher svg { display: block; pointer-events: none; }
    .ag-tools { display: grid; grid-template-columns: repeat(3, 88px); gap: 4px; }
    .ag-tool { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px; height: 80px; padding: 0; border-radius: 9px; font-size: 12px !important; line-height: 16px; }
    .ag-tool svg { width: 22px; height: 22px; opacity: 0.85; }
    .ag-tool svg path[stroke] { stroke-width: 1.1; }
    .ag-tool:hover, .ag-tool:focus-visible { background: color-mix(in srgb, var(--fg) 6%, transparent); }
    .ag-panel {
      --fg: var(--vscode-foreground); --bg: var(--vscode-editor-background);
      position: fixed; z-index: 2600; padding: 8px; border-radius: 14px;
      color: var(--fg); background: color-mix(in srgb, var(--bg) 82%, transparent);
      backdrop-filter: blur(22px) saturate(1.6);
      border: 1px solid color-mix(in srgb, var(--fg) 12%, transparent);
      box-shadow: 0 1px 2px rgb(0 0 0 / 0.06), 0 12px 32px rgb(0 0 0 / 0.14);
      opacity: 0; transform: scale(0.96);
      transition: opacity 0.12s, transform 0.18s cubic-bezier(0.23, 1, 0.32, 1);
      -webkit-app-region: no-drag;
    }
    .ag-catcher { position: fixed; inset: 0; z-index: 2599; -webkit-app-region: no-drag; }
    .ag-panel.ag-in { opacity: 1; transform: none; }
    .ag-panel button {
      border: 0; margin: 0; background: none; color: inherit; font: inherit; cursor: pointer;
      transition: background-color 0.12s, box-shadow 0.12s, color 0.12s, transform 0.14s cubic-bezier(0.23, 1, 0.32, 1);
    }
    .ag-panel button:active { transform: scale(0.97); }
    .ag-panel:focus { outline: none !important; }
    .ag-panel button:focus-visible { outline: 2px solid color-mix(in srgb, var(--fg) 60%, transparent); outline-offset: 1px; }
    .ag-animals { display: grid; grid-template-columns: repeat(5, 74px); gap: 4px; }
    .ag-animal { display: flex; align-items: flex-end; justify-content: center; height: 62px; padding: 0; border-radius: 9px; overflow: hidden; }
    .ag-animal:hover { background: color-mix(in srgb, var(--fg) 5%, transparent); }
    .ag-animal[aria-pressed="true"] { background: color-mix(in srgb, var(--fg) 7%, transparent); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--fg) 75%, transparent); }
    .ag-face { width: 63px; height: 45px; margin-bottom: 4px; background: 0 0 / 63px no-repeat; image-rendering: pixelated; }
    .ag-none { align-self: center; font-size: 12px; opacity: 0.7; }
    .ag-habits { display: flex; gap: 2px; margin-top: 8px; padding-top: 8px; border-top: 1px solid color-mix(in srgb, var(--fg) 10%, transparent); transition: opacity 0.15s; }
    .ag-nobody .ag-habits { opacity: 0.4; pointer-events: none; }
    .ag-habit { flex: 1 0 auto; padding: 5px 9px !important; border-radius: 7px; font-size: 12px !important; line-height: 18px; opacity: 0.75; }
    .ag-habit:hover { opacity: 1; }
    .ag-habit[aria-pressed="true"] { opacity: 1; background: color-mix(in srgb, var(--fg) 9%, transparent); font-weight: 600 !important; }
    @media (prefers-reduced-motion: no-preference) {
      .ag-animal:hover .ag-face, .ag-animal[aria-pressed="true"] .ag-face { animation: ag-alive 3s steps(10) infinite; }
    }
    @media (prefers-reduced-motion: reduce) { .ag-panel { transform: none; transition: opacity 0.12s; } }
    @keyframes ag-alive { to { background-position-y: -480px; } }`;
  document.head.append(style);

  new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
  mount();
  findPet();
})();
