// Se ejecuta antes de pintar la página para evitar un destello del tema equivocado
(function () {
  var guardado = null;
  try { guardado = localStorage.getItem('tema'); } catch (e) { /* almacenamiento bloqueado */ }
  var oscuro = guardado ? guardado === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = oscuro ? 'dark' : 'light';
})();
