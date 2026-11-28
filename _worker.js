// Only Elite sur Cloudflare Pages : liens d'appel propres (onlyelite.pages.dev/appel-equipe/28-novembre-1a2b3c4d)
// avec un aperçu WhatsApp / Discord qui affiche le type d'appel, la personne et la date. Le reste du site est servi tel quel.
const SB = 'https://uzfnkxasmnxvemkdzyur.supabase.co';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV6Zm5reGFzbW54dmVta2R6eXVyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM2MTg3OTksImV4cCI6MjEwOTE5NDc5OX0.-ppu53kIB5d7oYnrHal0kGfJsl_06TqxzOzqOLmmDZk';
const TYPES = { 'appel-modele': 'Appel modèle', 'appel-va': 'Appel VA', 'appel-equipe': 'Appel d’équipe', 'appel-manager': 'Appel manager', 'appel': 'Appel vidéo' };
const MOIS = ['janvier','fevrier','mars','avril','mai','juin','juillet','aout','septembre','octobre','novembre','decembre'];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = s => s.replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
function quand(iso, heure) { const d = new Date(iso); if (isNaN(+d)) return '';
  let s = d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' });
  if (heure) s += ' à ' + d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).replace(':', 'h'); return s; }
async function callPage(req, env, u, type, slug) {
  let title, desc, img = TYPES[type] ? type : 'appel', who = '', room = '', base = '';
  if (type === 'espace') { title = 'Ton espace · Only Elite'; desc = 'Tes appels, ton suivi et tes documents, au même endroit.'; img = 'espace'; }
  else {
    slug = decodeURIComponent(slug || '').toLowerCase(); const m = slug.match(/(?:^|-)([0-9a-f]{8})$/); let card = null;
    if (m) {
      try { const r = await fetch(SB + '/rest/v1/rpc/oe_call_card', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_code: m[1] }) }); if (r.ok) card = await r.json(); } catch (_) { }
      const toks = slug.slice(0, m.index).split('-').filter(Boolean); let end = toks.length;
      if (end >= 2 && MOIS.includes(toks[end - 1]) && /^\d{1,2}$/.test(toks[end - 2])) end -= 2;
      who = cap(toks.slice(0, end).join(' ')).slice(0, 40); base = u.origin + '/' + type + '/' + toks.slice(end).concat(m[1]).join('-');
    }
    title = (TYPES[type] || 'Appel vidéo') + (who ? ' avec ' + who : '') + ' · Only Elite';
    if (card && card.room) { room = card.room; const hote = card.host ? cap(String(card.host)) : '', d = quand(card.at, !!card.sched);
      desc = card.ended ? 'Cet appel est terminé. Merci d’y avoir participé.' : (hote ? hote + ' t’invite à un appel vidéo privé' : 'Tu es invité à un appel vidéo privé') + (d ? ', ' + d : '') + '. Un clic et tu y es, sans rien installer.'; }
    else desc = 'Appel vidéo privé Only Elite. Un clic et tu y es, sans rien installer.';
  }
  const page = await env.ASSETS.fetch(new Request(new URL('/salle/index.html', u.origin)));
  let html = await page.text(); const im = u.origin + '/og/' + img + '.jpg';
  const meta = ['<title>' + esc(title) + '</title>', '<meta name="description" content="' + esc(desc) + '">', '<meta name="robots" content="noindex">',
    '<meta property="og:type" content="website">', '<meta property="og:site_name" content="Only Elite">', '<meta property="og:locale" content="fr_FR">',
    '<meta property="og:title" content="' + esc(title) + '">', '<meta property="og:description" content="' + esc(desc) + '">', '<meta property="og:url" content="' + esc(u.origin + u.pathname) + '">',
    '<meta property="og:image" content="' + esc(im) + '">', '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">', '<meta name="twitter:title" content="' + esc(title) + '">', '<meta name="twitter:description" content="' + esc(desc) + '">', '<meta name="twitter:image" content="' + esc(im) + '">',
    '<meta name="theme-color" content="#eceae6">', '<script>window.OE=' + JSON.stringify({ room, who, base, type }).replace(/</g, '\\u003c') + ';</script>'].join('\n');
  html = html.replace(/<title>[\s\S]*?<\/title>/, meta);
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
export default {
  async fetch(req, env) {
    const u = new URL(req.url), parts = u.pathname.split('/').filter(Boolean), t = parts[0] || '';
    if (/^(appel(-[a-z]+)?|espace)$/.test(t)) {
      // ancien format …/appel-equipe/?28-novembre-1a2b3c4d → on garde le code
      const slug = parts[1] || (u.search.length > 1 ? decodeURIComponent(u.search.slice(1).split('&')[0]) : '');
      if (slug || t === 'espace') return callPage(req, env, u, t, slug);
    }
    return env.ASSETS.fetch(req);
  }
};
