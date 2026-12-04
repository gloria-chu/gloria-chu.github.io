/* Public site: reads data/site.json and builds the page. */
(function () {
  const { CATEGORIES, applySettings, packColumns, columnLayout, esc, paras, pad2 } = window.GC;
  const page = document.body.dataset.page;
  const $ = (sel, el) => (el || document).querySelector(sel);

  function imgUrl(path) { return path; }
  function projectUrl(p) { return 'project.html?p=' + encodeURIComponent(p.slug); }

  /* ---------- header ---------- */
  function header(data, current) {
    const cats = CATEGORIES.map((c) => {
      const list = data.projects.filter((p) => p.category === c.id);
      const items = list.length
        ? list.map((p) => `<a href="${projectUrl(p)}">${esc(p.name)}</a>`).join('')
        : '<span class="empty">coming soon</span>';
      return `<div class="dd">
        <button type="button" aria-expanded="false" data-dd>${esc(c.label)}</button>
        <div class="dd-menu" hidden>${items}</div>
      </div>`;
    }).join('');
    return `<header class="gc-header lc">
      <a href="./">gloria chu portfolio</a>
      <nav>${cats}<a href="cv.html"${current === 'cv' ? ' class="current"' : ''}>cv &amp; contact</a></nav>
    </header>`;
  }

  function wireHeader() {
    const buttons = document.querySelectorAll('[data-dd]');
    const closeAll = (except) => buttons.forEach((b) => {
      if (b === except) return;
      b.setAttribute('aria-expanded', 'false');
      b.nextElementSibling.hidden = true;
    });
    buttons.forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = b.getAttribute('aria-expanded') === 'true';
      closeAll(b);
      b.setAttribute('aria-expanded', String(!open));
      b.nextElementSibling.hidden = open;
    }));
    document.addEventListener('click', (e) => { if (!e.target.closest('.dd')) closeAll(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
  }

  /* ---------- homepage ---------- */
  const PH_HEIGHTS = [440, 340, 380, 320, 460, 300, 380, 300, 420];
  const PH_TONES = ['#2b4140', '#3a3430', '#283a3a', '#45372f', '#334846', '#2f3a36', '#3d4442', '#3b2f2a', '#2a3534'];

  function renderHome(data) {
    const s = data.settings;
    applySettings(s, 'dark'); // homepage is always dark
    document.title = 'Gloria Chu — Portfolio';
    const bySlug = Object.fromEntries(data.projects.map((p) => [p.slug, p]));
    const selected = (data.home.selected || []).map((sl) => bySlug[sl]).filter(Boolean);
    document.body.innerHTML = `<div class="wrap">
      ${header(data, 'home')}
      <main>
        <section class="hero">
          <h1 class="title bold">${esc(data.cv.name || 'Gloria Chu')}</h1>
          <div class="intro lc">${paras(data.home.intro)}</div>
        </section>
        <div class="rule lc"><span>selected work</span><span>${pad2(selected.length)}</span></div>
        <div class="tiles" id="tiles"></div>
      </main>
    </div>`;
    wireHeader();

    const tileHtml = (p, i) => {
      const cat = CATEGORIES.find((c) => c.id === p.category);
      const img = p.images && p.images[0];
      const visual = img
        ? `<img class="ph" src="${esc(imgUrl(img.thumb || img.src))}" alt="${esc(p.name)}" loading="lazy" style="aspect-ratio:${img.w || 4}/${img.h || 3}">`
        : `<span class="ph" style="height:${PH_HEIGHTS[i % 9]}px;background:${PH_TONES[i % 9]}"></span>`;
      return `<a class="tile lc" href="${projectUrl(p)}">${visual}
        <div class="meta"><span>${esc(p.name)}</span><span>${esc(cat ? cat.short : '')}</span></div></a>`;
    };
    const layout = () => {
      const w = window.innerWidth;
      const n = w >= 1000 ? 3 : w >= 600 ? 2 : 1;
      const offsets = n === 3 ? [0, 120, 40] : n === 2 ? [0, 80] : [0];
      const cols = Array.from({ length: n }, () => []);
      selected.forEach((p, i) => cols[i % n].push(tileHtml(p, i)));
      const box = $('#tiles');
      if (box.dataset.n === String(n)) return;
      box.dataset.n = n;
      box.innerHTML = cols.map((c, i) => `<div class="col" style="padding-top:${offsets[i]}px">${c.join('')}</div>`).join('');
    };
    layout();
    window.addEventListener('resize', layout);
  }

  /* ---------- project page ---------- */
  function recognition(p) {
    const rows = (p.showRecognition && p.recognition || []).filter((r) => r.years || r.text);
    if (!rows.length) return '';
    return `<div class="proj-rec lc"><h2>recognition &amp; publications</h2>
      <div class="grid">${rows.map((r) => `<span>${esc(r.years)}</span><span>${esc(r.text)}</span>`).join('')}</div></div>`;
  }

  function renderProject(data) {
    const s = data.settings;
    const slug = new URLSearchParams(location.search).get('p');
    const idx = Math.max(0, data.projects.findIndex((p) => p.slug === slug));
    const p = data.projects[idx];
    if (!p) { location.replace('./'); return; }
    applySettings(s, p.theme === 'light' ? 'light' : 'dark');
    document.title = p.name + ' — Gloria Chu';
    const cat = CATEGORIES.find((c) => c.id === p.category);
    const next = data.projects[(idx + 1) % data.projects.length];
    const images = p.images || [];
    const cols = packColumns(images);
    const flat = cols.flat();

    document.body.innerHTML = `<div class="wrap" style="padding-left:0;padding-right:0;padding-bottom:0">
      <div style="padding:0 var(--pad)">${header(data, 'project')}</div>
      <main>
        <section class="proj-head">
          <div class="left">
            <h1 class="title">${esc(p.name)}</h1>
            <div class="desc lc">${paras(p.description)}</div>
            ${recognition(p)}
          </div>
          <div class="facts lc"><span>${esc(cat ? cat.short : '')}</span><span>${esc(p.year || '')}</span>${flat.length > 2 ? '<span>swipe →</span>' : ''}</div>
        </section>
        ${flat.length ? '<div class="strip" id="strip"></div>' : '<p class="strip-empty lc">images coming soon</p>'}
        <div class="proj-foot lc">
          <a href="./">← all projects</a>
          ${next && next !== p ? `<a href="${projectUrl(next)}">next project →</a>` : ''}
        </div>
      </main>
      <div class="lightbox lc" id="lb" role="dialog" aria-modal="true" aria-label="Enlarged image" hidden>
        <div class="bar"><span id="lb-count"></span><button type="button" id="lb-close">close ✕</button></div>
        <div class="stage">
          <button type="button" id="lb-prev" aria-label="Previous image">←</button>
          <figure><img id="lb-img" alt=""></figure>
          <button type="button" id="lb-next" aria-label="Next image">→</button>
        </div>
        <p class="caption" id="lb-cap"></p>
      </div>
    </div>`;
    wireHeader();
    if (!flat.length) return;

    // banner
    const strip = $('#strip');
    let n = 0;
    strip.innerHTML = cols.map((col) => `<div class="bcol">${col.map((img) => {
      const i = n++;
      return `<button type="button" class="bimg" data-i="${i}" aria-label="Enlarge image ${i + 1}">
        <img src="${esc(imgUrl(img.src))}" alt="${esc(img.caption || p.name + ' image ' + (i + 1))}" loading="${i < 6 ? 'eager' : 'lazy'}"></button>`;
    }).join('')}</div>`).join('');
    const sizeBanner = () => {
      const H = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--banner-h')) || 512;
      const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 6;
      strip.querySelectorAll('.bcol').forEach((el, ci) => {
        const { w, hs } = columnLayout(cols[ci], H, gap);
        el.style.width = w + 'px';
        el.querySelectorAll('.bimg').forEach((b, r) => { b.style.width = w + 'px'; b.style.height = hs[r] + 'px'; });
      });
    };
    sizeBanner();
    window.addEventListener('resize', sizeBanner);
    // mouse wheel scrolls the banner sideways on desktop
    strip.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && strip.scrollWidth > strip.clientWidth) {
        const atStart = strip.scrollLeft <= 0 && e.deltaY < 0;
        const atEnd = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1 && e.deltaY > 0;
        if (!atStart && !atEnd) { e.preventDefault(); strip.scrollLeft += e.deltaY; }
      }
    }, { passive: false });

    // lightbox
    const lb = $('#lb'), lbImg = $('#lb-img');
    let cur = 0, lastFocus = null;
    const show = (i) => {
      cur = (i + flat.length) % flat.length;
      const img = flat[cur];
      lbImg.src = imgUrl(img.src);
      lbImg.alt = img.caption || '';
      $('#lb-count').textContent = String(cur + 1).padStart(2, '0') + ' / ' + String(flat.length).padStart(2, '0');
      $('#lb-cap').textContent = img.caption || '';
    };
    const open = (i) => { lastFocus = document.activeElement; show(i); lb.hidden = false; document.body.style.overflow = 'hidden'; $('#lb-close').focus(); };
    const close = () => { lb.hidden = true; document.body.style.overflow = ''; if (lastFocus) lastFocus.focus(); };
    strip.addEventListener('click', (e) => { const b = e.target.closest('.bimg'); if (b) open(+b.dataset.i); });
    $('#lb-close').onclick = close;
    $('#lb-prev').onclick = () => show(cur - 1);
    $('#lb-next').onclick = () => show(cur + 1);
    document.addEventListener('keydown', (e) => {
      if (lb.hidden) return;
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowLeft') show(cur - 1);
      if (e.key === 'ArrowRight') show(cur + 1);
    });
    let x0 = null;
    lb.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1));
      x0 = null;
    });
  }

  /* ---------- cv ---------- */
  function renderCV(data) {
    const s = data.settings, cv = data.cv;
    applySettings(s, s.defaultTheme === 'light' ? 'light' : 'dark');
    document.title = 'CV & contact — Gloria Chu';
    const rows = (arr) => (arr || []).map((r) => `<span>${esc(r.years)}</span><span>${esc(r.text)}</span>`).join('');
    const link = (l) => {
      const addr = String(l.url || '').trim().replace(/^mailto:/i, '');
      if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(addr)) {
        // email: show the address itself, clicking opens the visitor's mail app
        return `<a href="mailto:${esc(addr)}" style="text-transform:none">${esc(addr)}</a>`;
      }
      const ext = /^https?:/i.test(l.url);
      return `<a href="${esc(l.url)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${esc(l.label)}${ext ? ' ↗' : ''}</a>`;
    };
    document.body.innerHTML = `<div class="wrap">
      ${header(data, 'cv')}
      <main class="cv lc">
        <section class="top">
          <h1 class="title">${esc(cv.name)}</h1>
          <div class="intro">${paras(cv.intro)}</div>
          <div class="links">${(cv.links || []).filter((l) => l.url).map(link).join('')}</div>
        </section>
        ${cv.experience && cv.experience.length ? `<section><h2>work experience</h2><div class="grid">${rows(cv.experience)}</div></section>` : ''}
        ${cv.qualifications && cv.qualifications.length ? `<section><h2>qualifications</h2><div class="grid narrow">${rows(cv.qualifications)}</div></section>` : ''}
        ${cv.skills && cv.skills.length ? `<section><h2>skills</h2><ul>${cv.skills.map((x) => `<li>— ${esc(x)}</li>`).join('')}</ul></section>` : ''}
        ${cv.awards && cv.awards.length ? `<section><h2>recognition &amp; publications</h2><div class="grid narrow">${rows(cv.awards)}</div></section>` : ''}
      </main>
    </div>`;
    wireHeader();
  }

  /* ---------- edit button: only for someone logged in to the editor in this browser ---------- */
  function editButton() {
    let token = null;
    try { token = localStorage.getItem('gc_token'); } catch (e) { /* storage blocked */ }
    if (!token) return;
    const a = document.createElement('a');
    a.className = 'edit-btn';
    a.textContent = '✎ edit';
    const slug = new URLSearchParams(location.search).get('p');
    a.href = 'admin/' + ({ project: slug ? '#project=' + encodeURIComponent(slug) : '#projects', cv: '#cv', home: '#home' }[page] || '');
    document.body.appendChild(a);
  }

  /* ---------- discourage saving images (right-click, drag, long-press) ---------- */
  const isImg = (t) => t && (t.tagName === 'IMG' || (t.closest && t.closest('.bimg, .tile .ph, .lightbox figure')));
  document.addEventListener('contextmenu', (e) => { if (isImg(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', (e) => { if (isImg(e.target)) e.preventDefault(); });

  fetch('data/site.json?v=' + Date.now(), { cache: 'no-store' })
    .then((r) => r.json())
    .then((data) => {
      ({ home: renderHome, project: renderProject, cv: renderCV }[page])(data);
      editButton();
      document.body.classList.remove('loading');
    })
    .catch((err) => {
      console.error(err);
      document.body.classList.remove('loading');
      document.body.innerHTML = '<p style="padding:32px">sorry, the page could not load. please refresh.</p>';
    });
})();
