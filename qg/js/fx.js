/* QG — ambiances : fonds photo (nature) et fonds animés noir et blanc */
const Wall = (() => {
  let cv, ctx, kind = null, raf = 0, last = 0, W = 0, H = 0, P = [], t = 0, token = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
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
    raf = 0; if (!kind || document.hidden || still.matches) return;
    raf = requestAnimationFrame(loop); const fx = FXS[kind]; if (now - last < 1000 / fx.fps) return; last = now; t += 1 / fx.fps; fx.draw();
  }
  function start() { if (!raf && kind && !document.hidden && !still.matches) raf = requestAnimationFrame(loop); }
  document.addEventListener('visibilitychange', start);
  window.addEventListener('resize', debounce(resize, 200));

  function setFx(k) {
    cv = cv || document.querySelector('.wp-fx'); if (!cv) return; ctx = ctx || cv.getContext('2d');
    if (k === kind) return; kind = FXS[k] ? k : null; cancelAnimationFrame(raf); raf = 0;
    cv.classList.toggle('on', !!kind); if (!kind) { ctx.clearRect(0, 0, cv.width, cv.height); return; }
    resize(); start();
  }
  function setPhoto(id) {
    const el = document.querySelector('.wp-photo'); if (!el) return; const my = ++token;
    if (!id) { el.classList.remove('on'); return; }
    const url = photoUrl(id, innerWidth * (window.devicePixelRatio || 1) > 2000 ? 2800 : 1920);
    if (el.dataset.id === id) { el.classList.add('on'); return; }
    el.classList.remove('on'); const img = new Image();
    img.onload = () => { if (my !== token) return; el.style.backgroundImage = `url("${url}")`; el.dataset.id = id; requestAnimationFrame(() => el.classList.add('on')); };
    img.src = url;
  }
  return { set(theme) { setPhoto(theme.kind === 'photo' ? theme.img : null); setFx(theme.fx || null); } };
})();
applyPrefs();
