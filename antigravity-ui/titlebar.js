// Title bar buttons that extensions can't add here: open a folder in a new
// window, and flip between the light theme and Glacier OLED. Each button
// presses a keybinding from keybindings.json, which runs the real command.
(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const STROKE = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.25,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

  const BUTTONS = [
    {
      id: 'ag-open-folder',
      label: 'Open Folder in New Window',
      keyCode: 130, key: 'F19', // ctrl+shift+alt+f19
      icons: [{ cls: 'ag-icon', shapes: [
        { d: 'M1.75 4.5c0-.97.78-1.75 1.75-1.75h2.3c.4 0 .78.16 1.06.44l.9.9c.28.28.66.44 1.06.44h3.68c.97 0 1.75.78 1.75 1.75v5.22c0 .97-.78 1.75-1.75 1.75h-9c-.97 0-1.75-.78-1.75-1.75z', ...STROKE },
        { d: 'M8 7.4v3.6M6.2 9.2h3.6', ...STROKE },
      ] }],
    },
    {
      id: 'ag-toggle-theme',
      label: 'Switch Light / Dark Theme',
      keyCode: 129, key: 'F18', // ctrl+shift+alt+f18
      icons: [
        { cls: 'ag-icon ag-moon', shapes: [
          { d: 'M13.1 9.7A5.35 5.35 0 1 1 6.3 2.9a4.2 4.2 0 0 0 6.8 6.8z', ...STROKE },
        ] },
        { cls: 'ag-icon ag-sun', shapes: [
          { d: 'M8 5.4a2.6 2.6 0 1 0 0 5.2a2.6 2.6 0 1 0 0-5.2z', ...STROKE },
          { d: 'M8 1.9v1.2M8 12.9v1.2M1.9 8h1.2M12.9 8h1.2M3.7 3.7l.85.85M11.45 11.45l.85.85M3.7 12.3l.85-.85M11.45 4.55l.85-.85', ...STROKE },
        ] },
      ],
    },
  ];

  // built with DOM calls: the workbench enforces trusted types, so innerHTML throws
  function makeIcon({ cls, shapes }) {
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

  function press({ key, keyCode }) {
    const target = document.activeElement || document.body;
    const ev = new KeyboardEvent('keydown', {
      key, code: key, ctrlKey: true, shiftKey: true, altKey: true,
      bubbles: true, cancelable: true,
    });
    // windows resolves keybindings from keyCode, which the constructor can't set
    Object.defineProperty(ev, 'keyCode', { get: () => keyCode });
    Object.defineProperty(ev, 'which', { get: () => keyCode });
    target.dispatchEvent(ev);
  }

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
    for (const icon of spec.icons) a.appendChild(makeIcon(icon));
    // keep focus where it is so the shortcut lands in the workbench
    a.addEventListener('mousedown', e => e.preventDefault());
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); press(spec); });
    a.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(spec); }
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

  new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
  mount();
})();
