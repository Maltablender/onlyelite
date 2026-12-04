/* QG — ambiances : fonds photo (nature) et fonds animés noir et blanc */
const Wall = (() => {
  let cv, ctx, kind = null, raf = 0, last = 0, W = 0, H = 0, P = [], t = 0, token = 0;
  /* les animations suivent le réglage « Animations » de QG (activé par défaut), pas le réglage de Windows */
  const still = { get matches() { return S.prefs.motion === false; } };
  const rnd = (a, b) => a + Math.random() * (b - a);

  const FXS = {
    /* poussières de lumière qui flottent devant la photo */
    motes: {
      fps: 30,
      init() { P = Array.from({ length: 34 }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(6, 70), a: rnd(0.025, 0.11), vx: rnd(-0.12, 0.12), vy: rnd(-0.28, -0.05), ph: rnd(0, 6.28) })); },
      draw() {
        ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = 'lighter';
        for (const p of P) {
          p.x += p.vx + Math.sin(t * 0.4 + p.ph) * 0.12; p.y += p.vy;
          if (p.y < -p.r) { p.y = H + p.r; p.x = rnd(0, W); } if (p.x < -p.r) p.x = W + p.r; if (p.x > W + p.r) p.x = -p.r;
          const a = p.a * (0.65 + 0.35 * Math.sin(t * 0.8 + p.ph)), g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
          g.addColorStop(0, `rgba(255,244,214,${a})`); g.addColorStop(0.55, `rgba(255,240,200,${a * 0.35})`); g.addColorStop(1, 'rgba(255,240,200,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      },
    },
    /* lucioles : petits points lumineux qui errent et clignotent */
    lucioles: {
      fps: 30,
      init() { P = Array.from({ length: 26 }, () => ({ x: rnd(0, W), y: rnd(H * 0.15, H), a: rnd(0, 6.28), s: rnd(0.15, 0.5), ph: rnd(0, 6.28), sp: rnd(0.6, 1.6) })); },
      draw() {
        ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = 'lighter';
        for (const p of P) {
          p.a += rnd(-0.12, 0.12); p.x += Math.cos(p.a) * p.s; p.y += Math.sin(p.a) * p.s * 0.7;
          if (p.x < -20) p.x = W + 20; if (p.x > W + 20) p.x = -20; if (p.y < H * 0.05) p.a = 1.57; if (p.y > H + 20) p.y = H * 0.2;
          const k = Math.max(0, Math.sin(t * p.sp + p.ph)) ** 3; if (k < 0.02) continue;
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 16); g.addColorStop(0, `rgba(240,255,170,${0.95 * k})`); g.addColorStop(0.18, `rgba(210,250,120,${0.5 * k})`); g.addColorStop(1, 'rgba(190,240,90,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, 6.2832); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      },
    },
    /* pollen : fines particules claires portées par le vent */
    pollen: {
      fps: 30,
      init() { P = Array.from({ length: 70 }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(0.7, 2.4), z: rnd(0.3, 1), ph: rnd(0, 6.28) })); },
      draw() {
        ctx.clearRect(0, 0, W, H);
        for (const p of P) {
          p.x += (0.35 + Math.sin(t * 0.3 + p.ph) * 0.25) * p.z; p.y += Math.sin(t * 0.7 + p.ph) * 0.22 - 0.05 * p.z;
          if (p.x > W + 6) { p.x = -6; p.y = rnd(0, H); } if (p.y < -6) p.y = H + 6; if (p.y > H + 6) p.y = -6;
          ctx.fillStyle = `rgba(255,255,245,${(0.25 + 0.55 * p.z) * (0.7 + 0.3 * Math.sin(t * 1.3 + p.ph))})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * p.z, 0, 6.2832); ctx.fill();
        }
      },
    },
    /* brouillard : nappes de brume qui glissent lentement */
    brouillard: {
      fps: 24,
      init() { P = Array.from({ length: 9 }, (_, i) => ({ x: rnd(-W * 0.3, W), y: H * (0.25 + 0.08 * i) + rnd(-40, 40), w: rnd(W * 0.5, W * 0.95), h: rnd(H * 0.16, H * 0.3), v: rnd(0.12, 0.38) * (i % 2 ? 1 : -1), a: rnd(0.05, 0.11) })); },
      draw() {
        ctx.clearRect(0, 0, W, H);
        for (const p of P) {
          p.x += p.v; if (p.x > W + p.w * 0.5) p.x = -p.w * 1.2; if (p.x < -p.w * 1.3) p.x = W + p.w * 0.4;
          ctx.save(); ctx.translate(p.x + p.w / 2, p.y); ctx.scale(1, p.h / p.w);
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.w / 2); g.addColorStop(0, `rgba(235,240,245,${p.a})`); g.addColorStop(0.6, `rgba(235,240,245,${p.a * 0.45})`); g.addColorStop(1, 'rgba(235,240,245,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, 6.2832); ctx.fill(); ctx.restore();
        }
      },
    },
    /* pluie : fins traits obliques, comme derrière une vitre la nuit */
    pluie: {
      fps: 40,
      init() { P = Array.from({ length: 150 }, () => ({ x: rnd(-W * 0.1, W * 1.1), y: rnd(-H, H), l: rnd(10, 26), v: rnd(11, 19), a: rnd(0.06, 0.22) })); },
      draw() {
        ctx.clearRect(0, 0, W, H); ctx.lineWidth = 1; ctx.lineCap = 'round';
        for (const p of P) {
          p.y += p.v; p.x -= p.v * 0.16; if (p.y > H + 30) { p.y = rnd(-120, -10); p.x = rnd(0, W * 1.15); }
          ctx.strokeStyle = `rgba(210,225,255,${p.a})`; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.l * 0.16, p.y - p.l); ctx.stroke();
        }
      },
    },
    /* encre : des filets blancs qui suivent un courant invisible */
    encre: {
      fps: 40,
      init() { ctx.fillStyle = '#060606'; ctx.fillRect(0, 0, W, H); P = Array.from({ length: Math.min(1100, Math.round(W * H / 1700)) }, () => ({ x: rnd(0, W), y: rnd(0, H), life: rnd(40, 260) })); },
      draw() {
        ctx.fillStyle = 'rgba(6,6,6,0.035)'; ctx.fillRect(0, 0, W, H); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.34)'; ctx.beginPath();
        for (const p of P) {
          const a = (Math.sin(p.x * 0.0021 + t * 0.11) + Math.cos(p.y * 0.0027 - t * 0.08) + Math.sin((p.x + p.y) * 0.0013 + t * 0.05)) * 3.1416;
          const nx = p.x + Math.cos(a) * 2.1, ny = p.y + Math.sin(a) * 2.1; ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); p.x = nx; p.y = ny;
          if (--p.life < 0 || nx < 0 || nx > W || ny < 0 || ny > H) { p.x = rnd(0, W); p.y = rnd(0, H); p.life = rnd(40, 260); }
        }
        ctx.stroke();
      },
    },
    /* ondes : des lignes de crête qui respirent */
    ondes: {
      fps: 30,
      init() { },
      draw() {
        ctx.fillStyle = '#050505'; ctx.fillRect(0, 0, W, H); const n = 30, top = H * 0.2, gap = (H * 0.66) / n, cx = W / 2, sp = W * 0.24; ctx.lineWidth = 1.4;
        for (let i = 0; i < n; i++) {
          const y0 = top + i * gap; ctx.beginPath(); ctx.moveTo(0, y0);
          for (let x = 0; x <= W; x += 7) {
            const d = (x - cx) / sp, env = Math.exp(-d * d * 1.1);
            const nse = Math.sin(x * 0.011 + i * 0.9 + t * 0.9) + Math.sin(x * 0.023 - i * 1.7 + t * 1.3) * 0.6 + Math.sin(x * 0.047 + i * 2.3 - t * 0.7) * 0.35;
            ctx.lineTo(x, y0 - Math.max(0, nse + 0.9) * env * gap * 2.3);
          }
          ctx.lineTo(W, y0); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fillStyle = '#050505'; ctx.fill();
          ctx.strokeStyle = `rgba(255,255,255,${0.2 + 0.5 * (i / n)})`; ctx.stroke();
        }
      },
    },
    /* cosmos : étoiles en dérive lente, parfois une étoile filante */
    cosmos: {
      fps: 30,
      init() { P = Array.from({ length: Math.min(380, Math.round(W * H / 5200)) }, () => ({ x: rnd(0, W), y: rnd(0, H), z: rnd(0.15, 1), ph: rnd(0, 6.28) })); P.shoot = null; },
      draw() {
        ctx.fillStyle = '#040405'; ctx.fillRect(0, 0, W, H);
        for (const p of P) {
          p.x -= p.z * 0.16; p.y += p.z * 0.03; if (p.x < -2) { p.x = W + 2; p.y = rnd(0, H); } if (p.y > H + 2) p.y = -2;
          const a = (0.25 + 0.75 * p.z) * (0.6 + 0.4 * Math.sin(t * (0.6 + p.z) + p.ph)); ctx.fillStyle = `rgba(255,255,255,${a})`;
          const r = p.z * 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.2832); ctx.fill();
        }
        if (!P.shoot && Math.random() < 0.004) P.shoot = { x: rnd(W * 0.2, W), y: rnd(0, H * 0.4), l: 0 };
        const s = P.shoot; if (s) { s.x -= 15; s.y += 6.5; s.l++; const g = ctx.createLinearGradient(s.x, s.y, s.x + 150, s.y - 65); g.addColorStop(0, `rgba(255,255,255,${Math.max(0, 0.9 - s.l / 42)})`); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + 150, s.y - 65); ctx.stroke(); if (s.l > 42) P.shoot = null; }
      },
    },
  };

  function resize() { if (!cv || !kind) return; W = cv.width = innerWidth; H = cv.height = innerHeight; FXS[kind].init(); if (still.matches) FXS[kind].draw(); }
  function loop(now) {
    raf = 0; if (!kind || document.hidden || Idle.on || still.matches) return;
    raf = requestAnimationFrame(loop); const fx = FXS[kind]; if (now - last < 1000 / fx.fps) return; last = now; t += 1 / fx.fps; fx.draw();
  }
  function start() { if (!raf && kind && !document.hidden && !Idle.on && !still.matches) raf = requestAnimationFrame(loop); }
  document.addEventListener('visibilitychange', start); Idle.watch(start);
  window.addEventListener('resize', debounce(resize, 200));

  function setFx(k) {
    cv = cv || document.querySelector('.wp-fx'); if (!cv) return; ctx = ctx || cv.getContext('2d');
    if (k === kind) return; kind = FXS[k] ? k : null; cancelAnimationFrame(raf); raf = 0;
    cv.classList.toggle('on', !!kind); if (!kind) { ctx.clearRect(0, 0, cv.width, cv.height); return; }
    resize(); start();
  }
  function setPhoto(id) {
    const el = document.querySelector('.wp-photo'); if (!el) return; const my = ++token;
    if (!id) { el.classList.remove('on'); Upscale.stop(); return; }
    const custom = typeof id === 'object' ? id : null; if (custom) { id = custom.src; Upscale.start(custom); } else Upscale.stop();
    const url = custom ? custom.src : photoUrl(id, Math.min(3840, Math.max(1920, Math.ceil(innerWidth * (window.devicePixelRatio || 1) / 640) * 640)));
    el.style.backgroundPosition = custom ? `${custom.x}% ${custom.y}%` : 'center';
    if (el.dataset.id === id) { el.classList.add('on'); return; }
    el.classList.remove('on'); const img = new Image();
    img.onload = () => { if (my !== token) return; el.style.backgroundImage = `url("${url}")`; el.dataset.id = id; requestAnimationFrame(() => el.classList.add('on')); };
    img.src = url;
  }
  /* fonds vidéo : deux lecteurs qui se relaient en fondu pour une boucle sans coupure */
  let vbox = null, vids = [], vcur = 0, vid = null, vtimer = 0;
  function setVideo(id) {
    const photo = document.querySelector('.wp-photo');
    if (!vbox) { vbox = document.createElement('div'); vbox.className = 'wp-video'; vids = [0, 1].map(() => { const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disablePictureInPicture = true; v.setAttribute('aria-hidden', 'true'); vbox.append(v); return v; }); photo.after(vbox); }
    const custom = id && typeof id === 'object' ? id : null;
    const key = custom ? custom.src : id ? id + (S.prefs.videoHD ? 'h' : 's') : null; if (key === vid) return; vid = key; clearInterval(vtimer);
    vids.forEach((v) => { v.classList.remove('on'); v.pause(); });
    if (!id) { vbox.classList.remove('on'); setTimeout(() => { if (!vid) vids.forEach((v) => { v.removeAttribute('src'); v.load(); }); }, 1500); return; }
    const my = ++token, poster = custom ? custom.poster : videoUrl(id, 'thumb-1080-0.jpg'), src = custom ? custom.src : videoUrl(id, (S.prefs.videoHD ? '1080' : '720') + '.mp4');
    vids.forEach((v) => { v.style.objectPosition = custom ? `${custom.x}% ${custom.y}%` : ''; });
    photo.style.backgroundImage = poster ? `url("${poster}")` : 'none'; photo.style.backgroundPosition = custom ? `${custom.x}% ${custom.y}%` : 'center'; photo.dataset.id = 'v' + key; photo.classList.add('on'); vbox.classList.add('on');
    if (still.matches) return;
    vcur = 0; const a = vids[0]; const begin = () => { if (my === token) vids.forEach((v) => { v.src = src; }); };
    if (performance.now() < 4000) setTimeout(begin, 1800); else begin();
    a.oncanplay = () => { if (my !== token) return; a.oncanplay = null; a.play().then(() => a.classList.add('on')).catch(() => {}); };
    a.onerror = () => { if (my === token && S.prefs.videoHD && !custom) { vids.forEach((v) => { v.src = videoUrl(id, '720.mp4'); }); } };
    vtimer = setInterval(() => {
      const cur = vids[vcur], nxt = vids[1 - vcur]; if (!cur.duration || document.hidden || Idle.on) return;
      if (cur.duration - cur.currentTime < 1.6 && nxt.paused) { nxt.currentTime = 0; nxt.play().then(() => { nxt.classList.add('on'); cur.classList.remove('on'); vcur = 1 - vcur; setTimeout(() => cur.pause(), 1700); }).catch(() => {}); }
    }, 250);
  }
  /* fond vidéo : en pause dès qu'on ne regarde plus QG ; déchargé de la mémoire si l'absence dure, rechargé au retour */
  Idle.watch((away, deep) => {
    if (!vid || still.matches || !vids.length) return;
    if (vid === '__veille__') { if (!away) { vid = null; applyPrefs(); } return; }
    if (deep) { clearInterval(vtimer); vids.forEach((v) => { v.pause(); v.classList.remove('on'); v.removeAttribute('src'); v.load(); }); vid = '__veille__'; return; }
    const v = vids[vcur]; if (away) vids.forEach((x) => x.pause()); else v.play().catch(() => {});
  });
  /* gouttes sur les panneaux : elles frappent le verre, perlent puis coulent, sous le texte */
  const PANES = ['dock', 'side', 'main', 'members'], drops = {}; let dropsOn = false, dtimer = 0;
  function paneCanvas(id) {
    const pane = document.getElementById(id); if (!pane || pane.hidden || !pane.offsetWidth) return null;
    let cv2 = pane.firstElementChild; if (!cv2 || !cv2.classList.contains('pane-fx')) { cv2 = document.createElement('canvas'); cv2.className = 'pane-fx'; cv2.setAttribute('aria-hidden', 'true'); pane.prepend(cv2); }
    if (cv2.width !== pane.clientWidth || cv2.height !== pane.clientHeight) { cv2.width = pane.clientWidth; cv2.height = pane.clientHeight; }
    return cv2;
  }
  function dropStep() {
    if (document.hidden) return;
    for (const id of PANES) {
      const c2 = paneCanvas(id); if (!c2) continue; const w = c2.width, h = c2.height, g = c2.getContext('2d');
      const st = drops[id] || (drops[id] = { mist: [], run: [], w: 0, h: 0 });
      if (st.w !== w || st.h !== h) { st.w = w; st.h = h; st.mist = Array.from({ length: Math.round(w * h / 5200) }, () => ({ x: rnd(0, w), y: rnd(0, h), r: rnd(0.6, 2.1), a: rnd(0.1, 0.32) })); st.run = []; }
      if (Math.random() < Math.min(0.5, w * h / 2400000) && st.run.length < 4 + w * h / 60000) st.run.push({ x: rnd(8, w - 8), y: rnd(0, h * 0.85), r: rnd(3, 6.4), vy: 0, hit: 1, wait: rnd(8, 70), trail: [], wob: rnd(0, 6.28) });
      g.clearRect(0, 0, w, h);
      for (const m of st.mist) { g.fillStyle = `rgba(255,255,255,${m.a})`; g.beginPath(); g.arc(m.x, m.y, m.r, 0, 6.2832); g.fill(); }
      st.run = st.run.filter((d) => d.y < h + 12);
      for (const d of st.run) {
        if (d.hit > 0) { g.strokeStyle = `rgba(255,255,255,${0.45 * d.hit})`; g.lineWidth = 1; g.beginPath(); g.arc(d.x, d.y, d.r + (1 - d.hit) * 16, 0, 6.2832); g.stroke(); d.hit -= 0.09; }
        if (d.wait > 0) d.wait--; else { d.vy = Math.min(d.vy + rnd(0.02, 0.2), 1.4 + d.r * 0.55); if (Math.random() < 0.03) d.vy *= 0.25; d.wob += 0.08; d.x += Math.sin(d.wob) * 0.22; d.y += d.vy; if (d.vy > 0.3) d.trail.push({ x: d.x, y: d.y, a: 0.5 }); }
        for (const m of st.mist) { if (Math.abs(m.x - d.x) < d.r + 1 && Math.abs(m.y - d.y) < d.r + 1) { m.y = rnd(0, h); m.x = rnd(0, w); d.r = Math.min(8, d.r + 0.06); } }
        d.trail = d.trail.filter((p) => (p.a -= 0.0045) > 0); if (d.trail.length > 260) d.trail.splice(0, d.trail.length - 260);
        for (let i = 1; i < d.trail.length; i++) { const p = d.trail[i], q = d.trail[i - 1]; g.strokeStyle = `rgba(255,255,255,${p.a * 0.5})`; g.lineWidth = Math.max(1, d.r * 0.5); g.lineCap = 'round'; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(p.x, p.y); g.stroke(); }
        const gr = g.createRadialGradient(d.x - d.r * 0.35, d.y - d.r * 0.4, 0.2, d.x, d.y, d.r * 1.15);
        gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.35, 'rgba(235,245,255,0.26)'); gr.addColorStop(0.8, 'rgba(20,30,40,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0.3)');
        g.fillStyle = gr; g.beginPath(); g.ellipse(d.x, d.y, d.r * 0.9, d.r * (1.05 + Math.min(0.5, d.vy * 0.22)), 0, 0, 6.2832); g.fill();
      }
    }
  }
  function setDrops(on) {
    on = !!on && !still.matches; if (on === dropsOn) return; dropsOn = on; clearInterval(dtimer);
    if (on) dtimer = setInterval(dropStep, 33); else document.querySelectorAll('.pane-fx').forEach((c) => c.remove());
  }
  return { set(theme) { setDrops(theme.drops); if (theme.kind === 'video') { ++token; setVideo(theme.custom || theme.vid); } else { setVideo(null); setPhoto(theme.kind === 'photo' ? (theme.custom || theme.img) : null); } setFx(theme.fx || null); } };
})();
applyPrefs();
