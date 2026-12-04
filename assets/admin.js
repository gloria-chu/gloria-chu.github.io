/* Private editor: edit content in the browser, then Publish commits it to GitHub. */
(function () {
  const { textColour, CATEGORIES, TITLE_FONTS, BODY_FONTS, applySettings, packColumns, columnLayout, esc } = window.GC;
  const app = document.getElementById('app');
  const API = 'https://api.github.com';

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  let token = store.get('gc_token');
  let repo = store.get('gc_repo') || guessRepo();
  let branch = 'main';
  let data = null;
  let dirty = false;
  const pending = new Map();   // repo path -> base64 file waiting to be uploaded
  const previews = new Map();  // repo path -> data URL, so new images show before the site rebuilds
  const deleted = new Set();   // repo paths to remove on publish

  function guessRepo() {
    const h = location.hostname;
    if (h.endsWith('.github.io')) return h.split('.')[0] + '/' + h;
    return 'gloria-chu/gloria-chu.github.io';
  }

  /* ---------- small helpers ---------- */
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  function toast(msg, bad) {
    const t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), bad ? 7000 : 3500);
  }
  function overlay(msg) {
    let o = $('.overlay');
    if (!msg) { if (o) o.remove(); return; }
    if (!o) { o = document.createElement('div'); o.className = 'overlay'; document.body.appendChild(o); }
    o.textContent = msg;
  }
  function markDirty() {
    dirty = true;
    const s = $('#status'); if (s) s.textContent = 'unpublished changes';
    const b = $('#publish'); if (b) b.disabled = false;
  }
  function src(path) { return previews.get(path) || '../' + path; }
  function slugify(s) { return String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-') || 'project'; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function move(arr, i, d) { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; }

  /* ---------- GitHub API ---------- */
  async function gh(path, opts = {}) {
    const r = await fetch(API + path, {
      ...opts,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }
    });
    if (!r.ok) {
      let msg = r.status + ' ' + r.statusText;
      try { const j = await r.json(); if (j.message) msg = j.message; } catch (e) { /* ignore */ }
      const err = new Error(msg); err.status = r.status; throw err;
    }
    return r.status === 204 ? null : r.json();
  }
  function b64decodeUtf8(b64) {
    const bin = atob(b64.replace(/\n/g, ''));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }

  async function loadData() {
    const info = await gh(`/repos/${repo}`);
    branch = info.default_branch || 'main';
    if (!info.permissions || !info.permissions.push) throw new Error('this token can read the repo but cannot publish to it. give it "contents: read and write" permission.');
    const f = await gh(`/repos/${repo}/contents/data/site.json?ref=${encodeURIComponent(branch)}`);
    data = JSON.parse(b64decodeUtf8(f.content));
    normalise();
  }
  function normalise() {
    data.settings = data.settings || {};
    data.settings.colors = data.settings.colors || { darkBg: '#1f3131', lightBg: '#efe3dc', textDark: '#b56947', textLight: '#b56947' };
    const col = data.settings.colors;
    if (!col.textDark) col.textDark = col.text || '#b56947';
    if (!col.textLight) col.textLight = col.text || '#b56947';
    delete col.text;
    data.settings.titleSize = data.settings.titleSize || { min: 50, vw: 7, max: 105 };
    data.home = data.home || { intro: '', selected: [] };
    data.home.selected = data.home.selected || [];
    data.cv = data.cv || {};
    ['links', 'experience', 'qualifications', 'skills', 'awards'].forEach((k) => { data.cv[k] = data.cv[k] || []; });
    data.projects = data.projects || [];
    data.projects.forEach((p) => { p.images = p.images || []; });
  }

  async function publish() {
    const btn = $('#publish');
    btn.disabled = true;
    try {
      overlay('publishing… (uploading ' + pending.size + ' file' + (pending.size === 1 ? '' : 's') + ')');
      const ref = await gh(`/repos/${repo}/git/ref/heads/${branch}`);
      const base = await gh(`/repos/${repo}/git/commits/${ref.object.sha}`);
      const existing = await gh(`/repos/${repo}/git/trees/${base.tree.sha}?recursive=1`);
      const have = new Set(existing.tree.map((t) => t.path));
      const tree = [];
      let n = 0;
      for (const [path, b64] of pending) {
        overlay(`publishing… uploading image ${++n} of ${pending.size}`);
        const blob = await gh(`/repos/${repo}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: b64, encoding: 'base64' }) });
        tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      deleted.forEach((path) => { if (have.has(path)) tree.push({ path, mode: '100644', type: 'blob', sha: null }); });
      tree.push({ path: 'data/site.json', mode: '100644', type: 'blob', content: JSON.stringify(data, null, 2) + '\n' });
      overlay('publishing… saving');
      const newTree = await gh(`/repos/${repo}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree }) });
      const commit = await gh(`/repos/${repo}/git/commits`, { method: 'POST', body: JSON.stringify({ message: 'Update site from editor', tree: newTree.sha, parents: [ref.object.sha] }) });
      await gh(`/repos/${repo}/git/refs/heads/${branch}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
      pending.clear(); deleted.clear(); dirty = false;
      overlay();
      $('#status').textContent = 'published ✓ — live in about a minute';
      toast('published! the live site updates in about a minute.');
    } catch (e) {
      overlay();
      btn.disabled = false;
      toast('publish failed: ' + e.message, true);
    }
  }

  /* ---------- image processing (resize + compress in the browser) ---------- */
  function loadImg(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error(file.name + ' could not be read (try JPG or PNG)'));
      im.src = url;
    });
  }
  function resize(im, max, q) {
    const scale = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.round(im.naturalWidth * scale), h = Math.round(im.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, 0, 0, w, h);
    return { url: c.toDataURL('image/jpeg', q), w, h };
  }
  async function addImages(p, files) {
    const list = Array.from(files).filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|gif)$/i.test(f.name));
    if (!list.length) return;
    let done = 0;
    for (const f of list) {
      overlay(`preparing image ${++done} of ${list.length}…`);
      try {
        const im = await loadImg(f);
        const full = resize(im, 2400, 0.82);
        const thumb = resize(im, 900, 0.8);
        const id = uid();
        const path = `images/${p.slug}/${id}.jpg`, tpath = `images/${p.slug}/${id}-thumb.jpg`;
        pending.set(path, full.url.split(',')[1]); previews.set(path, full.url);
        pending.set(tpath, thumb.url.split(',')[1]); previews.set(tpath, thumb.url);
        p.images.push({ src: path, thumb: tpath, w: full.w, h: full.h, caption: '', full: false });
      } catch (e) { toast(e.message, true); }
    }
    overlay();
    markDirty();
    render();
  }
  function forgetImage(img) {
    [img.src, img.thumb].filter(Boolean).forEach((path) => {
      if (pending.has(path)) pending.delete(path); else deleted.add(path);
    });
  }

  /* ---------- login ---------- */
  function renderLogin(error) {
    app.innerHTML = `<div class="login card stack">
      <h2 class="sec">gloria chu — editor</h2>
      <p class="hint">log in once on this browser. you'll stay logged in until you press "log out".</p>
      <ol>
        <li>open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github → new fine-grained token</a></li>
        <li>resource owner: <b>gloria-chu</b> · repository access: <b>only select repositories</b> → <b>${esc(repo.split('/')[1] || 'gloria-chu.github.io')}</b></li>
        <li>permissions → repository → <b>contents: read and write</b></li>
        <li>choose an expiry (e.g. 1 year), generate, copy the token and paste it below</li>
      </ol>
      <label class="f"><span><b>token</b></span><input type="password" id="tok" autocomplete="off" placeholder="github_pat_…"></label>
      <label class="f"><span><b>repository</b> (owner/name)</span><input type="text" id="repo" value="${esc(repo)}"></label>
      ${error ? `<p class="err">${esc(error)}</p>` : ''}
      <div><button class="btn primary" id="go">log in</button> <a class="btn" href="../" style="text-decoration:none">view site</a></div>
    </div>`;
    const go = async () => {
      token = $('#tok').value.trim();
      repo = $('#repo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
      if (!token) return;
      $('#go').disabled = true; $('#go').textContent = 'checking…';
      try {
        await loadData();
        store.set('gc_token', token); store.set('gc_repo', repo);
        start();
      } catch (e) {
        token = null;
        renderLogin(e.status === 401 ? 'that token was not accepted — check you copied all of it.' : e.status === 404 ? 'repository not found, or the token has no access to it.' : e.message);
      }
    };
    $('#go').onclick = go;
    $('#tok').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }

  /* ---------- shell ---------- */
  const TABS = [['projects', 'projects'], ['home', 'homepage'], ['cv', 'cv & contact'], ['settings', 'site settings']];
  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h.startsWith('project=')) return { tab: 'projects', slug: h.slice(8) };
    const tab = TABS.some(([id]) => id === h) ? h : 'projects';
    return { tab };
  }
  let current = route();
  let selSlug = current.slug || null;

  function start() {
    app.innerHTML = `<div class="topbar">
        <span class="brand">editor</span>
        <nav class="tabs">${TABS.map(([id, l]) => `<a href="#${id}" data-tab="${id}">${l}</a>`).join('')}</nav>
        <span class="spacer"></span>
        <span class="status" id="status">${dirty ? 'unpublished changes' : 'all changes published'}</span>
        <a class="btn" id="view" href="../" target="_blank" rel="noopener" style="text-decoration:none">view site ↗</a>
        <button class="btn accent" id="publish" ${dirty ? '' : 'disabled'}>publish</button>
        <button class="btn" id="logout">log out</button>
      </div>
      <div class="page" id="page"></div>`;
    $('#publish').onclick = publish;
    $('#logout').onclick = () => {
      if (dirty && !confirm('you have unpublished changes. log out anyway?')) return;
      store.del('gc_token'); token = null; dirty = false; renderLogin();
    };
    window.onhashchange = () => { current = route(); if (current.slug) selSlug = current.slug; render(); };
    window.onbeforeunload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    render();
  }

  function render() {
    $$('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === current.tab));
    const page = $('#page');
    const view = $('#view');
    if (current.tab === 'projects') {
      const p = data.projects.find((x) => x.slug === selSlug) || data.projects[0];
      selSlug = p ? p.slug : null;
      view.href = p ? '../project.html?p=' + encodeURIComponent(p.slug) : '../';
      renderProjects(page, p);
    } else if (current.tab === 'home') { view.href = '../'; renderHome(page); }
    else if (current.tab === 'cv') { view.href = '../cv.html'; renderCV(page); }
    else { view.href = '../'; renderSettings(page); }
  }

  /* bind an input to obj[key]; structural=true re-renders after change */
  function bind(el, obj, key, opts = {}) {
    const isCheck = el.type === 'checkbox';
    if (isCheck) el.checked = !!obj[key]; else el.value = obj[key] == null ? '' : obj[key];
    el.addEventListener(isCheck || el.tagName === 'SELECT' ? 'change' : 'input', () => {
      let v = isCheck ? el.checked : el.value;
      if (opts.number) v = parseFloat(v) || 0;
      obj[key] = v;
      markDirty();
      if (opts.after) opts.after(v);
      if (opts.rerender) render();
    });
  }

  /* ---------- projects tab ---------- */
  function renderProjects(page, p) {
    const catName = (id) => (CATEGORIES.find((c) => c.id === id) || {}).short || '';
    page.innerHTML = `<div class="split">
      <aside class="plist">
        ${data.projects.map((x, i) => `<div class="pitem ${p && x.slug === p.slug ? 'on' : ''}">
          <button class="nm" data-pick="${esc(x.slug)}"><span>${esc(x.name || 'untitled')}</span><small>${esc(catName(x.category))} · ${x.images.length} image${x.images.length === 1 ? '' : 's'}${data.home.selected.includes(x.slug) ? ' · on homepage' : ''}</small></button>
          <button class="icon" title="move up" data-mv="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="icon" title="move down" data-mv="${i}" data-d="1" ${i === data.projects.length - 1 ? 'disabled' : ''}>↓</button>
        </div>`).join('')}
        <button class="btn primary" id="newp">+ new project</button>
        <p class="hint">the order here is the order in the menus and for "next project".</p>
      </aside>
      <section id="pedit">${p ? '' : '<div class="card"><p class="hint">no projects yet — click "+ new project".</p></div>'}</section>
    </div>`;
    $$('[data-pick]', page).forEach((b) => b.onclick = () => { location.hash = 'project=' + encodeURIComponent(b.dataset.pick); });
    $$('[data-mv]', page).forEach((b) => b.onclick = () => { move(data.projects, +b.dataset.mv, +b.dataset.d); markDirty(); render(); });
    $('#newp').onclick = () => {
      const name = prompt('project name?');
      if (!name) return;
      let slug = slugify(name), k = 2;
      while (data.projects.some((x) => x.slug === slug)) slug = slugify(name) + '-' + k++;
      data.projects.push({ slug, name, category: 'workplace', description: '', year: '', theme: 'dark', images: [] });
      markDirty();
      location.hash = 'project=' + encodeURIComponent(slug);
    };
    if (p) renderProjectEditor($('#pedit'), p);
  }

  function renderProjectEditor(box, p) {
    const featured = data.home.selected.includes(p.slug);
    p.recognition = p.recognition || [];
    const rec = p.showRecognition
      ? listEditor('recognition & publications', 'shown under the description, above the images. switch off to hide it (your entries are kept).', p.recognition,
        [{ key: 'years', ph: 'year', cls: 'yrs' }, { key: 'text', ph: 'award, feature or publication' }], () => ({ years: '', text: '' }))
      : null;
    box.innerHTML = `<div class="stack">
      <div class="card stack">
        <div class="row" style="justify-content:space-between;align-items:center">
          <h2 class="sec" style="flex:0 1 auto">project details</h2>
          <div style="flex:0 0 auto;display:flex;gap:8px">
            <a class="btn small" href="../project.html?p=${encodeURIComponent(p.slug)}" target="_blank" rel="noopener" style="text-decoration:none">view page ↗</a>
            <button class="btn small danger" id="delp">delete project</button>
          </div>
        </div>
        <label class="f"><span><b>name</b> (shown in capitals on the page)</span><input type="text" id="p-name"></label>
        <div class="row">
          <label class="f"><span><b>category</b></span><select id="p-cat">${CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.short)}</option>`).join('')}</select></label>
          <label class="f"><span><b>year</b></span><input type="text" id="p-year"></label>
          <label class="f"><span><b>page theme</b></span><select id="p-theme"><option value="dark">dark</option><option value="light">light</option></select></label>
        </div>
        <label class="check"><input type="checkbox" id="p-feat" ${featured ? 'checked' : ''}> show in "selected work" on the homepage</label>
        <label class="f"><span><b>description</b> — leave an empty line between paragraphs</span><textarea id="p-desc"></textarea></label>
        <div class="row" style="align-items:center">
          <button type="button" class="toggle${p.showRecognition ? ' on' : ''}" id="p-rec" aria-pressed="${p.showRecognition ? 'true' : 'false'}" style="flex:0 0 auto">${p.showRecognition ? '■ recognition & publications: on' : '□ recognition & publications: off'}</button>
          <p class="hint" style="flex:1 1 200px">turn on if this project won awards or was featured in publications.</p>
        </div>
      </div>
      ${rec ? rec.html : ''}
      <div class="card stack">
        <div><h2 class="sec">images</h2>
        <p class="hint">images are paired top + bottom, in order: 1 & 2 make the first column, 3 & 4 the next… drag cards (or use ← →) to change the pairing. press <b>full column</b> to give an image a column of its own (the column takes the image's width and stays aligned with the banner). the first image is also the homepage tile. photos are resized for the web automatically.</p></div>
        <div class="drop" id="drop">click to choose images, or drag them here<input type="file" id="file" accept="image/*" multiple hidden></div>
        <div class="imgs" id="imgs"></div>
        ${p.images.length ? `<div><h3 class="sub" style="margin-bottom:8px">banner preview</h3><div class="preview-wrap" id="pvw"><div class="preview" id="pv"></div></div></div>` : ''}
      </div>
    </div>`;
    bind($('#p-name'), p, 'name', { after: () => { const n = $('.pitem.on .nm span'); if (n) n.textContent = p.name || 'untitled'; } });
    bind($('#p-cat'), p, 'category', { rerender: true });
    bind($('#p-year'), p, 'year');
    bind($('#p-theme'), p, 'theme', { rerender: true });
    bind($('#p-desc'), p, 'description');
    $('#p-rec').onclick = () => {
      p.showRecognition = !p.showRecognition;
      if (p.showRecognition && !p.recognition.length) p.recognition.push({ years: '', text: '' });
      markDirty(); render();
    };
    if (rec) rec.wire();
    $('#p-feat').onchange = (e) => {
      const sel = data.home.selected;
      if (e.target.checked) { if (!sel.includes(p.slug)) sel.push(p.slug); }
      else data.home.selected = sel.filter((s) => s !== p.slug);
      markDirty(); render();
    };
    $('#delp').onclick = () => {
      if (!confirm(`delete "${p.name}" and all its images? (nothing changes on the live site until you publish)`)) return;
      p.images.forEach(forgetImage);
      data.projects = data.projects.filter((x) => x !== p);
      data.home.selected = data.home.selected.filter((s) => s !== p.slug);
      selSlug = null; markDirty(); location.hash = 'projects'; render();
    };

    // upload
    const drop = $('#drop'), file = $('#file');
    drop.onclick = (e) => { if (e.target !== file) file.click(); };
    file.onchange = () => { addImages(p, file.files); file.value = ''; };
    drop.ondragover = (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); addImages(p, e.dataTransfer.files); };

    // image cards
    const cols = packColumns(p.images);
    const where = new Map();
    cols.forEach((c, ci) => c.forEach((img, r) => where.set(img, `column ${ci + 1} · ${c.length === 1 ? 'full' : r === 0 ? 'top' : 'bottom'}`)));
    const grid = $('#imgs');
    grid.innerHTML = p.images.map((img, i) => `<div class="ic" draggable="true" data-i="${i}">
        <div class="thumb"><img src="${esc(src(img.thumb || img.src))}" alt=""><span class="badge">${i + 1} · ${where.get(img)}</span></div>
        <div class="ctrl">
          <button class="icon" data-act="left" title="move earlier" ${i === 0 ? 'disabled' : ''}>←</button>
          <button class="icon" data-act="right" title="move later" ${i === p.images.length - 1 ? 'disabled' : ''}>→</button>
          <button type="button" class="toggle grow${img.full ? ' on' : ''}" data-act="full" aria-pressed="${img.full ? 'true' : 'false'}" title="give this image a column of its own">${img.full ? '■ full column' : '▤ 2 per column'}</button>
          <button class="icon" data-act="del" title="delete image" style="color:var(--danger)">✕</button>
        </div>
        <input type="text" data-act="cap" placeholder="caption (optional)" value="${esc(img.caption || '')}">
      </div>`).join('');
    $$('.ic', grid).forEach((card) => {
      const i = +card.dataset.i, img = p.images[i];
      $('[data-act=left]', card).onclick = () => { move(p.images, i, -1); markDirty(); render(); };
      $('[data-act=right]', card).onclick = () => { move(p.images, i, 1); markDirty(); render(); };
      $('[data-act=full]', card).onclick = () => { img.full = !img.full; markDirty(); render(); };
      $('[data-act=del]', card).onclick = () => { if (!confirm('delete this image?')) return; forgetImage(img); p.images.splice(i, 1); markDirty(); render(); };
      $('[data-act=cap]', card).oninput = (e) => { img.caption = e.target.value; markDirty(); };
      // drag to reorder
      card.ondragstart = (e) => { if (e.target.closest('input')) return; e.dataTransfer.setData('text/x-gc', String(i)); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); };
      card.ondragend = () => card.classList.remove('dragging');
      card.ondragover = (e) => { if (e.dataTransfer.types.includes('text/x-gc')) { e.preventDefault(); card.classList.add('target'); } };
      card.ondragleave = () => card.classList.remove('target');
      card.ondrop = (e) => {
        const from = e.dataTransfer.getData('text/x-gc');
        if (from === '') return;
        e.preventDefault();
        const [it] = p.images.splice(+from, 1);
        p.images.splice(i, 0, it);
        markDirty(); render();
      };
    });

    // banner preview (same maths as the live page)
    const pv = $('#pv');
    if (pv) {
      $('#pvw').style.setProperty('--pv-bg', p.theme === 'light' ? data.settings.colors.lightBg : data.settings.colors.darkBg);
      pv.innerHTML = cols.map((c) => {
        const { w, hs } = columnLayout(c, 200, 3);
        return `<div class="pc" style="width:${w}px">${c.map((img, r) => `<img src="${esc(src(img.thumb || img.src))}" style="width:${w}px;height:${hs[r]}px" alt="">`).join('')}</div>`;
      }).join('');
    }
  }

  /* ---------- homepage tab ---------- */
  function renderHome(page) {
    const by = Object.fromEntries(data.projects.map((p) => [p.slug, p]));
    data.home.selected = data.home.selected.filter((s) => by[s]);
    const sel = data.home.selected;
    const rest = data.projects.filter((p) => !sel.includes(p.slug));
    page.innerHTML = `<div class="stack" style="max-width:760px">
      <div class="card stack">
        <h2 class="sec">homepage</h2>
        <label class="f"><span><b>intro</b> (under the big name)</span><textarea id="h-intro"></textarea></label>
        <p class="hint">the big title uses the name from the cv & contact tab.</p>
      </div>
      <div class="card stack">
        <div><h2 class="sec">selected work</h2><p class="hint">these tiles appear on the homepage in this order (left to right, then down). each tile uses the project's first image.</p></div>
        <div class="sel-list">${sel.map((s, i) => `<div class="pitem"><span class="nm"><span>${i + 1}. ${esc(by[s].name)}</span></span>
          <button class="icon" data-mv="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="icon" data-mv="${i}" data-d="1" ${i === sel.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="icon" data-rm="${i}" title="remove from homepage">✕</button></div>`).join('') || '<p class="hint">nothing selected yet.</p>'}</div>
        ${rest.length ? `<div class="row"><select id="h-add">${rest.map((p) => `<option value="${esc(p.slug)}">${esc(p.name)}</option>`).join('')}</select><button class="btn" id="h-addb" style="flex:0 0 auto">+ add</button></div>` : ''}
      </div>
    </div>`;
    bind($('#h-intro'), data.home, 'intro');
    $$('[data-mv]', page).forEach((b) => b.onclick = () => { move(sel, +b.dataset.mv, +b.dataset.d); markDirty(); render(); });
    $$('[data-rm]', page).forEach((b) => b.onclick = () => { sel.splice(+b.dataset.rm, 1); markDirty(); render(); });
    const add = $('#h-addb');
    if (add) add.onclick = () => { sel.push($('#h-add').value); markDirty(); render(); };
  }

  /* ---------- cv tab ---------- */
  function listEditor(title, hint, arr, fields, blank) {
    const id = 'le' + uid();
    const html = `<div class="card stack" id="${id}">
      <div><h2 class="sec">${title}</h2>${hint ? `<p class="hint">${hint}</p>` : ''}</div>
      ${arr.map((item, i) => `<div class="lrow" data-i="${i}">
        ${fields.map((f) => `<input type="text" class="${f.cls || ''}" data-k="${f.key || ''}" placeholder="${esc(f.ph)}">`).join('')}
        <span class="icons">
          <button class="icon" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="icon" data-d="1" ${i === arr.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="icon" data-rm title="remove">✕</button>
        </span></div>`).join('')}
      <div><button class="btn small" data-add>+ add</button></div>
    </div>`;
    const wire = () => {
      const box = document.getElementById(id);
      $$('.lrow', box).forEach((row) => {
        const i = +row.dataset.i;
        $$('input', row).forEach((inp) => {
          const k = inp.dataset.k;
          if (k) bind(inp, arr[i], k);
          else { inp.value = arr[i]; inp.oninput = () => { arr[i] = inp.value; markDirty(); }; }
        });
        $$('[data-d]', row).forEach((b) => b.onclick = () => { move(arr, i, +b.dataset.d); markDirty(); render(); });
        $('[data-rm]', row).onclick = () => { arr.splice(i, 1); markDirty(); render(); };
      });
      $('[data-add]', box).onclick = () => { arr.push(typeof blank === 'function' ? blank() : blank); markDirty(); render(); };
    };
    return { html, wire };
  }

  function renderCV(page) {
    const cv = data.cv;
    const parts = [
      listEditor('contact links', 'for email, just type your address as the link (e.g. you@example.com). the page shows the address itself.', cv.links, [{ key: 'label', ph: 'label, e.g. instagram' }, { key: 'url', ph: 'link, e.g. https://instagram.com/…' }], () => ({ label: '', url: '' })),
      listEditor('work experience', null, cv.experience, [{ key: 'years', ph: 'years, e.g. 2022 – present', cls: 'yrs' }, { key: 'text', ph: 'studio — role' }], () => ({ years: '', text: '' })),
      listEditor('qualifications', null, cv.qualifications, [{ key: 'years', ph: 'year', cls: 'yrs' }, { key: 'text', ph: 'qualification — school or institution' }], () => ({ years: '', text: '' })),
      listEditor('skills', null, cv.skills, [{ ph: 'skill' }], ''),
      listEditor('recognition & publications', null, cv.awards, [{ key: 'years', ph: 'year', cls: 'yrs' }, { key: 'text', ph: 'award, feature or publication — project' }], () => ({ years: '', text: '' }))
    ];
    page.innerHTML = `<div class="stack" style="max-width:860px">
      <div class="card stack">
        <h2 class="sec">cv & contact</h2>
        <label class="f"><span><b>name</b> (also the big homepage title)</span><input type="text" id="cv-name"></label>
        <label class="f"><span><b>introduction</b></span><textarea id="cv-intro"></textarea></label>
      </div>
      ${parts.map((x) => x.html).join('')}
    </div>`;
    bind($('#cv-name'), cv, 'name');
    bind($('#cv-intro'), cv, 'intro');
    parts.forEach((x) => x.wire());
  }

  /* ---------- settings tab ---------- */
  function renderSettings(page) {
    const s = data.settings, c = s.colors, ts = s.titleSize;
    const colour = (key, label) => `<label class="f"><span><b>${label}</b></span><span class="swatch"><input type="color" data-c="${key}"><input type="text" data-ct="${key}" maxlength="7"></span></label>`;
    page.innerHTML = `<div class="stack" style="max-width:900px">
      <div class="card stack">
        <h2 class="sec">colours</h2>
        <div class="row">${colour('darkBg', 'dark background')}${colour('textDark', 'text on dark')}</div>
        <div class="row">${colour('lightBg', 'light background')}${colour('textLight', 'text on light')}</div>
        <label class="f" style="max-width:260px"><span><b>site-wide theme</b> (cv page; the homepage is always dark)</span><select id="s-theme"><option value="dark">dark</option><option value="light">light</option></select></label>
      </div>
      <div class="card stack">
        <h2 class="sec">fonts & sizes</h2>
        <div class="row">
          <label class="f"><span><b>title font</b></span><select id="s-tf">${Object.keys(TITLE_FONTS).map((f) => `<option>${f}</option>`).join('')}</select></label>
          <label class="f"><span><b>body font</b></span><select id="s-bf">${Object.keys(BODY_FONTS).map((f) => `<option>${f}</option>`).join('')}</select></label>
        </div>
        <div class="row">
          <label class="f"><span><b>title size</b> on phones (px)</span><input type="number" id="s-tmin" min="20" max="200"></label>
          <label class="f"><span><b>title size</b> scales with screen (% of width)</span><input type="number" id="s-tvw" min="1" max="20" step="0.5"></label>
          <label class="f"><span><b>title size</b> on large screens (px)</span><input type="number" id="s-tmax" min="20" max="300"></label>
          <label class="f"><span><b>body text size</b> (px)</span><input type="number" id="s-bs" min="10" max="30" step="0.5"></label>
        </div>
        <label class="check"><input type="checkbox" id="s-lc"> show body text in lowercase</label>
      </div>
      <div class="card stack">
        <h2 class="sec">preview</h2>
        <div class="row" style="align-items:stretch">
          <div class="sample" id="sd"><div class="t">Gloria Chu</div><p>body text looks like this. Workplace, cultural and f&amp;b spaces.</p></div>
          <div class="sample" id="sl"><div class="t">Project</div><p>body text looks like this. Workplace, cultural and f&amp;b spaces.</p></div>
        </div>
      </div>
      <div class="card stack">
        <h2 class="sec">advanced</h2>
        <label class="f"><span><b>github repository</b> the editor publishes to</span><input type="text" id="s-repo"></label>
      </div>
    </div>`;
    const preview = () => {
      applySettings(s, 'dark', $('#sd')); $('#sd').style.background = c.darkBg; $('#sd').style.color = textColour(c, 'dark');
      applySettings(s, 'light', $('#sl')); $('#sl').style.background = c.lightBg; $('#sl').style.color = textColour(c, 'light');
    };
    $$('[data-c]', page).forEach((inp) => {
      const k = inp.dataset.c, txt = $(`[data-ct=${k}]`, page);
      inp.value = c[k]; txt.value = c[k];
      inp.oninput = () => { c[k] = inp.value; txt.value = inp.value; markDirty(); preview(); };
      txt.oninput = () => { if (/^#[0-9a-f]{6}$/i.test(txt.value)) { c[k] = txt.value.toLowerCase(); inp.value = c[k]; markDirty(); preview(); } };
    });
    bind($('#s-theme'), s, 'defaultTheme');
    bind($('#s-tf'), s, 'titleFont', { after: preview });
    bind($('#s-bf'), s, 'bodyFont', { after: preview });
    bind($('#s-tmin'), ts, 'min', { number: true, after: preview });
    bind($('#s-tvw'), ts, 'vw', { number: true, after: preview });
    bind($('#s-tmax'), ts, 'max', { number: true, after: preview });
    bind($('#s-bs'), s, 'bodySize', { number: true, after: preview });
    if (s.lowercase === undefined) s.lowercase = true;
    bind($('#s-lc'), s, 'lowercase', { after: preview });
    bind($('#s-repo'), s, 'repo');
    preview();
  }

  /* ---------- boot ---------- */
  (async function boot() {
    if (!token) return renderLogin();
    try { await loadData(); start(); }
    catch (e) {
      if (e.status === 401) { store.del('gc_token'); token = null; return renderLogin('your login has expired — please paste a new token.'); }
      renderLogin('could not load: ' + e.message);
    }
  })();
})();
