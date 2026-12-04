/* QG — dictée vocale dans « Mes notes » : on clique sur le micro, on parle, le texte s'écrit presque en direct.
   La reconnaissance tourne sur l'ordinateur (voir stt-worker.js) : ni Windows, ni service en ligne. */
const Dictee = {
  state: 'off', worker: null, ready: false, ctx: null, stream: null, node: null, killer: 0,
  seg: 0, chunks: [], pre: [], speech: false, quiet: 0, len: 0, lastRun: 0, base: '', applied: -1, ta: null,
  SR: 16000, FRAME: 4096,
  bar(html, cls) { const b = $('#dictBar'); if (!b) return; if (!html) { b.hidden = true; b.innerHTML = ''; return; } b.hidden = false; b.className = 'dict-bar ' + (cls || ''); b.innerHTML = html; },
  paint() { const b = $('[data-dict]'); if (!b) return; b.classList.toggle('on', Dictee.state === 'on'); b.classList.toggle('busy', Dictee.state === 'loading'); b.title = Dictee.state === 'on' ? 'Arrêter la dictée' : 'Dicter : parle, ça s\'écrit'; },
  boot() {
    clearTimeout(Dictee.killer); if (Dictee.worker) return;
    Dictee.ready = false; Dictee.gotMsg = false; const w = Dictee.worker = new Worker('js/stt-worker.js?v=' + encodeURIComponent(window.QG_BUILD || ''), { type: 'module' });
    w.onmessage = (e) => {
      const d = e.data || {}; Dictee.gotMsg = true;
      if (d.type === 'progress' && !Dictee.ready) Dictee.bar(`<i class="dict-prog" style="--p:${d.pct}%"></i><span>Téléchargement de la reconnaissance vocale… ${d.pct} %${d.mb > 40 ? ` de ${d.mb} Mo` : ''} · une seule fois</span>`, 'load');
      if (d.type === 'warm' && !Dictee.ready) Dictee.bar('<span>Préparation de la reconnaissance vocale…</span>', 'load');
      if (d.type === 'ready') { Dictee.ready = true; Dictee.model = d; if (Dictee.state !== 'off') { Dictee.state = 'on'; Dictee.paint(); Dictee.bar('<i class="dict-dot"></i><span>Je t\'écoute. Parle normalement, le texte s\'écrit tout seul.</span>', 'live'); Sound.play('on'); } }
      if (d.type === 'error') { toast("La reconnaissance vocale n'a pas pu démarrer sur cet appareil.", 'err'); Dictee.stop(true); Dictee.worker && Dictee.worker.terminate(); Dictee.worker = null; }
      if (d.type === 'result') Dictee.apply(d);
    };
    /* seule une vraie panne de démarrage compte (le moteur signale lui-même ses erreurs de chargement) */
    w.onerror = (ev) => { ev.preventDefault && ev.preventDefault(); if (Dictee.ready || Dictee.gotMsg) return; setTimeout(() => { if (!Dictee.gotMsg && Dictee.worker === w) { toast("La reconnaissance vocale n'a pas pu démarrer sur cet appareil.", 'err'); Dictee.stop(true); w.terminate(); Dictee.worker = null; } }, 8000); };
    w.postMessage({ type: 'load' });
  },
  async toggle() { if (Dictee.state === 'off') await Dictee.start(); else Dictee.stop(); },
  async start() {
    const ta = $('#composerInput'); if (!ta) return;
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(typeof Dev !== 'undefined' ? Dev.audio() : {}), channelCount: 1 } }); }
    catch (_) { return toast('Micro inaccessible. Autorise le micro puis réessaie.', 'err'); }
    Dictee.ta = ta; Dictee.stream = stream; Dictee.state = 'loading'; Dictee.paint();
    Dictee.reset(); Dictee.base = ta.value; Dictee.applied = -1;
    Dictee.bar('<span>Préparation de la reconnaissance vocale…</span>', 'load'); Dictee.boot();
    const ctx = Dictee.ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: Dictee.SR }), src = ctx.createMediaStreamSource(stream);
    const node = Dictee.node = ctx.createScriptProcessor(Dictee.FRAME, 1, 1), mute = ctx.createGain(); mute.gain.value = 0;
    node.onaudioprocess = (e) => Dictee.feed(new Float32Array(e.inputBuffer.getChannelData(0)));
    src.connect(node); node.connect(mute); mute.connect(ctx.destination);
    ta.addEventListener('input', Dictee.typed);
    if (Dictee.ready) { Dictee.state = 'on'; Dictee.paint(); Dictee.bar('<i class="dict-dot"></i><span>Je t\'écoute. Parle normalement, le texte s\'écrit tout seul.</span>', 'live'); Sound.play('on'); }
  },
  /* l'utilisateur corrige au clavier : on repart de ce qu'il a écrit */
  typed() { if (Dictee.writing) return; Dictee.base = Dictee.ta.value; Dictee.reset(); },
  reset() { Dictee.seg++; Dictee.chunks = []; Dictee.pre = []; Dictee.speech = false; Dictee.quiet = 0; Dictee.len = 0; Dictee.lastRun = 0; },
  feed(f) {
    if (Dictee.state === 'off') return; if (!Dictee.ta || !Dictee.ta.isConnected) return Dictee.stop(true);
    let s = 0; for (let i = 0; i < f.length; i += 2) s += f[i] * f[i]; const rms = Math.sqrt(s / (f.length / 2)), ms = f.length / Dictee.SR * 1000;
    Dictee.noise = Dictee.noise == null ? rms : Math.min(Dictee.noise * 0.98 + rms * 0.02, 0.02);
    const voiced = rms > Math.max(0.011, (Dictee.noise || 0) * 2.6);
    if (!Dictee.speech) {
      /* on garde toujours un peu d'avance : le début de la phrase n'est pas coupé */
      Dictee.pre.push(f); if (Dictee.pre.length > 2) Dictee.pre.shift();
      if (!voiced) return; Dictee.speech = true; Dictee.chunks = Dictee.pre.slice(); Dictee.pre = []; Dictee.len = Dictee.chunks.length * f.length; Dictee.quiet = 0; return;
    }
    Dictee.chunks.push(f); Dictee.len += f.length; Dictee.quiet = voiced ? 0 : Dictee.quiet + ms;
    const secs = Dictee.len / Dictee.SR, now = performance.now();
    if (Dictee.quiet >= 760 || secs >= 24) { Dictee.run(true); const keep = Dictee.seg; Dictee.reset(); Dictee.sentFinal = keep; return; }
    if (Dictee.ready && secs >= 0.9 && now - Dictee.lastRun > 950) { Dictee.lastRun = now; Dictee.run(false); }
  },
  run(final) {
    if (!Dictee.worker || !Dictee.len) return; const audio = new Float32Array(Dictee.len); let o = 0; for (const c of Dictee.chunks) { audio.set(c, o); o += c.length; }
    Dictee.worker.postMessage({ type: 'run', seg: Dictee.seg, final, audio }, [audio.buffer]);
  },
  clean(t) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    /* phrases que le modèle invente parfois sur un silence */
    if (/sous-titr|amara\.org|merci d'avoir regard|abonnez-vous|^\W*$|^\[.*\]$|^\(.*\)$/i.test(t)) return '';
    return t;
  },
  apply(d) {
    const ta = Dictee.ta; if (!ta || !ta.isConnected) return;
    if (d.final) { if (d.seg <= Dictee.applied) return; } else if (d.seg !== Dictee.seg || Dictee.state === 'off') return;   /* un passage intermédiaire d'une phrase déjà terminée est ignoré */
    const text = Dictee.clean(d.text), join = Dictee.base && !/[\s\n]$/.test(Dictee.base) && text ? ' ' : '', next = (Dictee.base + join + text).slice(0, 4000);
    Dictee.writing = true; ta.value = next; autosize(ta); refreshSend(); ta.scrollTop = ta.scrollHeight; Dictee.writing = false;
    if (d.final) { Dictee.base = next; Dictee.applied = d.seg; }
  },
  stop(silent) {
    if (Dictee.state === 'off') return;
    if (Dictee.speech && Dictee.len > Dictee.SR * 0.5) Dictee.run(true);     /* la phrase en cours est transcrite une dernière fois */
    Dictee.state = 'off'; Dictee.paint(); Dictee.bar('');
    try { Dictee.node && (Dictee.node.onaudioprocess = null); Dictee.stream && Dictee.stream.getTracks().forEach((t) => t.stop()); Dictee.ctx && Dictee.ctx.close(); } catch (_) { /* déjà fermé */ }
    Dictee.ta && Dictee.ta.removeEventListener('input', Dictee.typed); Dictee.node = Dictee.stream = Dictee.ctx = null; Dictee.reset();
    if (!silent) Sound.play('off');
    /* le moteur vocal est libéré de la mémoire s'il ne sert plus pendant deux minutes */
    clearTimeout(Dictee.killer); Dictee.killer = setTimeout(() => { if (Dictee.state === 'off' && Dictee.worker) { Dictee.worker.terminate(); Dictee.worker = null; Dictee.ready = false; } }, 120000);
  },
};
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-dict]')) { e.preventDefault(); Dictee.toggle(); } });
