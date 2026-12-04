/* QG — dictée vocale : reconnaissance de la parole faite sur l'ordinateur lui-même (modèle Whisper).
   Rien n'est envoyé à un service en ligne : le modèle est téléchargé une fois, puis tout se passe ici, sur la carte graphique si possible. */
/* bibliothèque officielle, version figée, chargée à la demande depuis son réseau de diffusion public */
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
let pipeline = null;
async function lib() {
  if (pipeline) return; const m = await import(LIB);
  m.env.allowLocalModels = false;
  m.env.backends.onnx.wasm.numThreads = 1;   /* pas de processus auxiliaires : inutiles ici, et impossibles à lancer sur ce type d'hébergement */
  m.env.backends.onnx.wasm.proxy = false;
  pipeline = m.pipeline;
}

let asr = null, loading = null, busy = false, interim = null; const finals = [];

async function load() {
  if (asr) return; if (loading) return loading;
  loading = (async () => {
    await lib();
    let gpu = false; try { gpu = !!(self.navigator.gpu && await self.navigator.gpu.requestAdapter()); } catch (_) { gpu = false; }
    /* du plus précis au plus léger : on prend le premier qui démarre sur cette machine */
    const tries = gpu
      ? [['onnx-community/whisper-small', { device: 'webgpu', dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' } }],
         ['onnx-community/whisper-base', { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } }],
         ['onnx-community/whisper-base', { device: 'wasm', dtype: 'q8' }]]
      : [['onnx-community/whisper-base', { device: 'wasm', dtype: 'q8' }]];
    let last = null;
    for (const [model, opts] of tries) {
      const files = new Map();
      try {
        const p = await pipeline('automatic-speech-recognition', model, { ...opts, progress_callback: (d) => {
          if (!d || !d.file || !d.total) return; files.set(d.file, [d.loaded || 0, d.total]);
          let a = 0, b = 0; files.forEach(([l, t]) => { a += l; b += t; }); postMessage({ type: 'progress', pct: b ? Math.min(99, Math.round(a / b * 100)) : 0, mb: Math.round(b / 1e6) });
        } });
        postMessage({ type: 'warm' });
        await p(new Float32Array(16000), { language: 'french', task: 'transcribe', max_new_tokens: 4 });   /* premier passage à blanc : la suite est immédiate */
        asr = p; postMessage({ type: 'ready', model: model.split('/')[1], gpu: opts.device === 'webgpu' }); return;
      } catch (e) { last = e; }
    }
    throw last || new Error('aucun modèle');
  })();
  try { await loading; } catch (e) { loading = null; postMessage({ type: 'error', message: String(e && e.message || e).slice(0, 200) }); }
}

async function pump() {
  if (busy || !asr) return; const job = finals.shift() || interim; if (!job) return; if (job === interim) interim = null;
  busy = true;
  try {
    const out = await asr(job.audio, { language: 'french', task: 'transcribe', max_new_tokens: 224 });
    postMessage({ type: 'result', seg: job.seg, final: job.final, text: String((Array.isArray(out) ? out[0] : out).text || '') });
  } catch (e) { postMessage({ type: 'result', seg: job.seg, final: job.final, text: '', failed: true }); }
  busy = false; pump();
}

self.onmessage = async (e) => {
  const d = e.data || {};
  if (d.type === 'load') { await load(); pump(); }
  if (d.type === 'run') { if (d.final) finals.push(d); else interim = d; await load(); pump(); }   /* un passage intermédiaire en retard est remplacé par le plus récent */
};
