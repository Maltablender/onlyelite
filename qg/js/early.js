/* QG — chargé en premier : pose l'ambiance choisie avant le tout premier affichage (pas d'éclair de couleur au lancement) */
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('alcove:prefs') || '{}'), t = p && p.theme, bg = { aurore: '#0d1020', braise: '#160d10', lagon: '#06161c', graphite: '#111216', encre: '#060606' }[t] || '#0b0d12';
    if (t) document.documentElement.dataset.theme = t;
    document.documentElement.style.background = bg;
  } catch (e) { /* stockage indisponible */ }
})();
