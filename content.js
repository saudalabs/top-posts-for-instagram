(() => {
  const APP_ID = '936619743392459'; // id público do app web do Instagram
  const DELAY_MS = 1500;            // pausa entre páginas, pra não ser bloqueado
  const RESERVED = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'tv', 'about', 'legal']);

  // No Firefox, content.fetch faz a requisição "como a página" (com seu login).
  const pageFetch = (typeof content !== 'undefined' && content.fetch) ? content.fetch.bind(content) : fetch;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let stop = false;

  function getUsername() {
    const seg = location.pathname.split('/').filter(Boolean)[0];
    return seg && !RESERVED.has(seg) ? seg : null;
  }

  function headers() {
    const h = { 'x-ig-app-id': APP_ID, 'x-requested-with': 'XMLHttpRequest', 'x-asbd-id': '129477' };
    const csrf = (document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/) || [])[1];
    if (csrf) h['x-csrftoken'] = csrf;
    try { const claim = sessionStorage.getItem('www-claim-v2'); if (claim) h['x-ig-www-claim'] = claim; } catch (e) {}
    return h;
  }

  async function api(url, label) {
    const r = await pageFetch(url, { credentials: 'include', headers: headers() });
    if (r.status === 429) throw new Error('O Instagram limitou as requisições. Espere alguns minutos.');
    if (!r.ok) throw new Error(`Erro do Instagram ${r.status} (${label})`);
    return r.json();
  }

  // Mesma consulta que o site do Instagram usa pra carregar a grade do perfil.
  const POSTS_DOC_ID = '29678261108461971';

  function pageToken(re) {
    for (const s of document.querySelectorAll('script')) {
      const m = s.textContent.match(re);
      if (m) return m[1];
    }
    return null;
  }

  async function graphqlPosts(username, after) {
    const vars = {
      after: after || null, before: null, first: 12, last: null,
      data: { count: 12, include_reel_media_seen_timestamp: true, include_relationship_info: true, latest_besties_reel_media: true, latest_reel_media: true },
      username,
      __relay_internal__pv__PolarisProductTagIndicatorEnabledrelayprovider: true,
      __relay_internal__pv__PolarisLinksInMediaEnabledrelayprovider: true,
      __relay_internal__pv__PolarisMultiCaptionCarouselEnabledrelayprovider: true,
      __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: true,
      __relay_internal__pv__PolarisFeaturesViewCountEnabledrelayprovider: true,
      __relay_internal__pv__PolarisSEOIsCrawlerrelayprovider: false,
      __relay_internal__pv__PolarisThreadsStyleCommentsEnabledrelayprovider: false,
      __relay_internal__pv__PolarisReelsRecoDebugOverlayEnabledrelayprovider: false,
    };
    const form = new URLSearchParams({
      __a: '1', __comet_req: '7', fb_api_caller_class: 'RelayModern',
      fb_api_req_friendly_name: 'PolarisProfilePostsQuery', server_timestamps: 'true',
      doc_id: POSTS_DOC_ID, variables: JSON.stringify(vars),
    });
    const dtsg = pageToken(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/) || pageToken(/"dtsg":\{"token":"([^"]+)"/);
    const lsd = pageToken(/"LSD",\[\],\{"token":"([^"]+)"/);
    if (dtsg) form.set('fb_dtsg', dtsg);
    if (lsd) form.set('lsd', lsd);
    const h = Object.assign(headers(), {
      'content-type': 'application/x-www-form-urlencoded',
      'x-fb-friendly-name': 'PolarisProfilePostsQuery',
    });
    if (lsd) h['x-fb-lsd'] = lsd;
    const r = await pageFetch('https://www.instagram.com/api/graphql', { method: 'POST', credentials: 'include', headers: h, body: form.toString() });
    if (r.status === 429) throw new Error('O Instagram limitou as requisições. Espere alguns minutos.');
    if (!r.ok) throw new Error(`Erro do Instagram ${r.status} (lista de posts)`);
    const j = await r.json();
    const c = j.data && j.data.xdt_api__v1__feed__user_timeline_graphql_connection;
    if (!c) throw new Error('Resposta inesperada do Instagram' + (j.errors ? ': ' + j.errors[0].message : ''));
    return { items: c.edges.map((e) => e.node), more: c.page_info.has_next_page, cursor: c.page_info.end_cursor };
  }

  function toPost(it) {
    const img = it.image_versions2 || (it.carousel_media && it.carousel_media[0].image_versions2);
    return {
      code: it.code,
      likes: it.like_count ?? -1,
      comments: it.comment_count ?? 0,
      views: it.play_count ?? it.ig_play_count ?? it.view_count ?? it.combined_view_count ?? 0,
      date: new Date(it.taken_at * 1000),
      thumb: img && img.candidates && img.candidates.length ? img.candidates[img.candidates.length > 3 ? 3 : 0].url : '',
      caption: (it.caption && it.caption.text) || '',
      type: it.media_type === 2 ? 'Vídeo' : it.media_type === 8 ? 'Carrossel' : 'Foto',
    };
  }

  // ---------- Interface ----------
  const css = (el, s) => (Object.assign(el.style, s), el);
  const el = (tag, s, text) => { const e = css(document.createElement(tag), s || {}); if (text != null) e.textContent = text; return e; };

  const btn = el('button', {
    position: 'fixed', right: '20px', bottom: '20px', zIndex: 99999, padding: '10px 14px',
    borderRadius: '20px', border: 'none', background: '#e1306c', color: '#fff', fontWeight: 'bold',
    cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,.3)', fontSize: '14px',
  }, '🔥 Top posts');
  document.body.appendChild(btn);

  let panel, status, grid, sortSel, posts = [];

  function openPanel(username) {
    if (panel) panel.remove();
    panel = el('div', {
      position: 'fixed', inset: '5%', zIndex: 100000, background: '#fff', color: '#000',
      borderRadius: '12px', boxShadow: '0 4px 30px rgba(0,0,0,.5)', display: 'flex',
      flexDirection: 'column', fontFamily: 'sans-serif', fontSize: '14px',
    });
    const top = el('div', { display: 'flex', gap: '10px', alignItems: 'center', padding: '12px', borderBottom: '1px solid #ddd', flexWrap: 'wrap' });
    top.appendChild(el('b', {}, '@' + username));
    sortSel = el('select');
    [['likes', 'Mais likes'], ['comments', 'Mais comentários'], ['views', 'Mais views (vídeos)'], ['date', 'Mais recentes']]
      .forEach(([v, t]) => { const o = el('option', {}, t); o.value = v; sortSel.appendChild(o); });
    sortSel.onchange = render;
    top.appendChild(sortSel);
    status = el('span', { color: '#555', flex: '1' }, 'Carregando…');
    top.appendChild(status);
    const stopBtn = el('button', { cursor: 'pointer' }, 'Parar');
    stopBtn.onclick = () => { stop = true; };
    const closeBtn = el('button', { cursor: 'pointer' }, 'Fechar ✕');
    closeBtn.onclick = () => { stop = true; panel.remove(); panel = null; };
    top.append(stopBtn, closeBtn);
    grid = el('div', {
      display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
      gap: '12px', padding: '12px', overflowY: 'auto', flex: '1',
    });
    panel.append(top, grid);
    document.body.appendChild(panel);
  }

  function render() {
    if (!grid) return;
    const key = sortSel.value;
    const sorted = [...posts].sort((a, b) => b[key] - a[key]);
    grid.replaceChildren();
    sorted.forEach((p, i) => {
      const a = el('a', { textDecoration: 'none', color: '#000', border: '1px solid #ddd', borderRadius: '8px', overflow: 'hidden', display: 'block' });
      a.href = 'https://www.instagram.com/p/' + p.code + '/';
      a.target = '_blank';
      a.title = p.caption.slice(0, 300);
      const img = el('img', { width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block', background: '#eee' });
      img.src = p.thumb;
      img.referrerPolicy = 'no-referrer';
      const info = el('div', { padding: '6px', fontSize: '13px', lineHeight: '1.4' });
      info.appendChild(el('div', { fontWeight: 'bold' }, `#${i + 1}  ❤️ ${p.likes < 0 ? 'oculto' : p.likes.toLocaleString('pt-BR')}`));
      info.appendChild(el('div', {}, `💬 ${p.comments.toLocaleString('pt-BR')}` + (p.views ? `  ▶️ ${p.views.toLocaleString('pt-BR')}` : '')));
      info.appendChild(el('div', { color: '#777' }, `${p.type} · ${p.date.toLocaleDateString('pt-BR')}`));
      a.append(img, info);
      grid.appendChild(a);
    });
  }

  btn.onclick = async () => {
    const username = getUsername();
    if (!username) { alert('Abra a página de um perfil do Instagram primeiro.'); return; }
    const max = parseInt(prompt('Quantos posts analisar? (mais posts = mais demora)', '200'), 10);
    if (!max) return;

    stop = false;
    posts = [];
    openPanel(username);
    try {
      const total = max;
      const seen = new Set();
      let cursor = null;
      while (!stop && posts.length < total) {
        const page = await graphqlPosts(username, cursor);
        page.items.forEach((it) => { if (!seen.has(it.code)) { seen.add(it.code); posts.push(toPost(it)); } });
        status.textContent = `${posts.length} posts lidos (até ${total})…`;
        render();
        if (!page.more || !page.cursor || !page.items.length) break;
        cursor = page.cursor;
        await sleep(DELAY_MS);
      }
      posts = posts.slice(0, total);
      status.textContent = `Pronto: ${posts.length} posts analisados.` + (posts.some((p) => p.likes < 0) ? ' (alguns com likes ocultos pelo dono)' : '');
      render();
    } catch (e) {
      status.textContent = '⚠️ ' + e.message + (posts.length ? ` — mostrando ${posts.length} posts lidos.` : '');
    }
  };
})();
