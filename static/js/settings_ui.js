/* settings_ui.js - Einstellungsfenster im neuen Look (2026-12-12)
   Baut #settings-overlay in drei Reiter um (Allgemein / Brett / Darstellung) und
   ersetzt die Auswahllisten durch Bild-Auswahlen (Flaggen, Rahmen, Feldfarben,
   Figuren). Die Original-Elemente bleiben mit ihren IDs im DOM und sind die
   Quelle der Wahrheit: ein Klick setzt select.value und loest "change" aus, also
   laufen die Handler in app.js unveraendert weiter.
   Neu und rein im Frontend: Akzentfarbe (--brass), Hintergrundmuster in den
   Brettfarben, Animationen an/aus. Gespeichert in localStorage (ui.*). */
(function () {
  'use strict';
  var VS = '︎';
  var KEY = { accent: 'ui.accent', bg: 'ui.bgPattern', anim: 'ui.anim', tab: 'ui.setTab' };

  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* privat */ } }
  function $(id) { return document.getElementById(id); }
  function mk(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function fire(sel) {
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /* ---------------------------------------------------------------- Farben */
  // Feldfarben bekannter Lichess-Bretter [hell, dunkel]
  var BOARD = {
    brown: ['#f0d9b5', '#b58863'], blue: ['#dee3e6', '#8ca2ad'], blue2: ['#97b2c7', '#546f82'],
    blue3: ['#d9e0e6', '#315991'], 'blue-marble': ['#eae6dd', '#7c7f87'], canvas: ['#d7daeb', '#547388'],
    green: ['#ffffdd', '#86a666'], 'green-plastic': ['#f2f9bb', '#59935d'], grey: ['#b9b9b9', '#8c8c8c'],
    horsey: ['#f0d9b5', '#946f51'], ic: ['#ececec', '#c1c18e'], leather: ['#d1d1c1', '#c28e16'],
    maple: ['#e8ceab', '#bc7944'], maple2: ['#e2c89f', '#996633'], marble: ['#93ab91', '#4f644e'],
    metal: ['#c9c9c9', '#727272'], newspaper: ['#f2f2f2', '#828282'], olive: ['#b8b19f', '#6d6655'],
    pink: ['#f1f1c9', '#f07272'], purple: ['#9f90b0', '#7d4a8d'], 'purple-diag': ['#e5daf0', '#957ab0'],
    wood: ['#d8a45b', '#9b4d0f'], wood2: ['#a38b5d', '#6c5017'], wood3: ['#d0ceca', '#755839'],
    wood4: ['#caaf7d', '#7b5330']
  };
  var ALIAS = {
    braun: 'brown', blau: 'blue', 'grün': 'green', gruen: 'green', grau: 'grey', gray: 'grey',
    lila: 'purple', violett: 'purple', holz: 'wood', ahorn: 'maple', leder: 'leather',
    metall: 'metal', marmor: 'marble', zeitung: 'newspaper', rosa: 'pink', oliv: 'olive'
  };
  function boardColors(opt) {
    if (!opt) return null;
    var cands = [String(opt.value || '').toLowerCase().trim(), String(opt.textContent || '').toLowerCase().trim()];
    var i, k;
    for (i = 0; i < cands.length; i++) {
      if (BOARD[cands[i]]) return BOARD[cands[i]];
      if (ALIAS[cands[i]]) return BOARD[ALIAS[cands[i]]];
    }
    for (i = 0; i < cands.length; i++) {           // Teiltreffer, z. B. "Braun (Lichess)"
      for (k in ALIAS) if (cands[i].indexOf(k) >= 0) return BOARD[ALIAS[k]];
      for (k in BOARD) if (cands[i].indexOf(k) >= 0) return BOARD[k];
    }
    return null;
  }
  function hex2rgb(h) { h = h.replace('#', ''); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function mix(a, b, t) {
    var x = hex2rgb(a), y = hex2rgb(b);
    return '#' + x.map(function (v, i) { return ('0' + Math.round(v + (y[i] - v) * t).toString(16)).slice(-2); }).join('');
  }
  function lum(h) { var c = hex2rgb(h).map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
  // Akzent aus dem Brett: dunkles Feld leicht aufgehellt, mindestens so hell, dass es auf dunklem Grund traegt
  function accentFromBoard(c) {
    var a = mix(c[1], c[0], .3), n = 0;
    while (lum(a) < .3 && n < 8) { a = mix(a, '#ffffff', .12); n++; }
    return a;
  }
  var DEFAULT_BOARD = BOARD.brown;

  var ACCENTS = [
    { v: 'brass', label: 'Messing', color: '#e0a458' },
    { v: 'board', label: 'Vom Brett', color: null },
    { v: 'green', label: 'Grün', color: '#7fa650' },
    { v: 'neutral', label: 'Neutral', color: '#c9c6c0' }
  ];

  var FLAGS = {
    de: '<rect width="22" height="5" fill="#000"/><rect y="5" width="22" height="5" fill="#dd0000"/><rect y="10" width="22" height="5" fill="#ffce00"/>',
    en: '<rect width="22" height="15" fill="#012169"/><path d="M0 0L22 15M22 0L0 15" stroke="#fff" stroke-width="3"/><path d="M0 0L22 15M22 0L0 15" stroke="#c8102e" stroke-width="1.2"/><path d="M11 0V15M0 7.5H22" stroke="#fff" stroke-width="4.5"/><path d="M11 0V15M0 7.5H22" stroke="#c8102e" stroke-width="2.6"/>',
    fr: '<rect width="22" height="15" fill="#fff"/><rect width="7.3" height="15" fill="#002395"/><rect x="14.7" width="7.3" height="15" fill="#ed2939"/>',
    es: '<rect width="22" height="15" fill="#aa151b"/><rect y="3.75" width="22" height="7.5" fill="#f1bf00"/>',
    it: '<rect width="22" height="15" fill="#fff"/><rect width="7.3" height="15" fill="#009246"/><rect x="14.7" width="7.3" height="15" fill="#ce2b37"/>',
    nl: '<rect width="22" height="5" fill="#ae1c28"/><rect y="5" width="22" height="5" fill="#fff"/><rect y="10" width="22" height="5" fill="#21468b"/>',
    pl: '<rect width="22" height="7.5" fill="#fff"/><rect y="7.5" width="22" height="7.5" fill="#dc143c"/>'
  };
  function flagSvg(code) {
    var c = String(code || '').toLowerCase().slice(0, 2);
    if (!FLAGS[c]) return '<span class="set-flag-code">' + c.toUpperCase() + '</span>';
    return '<svg viewBox="0 0 22 15" aria-hidden="true">' + FLAGS[c] + '</svg>';
  }

  var GEAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';

  /* ------------------------------------------------ globale Wirkung (sofort) */
  function currentBoard() {
    var sel = $('board-theme');
    var c = sel && sel.selectedIndex >= 0 ? boardColors(sel.options[sel.selectedIndex]) : null;
    return c || DEFAULT_BOARD;
  }
  function applyLook() {
    var root = document.documentElement, body = document.body;
    if (!body) return;
    var c = currentBoard();
    root.style.setProperty('--bgp-l', c[0]);
    root.style.setProperty('--bgp-d', c[1]);
    var acc = lsGet(KEY.accent, 'brass'), col = null;
    if (acc === 'board') col = accentFromBoard(c);
    else ACCENTS.forEach(function (a) { if (a.v === acc && a.v !== 'brass') col = a.color; });
    if (col) root.style.setProperty('--brass', col); else root.style.removeProperty('--brass');
    root.style.setProperty('--accent-board', accentFromBoard(c));
    var bg = lsGet(KEY.bg, 'off');
    body.classList.toggle('bgp-subtle', bg === 'subtle');
    body.classList.toggle('bgp-visible', bg === 'visible');
    body.classList.toggle('ui-noanim', lsGet(KEY.anim, 'on') === 'off');
  }

  /* -------------------------------------------------------- Bild-Auswahlen */
  var pickers = [];
  function makePicker(sel, kind) {
    var wrap = mk('div', 'set-pick set-pick-' + kind);
    wrap.setAttribute('role', 'listbox');
    var p = { sel: sel, kind: kind, el: wrap, sig: '' };
    pickers.push(p);
    buildPicker(p);
    new MutationObserver(function () { buildPicker(p); }).observe(sel, { childList: true, subtree: true });
    sel.addEventListener('change', syncAll);
    return wrap;
  }
  function optContent(kind, o) {
    var name = (o.textContent || o.value || '').trim();
    var nm = '<span class="nm">' + name.replace(/</g, '&lt;') + '</span>';
    if (kind === 'board') {
      var c = boardColors(o);
      if (!c) return '<span class="sw-board unknown"><i></i><i></i><i></i><i></i></span>' + nm;
      return '<span class="sw-board" style="--l:' + c[0] + ';--d:' + c[1] + '"><i></i><i></i><i></i><i></i></span>' + nm;
    }
    if (kind === 'frame') {
      return '<span class="sw-frame" data-v="' + String(o.value).replace(/"/g, '') + '"><span class="sw-board"><i></i><i></i><i></i><i></i></span></span>' + nm;
    }
    if (kind === 'piece') {
      var v = encodeURIComponent(o.value);
      // Assets 1: freie Saetze liegen lokal, nur die uebrigen kommen aus dem Netz
      var bild = (window.__ptFreieFiguren || []).indexOf(o.value) >= 0 ? '/pieces/' + v + '/wN.svg'
        : 'https://cdn.jsdelivr.net/gh/lichess-org/lila@3780969d3963b849001e09d28c403aa509d0464c/public/piece/' + v + '/wN.svg';
      return '<span class="sw-piece"><img alt="" loading="lazy" src="' + bild + '"' +
        ' data-alt="/pieces/' + v + '/wN.svg"><b class="fb">&#9822;' + VS + '</b></span>' + nm;
    }
    return nm;
  }
  function buildPicker(p) {
    var opts = Array.prototype.slice.call(p.sel.options);
    var sig = opts.map(function (o) { return o.value + '|' + o.textContent; }).join(';');
    if (sig === p.sig) { syncAll(); return; }
    p.sig = sig;
    p.el.innerHTML = '';
    opts.forEach(function (o) {
      if (o.disabled) return;
      var b = mk('button', 'set-opt', optContent(p.kind, o));
      b.type = 'button';
      b.dataset.value = o.value;
      b.title = (o.textContent || o.value).trim();
      b.setAttribute('role', 'option');
      b.addEventListener('click', function () {
        if (p.sel.value === o.value) return;
        p.sel.value = o.value;
        fire(p.sel);
        syncAll();
        setTimeout(syncAll, 60);                    // app.js setzt evtl. Folgewerte (Rahmen -> Feldfarben)
      });
      p.el.appendChild(b);
    });
    // Figurenbild: erst Lichess, dann eigener Ordner, sonst Ersatz-Springer
    Array.prototype.forEach.call(p.el.querySelectorAll('.sw-piece img'), function (img) {
      img.addEventListener('error', function () {
        if (img.dataset.alt) { img.src = img.dataset.alt; img.dataset.alt = ''; }
        else { img.remove(); }
      });
      img.addEventListener('load', function () { img.parentNode.classList.add('has-img'); });
    });
    syncAll();
  }
  function syncPicker(p, scroll) {
    Array.prototype.forEach.call(p.el.children, function (b) {
      var on = b.dataset.value === p.sel.value;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && scroll) {
        var l = b.offsetLeft - (p.el.clientWidth - b.offsetWidth) / 2;
        p.el.scrollLeft = Math.max(0, l);
      }
    });
  }
  var langUI = null;
  function syncAll(scroll) {
    var c = currentBoard();
    pickers.forEach(function (p) { syncPicker(p, scroll === true); });
    // Rahmen-Vorschau zeigt die aktuellen Feldfarben
    var m = document.querySelector('#settings-overlay .set-modal');
    if (m) { m.style.setProperty('--sw-l', c[0]); m.style.setProperty('--sw-d', c[1]); }
    if (langUI) langUI.sync();
    syncLocal();
    applyLook();
  }

  /* ---------------------------------------------------------------- Sprache */
  function makeLang(row) {
    var sel = row.querySelector('select');
    if (!sel) return null;
    sel.classList.add('set-native');
    var box = mk('div', 'set-langs');
    function build() {
      box.innerHTML = '';
      Array.prototype.forEach.call(sel.options, function (o) {
        var b = mk('button', 'set-lang', flagSvg(o.value) + '<span>' + (o.textContent || o.value).trim() + '</span>');
        b.type = 'button';
        b.dataset.value = o.value;
        b.addEventListener('click', function () {
          if (sel.value === o.value) return;
          sel.value = o.value; fire(sel); syncAll();
        });
        box.appendChild(b);
      });
      sync();
    }
    function sync() {
      Array.prototype.forEach.call(box.children, function (b) { b.classList.toggle('on', b.dataset.value === sel.value); });
    }
    new MutationObserver(build).observe(sel, { childList: true });
    sel.addEventListener('change', sync);
    build();
    return { el: box, sync: sync };
  }

  /* ------------------------------------------- eigene Einstellungen (neu) */
  var local = {};
  function seg(key, opts, def) {
    var box = mk('div', 'set-seg');
    opts.forEach(function (o) {
      var b = mk('button', '', o[1]);
      b.type = 'button'; b.dataset.value = o[0];
      b.addEventListener('click', function () { lsSet(key, o[0]); syncAll(); });
      box.appendChild(b);
    });
    local[key] = function () {
      var v = lsGet(key, def);
      Array.prototype.forEach.call(box.children, function (b) { b.classList.toggle('on', b.dataset.value === v); });
    };
    return box;
  }
  function switchRow(title, sub, key, def) {
    var row = mk('label', 'set-row');
    row.innerHTML = '<span class="set-row-text"><b>' + title + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
    var inp = mk('input', 'set-switch');
    inp.type = 'checkbox';
    inp.addEventListener('change', function () { lsSet(key, inp.checked ? 'on' : 'off'); syncAll(); });
    row.appendChild(inp);
    local[key] = function () { inp.checked = lsGet(key, def) === 'on'; };
    return row;
  }
  function accentChips() {
    var box = mk('div', 'set-acc');
    ACCENTS.forEach(function (a) {
      var b = mk('button', '', '<i></i>' + a.label);
      b.type = 'button'; b.dataset.value = a.v;
      b.addEventListener('click', function () { lsSet(KEY.accent, a.v); syncAll(); });
      box.appendChild(b);
    });
    local[KEY.accent] = function () {
      var v = lsGet(KEY.accent, 'brass'), board = accentFromBoard(currentBoard());
      Array.prototype.forEach.call(box.children, function (b) {
        var a = ACCENTS.filter(function (x) { return x.v === b.dataset.value; })[0];
        var col = a.color || board;
        b.style.setProperty('--c', col);
        b.classList.toggle('on', b.dataset.value === v);
      });
    };
    return box;
  }
  function syncLocal() { for (var k in local) local[k](); }

  /* ------------------------------------------------------------- Aufbau */
  function block(labelEl, labelText) {
    var b = mk('div', 'set-block');
    if (labelEl) { labelEl.classList.add('set-lab'); b.appendChild(labelEl); }
    else if (labelText) b.appendChild(mk('div', 'field-label set-lab', labelText));
    return b;
  }
  function hint(el, target) {                       // langen Hinweis als Tooltip statt als Absatz
    if (!el || !el.classList || !el.classList.contains('gen-hint')) return;
    if (target) target.title = el.textContent.replace(/\s+/g, ' ').trim();
    el.classList.add('set-hidden');
  }
  function prevLabel(node) {
    var p = node && node.previousElementSibling;
    return p && p.classList.contains('field-label') ? p : null;
  }

  function build() {
    var ov = $('settings-overlay');
    if (!ov || ov.dataset.enh) return;
    var modal = ov.querySelector('.modal');
    var piece = $('piece-set'), frame = $('frame-style'), board = $('board-theme');
    var idle = $('b3d-idle'), sound = $('sound-on'), vol = $('sound-vol');
    if (!modal || !piece || !frame || !board || !sound || !vol) return;   // unbekannter Aufbau: nichts anfassen
    ov.dataset.enh = '1';
    modal.classList.add('set-modal');

    var title = modal.querySelector('.panel-title');
    var labPiece = prevLabel(piece), labFrame = prevLabel(frame), labBoard = prevLabel(board);
    var soundLab = sound.closest('label'), idleLab = idle ? idle.closest('label') : null;
    var labSound = prevLabel(soundLab), labVol = prevLabel(vol), lab3d = idleLab ? prevLabel(idleLab) : null;
    var hintPiece = piece.nextElementSibling, hintFrame = frame.nextElementSibling;
    var hint3d = idleLab ? idleLab.nextElementSibling : null;
    var animBtn = $('anim-lab-open'), msgBtn = $('msg-lab-open');
    var hintAnim = animBtn ? animBtn.nextElementSibling : null, hintMsg = msgBtn ? msgBtn.nextElementSibling : null;
    var hintSound = vol.nextElementSibling;

    // Kopf
    var head = mk('div', 'set-head');
    head.appendChild(mk('span', 'set-gear', GEAR));
    if (title) head.appendChild(title);
    // Reiter
    var tabs = mk('div', 'set-tabs');
    tabs.setAttribute('role', 'tablist');
    var uline = mk('span', 'set-uline');
    var body = mk('div', 'set-body');
    var names = ['Allgemein', 'Brett', 'Darstellung'];
    var panes = names.map(function (n, i) {
      var pane = mk('section', 'set-pane');
      pane.setAttribute('role', 'tabpanel');
      pane.dataset.i = i;
      body.appendChild(pane);
      return pane;
    });
    var tabBtns = names.map(function (n, i) {
      var b = mk('button', 'set-tab', n);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.addEventListener('click', function () { showTab(i); });
      tabs.appendChild(b);
      return b;
    });
    tabs.appendChild(uline);
    function showTab(i) {
      tabBtns.forEach(function (b, j) { b.classList.toggle('on', i === j); b.setAttribute('aria-selected', i === j ? 'true' : 'false'); });
      panes.forEach(function (p, j) { p.hidden = i !== j; });
      var b = tabBtns[i];
      uline.style.left = b.offsetLeft + 'px';
      uline.style.width = b.offsetWidth + 'px';
      lsSet(KEY.tab, String(i));
      syncAll(true);
    }

    /* Allgemein */
    var bLang = block(null, 'Sprache');
    bLang.hidden = true;
    panes[0].appendChild(bLang);
    var bSound = block(labSound, labSound ? null : 'Ton');
    soundLab.classList.add('set-row', 'set-checkrow');
    sound.classList.add('set-switch');
    bSound.appendChild(soundLab);
    var volRow = mk('div', 'set-vol');
    if (labVol) { labVol.classList.add('set-vol-lab'); volRow.appendChild(labVol); }
    volRow.appendChild(vol);
    bSound.appendChild(volRow);
    hint(hintSound, soundLab);
    panes[0].appendChild(bSound);
    var bAnim = block(null, 'Animationen');
    bAnim.appendChild(switchRow('Animationen anzeigen', 'Übergänge, Feld-Glühen, Meldungen. Aus = alles sofort.', KEY.anim, 'on'));
    panes[0].appendChild(bAnim);

    /* Brett */
    var bFrame = block(labFrame, 'Rahmen & Stimmung');
    bFrame.appendChild(makePicker(frame, 'frame')); bFrame.appendChild(frame);
    hint(hintFrame, labFrame);
    var bBoard = block(labBoard, 'Feldfarben');
    bBoard.appendChild(makePicker(board, 'board')); bBoard.appendChild(board);
    var bPiece = block(labPiece, 'Figuren');
    bPiece.appendChild(makePicker(piece, 'piece')); bPiece.appendChild(piece);
    hint(hintPiece, labPiece);
    var bBg = block(null, 'Hintergrund');
    bBg.firstChild.title = 'Schachbrettmuster in den Feldfarben, läuft nach unten aus';
    bBg.appendChild(seg(KEY.bg, [['off', 'Aus'], ['subtle', 'Dezent'], ['visible', 'Sichtbar']], 'off'));
    [frame, board, piece].forEach(function (s) { s.classList.add('set-native'); });
    [bFrame, bBoard, bPiece, bBg].forEach(function (b) { panes[1].appendChild(b); });

    /* Darstellung */
    var bAcc = block(null, 'Akzentfarbe');
    bAcc.appendChild(mk('div', 'set-sub', 'Für Knöpfe, aktive Reiter, Schalter und Regler'));
    bAcc.appendChild(accentChips());
    var prev = mk('div', 'set-preview',
      '<span class="set-prev-lab">Vorschau</span><span class="primary-btn">N&auml;chstes Puzzle</span>' +
      '<span class="set-seg mini"><button type="button" class="on" tabindex="-1">Ultimate</button><button type="button" tabindex="-1">Manuell</button></span>' +
      '<input type="checkbox" class="set-switch" checked tabindex="-1" aria-hidden="true">');
    bAcc.appendChild(prev);
    panes[2].appendChild(bAcc);
    if (idleLab) {
      var b3 = block(lab3d, lab3d ? null : '3D-Ansicht');
      idleLab.classList.add('set-row', 'set-checkrow');
      idle.classList.add('set-switch');
      b3.appendChild(idleLab);
      hint(hint3d, idleLab);
      panes[2].appendChild(b3);
    }
    if (animBtn || msgBtn) {
      var bDev = block(null, 'Entwickler');
      var dev = mk('div', 'set-dev');
      if (animBtn) { dev.appendChild(animBtn); hint(hintAnim, animBtn); }
      if (msgBtn) { dev.appendChild(msgBtn); hint(hintMsg, msgBtn); }
      bDev.appendChild(dev);
      panes[2].appendChild(bDev);
    }
    var bMore = block(null, 'Weitere');                // erst einhaengen, wenn es etwas zu zeigen gibt
    var stash = mk('div', 'set-hidden');               // ausgeblendete Hinweise bleiben im DOM

    // Reste (z. B. spaeter von app.js eingefuegte Einstellungen) nicht verlieren
    var close = modal.querySelector('.modal-close');
    function adopt(node) {
      if (!node || node.nodeType !== 1 || node === head || node === tabs || node === body || node === close) return;
      if (node.classList.contains('set-hidden')) { stash.appendChild(node); return; }
      if (node.classList.contains('lang-row') || node.querySelector('.lang-row select, select[id*="lang"]')) {
        placeLang(node.classList.contains('lang-row') ? node : node);
        return;
      }
      bMore.appendChild(node);
      if (!bMore.parentNode) panes[2].appendChild(bMore);
    }
    function placeLang(row) {
      if (langUI) { bLang.appendChild(row); return; }
      langUI = makeLang(row);
      bLang.appendChild(row);
      if (langUI) bLang.appendChild(langUI.el);
      Array.prototype.forEach.call(row.querySelectorAll('.field-label, label'), function (l) {
        if (!l.querySelector('select')) l.classList.add('set-hidden');
      });
      bLang.hidden = false;
    }
    Array.prototype.slice.call(modal.children).forEach(adopt);
    modal.appendChild(head);
    modal.appendChild(tabs);
    body.appendChild(stash);
    modal.appendChild(body);
    if (close) modal.appendChild(close);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, adopt); });
    }).observe(modal, { childList: true });
    // Sprachzeile, falls sie woanders im Fenster steckt
    var lr = ov.querySelector('.lang-row');
    if (lr && !bLang.contains(lr)) placeLang(lr);

    // Beim Oeffnen: Reiter wiederherstellen, Auswahl sichtbar scrollen
    var wasOpen = false;
    function onVis() {
      var open = !ov.hidden;
      if (open && !wasOpen) {
        var t = parseInt(lsGet(KEY.tab, '0'), 10);
        requestAnimationFrame(function () { showTab(t >= 0 && t < 3 ? t : 0); });
      }
      wasOpen = open;
    }
    new MutationObserver(onVis).observe(ov, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
    // app.js aendert Werte auch ohne "change" (z. B. Rahmen setzt Feldfarben) - solange offen nachziehen
    window.PT.onUiChange(function () { if (!ov.hidden) syncAll(); });   // B3: statt alle 500 ms
    showTab(parseInt(lsGet(KEY.tab, '0'), 10) || 0);
    onVis();
  }

  function init() {
    applyLook();
    build();
    // falls app.js die Auswahllisten erst spaeter fuellt, reagieren die Picker selbst;
    // fehlt das Fenster noch ganz, spaeter erneut versuchen
    if (!($('settings-overlay') || {}).dataset || !$('settings-overlay').dataset.enh) setTimeout(build, 800);
    var bt = $('board-theme');
    if (bt) bt.addEventListener('change', applyLook);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
