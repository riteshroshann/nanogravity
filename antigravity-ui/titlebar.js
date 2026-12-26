// Two title bar buttons that extensions can't add here: open a folder in a new
// window, and the launcher, a small panel with the tracker, whiteboard, Artifacts,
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

  // what the launcher holds. the ones marked mine need the coordinator extension.
  // each is a small solid thing seen from the same corner, with one face lit:
  // o hides what is behind it, f is the lit face, s and l are lines on it
  const TOOLS = [
    { label: 'Tracker', hint: 'Ctrl+Alt+T', mine: true, keyCode: 131, key: 'F20', shift: false, art: [
      ['o', 'M6.7 27.7L8.7 28.8L8.7 12L6.7 10.9zM18.8 3.9L20.8 5L8.7 12L6.7 10.9zM20.8 21.8L8.7 28.8L8.7 12L20.8 5z'],
      ['o', 'M12.9 31.3L14.9 32.4L14.9 15.6L12.9 14.4zM25 7.5L27 8.6L14.9 15.6L12.9 14.4zM27 25.4L14.9 32.4L14.9 15.6L27 8.6z'],
      ['o', 'M19.2 34.8L21.1 36L21.1 19.2L19.2 18zM31.2 11.1L33.2 12.2L21.1 19.2L19.2 18zM33.2 29L21.1 36L21.1 19.2L33.2 12.2z'],
      ['f', 'M33.2 29L21.1 36L21.1 19.2L33.2 12.2z'],
    ] },
    { label: 'Whiteboard', hint: 'Ctrl+Alt+W', mine: true, keyCode: 132, key: 'F21', shift: false, art: [
      ['o', 'M3 23.2L20 33L20 30.6L3 20.8zM20 11L37 20.8L20 30.6L3 20.8zM37 23.2L20 33L20 30.6L37 20.8z'],
      ['l', 'M9.1 20.8C19.4 14.8 26.1 16.6 20.9 19.9S13.9 23.6 21.2 23.2'],
      ['f', 'M21.2 23.2L21.8 18.6L28.6 7.6L31.8 9.6L25.1 20.5z'],
    ] },
    { label: 'Artifacts', hint: 'Ctrl+Alt+A', mine: true, keyCode: 129, key: 'F18', shift: false, art: [
      ['o', 'M5 27.1L20 35.8L20 34.2L5 25.5zM20 16.9L35 25.5L20 34.2L5 25.5zM35 27.1L20 35.8L20 34.2L35 25.5z'],
      ['o', 'M5 20.9L20 29.6L20 28L5 19.3zM20 10.7L35 19.3L20 28L5 19.3zM35 20.9L20 29.6L20 28L35 19.3z'],
      ['o', 'M5 14.7L20 23.4L20 21.8L5 13.1zM20 4.5L35 13.1L20 21.8L5 13.1zM35 14.7L20 23.4L20 21.8L35 13.1z'],
      ['f', 'M20 4.5L35 13.1L20 21.8L5 13.1z'],
    ] },
    { label: 'Obsidian', hint: 'This project\'s graph', mine: true, keyCode: 130, key: 'F19', shift: false, art: [
      ['o', 'M16 2.6L25 14.4L25 29.4L20.5 34L11.5 34L7 29.4L7 14.4z'],
      ['f', 'M16 2.6L20.5 19L20.5 34L11.5 34L11.5 19z'],
      ['s', 'M7 14.4L11.5 19M20.5 19L25 14.4'],
      ['o', 'M29.4 17.4L34.4 24.4L34.4 33.4L31.9 36L26.9 36L24.4 33.4L24.4 24.4z'],
      ['f', 'M29.4 17.4L31.9 27L31.9 36L26.9 36L26.9 27z'],
      ['s', 'M24.4 24.4L26.9 27M31.9 27L34.4 24.4'],
    ] },
    { label: 'Pet', hint: 'Who keeps you company', mine: true, pets: true, art: [
      ['o', 'M3 15.4L20 25.2L20 34.2L3 24.4zM20 5.6L37 15.4L20 25.2L3 15.4zM37 24.4L20 34.2L20 25.2L37 15.4z'],
      ['f', 'M15 17.1a5 2.9 0 1 0 10 0a5 2.9 0 1 0 -10 0z'],
      ['f', 'M9.3 14.7a2.5 1.45 0 1 0 5 0a2.5 1.45 0 1 0 -5 0z'],
      ['f', 'M13.9 11.8a2.7 1.55 0 1 0 5.4 0a2.7 1.55 0 1 0 -5.4 0z'],
      ['f', 'M20.7 11.8a2.7 1.55 0 1 0 5.4 0a2.7 1.55 0 1 0 -5.4 0z'],
      ['f', 'M25.7 14.7a2.5 1.45 0 1 0 5 0a2.5 1.45 0 1 0 -5 0z'],
    ] },
    { label: 'Theme', hint: 'White or pure black', keyCode: 129, key: 'F18', art: [
      ['o', 'M4 15v9.4a16 9.24 0 0 0 32 0v-9.4'],
      ['o', 'M4 15a16 9.24 0 1 0 32 0a16 9.24 0 1 0 -32 0z'],
      ['f', 'M31.31 8.47A16 9.24 0 0 1 8.69 21.53z'],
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

  function makeArt(faces) {
    const svg = makeIcon('ag-art', faces.map(([face, d]) => ({ class: `ag-${face}`, d })));
    svg.setAttribute('viewBox', '0 0 40 40');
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
      tile.append(makeArt(tool.art), el('span', '', tool.label));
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
    .ag-tools { display: grid; grid-template-columns: repeat(3, 96px); gap: 4px; }
    .ag-tool { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; height: 96px; padding: 0; border-radius: 8px; font-size: 12px !important; line-height: 16px; }
    .ag-art { width: 40px; height: 40px; transition: transform 0.2s cubic-bezier(0.23, 1, 0.32, 1); }
    .ag-art path { stroke: currentColor; stroke-width: 1.1; stroke-linecap: round; stroke-linejoin: round; fill: none; }
    .ag-art .ag-o { fill: var(--bg); }
    .ag-art .ag-f { fill: currentColor; }
    .ag-art .ag-s { stroke-width: 0.9; }
    .ag-art .ag-l { stroke-width: 1.3; }
    .ag-tool:hover .ag-art { transform: translateY(-2px); }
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
    @media (prefers-reduced-motion: reduce) { .ag-panel { transform: none; transition: opacity 0.12s; } .ag-tool .ag-art { transform: none !important; } }
    @keyframes ag-alive { to { background-position-y: -480px; } }`;
  document.head.append(style);

  new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
  mount();
  findPet();
})();
