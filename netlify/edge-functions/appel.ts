// Liens d'appel personnalisés Only Elite : /appel-modele/ivy-28-novembre-1a2b3c4d
// Sert la salle d'appel avec un bel aperçu (WhatsApp, iMessage, Discord…).
import type { Config, Context } from "@netlify/edge-functions";

const SB = "https://uzfnkxasmnxvemkdzyur.supabase.co";
const KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV6Zm5reGFzbW54dmVta2R6eXVyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM2MTg3OTksImV4cCI6MjEwOTE5NDc5OX0.-ppu53kIB5d7oYnrHal0kGfJsl_06TqxzOzqOLmmDZk";
const TYPES: Record<string, string> = {
  "appel-modele": "Appel modèle", "appel-va": "Appel VA", "appel-equipe": "Appel d’équipe",
  "appel-manager": "Appel manager", "appel": "Appel vidéo",
};
const MOIS = ["janvier","fevrier","février","mars","avril","mai","juin","juillet","aout","août","septembre","octobre","novembre","decembre","décembre"];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const cap = (s: string) => s.replace(/(^|[\s-])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());

function quand(iso: string, heure: boolean) {
  const d = new Date(iso); if (isNaN(+d)) return "";
  const o: Intl.DateTimeFormatOptions = { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" };
  let s = d.toLocaleDateString("fr-FR", o);
  if (heure) s += " à " + d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).replace(":", "h");
  return s;
}

export default async (req: Request, _ctx: Context) => {
  const u = new URL(req.url);
  const parts = u.pathname.split("/").filter(Boolean);
  const type = parts[0] || "appel";
  let title = "", desc = "", img = type, who = "", room = "", base = "";

  if (type === "espace") {
    title = "Ton espace · Only Elite";
    desc = "Tes appels, ton suivi et tes documents, au même endroit.";
  } else {
    const slug = decodeURIComponent(parts[1] || "").toLowerCase();
    const m = slug.match(/(?:^|-)([0-9a-f]{8})$/);
    let card: any = null;
    if (m) {
      try {
        const r = await fetch(SB + "/rest/v1/rpc/oe_call_card", {
          method: "POST",
          headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ p_code: m[1] }),
        });
        if (r.ok) card = await r.json();
      } catch (_) { /* aperçu générique */ }
      // nom de la personne = ce qui précède la date (jour + mois)
      const toks = slug.slice(0, m.index).split("-").filter(Boolean);
      let end = toks.length;
      if (end >= 2 && MOIS.includes(toks[end - 1]) && /^\d{1,2}$/.test(toks[end - 2])) end -= 2;
      who = cap(toks.slice(0, end).join(" ")).slice(0, 40);
      base = u.origin + "/" + type + "/" + toks.slice(end).concat(m[1]).join("-");
    }
    const kind = TYPES[type] || "Appel vidéo";
    if (!TYPES[type]) img = "appel";
    title = kind + (who ? " avec " + who : "") + " · Only Elite";
    if (card && card.room) {
      room = card.room;
      const hote = card.host ? cap(String(card.host)) : "";
      const d = quand(card.at, !!card.sched);
      desc = card.ended
        ? "Cet appel est terminé. Merci d’y avoir participé."
        : (hote ? hote + " t’invite à un appel vidéo privé" : "Tu es invité à un appel vidéo privé") + (d ? ", " + d : "") + ". Un clic et tu y es, sans rien installer.";
    } else {
      desc = "Appel vidéo privé Only Elite. Un clic et tu y es, sans rien installer.";
    }
  }

  const page = await fetch(new URL("/salle/index.html", u.origin));
  let html = await page.text();
  const imgUrl = u.origin + "/og/" + img + ".jpg";
  const canon = u.origin + u.pathname;
  const meta = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Only Elite">`,
    `<meta property="og:locale" content="fr_FR">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(canon)}">`,
    `<meta property="og:image" content="${esc(imgUrl)}">`,
    `<meta property="og:image:secure_url" content="${esc(imgUrl)}">`,
    `<meta property="og:image:type" content="image/jpeg">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(title)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    `<meta name="twitter:image" content="${esc(imgUrl)}">`,
    `<meta name="theme-color" content="#eceae6">`,
    `<script>window.OE=${JSON.stringify({ room, who, base, type }).replace(/</g, "\\u003c")};</script>`,
  ].join("\n");
  html = html.replace(/<title>[\s\S]*?<\/title>/, meta);
  return new Response(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate", "x-robots-tag": "noindex" },
  });
};

export const config: Config = {
  path: ["/appel/*", "/appel-modele/*", "/appel-va/*", "/appel-equipe/*", "/appel-manager/*", "/espace", "/espace/*"],
};
