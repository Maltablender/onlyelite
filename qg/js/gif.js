/* QG — GIF (catalogue Klipy) : sélecteur avec catégories et recherche, pour les messages, la photo, la bannière */
const Gif = {
  key: null,
  async ready() { if (Gif.key === null) { const { data } = await sb.rpc('alc_get_gif_key'); Gif.key = data || ''; } return !!Gif.key; },
  async api(path, params = {}) {
    const u = new URL(`https://api.klipy.com/api/v1/${encodeURIComponent(Gif.key)}/gifs/${path}`);
    Object.entries({ customer_id: uid(), locale: 'fr_FR', ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await fetch(u), j = await r.json().catch(() => null); if (!r.ok || !j || j.result === false) throw new Error('klipy ' + r.status); return j.data || {};
  },
  items(d) {
    return (d.data || []).filter((x) => x && x.type !== 'ad' && x.file).map((x) => {
      /* parmi les tailles et formats proposés, on prend toujours le fichier le plus léger : l'aperçu s'affiche vite, même en 4G */
      const all = (sizes, fmts) => sizes.flatMap((z) => fmts.map((t) => x.file[z] && x.file[z][t]).filter((o) => o && safeUrl(o.url)));
      const light = (l) => l.slice().sort((p, q) => (p.size || 9e9) - (q.size || 9e9))[0] || null;
      /* aperçu : la taille « sm », nette dans la grille (la « xs » était floue une fois agrandie). GIF envoyé : la grande taille, dans son format le plus léger. */
      const th = light(all(['sm'], ['webp', 'gif'])) || light(all(['md', 'hd', 'xs'], ['webp', 'gif'])), full = light(all(['hd'], ['webp', 'gif']).filter((o) => (o.size || 0) < 2500000)) || light(all(['md', 'hd'], ['webp', 'gif'])) || th;
      const still = light(all(['sm', 'md', 'xs'], ['jpg'])), alt = all(['sm', 'xs', 'md'], ['gif', 'webp']).find((o) => th && o.url !== th.url);
      return th && full ? { id: x.id, title: x.title || 'GIF', thumb: th.url, alt: alt ? alt.url : '', still: still ? still.url : '', tw: th.width || 1, thh: th.height || 1, url: full.url, w: full.width || 0, h: full.height || 0 } : null;
    }).filter(Boolean);
  },
  /* les images ne se chargent que lorsqu'elles arrivent à l'écran, quelques-unes à la fois */
  watch(root) {
    Gif.io?.disconnect();
    Gif.io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return; const i = e.target; Gif.io.unobserve(i);
      i.onload = () => i.classList.add('in');
      i.onerror = () => { if (i.dataset.alt) { i.src = i.dataset.alt; i.dataset.alt = ''; } else if (!i.dataset.retry) { i.dataset.retry = 1; setTimeout(() => { i.src = i.dataset.src; }, 1200); } };
      i.src = i.dataset.src;
    }), { root, rootMargin: '260px 0px' });
    return Gif.io;
  },
};

function openGifPicker(onPick) {
  openModal({
    title: 'GIF', width: 620,
    body: `<div id="gifSetup" hidden></div>
      <div id="gifMain" hidden>
        <div class="gif-search"><input id="gifQ" placeholder="Rechercher un GIF : chat, danse, anime, bravo…" maxlength="60" autofocus><button class="btn sm" id="gifBack" hidden>Catégories</button></div>
        <div class="gif-body" id="gifBody"></div>
        <p class="gif-credit">GIF fournis par KLIPY</p>
      </div>`,
    async onMount(w, close) {
      const body = $('#gifBody', w), q = $('#gifQ', w), back = $('#gifBack', w); let token = 0, page = 1, query = null, more = false, busy = false;
      const setup = () => {
        const s = $('#gifSetup', w); s.hidden = false; $('#gifMain', w).hidden = true;
        s.innerHTML = `<p class="hint">Pour activer les GIF, il faut une clé gratuite de KLIPY, le catalogue de GIF. Elle se crée une seule fois, et elle sert ensuite pour toi et ton ami.</p>
          <ol class="gif-steps"><li>Ouvre <a href="https://docs.klipy.com/" target="_blank" rel="noopener">docs.klipy.com</a> et clique sur « Create API Key ».</li><li>Crée ton compte, puis une clé pour une application web.</li><li>Colle la clé ici.</li></ol>
          <div style="display:flex;gap:8px"><input id="gifKey" placeholder="Clé KLIPY" spellcheck="false" autocomplete="off"><button class="btn primary" id="gifKeyOk">Activer</button></div>`;
        $('#gifKeyOk', w).onclick = async () => {
          const k = $('#gifKey', w).value.trim(); if (!/^[A-Za-z0-9_-]{8,200}$/.test(k)) return toast("Cette clé n'a pas le bon format.", 'err');
          Gif.key = k; try { await Gif.api('trending', { per_page: 1 }); } catch (_) { Gif.key = ''; return toast("KLIPY refuse cette clé. Vérifie qu'elle est bien copiée en entier.", 'err'); }
          const { error } = await sb.rpc('alc_set_gif_key', { p_key: k }); if (error) return toast("La clé n'a pas pu être enregistrée.", 'err');
          Sound.play('success'); toast('GIF activés'); s.hidden = true; start();
        };
      };
      const grid = (items, append) => {
        const html = items.map((g) => `<button class="gif-item" data-url="${esc(g.url)}" data-w="${g.w}" data-h="${g.h}" title="${esc(g.title)}" style="aspect-ratio:${g.tw}/${g.thh};${g.still ? `background-image:url('${esc(g.still)}')` : ''}"><img data-src="${esc(g.thumb)}" data-alt="${esc(g.alt)}" alt=""></button>`).join('');
        if (append) body.querySelector('.gif-grid')?.insertAdjacentHTML('beforeend', html); else body.innerHTML = items.length ? `<div class="gif-grid">${html}</div>` : '<p class="pins-empty">Aucun GIF trouvé. Essaie un autre mot.</p>';
        observe();
      };
      const io = Gif.watch(body), observe = () => $$('img[data-src]:not([data-seen])', body).forEach((i) => { i.dataset.seen = 1; io.observe(i); });
      const load = async (append) => {
        if (busy) return; busy = true; const my = ++token; if (!append) { page = 1; body.innerHTML = '<p class="pins-empty">Chargement…</p>'; body.scrollTop = 0; }
        try {
          const d = await Gif.api(query ? 'search' : 'trending', { per_page: 30, page, ...(query ? { q: query } : {}) });
          if (my !== token) return; more = !!d.has_next; grid(Gif.items(d), append);
        } catch (_) { if (my === token && !append) body.innerHTML = '<p class="pins-empty">KLIPY ne répond pas pour le moment. Réessaie dans un instant.</p>'; }
        finally { busy = false; }
      };
      const cats = async () => {
        const my = ++token; query = null; back.hidden = true; q.value = ''; body.innerHTML = '<p class="pins-empty">Chargement…</p>';
        try {
          const d = await Gif.api('categories'); if (my !== token) return; const list = (d.categories || []).slice(0, 24);
          body.innerHTML = `<div class="gif-cats"><button class="gif-cat trend" data-q=""><span>Tendances</span></button>${list.map((c) => `<button class="gif-cat" data-q="${esc(c.query || c.category)}">${safeUrl(c.preview_url) ? `<img data-src="${esc(c.preview_url)}" alt="">` : ''}<span>${esc(c.category || c.query)}</span></button>`).join('')}</div>`; observe();
        } catch (_) { if (my === token) { query = null; back.hidden = true; busy = false; load(false); } }
      };
      const start = () => { $('#gifMain', w).hidden = false; cats(); setTimeout(() => q.focus(), 60); };
      const search = debounce(() => { const v = q.value.trim(); if (!v) return cats(); query = v; back.hidden = false; busy = false; load(false); }, 320);
      q.oninput = search; back.onclick = cats;
      body.onscroll = () => { if (more && !busy && body.querySelector('.gif-grid') && body.scrollHeight - body.scrollTop - body.clientHeight < 300) { page++; load(true); } };
      body.onclick = (e) => {
        const c = e.target.closest('.gif-cat'); if (c) { back.hidden = false; if (c.dataset.q) { query = c.dataset.q; q.value = c.dataset.q; } else query = null; busy = false; Sound.play('tick'); return load(false); }
        const g = e.target.closest('.gif-item'); if (g) { Sound.play('pop'); close(); onPick({ url: g.dataset.url, w: +g.dataset.w || 0, h: +g.dataset.h || 0, title: g.title }); }
      };
      try { if (await Gif.ready()) start(); else setup(); } catch (_) { setup(); }
    },
  });
}
/* envoyer un GIF dans la conversation : l'image reste hébergée chez KLIPY, elle ne prend aucune place dans le stockage de QG */
async function sendGif(g) {
  const conv = convId(); if (!conv || !safeUrl(g.url)) return; const type = S.view.type, reply = S.replyTo;
  const row = { author_id: uid(), content: '', attachments: [{ url: g.url, name: 'GIF', size: 0, type: /\.webp(\?|$)/i.test(g.url) ? 'image/webp' : 'image/gif', ...(g.w && g.h ? { w: g.w, h: g.h } : {}) }], reply_to: reply?.id || null, [type === 'dm' ? 'dm_id' : 'channel_id']: conv };
  const { data, error } = await sb.from('alc_messages').insert(row).select().single(); if (error) return toast("Le GIF n'est pas parti.", 'err');
  if (conv === convId()) { S.replyTo = null; renderReplyBar(); addMessage(data, true); } Sound.play('send'); markRead(conv);
}
/* « changer » une image : depuis l'appareil ou depuis les GIF, puis cadrage */
function chooseMedia(anchor, shape, input, set, more = []) {
  more = more.filter(Boolean);
  const p = openPop(anchor, `<button class="mi" data-a="file">${icon('clip')}Depuis mon appareil</button><button class="mi" data-a="gif">${icon('smile')}Choisir un GIF</button>${more.map((x, i) => `<button class="mi ${x[3] ? 'danger' : ''}" data-a="more" data-i="${i}">${icon(x[1])}${esc(x[0])}</button>`).join('')}`);
  p.onclick = (e) => {
    const b = e.target.closest('[data-a]'), a = b?.dataset.a; if (!a) return; closePops();
    if (a === 'more') return setTimeout(() => more[+b.dataset.i][2](), 30);
    if (a === 'file') return input.click();
    openGifPicker(async (g) => { const crop = await cropModal({ url: g.url, video: false, crop: { x: 50, y: 50, z: 1 } }, shape); if (crop) set(mediaTag(g.url, crop, '')); });
  };
}
