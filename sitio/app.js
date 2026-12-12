'use strict';

const $ = id => document.getElementById(id);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const META = 3;
const FILAS = 10;

let diario = [], mensual = [], semanal = [];
let meses = 12, vista = 'semanal', filas = FILAS;
const graficos = {};

// ---------------------------------------------------------------- Formato
const num = (x, dec = 2) => x == null ? '–' : x.toLocaleString('es-CL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const pct = (x, dec = 2) => x == null ? '–' : (x > 0 ? '+' : '') + num(x, dec) + '%';
const dia = f => `${+f.slice(8, 10)} ${MESES[+f.slice(5, 7) - 1]} ${f.slice(0, 4)}`;
const mes = f => `${MESES[+f.slice(5, 7) - 1]} ${f.slice(0, 4)}`;
const variacion = (a, b) => a != null && b ? (a / b - 1) * 100 : null;
const flecha = x => x == null ? '' : x > 0 ? '▲ ' : x < 0 ? '▼ ' : '';

// ---------------------------------------------------------------- Datos
const aObjetos = (columnas, lista) => lista.map(f => Object.fromEntries(columnas.map((c, i) => [c, f[i]])));
const conDato = (lista, campo) => lista.filter(r => r[campo] != null);
const sumarDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ultimoHasta = (lista, campo, clave, tope) => {
  for (let i = lista.length - 1; i >= 0; i--) if (lista[i][clave] <= tope && lista[i][campo] != null) return lista[i];
  return null;
};

function agruparSemanas() {
  const grupos = new Map();
  for (const r of conDato(diario, 'dolar')) {
    const d = new Date(r.fecha + 'T12:00:00Z');
    grupos.set(sumarDias(r.fecha, -((d.getUTCDay() + 6) % 7)), r); // queda el último día hábil de la semana
  }
  return [...grupos.values()].map((r, i, t) => ({ ...r, variacion: i ? variacion(r.dolar, t[i - 1].dolar) : null }));
}

// ---------------------------------------------------------------- Tarjetas
function pintarKpis() {
  const u = (l, c) => { const t = conDato(l, c); return [t[t.length - 1], t[t.length - 2]]; };
  const [uf, ufAnt] = u(diario, 'uf'), [dl, dlAnt] = u(diario, 'dolar');
  const [utm, utmAnt] = u(mensual, 'utm'), [ip, ipAnt] = u(mensual, 'ipsa');
  const [ipc] = u(mensual, 'ipc_var'), [inf] = u(mensual, 'inflacion_12m');
  const cambio = (a, b, texto) => { const v = variacion(a, b); return flecha(v) + pct(v) + ' ' + texto; };
  const datos = [
    ['Dólar observado', '$' + num(dl.dolar), cambio(dl.dolar, dlAnt.dolar, 'vs. día hábil anterior'), dia(dl.fecha)],
    ['UF', '$' + num(uf.uf), cambio(uf.uf, ufAnt.uf, 'vs. día anterior'), dia(uf.fecha)],
    ['UTM', '$' + num(utm.utm, 0), cambio(utm.utm, utmAnt.utm, 'vs. mes anterior'), mes(utm.mes)],
    ['IPSA', num(ip.ipsa, 0), cambio(ip.ipsa, ipAnt.ipsa, 'vs. mes anterior'), mes(ip.mes)],
    ['IPC mensual', num(ipc.ipc_var, 1) + '%', 'Acumulado del año: ' + num(ipc.inflacion_anio, 1) + '%', mes(ipc.mes)],
    ['Inflación 12 meses', num(inf.inflacion_12m, 1) + '%', `Meta del Banco Central: ${META}%`, mes(inf.mes)],
  ];
  $('kpis').replaceChildren(...datos.map(([nombre, valor, detalle, fecha]) => {
    const k = document.createElement('div');
    k.className = 'kpi';
    for (const [clase, texto] of [['nombre', nombre], ['valor', valor], ['suave', detalle], ['suave', fecha]]) {
      const p = document.createElement('p');
      p.className = clase; p.textContent = texto; k.append(p);
    }
    return k;
  }));
}

// ---------------------------------------------------------------- Gráficos
const color = n => getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim();

// Línea vertical que acompaña al cursor
const guia = {
  id: 'guia',
  beforeDatasetsDraw(g) {
    const a = g.tooltip && g.tooltip.getActiveElements();
    if (!a || !a.length) return;
    const { ctx, chartArea: z } = g;
    ctx.save(); ctx.strokeStyle = color('control'); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(a[0].element.x, z.top); ctx.lineTo(a[0].element.x, z.bottom); ctx.stroke(); ctx.restore();
  },
};

function opciones(unidad, dec, decEje) {
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: color('texto'), titleColor: color('superficie'), bodyColor: color('superficie'), padding: 10, boxPadding: 4, usePointStyle: true,
        callbacks: { label: c => ` ${c.dataset.label}: ${unidad === '%' ? num(c.parsed.y, dec) + '%' : unidad + num(c.parsed.y, dec)}` },
      },
    },
    scales: {
      x: { grid: { display: false }, border: { color: color('control') }, ticks: { color: color('suave'), maxTicksLimit: 6, maxRotation: 0, autoSkipPadding: 16 } },
      y: { grid: { color: color('grilla') }, border: { display: false }, ticks: { color: color('suave'), maxTicksLimit: 6, callback: v => num(v, decEje) + (unidad === '%' ? '%' : '') } },
    },
  };
}

function linea(id, etiquetas, datos, nombre, unidad, dec) {
  graficos[id] = new Chart($('g-' + id), {
    type: 'line', plugins: [guia],
    data: { labels: etiquetas, datasets: [{
      label: nombre, data: datos, borderColor: color(id), backgroundColor: color(id), borderWidth: 2, borderJoinStyle: 'round', borderCapStyle: 'round',
      pointRadius: c => c.dataIndex === datos.length - 1 ? 4 : 0, pointBorderColor: color('superficie'), pointBorderWidth: 2, pointHoverRadius: 5, pointHitRadius: 12,
    }] },
    options: opciones(unidad, dec, 0),
  });
}

function pintarGraficos() {
  Object.values(graficos).forEach(g => g.destroy());
  const fin = diario[diario.length - 1].fecha;
  let desde = '0000-00-00';
  if (meses) { const d = new Date(fin + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - meses); desde = d.toISOString().slice(0, 10); }
  // Los indicadores mensuales se publican con atraso: se muestran los últimos N meses con dato
  const ultimos = campo => { const t = conDato(mensual, campo); return meses ? t.slice(-Math.max(meses, 3) - 1) : t; };
  const resumen = (t, campo, etiqueta) => `${etiqueta} · ${pct(variacion(t[t.length - 1][campo], t[0][campo]), 1)} en el período`;

  const dl = conDato(diario, 'dolar').filter(r => r.fecha >= desde);
  linea('dolar', dl.map(r => dia(r.fecha)), dl.map(r => r.dolar), 'Dólar', '$', 2);
  $('n-dolar').textContent = resumen(dl, 'dolar', 'Pesos por dólar, diario');

  const uf = conDato(diario, 'uf').filter(r => r.fecha >= desde);
  linea('uf', uf.map(r => dia(r.fecha)), uf.map(r => r.uf), 'UF', '$', 2);
  $('n-uf').textContent = resumen(uf, 'uf', 'Pesos, diario');

  const ip = ultimos('ipsa');
  linea('ipsa', ip.map(r => mes(r.mes)), ip.map(r => r.ipsa), 'IPSA', '', 0);
  $('n-ipsa').textContent = resumen(ip, 'ipsa', 'Puntos, mensual');

  const pc = ultimos('ipc_var');
  $('n-ipc').textContent = 'Variación porcentual, mensual';
  const op = opciones('%', 1, 0);
  op.plugins.legend = { display: true, position: 'bottom', labels: { color: color('texto'), usePointStyle: true, boxHeight: 7, font: { size: 13 } } };
  graficos.ipc = new Chart($('g-ipc'), {
    type: 'bar', plugins: [guia],
    data: { labels: pc.map(r => mes(r.mes)), datasets: [
      { label: 'IPC mensual', data: pc.map(r => r.ipc_var), backgroundColor: color('ipc'), maxBarThickness: 24, borderRadius: 4, categoryPercentage: .8, order: 3, pointStyle: 'rect' },
      { label: 'Inflación 12 meses', type: 'line', data: pc.map(r => r.inflacion_12m), borderColor: color('inflacion'), backgroundColor: color('inflacion'), borderWidth: 2, pointRadius: c => c.dataIndex === pc.length - 1 ? 4 : 0, pointBorderColor: color('superficie'), pointBorderWidth: 2, pointHoverRadius: 5, order: 1, pointStyle: 'circle' },
      { label: `Meta Banco Central ${META}%`, type: 'line', data: pc.map(() => META), borderColor: color('suave'), borderWidth: 1.5, borderDash: [6, 4], pointRadius: 0, pointHoverRadius: 0, order: 2, pointStyle: 'line' },
    ] },
    options: op,
  });
}

// ---------------------------------------------------------------- Conversor
// Acepta 1.234,56 (Chile) y 1234.56
function leerMonto(texto) {
  const t = texto.trim().replace(/[\s$]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d*)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^\d+([.,]\d*)?$/.test(t)) return Number(t.replace(',', '.'));
  return NaN;
}

function convertir() {
  const monto = leerMonto($('monto').value), unidad = $('unidad').value, f = $('fecha').value;
  const inicio = diario[0].fecha, fin = diario[diario.length - 1].fecha;
  let error = '';
  if (!Number.isFinite(monto)) error = 'Ingresa un monto, por ejemplo 1.500,50';
  else if (!f || f < inicio || f > fin) error = `Elige una fecha entre el ${dia(inicio)} y el ${dia(fin)}`;
  const uf = error ? null : ultimoHasta(diario, 'uf', 'fecha', f);
  const dl = error ? null : ultimoHasta(diario, 'dolar', 'fecha', f);
  const utm = error ? null : ultimoHasta(mensual, 'utm', 'mes', f.slice(0, 7));
  if (!error && !(uf && dl && utm)) error = 'No hay valores publicados para esa fecha. Elige una posterior.';
  $('error-conversor').hidden = !error; $('error-conversor').textContent = error;
  $('resultado').hidden = $('nota-conversor').hidden = !!error;
  if (error) return;
  const valor = { clp: 1, uf: uf.uf, dolar: dl.dolar, utm: utm.utm };
  const pesos = monto * valor[unidad];
  const salida = [['clp', 'Pesos', x => '$' + num(x, 0)], ['uf', 'UF', x => num(x, 4)], ['dolar', 'Dólares', x => 'US$' + num(x, 2)], ['utm', 'UTM', x => num(x, 4)]];
  $('resultado').replaceChildren(...salida.filter(s => s[0] !== unidad).map(([k, nombre, fmt]) => {
    const d = document.createElement('div'), t = document.createElement('dt'), v = document.createElement('dd');
    t.textContent = nombre; v.textContent = fmt(pesos / valor[k]); d.append(t, v); return d;
  }));
  $('nota-conversor').textContent = `UF $${num(uf.uf)} · dólar $${num(dl.dolar)} (${dia(dl.fecha)}) · UTM $${num(utm.utm, 0)} (${mes(utm.mes)})`;
}

// ---------------------------------------------------------------- Tabla
const VISTAS = {
  semanal: { datos: () => semanal, columnas: [['Cierre', r => dia(r.fecha)], ['UF', r => num(r.uf)], ['Dólar', r => num(r.dolar)], ['Var. dólar', r => pct(r.variacion)]] },
  diario: { datos: () => diario, columnas: [['Fecha', r => dia(r.fecha)], ['UF', r => num(r.uf)], ['Dólar', r => num(r.dolar)]] },
  mensual: { datos: () => mensual, columnas: [['Mes', r => mes(r.mes)], ['UTM', r => num(r.utm, 0)], ['IPSA', r => num(r.ipsa, 0)], ['IPC', r => r.ipc_var == null ? '–' : num(r.ipc_var, 1) + '%'], ['Inflación 12m', r => r.inflacion_12m == null ? '–' : num(r.inflacion_12m, 1) + '%'], ['Acum. año', r => r.inflacion_anio == null ? '–' : num(r.inflacion_anio, 1) + '%']] },
};

function pintarTabla() {
  const { datos, columnas } = VISTAS[vista], todos = datos();
  const fila = (tipo, textos) => { const tr = document.createElement('tr'); textos.forEach(t => { const c = document.createElement(tipo); if (tipo === 'th') c.scope = 'col'; c.textContent = t; tr.append(c); }); return tr; };
  const cabeza = document.createElement('thead'), cuerpo = document.createElement('tbody');
  cabeza.append(fila('th', columnas.map(c => c[0])));
  cuerpo.append(...todos.slice(-filas).reverse().map(r => fila('td', columnas.map(c => c[1](r)))));
  $('tabla').replaceChildren(cabeza, cuerpo);
  $('mas').hidden = filas >= todos.length;
}

// ---------------------------------------------------------------- Interacción
function grupo(id, alElegir) {
  $(id).addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    for (const x of $(id).children) x.setAttribute('aria-pressed', x === b);
    alElegir(b.dataset);
  });
}

function rotularTema() { $('tema').textContent = document.documentElement.dataset.theme === 'dark' ? 'Modo claro' : 'Modo oscuro'; }

function conectar() {
  grupo('periodos', d => { meses = +d.meses; pintarGraficos(); });
  grupo('vistas', d => { vista = d.vista; filas = FILAS; pintarTabla(); });
  $('mas').addEventListener('click', () => { filas += 30; pintarTabla(); });
  ['monto', 'unidad', 'fecha'].forEach(id => $(id).addEventListener('input', convertir));
  $('tema').addEventListener('click', () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('tema', t); } catch (e) { /* almacenamiento bloqueado */ }
    rotularTema(); pintarGraficos();
  });
}

$('compartir').addEventListener('click', async () => {
  const url = location.href.split('#')[0];
  try {
    if (navigator.share) { await navigator.share({ title: document.title, url }); return; }
    await navigator.clipboard.writeText(url);
    $('compartir').textContent = 'Link copiado';
    setTimeout(() => { $('compartir').textContent = 'Compartir'; }, 2000);
  } catch (e) { if (e.name !== 'AbortError') prompt('Copia el link:', url); }
});

function avisar(texto) { $('aviso').textContent = texto; $('aviso').hidden = false; }

async function iniciar() {
  rotularTema();
  try {
    const r = await fetch('datos/macro.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    diario = aObjetos(d.columnas_diario, d.diario);
    mensual = aObjetos(d.columnas_mensual, d.mensual);
    semanal = agruparSemanas();
    const cuando = new Date(d.actualizado);
    $('actualizado').textContent = 'Datos del Banco Central de Chile · Actualizado el ' + cuando.toLocaleString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
    const atraso = Math.floor((Date.now() - cuando) / 864e5);
    if (atraso >= 3) avisar(`Los datos no se actualizan hace ${atraso} días. Puede haber valores más recientes en el Banco Central.`);
  } catch (e) {
    console.error(e);
    $('actualizado').textContent = '';
    avisar('No se pudieron cargar los datos. Revisa tu conexión y recarga la página.');
    return;
  }
  $('contenido').hidden = false;
  $('fecha').min = diario[0].fecha;
  $('fecha').max = $('fecha').value = diario[diario.length - 1].fecha;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  pintarKpis(); pintarTabla(); convertir(); conectar(); pintarGraficos();
}

iniciar();
