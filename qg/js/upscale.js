/* QG — fond de serveur en GIF ou petite image : agrandissement de qualité.
   Un GIF fait rarement plus de 500 pixels de large ; étiré tel quel sur tout l'écran, il devient baveux.
   Ici chaque image du GIF est redessinée par la carte graphique : interpolation bicubique (contours lisses, pas de gros pixels)
   puis renforcement de la netteté borné aux couleurs voisines (pas de halo), et un grain très fin contre les aplats. */
const Upscale = (() => {
  let cv = null, gl = null, loc = {}, job = 0, cur = null, tw = 1, th = 1, pos = [0.5, 0.5, 1], ready = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const VS = 'attribute vec2 p;varying vec2 v;void main(){v=vec2((p.x+1.)*.5,(1.-p.y)*.5);gl_Position=vec4(p,0.,1.);}';
  const FS = `precision highp float;varying vec2 v;uniform sampler2D t;uniform vec2 ts,cs;uniform vec3 pz;uniform float sharp;
    vec3 cr(vec2 uv){vec2 sp=uv*ts,t1=floor(sp-.5)+.5,f=sp-t1;
      vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,o12=w2/w12;
      vec2 p0=(t1-1.)/ts,p3=(t1+2.)/ts,p12=(t1+o12)/ts;vec3 r=vec3(0.);
      r+=texture2D(t,vec2(p0.x,p0.y)).rgb*w0.x*w0.y;r+=texture2D(t,vec2(p12.x,p0.y)).rgb*w12.x*w0.y;r+=texture2D(t,vec2(p3.x,p0.y)).rgb*w3.x*w0.y;
      r+=texture2D(t,vec2(p0.x,p12.y)).rgb*w0.x*w12.y;r+=texture2D(t,vec2(p12.x,p12.y)).rgb*w12.x*w12.y;r+=texture2D(t,vec2(p3.x,p12.y)).rgb*w3.x*w12.y;
      r+=texture2D(t,vec2(p0.x,p3.y)).rgb*w0.x*w3.y;r+=texture2D(t,vec2(p12.x,p3.y)).rgb*w12.x*w3.y;r+=texture2D(t,vec2(p3.x,p3.y)).rgb*w3.x*w3.y;return r;}
    void main(){float ca=cs.x/cs.y,ia=ts.x/ts.y;vec2 fr=ca>ia?vec2(1.,ia/ca):vec2(ca/ia,1.);
      vec2 uv=v*fr+(1.-fr)*pz.xy;uv=pz.xy+(uv-pz.xy)/pz.z;
      vec3 c=cr(uv);vec2 px=.8/ts;
      vec3 a=texture2D(t,uv+vec2(-px.x,-px.y)).rgb,b=texture2D(t,uv+vec2(px.x,-px.y)).rgb,d=texture2D(t,uv+vec2(-px.x,px.y)).rgb,e=texture2D(t,uv+vec2(px.x,px.y)).rgb;
      vec3 mn=min(min(min(a,b),min(d,e)),c),mx=max(max(max(a,b),max(d,e)),c);
      vec3 o=clamp(c+(c-(a+b+d+e)*.25)*sharp,mn-.015,mx+.015);
      float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
      gl_FragColor=vec4(o+n*.012,1.);}`;
  function init() {
    if (ready) return true; const host = document.querySelector('.wp-photo'); if (!host) return false;
    cv = document.createElement('canvas'); cv.className = 'wp-up'; cv.setAttribute('aria-hidden', 'true'); host.after(cv);
    gl = cv.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'high-performance' }); if (!gl) { cv.remove(); cv = null; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    ['ts', 'cs', 'pz', 'sharp'].forEach((k) => { loc[k] = gl.getUniformLocation(pr, k); });
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(([k, val]) => gl.texParameteri(gl.TEXTURE_2D, k, val));
    addEventListener('resize', () => { if (cur) draw(); });
    ready = true; return true;
  }
  function draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.max(2, Math.min(3840, Math.round(cv.clientWidth * dpr))), h = Math.max(2, Math.min(2160, Math.round(cv.clientHeight * dpr)));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); gl.uniform2f(loc.ts, tw, th); gl.uniform2f(loc.cs, w, h); gl.uniform3f(loc.pz, pos[0], pos[1], pos[2]);
    /* plus l'agrandissement est fort, plus on renforce la netteté */
    gl.uniform1f(loc.sharp, Math.max(0.35, Math.min(1.15, 0.3 + 0.2 * (w / tw)))); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function put(frame) { tw = frame.displayWidth || frame.width; th = frame.displayHeight || frame.height; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, frame); }
  function stop() { ++job; cur = null; cv?.classList.remove('on'); }
  async function start(m) {
    if (!m || !m.src) return stop();
    pos = [m.x / 100, m.y / 100, m.z || 1];
    if (cur === m.src) { if (ready && cv.classList.contains('on')) draw(); return; }
    stop(); cur = m.src; const my = job; let dec = null;
    try {
      if (!('ImageDecoder' in window)) return;
      const res = await fetch(m.src, { mode: 'cors' }); if (!res.ok || my !== job) return;
      const type = (res.headers.get('content-type') || '').split(';')[0].trim() || (/\.gif(\?|$)/i.test(m.src) ? 'image/gif' : /\.webp(\?|$)/i.test(m.src) ? 'image/webp' : '');
      if (!/^image\/(gif|webp|png|apng|avif|jpeg)$/.test(type) || !(await ImageDecoder.isTypeSupported(type))) return;
      dec = new ImageDecoder({ data: res.body, type, preferAnimation: true }); await dec.tracks.ready; await dec.completed; if (my !== job) return;
      const n = dec.tracks.selectedTrack.frameCount, first = await dec.decode({ frameIndex: 0 }); if (my !== job) { first.image.close(); return; }
      /* une photo déjà grande n'a pas besoin de ce traitement */
      if (n <= 1 && first.image.displayWidth >= 1600) { first.image.close(); return; }
      if (!init()) { first.image.close(); return; }
      put(first.image); let d = first.image.duration; first.image.close(); draw(); cv.classList.add('on');
      if (n <= 1 || S.prefs.motion === false) return;
      let i = 1 % n, due = performance.now();
      while (my === job) {
        due += Math.max(20, (d || 100000) / 1000); const wait = due - performance.now(); if (wait < -400) due = performance.now(); await sleep(Math.max(0, wait));
        while ((document.hidden || Idle.on) && my === job) await sleep(400);
        if (my !== job) break;
        const r = await dec.decode({ frameIndex: i }); if (my !== job) { r.image.close(); break; }
        put(r.image); d = r.image.duration; r.image.close(); draw(); i = (i + 1) % n;
      }
    } catch (_) { if (my === job) { cur = null; cv?.classList.remove('on'); } }   /* en cas de souci, l'image normale reste affichée dessous */
    finally { if (my !== job || !cv || !cv.classList.contains('on') || S.prefs.motion === false) { try { dec?.close(); } catch (_) { /* déjà fermé */ } } }
  }
  /* absence prolongée : on libère le décodeur ; l'image normale reste dessous et tout repart au retour */
  Idle.watch((away, deep) => { if (deep && cur) { stop(); } else if (!away && !cur && typeof applyPrefs === 'function') applyPrefs(); });
  return { start, stop };
})();
