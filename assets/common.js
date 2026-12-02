/* Shared helpers used by the public site and the private editor. */
window.GC = (function () {
  const TITLE_FONTS = {
    'Antonio': '400;500;600;700',
    'Oswald': '400;500;600;700',
    'Bebas Neue': '',
    'Anton': '',
    'League Gothic': '',
    'Big Shoulders Display': '400;500;600;700;800',
    'Archivo Narrow': '400;500;600;700',
    'Playfair Display': '400;500;600;700',
    'DM Serif Display': ''
  };
  const BODY_FONTS = {
    'Helvetica': null, // system font, nothing to load
    'Inter': '400;700',
    'DM Sans': '400;700',
    'Work Sans': '400;700',
    'IBM Plex Sans': '400;700',
    'Karla': '400;700',
    'Space Grotesk': '400;700',
    'Libre Franklin': '400;700'
  };
  const FALLBACK = {
    title: "'Arial Narrow', sans-serif",
    body: "'Helvetica Neue', Helvetica, Arial, sans-serif"
  };
  const CATEGORIES = [
    { id: 'workplace', label: 'workplace', short: 'workplace' },
    { id: 'cultural', label: 'cultural destination', short: 'cultural destination' },
    { id: 'fnb', label: 'hospitality', short: 'hospitality' }
  ];

  /* text colour for a theme (older content had one shared colour) */
  function textColour(c, theme) {
    return (theme === 'light' ? c.textLight : c.textDark) || c.text || '#b56947';
  }

  function fontParam(name, weights) {
    return 'family=' + name.replace(/ /g, '+') + (weights ? ':wght@' + weights : '');
  }

  function loadFonts(s) {
    const parts = [];
    const t = s.titleFont in TITLE_FONTS ? s.titleFont : 'Antonio';
    parts.push(fontParam(t, TITLE_FONTS[t]));
    if (BODY_FONTS[s.bodyFont]) parts.push(fontParam(s.bodyFont, BODY_FONTS[s.bodyFont]));
    const href = 'https://fonts.googleapis.com/css2?' + parts.join('&') + '&display=swap';
    let link = document.getElementById('gc-fonts');
    if (!link) {
      link = document.createElement('link');
      link.id = 'gc-fonts';
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    if (link.href !== href) link.href = href;
  }

  /* Apply colours, fonts and sizes from site settings. theme = 'dark' | 'light' */
  function applySettings(s, theme, root) {
    root = root || document.documentElement;
    const c = s.colors || {};
    const st = root.style;
    st.setProperty('--bg', theme === 'light' ? c.lightBg : c.darkBg);
    st.setProperty('--fg', textColour(c, theme));
    const tf = s.titleFont || 'Antonio';
    st.setProperty('--title-font', `'${tf}', ${FALLBACK.title}`);
    st.setProperty('--body-font', !s.bodyFont || s.bodyFont === 'Helvetica' ? FALLBACK.body : `'${s.bodyFont}', ${FALLBACK.body}`);
    const ts = s.titleSize || {};
    st.setProperty('--title-size', `clamp(${ts.min || 50}px, ${ts.vw || 7}vw, ${ts.max || 105}px)`);
    st.setProperty('--body-size', (s.bodySize || 16.5) + 'px');
    st.setProperty('--lc', s.lowercase === false ? 'none' : 'lowercase');
    if (root === document.documentElement) {
      let meta = document.querySelector('meta[name=theme-color]');
      if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
      meta.content = theme === 'light' ? c.lightBg : c.darkBg;
    }
    loadFonts(s);
  }

  /* Turn a project's flat image list into banner columns of 1–2 images.
     Images are paired in order; an image marked "full" gets a column to itself. */
  function packColumns(images) {
    const cols = [];
    let pending = null;
    (images || []).forEach((img) => {
      if (img.full) {
        if (pending) { cols.push([pending]); pending = null; }
        cols.push([img]);
      } else if (pending) {
        cols.push([pending, img]); pending = null;
      } else pending = img;
    });
    if (pending) cols.push([pending]);
    return cols;
  }

  /* Column width so both images keep their shape and the column fills the banner height. */
  function columnLayout(col, H, gap) {
    const r = (img) => (img.h && img.w ? img.h / img.w : 0.75);
    if (col.length === 1) {
      const w = H / r(col[0]);
      return { w, hs: [H] };
    }
    const w = (H - gap) / (r(col[0]) + r(col[1]));
    return { w, hs: [w * r(col[0]), w * r(col[1])] };
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /* Plain text → paragraphs (blank line = new paragraph, single line break kept). */
  function paras(text) {
    return String(text || '').trim().split(/\n\s*\n/).filter(Boolean)
      .map((p) => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');
  }

  function pad2(n) { return '(' + String(n).padStart(2, '0') + ')'; }

  return { textColour, TITLE_FONTS, BODY_FONTS, CATEGORIES, applySettings, packColumns, columnLayout, esc, paras, pad2 };
})();
