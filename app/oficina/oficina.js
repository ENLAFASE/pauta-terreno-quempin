// Web de oficina: crear proyectos, editar su pauta, publicarla y ver lo que llega de terreno.
// Por ahora entra con las cuentas del servicio (rol ingeniero o administrador). La cuenta de
// QUEMPIN en Microsoft se suma cuando esté configurado el tenant (diseño, §4.3).

import { API, PORTALES, enlacePortal } from '../config.js';
import { nuevoId, nuevoIdDispositivo } from '../util.js';
import {
  tareaNueva, grupoNuevo, copiarContenido, nuevoIdTarea, expandir, unidadesDe, MAX_UNIDADES, leerLista, avanceTarea, resumir, revisionDe, buscar, coincide, fechaCorta,
  nombreMes, tareasQueTocan, etapaDe,
} from '../pauta.js';
import { PLANTILLAS } from './plantillas.js';
import { cadaComun, cadaDe, cicloEnCurso, correrGrupo, correrTarea, heredarCada, llevarAlCiclo, moverTarea, nombreLibre, ponerCada, proximoCiclo,
  sinFrecuencia, sumarMeses } from './programa.js';
import { inicioDe, lunesDe, mesDeSemana, proponer, semanaDeCiclo, sumarDias, tocanEnSemana, visitasDe } from './calendario.js';
import { montarCalendario, textoSemana } from './vista-calendario.js';
import { armarInforme, textoPartidas, crearDocx, datosDeFicha, CAMPOS_FICHA, CAMPOS_INFORME, TIPOS_INFORME, TIPOS_MANTENIMIENTO,
  ESTADOS_EQUIPO, leerEquipos, escribirEquipos, historialHasta, nombreArchivo } from './informe.js';

const $ = (id) => document.getElementById(id);
// La clase es la etapa: ver etapaDe() en pauta.js.
const ETAPA = { borrador: 'Borrador', terreno: 'En terreno', 'por-revisar': 'Por revisar', lista: 'Lista para informe', entregada: 'Entregada, sin factura', facturada: 'Facturada', cerrada: 'Cerrada', contrato: 'Mantención programada', 'contrato-cerrado': 'Programa cerrado' };
const NOMBRE_CADA = { 0: 'En todos los ciclos', 1: 'Mensual', 2: 'Cada 2 meses', 3: 'Trimestral', 4: 'Cada 4 meses', 6: 'Semestral', 12: 'Anual', 24: 'Cada 2 años', s1: 'Semanal', s2: 'Cada 2 semanas' };
const aCada = (v) => (/^s/.test(v) ? v : Number(v)); // las de semanas son texto
const frecuencias = () => Object.entries(NOMBRE_CADA).filter(([v]) => conCalendario || !/^s/.test(v));
const REVISION = { aprobada: 'Aprobada', rechazada: 'Por corregir', 'por-revisar': 'Por revisar' };
const MOMENTO = { antes: 'Antes', durante: 'Durante', despues: 'Después', otro: 'Otro' };

let sesion = leerSesion();
let pautas = [];
let eliminadas = []; // las que se pueden recuperar
let puedeEliminar = false; // un servicio anterior a «Eliminar» no manda la lista de eliminadas: la opción no se muestra
let conCalendario = false; // un servicio anterior no guarda semanas ni frecuencias por semana
let cicloPendiente = null; // desde el calendario: el contrato y la semana del ciclo por crear
let actual = null; // la pauta abierta, con los cambios sin guardar
let enviado = null; // de un contrato: el programa que ya se llevó a su ciclo
let cambios = false;
let ocupado = false;
let elegido = null; // de un contrato: la tarea o el grupo abierto en la ficha

function leerSesion() {
  try { return JSON.parse(localStorage.getItem('sesion-oficina')); } catch { return null; }
}
function guardarSesion() {
  try {
    if (sesion) localStorage.setItem('sesion-oficina', JSON.stringify(sesion));
    else localStorage.removeItem('sesion-oficina');
  } catch { /* sin almacenamiento: habrá que entrar de nuevo */ }
}

function el(etiqueta, props = {}, ...hijos) {
  const { aria, ...resto } = props;
  const e = Object.assign(document.createElement(etiqueta), resto);
  if (aria) e.setAttribute('aria-label', aria);
  e.append(...hijos.filter((h) => h != null));
  return e;
}

class ErrorServicio extends Error {
  constructor(estado, cuerpo) { super(cuerpo.error || `HTTP ${estado}`); this.estado = estado; this.cuerpo = cuerpo; }
}

async function pedir(metodo, ruta, cuerpo) {
  let r;
  try {
    r = await fetch(API + ruta, {
      method: metodo,
      headers: { ...(sesion ? { authorization: `Bearer ${sesion.token}` } : {}), ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
  } catch {
    throw new ErrorServicio(0, { error: 'red' });
  }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !ruta.startsWith('/api/sesion')) {
    // Los cambios sin guardar siguen en pantalla: se vuelve a ella al entrar de nuevo.
    sesion = null;
    guardarSesion();
    $('m-ingreso').textContent = 'Tu sesión venció. Entra de nuevo.';
    ingresar();
  }
  if (!r.ok) throw new ErrorServicio(r.status, j);
  return j;
}

function explicar(e) {
  if (!(e instanceof ErrorServicio)) { console.error(e); return 'Algo falló en esta página. Recárgala y vuelve a intentar.'; }
  const c = e.cuerpo;
  switch (c.error) {
    case 'red': return 'No hay conexión con el servicio. Tus cambios siguen en pantalla: intenta de nuevo.';
    case 'version': return `${c.por || 'Otra persona'} cambió esta pauta mientras la editabas. Copia lo que necesites, vuelve a Proyectos y ábrela de nuevo.`;
    case 'req-ocupado': return `El N° ya lo usa ${c.titulo ? `«${c.titulo}»` : 'otro proyecto'}.`;
    case 'con-evidencia': return `No se puede quitar porque ya tiene fotos o avances: ${c.tareas.slice(0, 5).map((t) => `«${t}»`).join(', ')}${c.tareas.length > 5 ? ` y ${c.tareas.length - 5} más` : ''}. Para recuperarlo, vuelve a Proyectos sin guardar y abre la pauta de nuevo.`;
    case 'sin-tareas': return 'Agrega al menos una tarea antes de publicar.';
    case 'requerimiento': return 'Ese N° de requerimiento no existe en Quempin.';
    case 'quempin': return 'Quempin no respondió. Intenta de nuevo en un momento.';
    case 'sin-conexion': return 'La conexión con Quempin todavía no está configurada.';
    case 'entregada': return 'Este informe ya se marcó como entregado. Reábrelo en «Informe» para cambiarlo.';
    case 'ciclo-repetido': return 'Este contrato ya tiene un ciclo con ese nombre.';
    case 'ciclos-abiertos': return 'Hay ciclos en terreno. Entrégalos o ciérralos antes de cerrar el contrato.';
    case 'contrato-cerrado': return 'El contrato está cerrado. Reábrelo para crear otro ciclo.';
    case 'en-uso': return 'Ya no se puede cambiar la modalidad: el proyecto tiene ciclos, fotos o una versión publicada.';
    case 'cambio': return 'Llegó algo nuevo de terreno mientras la mirabas. Ya está actualizada: revísala de nuevo.';
    case 'permiso': return 'Tu cuenta no puede editar pautas.';
    case 'datos': return c.errores.includes('titulo') ? 'Falta el nombre del proyecto.'
      : c.errores.includes('req') ? 'El N° de requerimiento solo lleva letras, números y guion.'
        : c.errores.includes('nombre') ? 'Hay un grupo o una tarea sin nombre.' : c.errores.includes('unidades') ? `Revisa las unidades: cada equipo lleva nombre y entre 2 y ${MAX_UNIDADES} unidades.`
          : c.errores.includes('tareas') ? 'La pauta quedó demasiado larga. Contando cada unidad, el máximo es de 2.000 tareas.' : 'Hay datos que no se pueden guardar.';
    default: return `El servicio no pudo hacerlo (${e.message}). Intenta de nuevo.`;
  }
}

function ver(vista) {
  for (const v of ['ingreso', 'portal', 'clave', 'lista', 'calendario', 'pauta']) $(`v-${v}`).hidden = v !== vista;
  const dentro = vista === 'lista' || vista === 'calendario' || vista === 'pauta';
  $('salir').hidden = !dentro || enPortal; // dentro del Portal se sale desde el Portal
  $('respaldo').hidden = !dentro || sesion.persona.rol !== 'administrador';
  $('quien').textContent = dentro ? sesion.persona.nombre : '';
}

// ---------- Dentro del Portal QUEMPIN: sin usuario ni clave (docs/ingreso-portal.md) ----------

// Se le pregunta al Portal quién es la persona. Si nadie responde (otra página u otro marco), sale el ingreso de siempre.
let enPortal = window.parent !== window;
let esperaPortal = null;

function ingresar() {
  if (!enPortal) { ver('ingreso'); return; }
  $('m-portal').textContent = 'Entrando con tu cuenta del Portal…';
  $('portal-otra').hidden = true;
  ver('portal');
  clearTimeout(esperaPortal);
  esperaPortal = setTimeout(() => { enPortal = false; ver('ingreso'); }, 4000);
  // Cada mensaje llega solo si el marco está en esa dirección
  for (const p of PORTALES) window.parent.postMessage({ tipo: 'quempin-identidad', correo: (sesion && sesion.correo) || '' }, p);
}
function avisoPortal(texto) {
  $('m-portal').textContent = texto;
  $('portal-otra').hidden = false;
  ver('portal');
}
$('portal-otra').addEventListener('click', ingresar);
window.addEventListener('message', async (e) => {
  if (!PORTALES.includes(e.origin) || e.source !== window.parent || !e.data || e.data.tipo !== 'quempin-identidad') return;
  clearTimeout(esperaPortal);
  if (e.data.estado === 'esperando') return;             // busca la cuenta, o va y vuelve de Microsoft
  if (e.data.estado === 'misma' && sesion) { entrar(); return; }
  if (e.data.estado !== 'ok') { avisoPortal(e.data.mensaje || 'El Portal no pudo decir quién eres.'); return; }
  sesion = null;                                          // la guardada era de otra cuenta o venció
  try {
    const s = await pedir('POST', '/api/sesion/portal', { token: e.data.token, dispositivo: `pc-${nuevoIdDispositivo()}` });
    sesion = s;
    guardarSesion();
    entrar();
  } catch (x) {
    guardarSesion();
    avisoPortal(x.message === 'sin-cuenta' ? `Tu cuenta del Portal (${x.cuerpo.correo}) todavía no está habilitada en la Pauta de terreno. Pídeselo a un administrador de la app.`
      : x.message === 'token' ? 'Microsoft no confirmó tu cuenta. Intenta de nuevo.' : explicar(x));
  }
});

// ---------- Ingreso ----------

$('f-ingreso').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('m-ingreso').textContent = '';
  try {
    const s = await pedir('POST', '/api/sesion', { usuario: $('usuario').value, clave: $('clave').value, dispositivo: `pc-${nuevoIdDispositivo()}` });
    if (s.persona.rol === 'tecnico') {
      sesion = s;
      await pedir('POST', '/api/salir').catch(() => {});
      sesion = null;
      $('m-ingreso').textContent = 'Tu cuenta es de técnico. Usa la app del celular.';
      return;
    }
    sesion = s;
    guardarSesion();
    $('clave').value = '';
    entrar();
  } catch (x) {
    $('m-ingreso').textContent = x.estado === 401 ? 'Usuario o clave incorrectos.'
      : x.estado === 429 ? 'Demasiados intentos. Espera 15 minutos.' : explicar(x);
  }
});

$('f-clave').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('c-nueva').value !== $('c-repetir').value) { $('m-clave').textContent = 'Las dos claves nuevas no coinciden.'; return; }
  try {
    sesion.persona = (await pedir('POST', '/api/clave', { actual: $('c-actual').value, nueva: $('c-nueva').value })).persona;
    guardarSesion();
    e.target.reset();
    entrar();
  } catch (x) {
    $('m-clave').textContent = x.message === 'clave-actual' ? 'La clave actual no es correcta.' : (x.cuerpo && x.cuerpo.mensaje) || explicar(x);
  }
});

$('salir').addEventListener('click', async () => {
  if (!puedeDejar()) return;
  await pedir('POST', '/api/salir').catch(() => {});
  sesion = null;
  actual = null;
  cambios = false;
  guardarSesion();
  $('m-ingreso').textContent = '';
  ver('ingreso');
});

$('respaldo').addEventListener('click', async () => {
  try {
    const copia = await pedir('GET', '/api/respaldo');
    const url = URL.createObjectURL(new Blob([JSON.stringify(copia, null, 1)], { type: 'application/json' }));
    el('a', { href: url, download: `respaldo-terreno-${copia.generado.slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (x) { alert(explicar(x)); }
});

function entrar() {
  if (sesion.persona.cambiarClave) { ver('clave'); return; }
  if (actual && cambios) { ver('pauta'); return; }
  abrirRuta();
}

// ---------- Navegación ----------

const puedeDejar = () => !cambios || confirm('Hay cambios sin guardar. ¿Salir y perderlos?');
let rutaActual = location.hash;

async function abrirRuta() {
  if (!sesion) { ingresar(); return; }
  rutaActual = location.hash;
  const m = /^#\/p\/(.+)$/.exec(location.hash);
  try {
    if (m) {
      const { pauta, calendario: hay } = await pedir('GET', `/api/pautas/${encodeURIComponent(decodeURIComponent(m[1]))}`);
      conCalendario = hay === true;
      abrirPauta(pauta);
      if (cicloPendiente && cicloPendiente.clave === pauta.clave) abrirCicloNuevo(false, cicloPendiente.semana);
      cicloPendiente = null;
    } else {
      actual = null;
      const lista = await pedir('GET', '/api/pautas');
      pautas = lista.pautas;
      conCalendario = lista.calendario === true;
      puedeEliminar = Array.isArray(lista.eliminadas);
      eliminadas = lista.eliminadas || [];
      $('mf-eliminar').hidden = !puedeEliminar;
      if (!enEjecucion.length) traerEnEjecucion(); // sin esperar: la lista ya está al abrir «Nueva pauta»
      const cal = /^#\/calendario(?:\/(.+))?$/.exec(location.hash);
      if (cal) {
        calendario.mostrar(lista, cal[1] && decodeURIComponent(cal[1]));
        ver('calendario');
        return;
      }
      pintarLista();
      ver('lista');
      // El (+) del Portal abre la oficina en «#/nuevo»: el formulario sale de inmediato
      if (location.hash === '#/nuevo') {
        history.replaceState(null, '', '#/');
        rutaActual = '#/';
        if (!$('d-nuevo').open) $('nuevo').click();
      }
    }
  } catch (x) {
    if (x.estado === 401) return;
    pautas = [];
    eliminadas = [];
    pintarLista(explicar(x));
    ver('lista');
  }
}

window.addEventListener('hashchange', () => {
  if (location.hash === rutaActual) return;
  if (!puedeDejar()) { history.replaceState(null, '', rutaActual || '#/'); return; }
  cambios = false;
  abrirRuta();
});
window.addEventListener('beforeunload', (e) => { if (cambios) e.preventDefault(); });

for (const b of document.querySelectorAll('[data-cerrar]')) b.addEventListener('click', () => b.closest('dialog').close());

// ---------- Calendario de los contratos ----------

const calendario = montarCalendario({
  $, el, pedir, NOMBRE_CADA, hoy: () => hoy(), chapa: (p, r) => chapaEtapa(p, r), resumenDe: (p) => resumenDe(p), explicar: (x) => explicar(x),
  recargar: () => abrirRuta(),
  alCrear: (clave, semana) => { cicloPendiente = { clave, semana }; location.hash = `#/p/${encodeURIComponent(clave)}`; },
});

// ---------- Lista ----------

// Los grupos como se trabajan: numerados y, con varias unidades, uno por unidad.
const gruposDe = (p) => expandir(p.contenido, p.avance.unidades);
const resumenDe = (p) => resumir(gruposDe(p), (id) => avanceTarea(p.avance, id));

const chapaEtapa = (p, r) => { const e = etapaDe(p, r); return el('span', { className: `chapa ${e}` }, ETAPA[e]); };

const fichaReq = (p) => (p.req ? el('span', { className: 'n-ficha' }, p.req) : '—');

function pintarLista(error) {
  const texto = $('buscar').value;
  const encontradas = new Set(buscar(pautas, texto));
  // Los ciclos van bajo su contrato. Sin buscar, los ya facturados o cerrados quedan solo dentro de él.
  const etapa = (p) => etapaDe(p, resumenDe(p));
  const ciclosDe = (k) => pautas.filter((p) => p.contrato && p.contrato.clave === k.clave && encontradas.has(p)
    && (texto.trim() || !['facturada', 'cerrada'].includes(etapa(p)))).sort((a, b) => b.mes.localeCompare(a.mes));
  const vistas = pautas.filter((p) => !p.contrato).flatMap((p) => {
    const suyos = p.esContrato ? ciclosDe(p) : [];
    return encontradas.has(p) || suyos.length ? [p, ...suyos] : [];
  });
  $('filas').replaceChildren(...vistas.map((p) => {
    const r = resumenDe(p);
    if (p.esContrato) {
      const suyos = pautas.filter((x) => x.contrato && x.contrato.clave === p.clave);
      const n = suyos.length;
      const proximo = n && p.estado !== 'cerrada' ? proximoDe(p, suyos) : null;
      return el('tr', { className: 'fila-contrato' }, el('td', { className: 'num' }, fichaReq(p)),
        el('td', {}, el('a', { href: `#/p/${encodeURIComponent(p.clave)}` }, p.titulo), el('small', {}, p.lugar)),
        el('td', {}, chapaEtapa(p, r)), el('td', { colSpan: 4, className: 'suave' }, ...(n || p.estado === 'cerrada' ? [`${n} ${n === 1 ? 'ciclo' : 'ciclos'}`, proximo ? ' · ' : '',
          proximo ? (proximo.ya ? el('b', {}, cuandoToca(proximo)) : cuandoToca(proximo)) : ''] : [conTareas(p) && parteDespues(p) ? `Parte la semana del ${textoSemana(lunesDe(inicioDe(p, [])))}` : botonPublicar(p)])), celdaOpciones(p));
    }
    return el('tr', { className: p.contrato ? 'fila-ciclo' : '' },
      el('td', { className: 'num' }, p.contrato ? '' : fichaReq(p)),
      el('td', {}, el('a', { href: `#/p/${encodeURIComponent(p.clave)}` }, p.titulo), el('small', {}, p.contrato ? '' : p.lugar)),
      el('td', {}, chapaEtapa(p, r),
        p.estado === 'publicada' && p.sinPublicar ? el('small', {}, 'Con cambios sin publicar') : null),
      porPublicar(p) ? el('td', {}, botonPublicar(p)) : el('td', { className: 'num' }, r.total ? `${r.realizadas} de ${r.total} (${r.porcentaje} %)` : '—'),
      el('td', {}, r.porRevisar ? el('b', {}, `${r.porRevisar} por revisar`) : r.aprobadas ? `${r.aprobadas} aprobadas` : '—', r.porCorregir ? el('small', {}, `${r.porCorregir} por corregir`) : null),
      el('td', { className: 'num' }, String(r.fotos + p.avance.sinItem)),
      el('td', {}, p.avance.reporte ? `${fechaCorta(p.avance.reporte.visita)} · ${p.avance.reporte.por}` : '—'),
      celdaOpciones(p));
  }));
  $('sin-filas').hidden = vistas.length > 0;
  $('sin-filas').textContent = error || (pautas.length ? 'Ningún proyecto coincide con la búsqueda.' : 'Todavía no hay proyectos. Crea la primera pauta con «Nueva pauta».');
  $('ver-eliminados').hidden = !eliminadas.length;
  $('ver-eliminados').textContent = `Eliminados (${eliminadas.length})`;
}
$('buscar').addEventListener('input', () => pintarLista());

// Lo que los técnicos todavía no ven se publica desde la lista (pedido de Cristóbal, 2026-12-30). Sin tareas no hay qué enviar: lleva a escribirlas.
function botonPublicar(p) {
  if (!conTareas(p)) return el('span', { className: 'publicar' }, el('span', { className: 'suave' }, 'Sin tareas todavía'), el('a', { href: `#/p/${encodeURIComponent(p.clave)}` }, 'Agregar tareas'));
  const aviso = el('span', { className: 'error' });
  const b = el('button', { type: 'button', className: 'principal', aria: `Publicar ${nombreDe(p)}`, onclick: async () => {
    b.disabled = true;
    aviso.textContent = '';
    try {
      if (p.esContrato) await publicarPrograma(p.clave, p.contenido); else await publicarPauta(p);
      ({ pautas } = await pedir('GET', '/api/pautas'));
      pintarLista();
    } catch (x) { aviso.textContent = explicar(x); b.disabled = false; }
  } }, 'Publicar');
  return el('span', { className: 'publicar' }, b, aviso);
}

// ---------- Opciones de cada proyecto: compartir y eliminar (CM, 2026-12-30) ----------

let elegida = null; // el proyecto del menú abierto
const nombreDe = (p) => (p.contrato ? `${p.contrato.titulo || p.contrato} · ${p.titulo}` : p.titulo);

function celdaOpciones(p) {
  const b = el('button', { type: 'button', title: 'Opciones', aria: `Opciones de ${nombreDe(p)}` }, '⋯');
  b.setAttribute('aria-haspopup', 'menu');
  b.addEventListener('click', () => {
    elegida = p;
    const menu = $('menu-fila');
    menu.showPopover();
    const r = b.getBoundingClientRect();
    const abajo = r.bottom + 4 + menu.offsetHeight <= innerHeight;
    menu.style.top = `${Math.max(8, abajo ? r.bottom + 4 : r.top - 4 - menu.offsetHeight)}px`;
    menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
    $('mf-compartir').focus();
  });
  return el('td', { className: 'opciones' }, b);
}
$('menu-fila').addEventListener('keydown', (e) => {
  if (e.key === 'Tab') { $('menu-fila').hidePopover(); return; }
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  $(puedeEliminar && document.activeElement === $('mf-compartir') ? 'mf-eliminar' : 'mf-compartir').focus();
});
// Es fijo en la ventana: al mover la página quedaría lejos de su fila
addEventListener('scroll', () => { if ($('menu-fila').matches(':popover-open')) $('menu-fila').hidePopover(); }, true);

$('mf-compartir').addEventListener('click', () => {
  $('menu-fila').hidePopover();
  const nombre = nombreDe(elegida);
  const enlace = enlacePortal(elegida.clave);
  $('co-titulo').textContent = nombre;
  $('co-enlace').value = enlace;
  $('co-aviso').textContent = '';
  $('co-correo').href = `mailto:?subject=${encodeURIComponent(`Pauta de terreno: ${nombre}`)}&body=${encodeURIComponent(`${nombre}\n${enlace}`)}`;
  $('co-whatsapp').href = `https://wa.me/?text=${encodeURIComponent(`${nombre}\n${enlace}`)}`;
  $('d-compartir').showModal();
  $('co-copiar').focus();
});
$('co-copiar').addEventListener('click', async () => {
  let copiado = true;
  try {
    await navigator.clipboard.writeText($('co-enlace').value);
  } catch { // dentro del marco del Portal el navegador no deja usar el portapapeles directo
    $('co-enlace').select();
    copiado = document.execCommand('copy');
  }
  $('co-aviso').textContent = copiado ? 'Enlace copiado.' : 'No se pudo copiar. Selecciona el enlace y usa Ctrl+C.';
});

$('mf-eliminar').addEventListener('click', () => {
  $('menu-fila').hidePopover();
  const p = elegida;
  const suyas = p.esContrato ? pautas.filter((x) => x.contrato && x.contrato.clave === p.clave) : [];
  const fotos = [p, ...suyas].reduce((n, x) => n + resumenDe(x).fotos + x.avance.sinItem, 0);
  const tiene = [suyas.length ? `${suyas.length} ${suyas.length === 1 ? 'ciclo' : 'ciclos'}` : '', fotos ? `${fotos} ${fotos === 1 ? 'foto' : 'fotos'}` : ''].filter(Boolean).join(' y ');
  $('el-titulo').textContent = `¿Eliminar «${nombreDe(p)}»?`;
  $('el-detalle').textContent = `${tiene ? `Tiene ${tiene}. ` : ''}Deja de verse en la oficina, en los celulares y en el Portal. Lo puedes recuperar en «Eliminados».`;
  $('m-eliminar').textContent = '';
  $('el-si').disabled = false;
  $('d-eliminar').showModal();
});
$('el-si').addEventListener('click', async () => {
  $('el-si').disabled = true;
  try {
    await pedir('POST', `/api/pautas/${encodeURIComponent(elegida.clave)}/eliminar`, { version: elegida.version });
    $('d-eliminar').close();
    await abrirRuta();
  } catch (x) {
    if (x.message === 'version' || x.message === 'proyecto') await abrirRuta(); // la lista al día, detrás del aviso
    else $('el-si').disabled = false;
    $('m-eliminar').textContent = x.message === 'version' ? 'Otra persona cambió este proyecto. La lista ya está al día: revísalo y vuelve a intentar.'
      : x.message === 'proyecto' ? 'Este proyecto ya estaba eliminado.'
        : x.message === 'entregada' ? 'Tiene un informe entregado. Reábrelo en «Informe» antes de eliminar.' : explicar(x);
  }
});

function pintarEliminados() {
  $('ed-lista').replaceChildren(...eliminadas.map((e) => {
    const b = el('button', { type: 'button', aria: `Recuperar ${nombreDe(e)}` }, 'Recuperar');
    b.addEventListener('click', async () => {
      b.disabled = true;
      $('m-eliminados').textContent = '';
      try {
        const { ocupado } = await pedir('POST', `/api/pautas/${encodeURIComponent(e.clave)}/recuperar`);
        await abrirRuta();
        pintarEliminados();
        if (ocupado) $('m-eliminados').textContent = `«${e.titulo}» volvió sin su N° ${ocupado.req}: ahora lo usa «${ocupado.titulo}».`;
        else if (!eliminadas.length) $('d-eliminados').close();
      } catch (x) {
        b.disabled = false;
        $('m-eliminados').textContent = x.message === 'contrato-eliminado' ? 'Su contrato también está eliminado. Recupera primero el contrato.' : explicar(x);
      }
    });
    return el('li', {}, el('span', {}, `${e.req ? `${e.req} · ` : ''}${nombreDe(e)}`, el('small', {}, `Eliminado el ${new Date(e.t).toLocaleDateString('es-CL')} por ${e.por}`)), b);
  }));
}
$('ver-eliminados').addEventListener('click', () => {
  $('m-eliminados').textContent = '';
  pintarEliminados();
  $('d-eliminados').showModal();
});

$('nuevo').addEventListener('click', () => {
  $('f-nuevo').reset();
  $('m-nuevo').textContent = '';
  $('n-quempin').textContent = '';
  puestos = {};
  opcionesInicio();
  soltarProyecto(enEjecucion.length > 0);
  $('d-nuevo').showModal();
  traerEnEjecucion();
});

// ---------- Elegir un proyecto en ejecución (2026-12-30) ----------
// N°, nombre y lugar vienen de Quempin, los mismos del Portal: así una pauta no queda con otro nombre ni
// con un N° mal escrito. Sin conexión con Quempin, o para algo que no está en la lista, se escribe a mano.

let enEjecucion = [];

async function traerEnEjecucion() {
  try {
    enEjecucion = (await pedir('GET', '/api/requerimientos')).proyectos;
  } catch (x) {
    // 404: el servicio publicado aún no tiene la lista. Sin conexión configurada tampoco hay qué avisar.
    if (sesion && !enEjecucion.length && !['sin-conexion', 'no-existe', 'datos'].includes(x.message)) $('n-quempin').textContent = `${explicar(x)} Puedes escribir el proyecto a mano.`;
    return;
  }
  $('lista-req').replaceChildren(...enEjecucion.map((p) => el('option', { value: p.req }, p.titulo)));
  if (!$('d-nuevo').open) return;
  const intacto = !['n-req', 'n-titulo', 'n-lugar'].some((id) => $(id).value);
  if ($('n-elegir').hidden && intacto && enEjecucion.length) soltarProyecto(true);
  else pintarEnEjecucion();
}

// conLista: muestra la lista para elegir; si no, los campos vacíos para escribir.
function soltarProyecto(conLista) {
  for (const id of ['n-req', 'n-titulo', 'n-lugar']) { $(id).value = ''; $(id).readOnly = false; }
  puestos = {};
  $('n-quempin').textContent = '';
  $('n-elegir').hidden = !conLista;
  $('n-datos').hidden = conLista;
  $('n-crear').hidden = conLista;
  $('n-titulo').required = !conLista; // oculto y obligatorio, el navegador no deja enviar
  $('n-de-lista').hidden = !enEjecucion.length;
  $('n-elegido').hidden = true;
  for (const c of ['req', 'titulo', 'lugar']) $(`n-caja-${c}`).hidden = false;
  if (conLista) { $('n-buscar').value = ''; pintarEnEjecucion(); if ($('d-nuevo').open) $('n-buscar').focus(); }
}

function pintarEnEjecucion() {
  const conPauta = new Map(pautas.filter((p) => p.req && !p.contrato).map((p) => [p.req, p]));
  const hallados = enEjecucion.filter((p) => coincide($('n-buscar').value, `${p.req} ${p.titulo} ${p.corto} ${p.lugar}`));
  $('n-lista').replaceChildren(...(hallados.length ? hallados.map((p) => {
    const ya = conPauta.get(p.req);
    return el('li', {}, el('button', { type: 'button', onclick: () => (ya ? irAPauta(ya.clave) : elegirProyecto(p)) },
      el('b', {}, p.req), el('span', {}, p.corto || p.titulo),
      el('small', {}, [ya ? 'Ya tiene pauta: ábrela' : '', p.corto ? p.titulo : '', p.lugar].filter(Boolean).join(' · '))));
  }) : [el('li', { className: 'vacio' }, 'Ningún proyecto en ejecución coincide.')]));
}

function irAPauta(clave) {
  $('d-nuevo').close();
  location.hash = `#/p/${encodeURIComponent(clave)}`;
}

function elegirProyecto(p) {
  soltarProyecto(false);
  $('n-req').value = p.req;
  $('n-titulo').value = p.titulo;
  $('n-lugar').value = p.lugar;
  $('n-req').readOnly = true;
  $('n-titulo').readOnly = true;
  $('n-lugar').readOnly = Boolean(p.lugar); // la Planilla no siempre trae el lugar: ahí sí se escribe
  $('n-de-lista').hidden = true;
  $('n-elegido').hidden = false;
  $('n-caja-req').hidden = true;
  $('n-caja-titulo').hidden = true;
  $('n-caja-lugar').hidden = Boolean(p.lugar);
  $('n-e-req').textContent = p.req;
  $('n-e-nombre').textContent = p.corto || p.titulo;
  $('n-e-detalle').textContent = [p.corto ? p.titulo : '', p.lugar].filter(Boolean).join(' · ');
  $(p.lugar ? 'n-crear' : 'n-lugar').focus();
}

$('n-buscar').addEventListener('input', pintarEnEjecucion);
$('n-buscar').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault(); // Enter no crea nada: elige si queda uno solo
  const b = $('n-lista').querySelectorAll('button');
  if (b.length === 1) b[0].click();
});
$('n-a-mano').addEventListener('click', () => { soltarProyecto(false); $('n-req').focus(); });
$('n-de-lista').addEventListener('click', () => soltarProyecto(true));
$('n-cambiar').addEventListener('click', () => soltarProyecto(true));

// ¿Desde dónde partes?: la pauta nace con sus tareas, sin tener que buscarlas después
function opcionesInicio() {
  const otras = pautas.filter((p) => p.contenido.grupos.length);
  $('n-plantilla').replaceChildren(...PLANTILLAS.map((p) => el('option', { value: p.id }, p.nombre)));
  $('n-copiar').replaceChildren(...otras.map((p) => el('option', { value: p.clave }, nombreDe(p))));
  $('n-caja-copiar').hidden = !otras.length;
  pintarInicio();
}
const inicio = () => $('f-nuevo').querySelector('[name="inicio"]:checked').value;
function partida() {
  const como = inicio();
  if (como === 'plantilla') return copiarContenido(PLANTILLAS.find((p) => p.id === $('n-plantilla').value));
  if (como === 'copiar') return copiarContenido(pautas.find((p) => p.clave === $('n-copiar').value).contenido);
  return { grupos: leerLista($('n-pegar').value) };
}
const cadaElegida = () => $('f-nuevo').querySelector('[name="n-cada"]:checked')?.value;
function contenidoInicio() {
  const c = partida();
  if (!$('n-contrato').checked) sinFrecuencia(c.grupos);
  else if (cadaElegida() !== 'varia') {
    if (!c.grupos.length) c.grupos.push(grupoNuevo('Tareas')); // sin tareas todavía, la frecuencia espera en su grupo
    ponerCada(c.grupos, Number(cadaElegida()));
  }
  return c;
}
function pintarInicio() {
  const como = inicio();
  for (const c of ['plantilla', 'copiar', 'pegar']) $(`n-${c}`).hidden = c !== como;
  const g = partida().grupos;
  // Lo copiado puede traer su frecuencia: se conserva, salvo que se elija otra
  if (como === 'copiar' && !cadaElegida() && g.some((x) => x.cada || x.tareas.some((t) => t.cada))) $('f-nuevo').querySelector('[name="n-cada"][value="varia"]').checked = true;
  $('n-caja-cada').hidden = $('n-caja-cada').disabled = !$('n-contrato').checked; // desactivada no se exige
  $('n-cada-nota').textContent = cadaElegida() === 'varia' ? 'La eliges en el paso siguiente, para todas o tarea por tarea.' : 'Si alguna tarea va distinta, la cambias después.';
  const n = g.reduce((s, x) => s + x.tareas.length, 0);
  $('n-cuenta').textContent = g.length ? `${g.length} ${g.length === 1 ? 'grupo' : 'grupos'}, ${n} ${n === 1 ? 'tarea' : 'tareas'}` : '';
}
for (const r of $('f-nuevo').querySelectorAll('[name="inicio"], [name="modalidad"], [name="n-cada"]')) r.addEventListener('change', pintarInicio);
for (const c of ['plantilla', 'copiar', 'pegar']) $(`n-${c}`).addEventListener('input', pintarInicio);

// Con el N° se completan nombre y lugar desde Quempin. No se pisa lo que la persona ya escribió.
let puestos = {};
$('n-req').addEventListener('change', async () => {
  const req = $('n-req').value.trim();
  const deLista = enEjecucion.find((p) => p.req === req);
  if (deLista && !pautas.some((p) => p.req === req)) { elegirProyecto(deLista); return; }
  const aviso = $('n-quempin');
  aviso.textContent = req ? 'Buscando en Quempin…' : '';
  let q = { titulo: '', lugar: '' };
  let texto = '';
  if (req) {
    try {
      q = (await pedir('GET', `/api/requerimientos/${encodeURIComponent(req)}`)).requerimiento;
      const n = Object.keys(q.datos).length;
      texto = `Encontrado en Quempin${q.datos.cliente ? `: ${q.datos.cliente}` : ''}. ${n ? `Trae ${n} ${n === 1 ? 'dato' : 'datos'} para el informe.` : 'No trae datos para el informe.'}`;
    } catch (x) {
      texto = x.message === 'sin-conexion' ? '' : `${explicar(x)} Puedes crear el proyecto igual.`;
    }
  }
  if ($('n-req').value.trim() !== req) return; // ya escribió otro N°
  aviso.textContent = texto;
  for (const campo of ['titulo', 'lugar']) {
    const i = $(`n-${campo}`);
    if (!i.value || i.value === puestos[campo]) { i.value = q[campo]; puestos[campo] = q[campo]; }
  }
});
$('f-nuevo').addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = e.submitter;
  boton.disabled = true;
  try {
    const { pauta } = await pedir('POST', '/api/pautas', { titulo: $('n-titulo').value, lugar: $('n-lugar').value, req: $('n-req').value, contrato: $('n-contrato').checked });
    const contenido = contenidoInicio();
    // Ya está creada: si las tareas no se pudieron guardar se abre igual, y se agregan ahí
    if (contenido.grupos.length) await pedir('PUT', rutaPauta(pauta.clave), { version: pauta.version, titulo: pauta.titulo, lugar: pauta.lugar, req: pauta.req || '', contenido }).catch((x) => { alert(`La pauta se creó, pero sin sus tareas. ${explicar(x)}`); });
    $('d-nuevo').close();
    location.hash = `#/p/${encodeURIComponent(pauta.clave)}`;
  } catch (x) { $('m-nuevo').textContent = explicar(x); } finally { boton.disabled = false; }
});

// ---------- Editor ----------

function abrirPauta(p) {
  actual = p;
  enviado = structuredClone(p.contenido);
  cambios = false;
  elegido = null;
  verFicha(false);
  $('p-titulo').value = p.titulo;
  $('p-lugar').value = p.lugar;
  $('p-req').value = p.req || '';
  $('p-error').textContent = '';
  const ciclo = Boolean(p.contrato);
  $('p-volver').href = ciclo ? `#/p/${encodeURIComponent(p.contrato.clave)}` : '#/';
  $('p-volver').textContent = ciclo ? '← Contrato' : '← Proyectos';
  $('p-nombre-titulo').textContent = ciclo ? 'Ciclo' : p.esContrato ? 'Contrato' : 'Proyecto';
  $('p-caja-req').hidden = ciclo;
  $('p-ficha-titulo').textContent = ciclo ? 'Nombre y lugar' : 'Nombre, lugar y N° de requerimiento';
  $('p-ficha').open = p.esContrato || !p.titulo;
  $('t-ciclos').hidden = !p.esContrato;
  $('t-avance').hidden = p.esContrato;
  $('t-terreno').hidden = p.esContrato;
  $('panel-terreno').replaceChildren();
  filtro = '';
  avancePintado = null;
  errorRevision = null;
  pintarEditor();
  ver('pauta');
  // Se abre donde hay algo que hacer
  const etapa = etapaDe(p, resumenDe(p));
  if (p.esContrato) { pintarCiclos(); pestana(p.ciclos.length ? 'ciclos' : 'pauta'); }
  else if (etapa === 'por-revisar') { pestana('avance'); pintarAvance(); }
  else pestana('pauta');
  pintarBarra();
}

const conTareas = (p) => p.contenido.grupos.some((g) => g.tareas.length);
const porPublicar = (p) => p.estado !== 'cerrada' && !p.avance.entrega && (p.estado !== 'publicada' || p.sinPublicar);
// Un contrato sin ciclos que parte más adelante: espera en el calendario
const parteDespues = (k) => conCalendario && lunesDe(inicioDe(k, [])) > lunesDe(hoy());
// Lo guardado todavía no está en los celulares. De un contrato, lo que se mira es su ciclo en curso.
function faltaPublicar() {
  if (!conTareas(actual)) return false;
  if (!actual.esContrato) return porPublicar(actual);
  if (actual.estado === 'cerrada') return false;
  const ciclo = cicloEnCurso(actual.ciclos, enviado, actual.contenido);
  return ciclo ? porPublicar(ciclo) || llevarAlCiclo(enviado, actual.contenido, ciclo).cambio : !actual.ciclos.length && !parteDespues(actual);
}

// Las pestañas son los pasos del trabajo, y cada una dice en qué va
function pintarPasos() {
  const r = resumenDe(actual);
  const n = (actual.esContrato ? actual.contenido.grupos : gruposDe(actual)).reduce((s, g) => s + g.tareas.length, 0);
  const tareas = `${n} ${n === 1 ? 'tarea' : 'tareas'}`;
  const faltan = r.total + r.noAplica - r.aprobadas;
  const { entrega } = actual.avance;
  const pasos = actual.esContrato ? [
    ['pauta', 'Programa', tareas, false],
    ['ciclos', 'Ciclos e informes', actual.ciclos.length ? `${actual.ciclos.length} ${actual.ciclos.length === 1 ? 'ciclo' : 'ciclos'}` : 'sin ciclos todavía', false],
    ['informe', 'Datos del contrato', 'cliente y equipos', false],
  ] : [
    ['pauta', 'Pauta', tareas, Boolean(actual.publicada && n)],
    ['terreno', 'Terreno', `${r.realizadas} de ${r.total} realizadas`, r.total > 0 && r.realizadas === r.total],
    ['avance', 'Revisión', r.porRevisar ? `${r.porRevisar} por revisar` : r.porCorregir ? `${r.porCorregir} por corregir` : 'nada por revisar', n > 0 && !faltan],
    ['informe', 'Informe', entrega ? 'entregado' : !n ? 'sin tareas' : faltan ? `${faltan === 1 ? 'falta 1 aprobación' : `faltan ${faltan} aprobaciones`}` : 'listo para armar', Boolean(entrega)],
  ];
  pasos.forEach(([id, nombre, detalle, hecho], i) => {
    $(`t-${id}`).classList.toggle('hecho', hecho);
    $(`t-${id}`).replaceChildren(el('i', { ariaHidden: 'true' }, hecho ? '✓' : String(i + 1)), el('span', {}, el('b', {}, nombre), el('small', {}, detalle)));
  });
  const cabeza = [actual.contrato ? actual.contrato.req : actual.req, actual.contrato ? `${actual.contrato.titulo} · ${actual.titulo}` : actual.titulo];
  $('p-cabeza').replaceChildren(...(cabeza[0] ? [el('span', { className: 'n-ficha' }, cabeza[0]), ' '] : []), cabeza[1] || 'Sin nombre');
}

function pintarBarra(texto) {
  pintarPasos();
  const etapa = etapaDe(actual, resumenDe(actual));
  const entregada = Boolean(actual.avance.entrega);
  $('p-estado').className = `chapa ${etapa}`;
  $('p-estado').textContent = ETAPA[etapa];
  // La modalidad se puede corregir mientras el proyecto no se haya usado.
  $('p-modalidad').hidden = enPestana !== 'pauta' || Boolean(actual.contrato || actual.publicada || (actual.ciclos && actual.ciclos.length) || actual.estado === 'cerrada');
  $('p-modalidad').textContent = actual.esContrato ? 'Cambiar a trabajo único' : 'Cambiar a mantención programada';
  $('p-guardar').textContent = actual.estado === 'cerrada' ? 'Guardar' : 'Guardar y publicar';
  $('p-guardado').textContent = texto || (cambios ? 'Cambios sin guardar'
    : actual.estado === 'publicada' && actual.sinPublicar ? 'Los celulares ven la versión anterior' : '');
  for (const id of ['p-titulo', 'p-lugar', 'p-req']) $(id).disabled = entregada;
  if ($('programa').classList.contains('solo-lectura') !== entregada) pintarEditor();
  $('p-guardar').hidden = entregada || (enPestana !== 'pauta' && !cambios && !faltaPublicar());
  $('p-guardar').disabled = ocupado || (!cambios && !faltaPublicar());
  $('p-ciclo').hidden = actual.estado === 'cerrada' || !actual.esContrato || enPestana === 'ciclos'; // ahí está con el mes que toca
  $('p-ciclo').disabled = ocupado;
  $('p-donde').textContent = dondeSeVe();
  $('p-donde').hidden = !$('p-donde').textContent;
  $('p-cerrar').hidden = enPestana !== 'pauta' || entregada || (!actual.publicada && !(actual.esContrato && actual.ciclos.length));
  $('p-cerrar').disabled = ocupado;
  const que = actual.esContrato ? 'contrato' : actual.contrato ? 'ciclo' : 'proyecto';
  $('p-cerrar').textContent = `${actual.estado === 'cerrada' ? 'Reabrir' : 'Cerrar'} ${que}`;
  $('p-mas').hidden = $('p-modalidad').hidden && $('p-cerrar').hidden;
}

// Un contrato no se publica: al celular van sus ciclos. Sin decirlo, parecía que el proyecto se perdía (Enzo, 2026-12-30).
function dondeSeVe() {
  if (actual.estado === 'cerrada') return '';
  if (!actual.esContrato) {
    if (actual.estado !== 'borrador') return '';
    return `Los técnicos todavía no ven esta pauta en el celular: ${conTareas(actual) ? '' : 'agrega sus tareas y '}presiona «Guardar y publicar».`;
  }
  const visibles = actual.ciclos.filter((c) => c.estado === 'publicada').map((c) => c.titulo);
  if (visibles.length) return `Los técnicos ven en el celular: ${visibles.join(', ')}.`;
  if (actual.ciclos.some((c) => c.estado === 'borrador')) return 'Los técnicos todavía no ven este contrato: su ciclo está en borrador. Presiona «Guardar y publicar».';
  if (actual.ciclos.length) return 'Los técnicos no ven este contrato ahora: no tiene ciclos en terreno. Crea el siguiente con «Crear ciclo».';
  return 'Los técnicos todavía no ven este contrato. Arma el programa y presiona «Guardar y publicar»: se crea su primer ciclo, o queda en el calendario si parte más adelante.';
}

function cambio() {
  cambios = true;
  $('p-error').textContent = '';
  pintarBarra();
}
for (const [id, campo] of [['p-titulo', 'titulo'], ['p-lugar', 'lugar'], ['p-req', 'req']]) {
  $(id).addEventListener('input', () => { actual[campo] = $(id).value; cambio(); });
}

function campo(objeto, nombre, props = {}) {
  const e = el(props.filas ? 'textarea' : 'input', { value: objeto[nombre], ...props });
  if (props.filas) e.rows = props.filas;
  e.addEventListener('input', () => {
    objeto[nombre] = props.type === 'number' ? Math.min(20, Math.max(0, Math.trunc(Number(e.value)) || 0)) : e.value;
    cambio();
  });
  return e;
}

function pintarEditor(enfocar) {
  // Lo entregado se puede leer, pero no editar: primero se reabre el informe
  const leer = Boolean(actual.avance.entrega);
  $('programa').classList.toggle('solo-lectura', leer);
  $('equipos').inert = leer;
  $('pr-agregar').hidden = $('pr-grupo-pie').hidden = leer;
  $('pr-unidades').hidden = !actual.contenido.grupos.length;
  pintarEquipos();
  if (enfocar) { elegido = enfocar; verFicha(true); }
  pintarPrograma();
  if (enfocar) enfocarFicha();
}

// ---------- Las tareas: la lista y la ficha de la elegida (maqueta A, 2026-12-31) ----------
// La misma pantalla para un trabajo único, un ciclo y el programa de un contrato: solo el programa pide cada cuánto.

const CADA_COMUN = [1, 3, 6, 12];
const contarFotos = (n) => (n ? `${n} ${n === 1 ? 'foto' : 'fotos'}` : 'sin fotos');

function buscarElegido() {
  for (const [i, g] of actual.contenido.grupos.entries()) {
    if (g.id === elegido) return { g, i };
    const k = g.tareas.findIndex((t) => t.id === elegido);
    if (k >= 0) return { g, i, t: g.tareas[k], k };
  }
  return null;
}

function pintarPrograma() {
  if (!buscarElegido()) { // al abrir, o si se quitó: la primera tarea
    const g = actual.contenido.grupos.find((x) => x.tareas.length) || actual.contenido.grupos[0];
    elegido = g ? (g.tareas[0] || g).id : null;
  }
  $('programa').classList.toggle('sin-cada', !actual.esContrato);
  pintarCadaTodas();
  pintarPartida();
  pintarListaPrograma();
  pintarFichaPrograma();
}

// En una pantalla angosta se ve la lista o la ficha, no las dos.
const angosta = () => matchMedia('(max-width: 900px)').matches;
const verFicha = (si) => $('programa').classList.toggle('con-ficha', si);
function volverALista() {
  verFicha(false);
  const b = $('pr-lista').querySelector('[aria-current]');
  b?.scrollIntoView({ block: 'center' });
  b?.focus({ preventScroll: true });
}

// Una sola frecuencia para todo el programa, sin ir tarea por tarea.
function pintarCadaTodas() {
  const { grupos } = actual.contenido;
  $('pr-caja-cada').hidden = !actual.esContrato || !grupos.length;
  const comun = cadaComun(grupos);
  $('pr-cada').replaceChildren(...(comun === null ? [el('option', { value: '' }, 'Según cada tarea')] : []),
    ...frecuencias().map(([v, n]) => el('option', { value: v }, n)));
  $('pr-cada').value = comun === null ? '' : String(comun);
}
$('pr-cada').addEventListener('change', () => {
  const v = $('pr-cada').value;
  if (v === '') return;
  const { grupos } = actual.contenido;
  if (cadaComun(grupos) === null && !confirm(`Hay tareas con frecuencias distintas. ¿Dejar todas en «${NOMBRE_CADA[v]}»?`)) { pintarCadaTodas(); return; }
  ponerCada(grupos, aCada(v));
  olvidarCambios(grupos.flatMap((g) => g.tareas));
  cambio();
  pintarPrograma();
});

function elegir(id) {
  elegido = id;
  verFicha(true);
  pintarPrograma();
  if (angosta()) enfocarFicha();
}
function enfocarFicha() {
  $('pr-ficha').scrollIntoView({ block: 'nearest' });
  $('pr-nombre')?.focus();
}

let arrastrada = null; // id de la tarea que se arrastra
function pintarPartida() {
  $('pr-inicio-caja').hidden = !conCalendario || !actual.esContrato;
  if (!actual.esContrato) return;
  $('pr-inicio').value = inicioDe(actual, actual.ciclos);
  $('pr-calendario').href = `#/calendario/${encodeURIComponent(actual.clave)}`;
}
$('pr-inicio').addEventListener('change', () => {
  const inicio = $('pr-inicio').value;
  const { plan } = actual.contenido;
  // Los cambios a mano se hicieron sobre las semanas de antes: con otro inicio ya no corresponden.
  if (!inicio || (plan && plan.cambios && plan.cambios.length && !confirm('Las semanas cambiadas a mano en el calendario vuelven a la propuesta. ¿Cambiar el inicio?'))) { pintarPartida(); return; }
  actual.contenido.plan = { inicio };
  cambio();
  pintarFichaPrograma();
});
// Con otra frecuencia, lo cambiado a mano en esas tareas ya no corresponde.
function olvidarCambios(tareas) {
  const { plan } = actual.contenido;
  if (plan && plan.cambios) plan.cambios = plan.cambios.filter((c) => !tareas.some((t) => t.id === c.t));
}
// Las próximas semanas de una tarea, para ver al tiro qué resulta de su frecuencia
function proximas(t) {
  const desde = lunesDe(hoy());
  const r = proponer(actual, actual.ciclos, hoy(), sumarDias(desde, 1500)).filter((o) => o.id === t.id && !o.omitida).slice(0, 3);
  return r.length ? el('p', { className: 'suave proximas' }, el('b', {}, 'Próximas semanas: '), r.map((o) => `${fechaCorta(o.semana)}${o.atrasada ? ' (atrasada)' : ''}`).join(', ')) : null;
}

function pintarListaPrograma() {
  const { grupos } = actual.contenido;
  const lista = $('pr-lista');
  const enfocada = lista.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  const filas = grupos.flatMap((g, i) => [filaPrograma(g, null, i), ...g.tareas.map((t, k) => filaPrograma(g, t, i, k))]);
  lista.replaceChildren(...(filas.length ? filas : [el('div', { className: 'vacio' }, el('p', {}, 'Todavía no hay tareas. ¿Cómo quieres agregarlas?'),
    el('div', { className: 'empezar' },
      el('button', { type: 'button', className: 'principal', onclick: () => $('pr-pegar').click() }, 'Escribir o pegar una lista'),
      el('button', { type: 'button', onclick: () => $('pr-copiar').click() }, 'Usar plantilla o copiar otra pauta'),
      el('button', { type: 'button', onclick: () => $('pr-tarea').click() }, 'Agregar una tarea')))]));
  if (enfocada) lista.querySelector(`button[data-id="${enfocada}"]`)?.focus({ preventScroll: true });
}

function filaPrograma(g, t, i, k) {
  const x = t || g;
  const cada = t ? cadaDe(g, t) : 0;
  const b = el('button', { type: 'button', className: 'elegir-fila', onclick: () => elegir(x.id) },
    el('span', { className: 'numero' }, t ? `${i + 1}.${k + 1}` : String(i + 1)),
    el('span', { className: `nombre${x.nombre.trim() ? '' : ' suave'}` }, x.nombre.trim() || (t ? 'Tarea sin nombre' : 'Grupo sin nombre')),
    t && actual.esContrato ? el('span', { className: 'chapa cada' }, NOMBRE_CADA[cada]) : null,
    t ? el('span', { className: 'suave n-fotos' }, [actual.esContrato ? '' : t.cantidad.trim(), contarFotos(t.fotosMin)].filter(Boolean).join(' · ')) : null);
  b.dataset.id = x.id;
  if (x.id === elegido) b.setAttribute('aria-current', 'true');
  const fila = el('div', { className: t ? 'fila-programa' : 'fila-programa de-grupo' },
    t ? el('span', { className: 'asa', ariaHidden: 'true', title: 'Arrastra para ordenar' }, '⠿') : null, b,
    t || actual.avance.entrega ? null : el('button', { type: 'button', className: 'enlace', aria: `Agregar una tarea a ${g.nombre || `grupo ${i + 1}`}`, onclick: () => agregarTarea(g) }, '+ Tarea'));
  if (t) {
    fila.draggable = !actual.avance.entrega;
    fila.addEventListener('dragstart', (e) => { arrastrada = t.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.nombre); });
    fila.addEventListener('dragend', () => { arrastrada = null; marcarDestino(null); });
  }
  // Sobre una tarea se deja antes o después, según la mitad; sobre un grupo, al comienzo de él
  const despues = (e) => { const r = fila.getBoundingClientRect(); return !t || e.clientY > r.top + r.height / 2; };
  fila.addEventListener('dragover', (e) => { if (!arrastrada) return; e.preventDefault(); marcarDestino(fila, despues(e)); });
  fila.addEventListener('drop', (e) => {
    if (!arrastrada) return;
    e.preventDefault();
    const id = arrastrada;
    arrastrada = null;
    marcarDestino(null);
    if (!moverTarea(actual.contenido.grupos, id, g.id, t ? k + (despues(e) ? 1 : 0) : 0)) return;
    elegido = id;
    cambio();
    pintarPrograma();
  });
  return fila;
}
function marcarDestino(fila, despues) {
  for (const f of document.querySelectorAll('.fila-programa.antes, .fila-programa.despues')) f.classList.remove('antes', 'despues');
  if (fila) fila.classList.add(despues ? 'despues' : 'antes');
}

function agregarTarea(g) {
  const t = tareaNueva();
  g.tareas.push(t);
  cambio();
  pintarEditor(t.id);
}
// Lo nuevo de un programa sigue su frecuencia; en los demás no hay.
const traer = (nuevos) => (actual.esContrato ? heredarCada(actual.contenido.grupos, nuevos) : sinFrecuencia(nuevos));
function agregarGrupo() {
  const [g] = traer([grupoNuevo()]);
  actual.contenido.grupos.push(g);
  cambio();
  pintarEditor(g.id);
}

// Lo que se escribe en la ficha se ve al tiro en la lista, sin rehacer la ficha: se perdería el cursor.
function campoFicha(objeto, nombre, props) {
  const e = campo(objeto, nombre, props);
  e.addEventListener('input', pintarListaPrograma);
  return e;
}

// Las cuatro de siempre a la vista; el resto, en «Otra frecuencia». Una tarea sin la suya sigue a su grupo.
function elegirCada(g, t) {
  const x = t || g;
  const vale = t ? cadaDe(g, t) : g.cada || 0;
  const poner = (v) => {
    if (v === null) delete x.cada; else x.cada = v;
    olvidarCambios(t ? [t] : g.tareas.filter((y) => y.cada === undefined));
    cambio();
    pintarPrograma();
    ($('pr-ficha').querySelector('[name="cada"]:checked') || $('pr-otra')).focus({ preventScroll: true });
  };
  const otra = el('select', { id: 'pr-otra', aria: 'Otra frecuencia', onchange: () => { if (otra.value !== '') poner(aCada(otra.value)); } },
    ...(CADA_COMUN.includes(vale) ? [el('option', { value: '' }, 'Otra frecuencia')] : []),
    ...frecuencias().filter(([v]) => !CADA_COMUN.includes(Number(v))).map(([v, n]) => el('option', { value: v }, n)));
  otra.value = CADA_COMUN.includes(vale) ? '' : String(vale);
  otra.classList.toggle('puesta', !CADA_COMUN.includes(vale));
  return el('fieldset', { className: 'opciones-n cada-n' }, el('legend', {}, 'Cada cuánto'),
    ...CADA_COMUN.map((v) => el('label', {}, el('input', { type: 'radio', name: 'cada', checked: v === vale, onchange: () => poner(v) }), el('b', {}, NOMBRE_CADA[v]))),
    otra,
    !t ? el('small', { className: 'suave' }, 'Vale para las tareas del grupo que no tienen una propia.')
      : t.cada === undefined ? el('small', { className: 'suave' }, 'Es la del grupo.')
        : t.cada === (g.cada || 0) ? null
          : el('button', { type: 'button', className: 'enlace', onclick: () => poner(null) }, `Usar la del grupo: ${NOMBRE_CADA[g.cada || 0].toLowerCase()}`));
}

function pintarFichaPrograma() {
  const que = buscarElegido();
  $('pr-ficha').hidden = !que;
  if (!que) return;
  const { g, i, t, k } = que;
  const { grupos } = actual.contenido;
  const ultimo = t ? i === grupos.length - 1 && k === g.tareas.length - 1 : i === grupos.length - 1;
  const correr = (d) => {
    if (!(t ? correrTarea(grupos, t.id, d) : correrGrupo(grupos, g.id, d))) return;
    cambio();
    pintarPrograma();
    const b = $('pr-ficha').querySelector(`[data-correr="${d}"]`);
    (b.disabled ? $('pr-ficha').querySelector(`[data-correr="${-d}"]`) : b).focus();
  };
  const flecha = (d, signo, nombre, disabled) => { const b = el('button', { type: 'button', aria: nombre, title: nombre, disabled, onclick: () => correr(d) }, signo); b.dataset.correr = d; return b; };
  const nombre = campoFicha(t || g, 'nombre', t ? { id: 'pr-nombre', maxLength: 300 } : { id: 'pr-nombre', maxLength: 200, placeholder: 'Servicio, equipo o recinto' });
  // Enter agrega la siguiente: para escribir una lista de corrido
  const siguiente = () => {
    if (t && !t.nombre.trim()) { nombre.focus(); return; } // la que está abierta sigue en blanco
    const nueva = tareaNueva();
    g.tareas.splice(t ? k + 1 : 0, 0, nueva);
    cambio();
    pintarEditor(nueva.id);
  };
  nombre.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || !nombre.value.trim()) return;
    e.preventDefault();
    siguiente();
  });
  $('pr-ficha').replaceChildren(
    el('button', { type: 'button', className: 'enlace a-la-lista', onclick: volverALista }, '← Todas las tareas'),
    el('div', { className: 'cabeza-ficha' }, el('h2', {}, t ? `Tarea ${i + 1}.${k + 1}` : `Grupo ${i + 1}`),
      el('div', { className: 'mover' }, flecha(-1, '↑', 'Subir', i === 0 && !k), flecha(1, '↓', 'Bajar', ultimo))),
    el('label', {}, t ? 'Qué hay que hacer' : 'Nombre del grupo', nombre, el('small', { className: 'suave con-teclado' }, t ? 'Enter agrega la siguiente.' : 'Enter agrega una tarea.')),
    ...(t ? [el('label', {}, 'Indicaciones para el técnico', campoFicha(t, 'indicaciones', { filas: 3, placeholder: 'Opcional', maxLength: 2000 }))] : []),
    ...(actual.esContrato ? [elegirCada(g, t), t && cadaDe(g, t) && conCalendario ? proximas(t) : null] : []),
    ...(t ? [el('div', { className: 'dos' },
      el('label', {}, 'Cantidad', campoFicha(t, 'cantidad', { placeholder: 'Ej.: 2 un.', maxLength: 40 })),
      el('label', {}, 'Fotos mínimas', campoFicha(t, 'fotosMin', { type: 'number', min: 0, max: 20 })))]
      : [selectorEquipo(g)].filter(Boolean)),
    el('div', { className: 'pie-ficha' }, el('button', { type: 'button', onclick: siguiente }, t ? 'Agregar otra tarea' : 'Agregar una tarea'), el('button', { type: 'button', className: 'rechazar', onclick: () => {
      if (t) {
        g.tareas.splice(k, 1);
        elegido = (g.tareas[k] || g.tareas[k - 1] || g).id;
      } else {
        if (g.tareas.length && !confirm(`¿Quitar «${g.nombre || 'este grupo'}» con sus ${g.tareas.length} ${g.tareas.length === 1 ? 'tarea' : 'tareas'}?`)) return;
        grupos.splice(i, 1);
        limpiarEquipos();
      }
      cambio();
      verFicha(false);
      pintarEditor();
    } }, t ? 'Quitar tarea' : 'Quitar grupo')));
  if (actual.avance.entrega) for (const x of $('pr-ficha').querySelectorAll('input, textarea, select, button:not(.a-la-lista)')) x.disabled = true;
}

// Los menús se abren bajo su botón, sin salirse de la ventana
for (const [boton, menu] of [['pr-agregar', 'menu-agregar'], ['p-mas', 'menu-pauta']]) {
  $(menu).addEventListener('toggle', (e) => {
    if (e.newState !== 'open') return;
    const r = $(boton).getBoundingClientRect();
    $(menu).style.left = `${Math.max(8, r.right - $(menu).offsetWidth)}px`;
    $(menu).style.top = `${Math.max(8, Math.min(r.bottom + 4, innerHeight - $(menu).offsetHeight - 8))}px`;
  });
  $(menu).addEventListener('click', () => $(menu).hidePopover());
  addEventListener('scroll', () => { if ($(menu).matches(':popover-open')) $(menu).hidePopover(); }, true);
}
$('pr-tarea').addEventListener('click', () => {
  if (!actual.contenido.grupos.length) actual.contenido.grupos.push(...traer([grupoNuevo('Tareas')]));
  const que = buscarElegido();
  agregarTarea(que ? que.g : actual.contenido.grupos.at(-1));
});
for (const id of ['pr-grupo', 'pr-grupo-pie']) $(id).addEventListener('click', agregarGrupo);

// ---------- Varias unidades de un mismo equipo ----------

const equiposDe = () => actual.contenido.equipos || [];
// Un equipo sin grupos no repite nada: se va.
function limpiarEquipos() {
  const quedan = equiposDe().filter((e) => actual.contenido.grupos.some((g) => g.equipo === e.id));
  if (quedan.length) actual.contenido.equipos = quedan; else delete actual.contenido.equipos;
}

function pintarEquipos() {
  $('equipos').replaceChildren(...equiposDe().map((e) => {
    const suyos = actual.contenido.grupos.map((g, i) => (g.equipo === e.id ? i + 1 : 0)).filter(Boolean);
    const n = el('input', { type: 'number', min: 2, max: MAX_UNIDADES, value: e.unidades, aria: `Cantidad de unidades de ${e.nombre}`, onchange: () => {
      e.unidades = Math.min(MAX_UNIDADES, Math.max(2, Math.trunc(Number(n.value)) || 2));
      cambio(); pintarEditor();
    } });
    return el('div', { className: 'unidades' }, el('b', {}, e.nombre), n,
      el('span', {}, `unidades · ${suyos.length === 1 ? `se repite el grupo ${suyos[0]}` : `se repiten los grupos ${suyos.join(', ')}`}`),
      el('span', { className: 'empuja' }), el('button', { type: 'button', textContent: 'Cambiar', aria: `Cambiar las unidades de ${e.nombre}`, onclick: () => abrirUnidades(e) }));
  }));
}

// Solo aparece cuando hay equipos de varias unidades: dice en cada grupo si se repite.
function selectorEquipo(g) {
  if (!equiposDe().length) return null;
  const s = el('select', { onchange: () => { if (s.value) g.equipo = s.value; else delete g.equipo; limpiarEquipos(); cambio(); pintarEditor(); } },
    el('option', { value: '' }, 'Una sola vez'), ...equiposDe().map((e) => el('option', { value: e.id }, `En cada unidad de ${e.nombre} (${e.unidades})`)));
  s.value = g.equipo || '';
  return el('label', { className: 'repite' }, 'Se hace', s);
}

let equipoAbierto = null; // el que se está cambiando; null al agregar uno
function abrirUnidades(e) {
  equipoAbierto = e;
  $('u-nombre').value = e ? e.nombre : '';
  $('u-cantidad').value = e ? e.unidades : '';
  $('u-quitar').hidden = !e;
  $('u-error').textContent = '';
  // Al agregar, vienen marcados todos los que no son de otro equipo: casi siempre la pauta entera es de uno.
  $('u-grupos').replaceChildren(...actual.contenido.grupos.map((g, i) => {
    const otro = g.equipo && (!e || g.equipo !== e.id) && equiposDe().find((x) => x.id === g.equipo);
    return el('label', { className: 'casilla' }, el('input', { type: 'checkbox', value: g.id, checked: !otro && (!e || g.equipo === e.id), onchange: contarUnidades }),
      el('span', {}, `${i + 1} ${g.nombre || 'Sin nombre'}`, otro ? el('small', { className: 'suave' }, ` · ahora de ${otro.nombre}`) : null));
  }));
  contarUnidades();
  $('d-unidades').showModal();
}
const gruposMarcados = () => new Set([...document.querySelectorAll('#u-grupos input:checked')].map((c) => c.value));
function contarUnidades() {
  const marcados = gruposMarcados();
  const items = actual.contenido.grupos.filter((g) => marcados.has(g.id)).reduce((n, g) => n + g.tareas.length, 0);
  const n = Number($('u-cantidad').value);
  $('u-cuenta').textContent = items && n >= 2 ? `${items} ${items === 1 ? 'tarea' : 'tareas'} en ${n} unidades: ${items * n} en total.` : '';
}
$('u-cantidad').addEventListener('input', contarUnidades);
$('pr-unidades').addEventListener('click', () => abrirUnidades(null));
$('u-quitar').addEventListener('click', () => {
  for (const g of actual.contenido.grupos) if (g.equipo === equipoAbierto.id) delete g.equipo;
  limpiarEquipos(); cambio(); pintarEditor();
  $('d-unidades').close();
});
$('f-unidades').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const marcados = gruposMarcados();
  const nombre = $('u-nombre').value.trim().replace(/\s+/g, ' ');
  if (!nombre) { $('u-error').textContent = 'Escribe el nombre del equipo.'; return; }
  if (!marcados.size) { $('u-error').textContent = 'Marca al menos un grupo.'; return; }
  const e = equipoAbierto || { id: nuevoIdTarea() };
  Object.assign(e, { nombre, unidades: Number($('u-cantidad').value) });
  if (!equipoAbierto) actual.contenido.equipos = [...equiposDe(), e];
  for (const g of actual.contenido.grupos) {
    if (marcados.has(g.id)) g.equipo = e.id;
    else if (g.equipo === e.id) delete g.equipo;
  }
  limpiarEquipos(); cambio(); pintarEditor();
  $('d-unidades').close();
});

$('pr-pegar').addEventListener('click', () => { $('f-pegar').reset(); $('g-cuenta').textContent = ''; $('d-pegar').showModal(); });
$('g-texto').addEventListener('input', () => {
  const g = leerLista($('g-texto').value);
  $('g-cuenta').textContent = g.length ? `Se agregarán ${g.length} ${g.length === 1 ? 'grupo' : 'grupos'} y ${g.reduce((n, x) => n + x.tareas.length, 0)} tareas.` : '';
});
$('f-pegar').addEventListener('submit', (e) => { e.preventDefault(); agregarGrupos(leerLista($('g-texto').value)); $('d-pegar').close(); });

$('pr-copiar').addEventListener('click', async () => {
  try { ({ pautas } = await pedir('GET', '/api/pautas')); } catch (x) { $('p-error').textContent = explicar(x); return; }
  const otras = pautas.filter((p) => p.clave !== actual.clave && p.contenido.grupos.length);
  $('k-origen').replaceChildren(
    el('optgroup', { label: 'Plantillas' }, ...PLANTILLAS.map((p) => el('option', { value: `plantilla ${p.id}` }, p.nombre))),
    ...(otras.length ? [el('optgroup', { label: 'Otros proyectos' }, ...otras.map((p) => el('option', { value: `pauta ${p.clave}` }, p.titulo)))] : []));
  $('d-copiar').showModal();
});
$('f-copiar').addEventListener('submit', (e) => {
  e.preventDefault();
  const [de, id] = $('k-origen').value.split(' ');
  const { grupos, equipos } = copiarContenido(de === 'plantilla' ? PLANTILLAS.find((p) => p.id === id) : pautas.find((p) => p.clave === id).contenido);
  if (equipos.length) actual.contenido.equipos = [...equiposDe(), ...equipos];
  agregarGrupos(grupos);
  $('d-copiar').close();
});
function agregarGrupos(g) {
  if (!g.length) return;
  actual.contenido.grupos.push(...traer(g));
  cambio();
  pintarEditor();
}

// En una pauta larga hay que decir cuál falta y llevar hasta ahí.
function primeroSinNombre() {
  for (const [i, g] of actual.contenido.grupos.entries()) {
    if (!g.nombre.trim()) return { id: g.id, que: `El grupo ${i + 1}` };
    const k = g.tareas.findIndex((t) => !t.nombre.trim());
    if (k >= 0) return { id: g.tareas[k].id, que: `La tarea ${i + 1}.${k + 1}` };
  }
  return null;
}

async function accion(hacer, listo) {
  if (ocupado) return;
  ocupado = true;
  $('p-error').textContent = '';
  // Lo que se escriba mientras guarda se perdería al llegar la respuesta.
  $('v-pauta').inert = true;
  pintarBarra('Guardando…');
  let texto = '';
  let falta = null;
  try {
    texto = (await hacer()) || listo;
  } catch (x) {
    if (x.estado !== 401) $('p-error').textContent = explicar(x);
    if (x.cuerpo?.errores?.includes('nombre')) falta = primeroSinNombre();
  } finally {
    ocupado = false;
    $('v-pauta').inert = false;
    pintarBarra(texto);
  }
  if (falta) {
    $('p-error').textContent = `${falta.que} no tiene nombre.`;
    pestana('pauta');
    pintarEditor(falta.id);
  }
}

async function guardar() {
  if (!cambios) return;
  const { pauta } = await pedir('PUT', `/api/pautas/${encodeURIComponent(actual.clave)}`, {
    version: actual.version, titulo: actual.titulo, lugar: actual.lugar, req: actual.req, contenido: actual.contenido,
  });
  actual = pauta;
  cambios = false;
  pintarEditor();
}
async function cambiarEstado(que) {
  actual = (await pedir('POST', `/api/pautas/${encodeURIComponent(actual.clave)}/${que}`, { version: actual.version })).pauta;
  pintarEditor();
}
// Guardar publica (pedido de Cristóbal, 2026-12-30): no hay un segundo paso que se pueda olvidar. Sin tareas, o cerrado, solo guarda.
async function guardarYPublicar() {
  await guardar();
  if (actual.estado === 'cerrada') return 'Guardado';
  if (!conTareas(actual) && !actual.publicada && !(actual.ciclos || []).length) return 'Guardado. Los técnicos lo ven «En preparación» hasta que tenga una tarea.';
  if (!actual.esContrato) {
    await cambiarEstado('publicar');
    return 'Publicado: ya se ve en los celulares';
  }
  const r = await publicarPrograma(actual.clave, enviado);
  actual = r.pauta;
  enviado = structuredClone(actual.contenido);
  pintarEditor();
  pintarCiclos();
  return r.texto;
}
const rutaPauta = (clave, que = '') => `/api/pautas/${encodeURIComponent(clave)}${que}`;
const leerPauta = async (clave) => (await pedir('GET', rutaPauta(clave))).pauta;
const publicarPauta = async (p) => (await pedir('POST', rutaPauta(p.clave, '/publicar'), { version: p.version })).pauta;

// El programa llega al celular por su ciclo en curso. Si el contrato no tiene ninguno, se crea el del mes. Los
// siguientes se crean con «Crear ciclo»: corregir un texto entre dos visitas no debe abrir una visita nueva.
// «antes»: el programa que ya se había llevado al ciclo.
async function publicarPrograma(clave, antes) {
  const k = await leerPauta(clave); // un intento anterior pudo quedar a medias
  const parte = lunesDe(inicioDe(k, k.ciclos));
  let ciclo = cicloEnCurso(k.ciclos, antes, k.contenido);
  let texto;
  if (ciclo) {
    const { contenido, cambio: hay } = llevarAlCiclo(antes, k.contenido, ciclo);
    if (hay) ciclo = (await pedir('PUT', rutaPauta(ciclo.clave), { version: ciclo.version, titulo: ciclo.titulo, lugar: ciclo.lugar, contenido })).pauta;
    if (porPublicar(ciclo)) await publicarPauta(ciclo);
    texto = `Publicado en el ciclo «${ciclo.titulo}»: ya se ve en los celulares`;
  } else if (!k.ciclos.length && conCalendario && parte > lunesDe(hoy())) {
    texto = `Guardado. Parte la semana del ${fechaCorta(parte)}: su primer ciclo ya está propuesto en el calendario`;
  } else if (!k.ciclos.length) {
    const semana = lunesDe(hoy());
    const mes = conCalendario ? mesDeSemana(semana) : hoy().slice(0, 7);
    ciclo = (await pedir('POST', rutaPauta(clave, '/ciclos'), {
      nombre: nombreMes(mes), mes, semana, tareas: k.contenido.grupos.flatMap((g) => g.tareas).map((t) => t.id),
    })).pauta;
    await publicarPauta(ciclo);
    texto = `Se creó el ciclo «${ciclo.titulo}» y ya se ve en los celulares`;
  } else {
    texto = 'Guardado. No hay un ciclo en curso: llegará a los celulares con «Crear ciclo».';
  }
  return { pauta: await leerPauta(clave), texto };
}
$('p-guardar').addEventListener('click', () => accion(guardarYPublicar, 'Guardado'));
$('p-ciclo').addEventListener('click', async () => {
  if (cambios) await accion(guardar, 'Guardado');
  if (!cambios) abrirCicloNuevo(); // si no se pudo guardar, el error ya está a la vista
});
$('p-modalidad').addEventListener('click', () => accion(async () => {
  await guardar();
  abrirPauta((await pedir('POST', `/api/pautas/${encodeURIComponent(actual.clave)}/modalidad`, { contrato: !actual.esContrato })).pauta);
}, 'Modalidad cambiada'));
$('p-cerrar').addEventListener('click', () => {
  const cerrar = actual.estado !== 'cerrada';
  if (cerrar && !confirm(actual.esContrato ? 'No se podrán crear más ciclos hasta reabrirlo. ¿Cerrar el contrato?' : 'Deja de aparecer en los celulares sin quedar como entregado. Sus fotos y avances se conservan. ¿Cerrarlo?')) return;
  accion(async () => { await guardar(); await cambiarEstado(cerrar ? 'cerrar' : 'reabrir'); }, cerrar ? 'Cerrado' : 'Reabierto');
});

// ---------- Avance y fotos ----------

let enPestana = 'pauta';
function pestana(cual) {
  enPestana = cual;
  $('p-ficha').hidden = cual !== (actual.esContrato ? 'informe' : 'pauta'); // de un contrato, su nombre y lugar van en «Datos del contrato»
  for (const p of ['pauta', 'ciclos', 'terreno', 'avance', 'informe']) {
    $(`t-${p}`).setAttribute('aria-selected', String(p === cual));
    $(`panel-${p}`).hidden = p !== cual;
  }
}
for (const [cual, pintar] of [['pauta', () => {}], ['ciclos', () => pintarCiclos()], ['terreno', () => pintarTerreno()], ['avance', () => pintarAvance()], ['informe', () => pintarInforme()]]) {
  $(`t-${cual}`).addEventListener('click', () => { pestana(cual); pintarBarra(); pintar(); });
}

const imagenes = new Map();
function ponerImagen(img, id, chica) {
  const llave = `${id}${chica ? '?chica' : ''}`;
  if (!imagenes.has(llave)) {
    imagenes.set(llave, fetch(`${API}/api/fotos/${llave}`, { headers: { authorization: `Bearer ${sesion.token}` } })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); })
      .then((b) => URL.createObjectURL(b)));
  }
  imagenes.get(llave).then((u) => { img.src = u; }, () => { imagenes.delete(llave); img.alt = 'No se pudo cargar'; });
}

const enviarEvento = (evento) => pedir('PUT', `/api/eventos/${nuevoId()}`, { clave: actual.clave, t: new Date().toISOString(), ...evento });

let fotoAbierta = null;
function abrirFoto(f) {
  fotoAbierta = f;
  $('foto-grande').removeAttribute('src');
  ponerImagen($('foto-grande'), f.id, false);
  $('foto-pie').textContent = [MOMENTO[f.momento], f.autor, new Date(f.tomada).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short', hour12: false }), f.comentario,
    f.rechazo && `Rechazada por ${f.rechazo.por}${f.rechazo.motivo ? `: ${f.rechazo.motivo}` : ''}`].filter(Boolean).join(' · ');
  $('foto-url').hidden = !/^https:\/\//.test(f.url || '');
  $('foto-url').href = f.url || '';
  $('foto-error').textContent = '';
  $('foto-motivo').value = '';
  $('foto-motivo').hidden = Boolean(f.rechazo);
  $('foto-rechazar').hidden = Boolean(f.rechazo);
  $('foto-aceptar').hidden = !f.rechazo;
  if (!$('d-foto').open) $('d-foto').showModal();
}
async function revisarFoto(estado) {
  try {
    await enviarEvento({ tipo: 'revision-foto', foto: fotoAbierta.id, estado, motivo: $('foto-motivo').value.trim() });
    $('d-foto').close();
    await pintarAvance();
  } catch (x) {
    $('foto-error').textContent = x.cuerpo && x.cuerpo.error === 'foto' ? 'El técnico eliminó esta foto.' : explicar(x);
  }
}
$('foto-rechazar').addEventListener('click', () => revisarFoto('rechazada'));
$('foto-aceptar').addEventListener('click', () => revisarFoto('aceptada'));

function mosaico(fotos) {
  return el('div', { className: 'fotos' }, ...fotos.map((f) => {
    const img = el('img', { alt: '' });
    ponerImagen(img, f.id, true);
    return el('button', { type: 'button', className: f.rechazo ? 'foto-rechazada' : '', aria: `Ver foto de ${f.autor}`, onclick: () => abrirFoto(f) }, img,
      el('span', {}, f.rechazo ? el('b', {}, 'Rechazada · ') : null, [MOMENTO[f.momento], f.autor].filter(Boolean).join(' · '), f.comentario ? el('br') : null, f.comentario || null));
  }));
}

const FILTROS = [['', 'Todas'], ['por-revisar', 'Por revisar'], ['rechazada', 'Por corregir'], ['aprobada', 'Aprobadas']];
let filtro = '';
let unidadVista = ''; // la unidad que se está revisando; vacío: todas
const escritos = new Map(); // comentarios a medio escribir: actualizar la vista no los borra
let errorRevision = null; // { tarea, texto }

async function revisar(tarea, estado, visto) {
  const llave = `${actual.clave} ${tarea}`;
  const comentario = (escritos.get(llave) || '').trim();
  errorRevision = null;
  const sigue = estado === 'pendiente' ? null : siguienteRevision(tarea);
  if (estado === 'rechazada' && !comentario) {
    errorRevision = { tarea, texto: 'Escribe qué hay que corregir: el técnico lo ve en su celular.' };
  } else {
    try {
      await enviarEvento({ tipo: 'revision', tarea, estado, comentario: estado === 'pendiente' ? '' : comentario, visto });
      escritos.delete(llave);
      if (sigue) tareaVista = sigue;
    } catch (x) {
      if (x.estado === 401) return;
      errorRevision = { tarea, texto: explicar(x) };
    }
  }
  await pintarAvance();
  if (errorRevision) $(`r-${tarea}`)?.focus();
  else $(`l-${tareaVista}`)?.focus({ preventScroll: true });
}

function controles(t, a, todas) {
  const llave = `${actual.clave} ${t.id}`;
  const revision = revisionDe(a);
  const error = errorRevision && errorRevision.tarea === t.id ? el('div', { className: 'error' }, errorRevision.texto) : null;
  if (revision === 'aprobada' || revision === 'rechazada') {
    const despues = revision === 'aprobada' ? todas.filter((f) => f.recibida > a.revision.recibido).length : 0;
    return el('div', { className: 'decidir' }, el('div', { className: 'nota-revision' }, `${revision === 'aprobada' ? 'Aprobada' : 'Rechazada'} por ${a.revision.por}${a.revision.comentario ? `: ${a.revision.comentario}` : ''}`),
      despues ? el('div', { className: 'error' }, `${despues} ${despues === 1 ? 'foto llegó' : 'fotos llegaron'} después de aprobar.`) : null, error,
      el('button', { type: 'button', textContent: 'Deshacer revisión', onclick: () => revisar(t.id, 'pendiente') }));
  }
  if (!revision && !todas.length) return error;
  const comentario = el('textarea', { id: `r-${t.id}`, rows: 3, maxLength: 2000, value: escritos.get(llave) || '', placeholder: 'Obligatorio si pides corregir' });
  comentario.addEventListener('input', () => escritos.set(llave, comentario.value));
  const boton = (texto, clase, estado) => {
    const b = el('button', { type: 'button', className: clase, textContent: texto, onclick: () => {
      b.disabled = true;
      revisar(t.id, estado, { fotos: todas.length, marca: a.marca });
    } });
    return b;
  };
  return el('div', { className: 'decidir' }, a.corregida ? el('div', { className: 'nota-revision' }, el('b', {}, 'Corregida por el técnico. '), `Se le pidió: ${a.corregida}`) : null,
    el('label', {}, 'Comentario para el técnico', comentario), error,
    boton(siguienteRevision(t.id) ? 'Aprobar y seguir' : 'Aprobar', 'principal', 'aprobada'), boton('Pedir corrección', '', 'rechazada'));
}

let avancePintado = null; // la pauta que ya está en pantalla: al actualizarla no parpadea
async function pedirAvance(clave) {
  const [registro, { pauta }] = await Promise.all([
    pedir('GET', `/api/proyectos/${encodeURIComponent(clave)}/registro`),
    pedir('GET', `/api/pautas/${encodeURIComponent(clave)}`),
  ]);
  // La etapa de la cabecera sigue a lo que llega; lo que se esté editando no se toca.
  if (actual && actual.clave === clave && !ocupado) {
    Object.assign(actual, { avance: pauta.avance, informe: pauta.informe });
    if (!cambios) pintarBarra();
  }
  return [registro, pauta];
}

// ---------- Preinforme ----------

// Lo que lleva el informe si nadie escribe otra cosa.
const PREDETERMINADOS = () => ({ rev: '1', fecha: hoy(), autor: sesion.persona.iniciales });
const sinVacios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
const pendientesFicha = new Map(); // clave → lo escrito que el servicio aún no confirma
let guardandoFicha = Promise.resolve();

function guardarFicha(clave) {
  guardandoFicha = guardandoFicha.catch(() => {}).then(async () => {
    const propios = { ...pendientesFicha.get(clave) };
    if (!Object.keys(propios).length) return null;
    const { ficha } = await pedir('PUT', `/api/pautas/${encodeURIComponent(clave)}/ficha`, { propios });
    const quedan = pendientesFicha.get(clave);
    for (const c of Object.keys(propios)) if (quedan[c] === propios[c]) delete quedan[c];
    return ficha;
  });
  return guardandoFicha;
}
const hoy = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

async function pintarInforme(aviso = null) {
  const panel = $('panel-informe');
  const { clave } = actual;
  if (!aviso) panel.replaceChildren(el('p', { className: 'suave' }, 'Cargando…'));
  let informe;
  let ficha;
  let registro;
  let pauta;
  try {
    [registro, pauta] = await pedirAvance(clave);
    ficha = pauta.ficha;
    informe = armarInforme(gruposDe(pauta), pauta.avance, registro.fotos, registro.eventos);
  } catch (x) {
    panel.replaceChildren(el('p', { className: 'error' }, explicar(x)));
    return;
  }
  if (!actual || actual.clave !== clave) return;
  if (!pendientesFicha.has(clave)) pendientesFicha.set(clave, {});
  const pendientes = pendientesFicha.get(clave);
  const valores = { ...PREDETERMINADOS(), ...sinVacios(datosDeFicha(ficha, pendientes)) };
  const fija = Boolean(pauta.avance.entrega);
  const fuente = ficha.origen === 'contrato' ? 'el contrato' : 'Quempin';
  const estadoFicha = el('span', { className: 'suave' });
  estadoFicha.setAttribute('role', 'status');
  const campoFicha = ([id, nombre]) => {
    const origen = el('small', { className: 'suave' });
    const largo = ['alcance', 'observaciones', 'equipos'].includes(id);
    const i = id === 'mantenimiento' ? el('select', {}, el('option', { value: '' }, 'Sin indicar'), ...Object.entries(TIPOS_MANTENIMIENTO).map(([v, t]) => el('option', { value: v }, t)))
      : el(largo ? 'textarea' : 'input', { value: valores[id] || '', maxLength: largo ? 4000 : 300, placeholder: id === 'tipo' ? TIPOS_INFORME[0] : '' });
    if (largo) i.rows = 3;
    if (id === 'fecha') i.type = 'date';
    if (id === 'mantenimiento') i.value = valores[id] || '';
    if (id === 'equipos') i.placeholder = 'M1 = Marmita 1, marca y modelo\nM2 = Marmita 2, marca y modelo';
    i.disabled = fija && id !== 'factura'; // lo entregado no cambia; la factura llega después
    const marcar = () => {
      const propio = id in pendientes ? pendientes[id] : ficha.propios[id];
      const base = ficha.base[id];
      origen.textContent = !base ? '' : propio ? `Corregido aquí. En ${fuente}: ${base}` : ficha.origen === 'contrato' ? 'Del contrato' : 'De Quempin';
    };
    i.addEventListener('input', () => { pendientes[id] = i.value.trim(); marcar(); });
    i.addEventListener('change', async () => {
      if (!(id in pendientes)) return;
      if (id === 'equipos') { i.value = escribirEquipos(leerEquipos(i.value)); pendientes[id] = i.value; }
      if (pendientes[id] === ficha.base[id]) pendientes[id] = ''; // igual al original: no es una corrección
      estadoFicha.className = 'suave';
      estadoFicha.textContent = 'Guardando…';
      try {
        ficha = (await guardarFicha(clave)) || ficha;
        estadoFicha.textContent = 'Guardado con el proyecto.';
        if (!i.value.trim()) i.value = datosDeFicha(ficha, pendientes)[id];
        marcar();
        if (id === 'equipos') pintarEstados();
      } catch (x) { estadoFicha.className = 'error'; estadoFicha.textContent = `No se guardó. ${explicar(x)}`; }
    });
    if (id === 'tipo') i.setAttribute('list', 'tipos-informe');
    marcar();
    return el('label', { className: largo ? 'fila-entera' : '' }, nombre, i, origen);
  };
  const cajaEstados = el('div');
  const estadoEquipos = el('span', { className: 'suave' });
  estadoEquipos.setAttribute('role', 'status');
  async function guardarEstados(cambio) {
    const junto = { ...pendientes.estados };
    for (const [codigo, e] of Object.entries(cambio)) junto[codigo] = { ...junto[codigo], ...e };
    pendientes.estados = junto;
    estadoEquipos.className = 'suave';
    estadoEquipos.textContent = 'Guardando…';
    try {
      ficha = (await guardarFicha(clave)) || ficha;
      estadoEquipos.textContent = 'Guardado.';
    } catch (x) { estadoEquipos.className = 'error'; estadoEquipos.textContent = `No se guardó. ${explicar(x)}`; }
  }
  const unidades = unidadesDe(pauta.contenido, pauta.avance.unidades);
  // Las unidades entran a los equipos con su mismo código (U3), para indicar cómo quedó cada una.
  const faltanUnidades = () => {
    const equipos = leerEquipos(datosDeFicha(ficha, pendientes).equipos);
    return unidades.filter((u) => u.nombre && equipos.find((e) => e.codigo === u.codigo)?.nombre !== u.etiqueta);
  };
  async function traerUnidades() {
    const equipos = leerEquipos(datosDeFicha(ficha, pendientes).equipos);
    for (const u of faltanUnidades()) {
      const ya = equipos.find((e) => e.codigo === u.codigo);
      if (ya) ya.nombre = u.etiqueta; else equipos.push({ codigo: u.codigo, nombre: u.etiqueta });
    }
    const texto = escribirEquipos(equipos);
    if (texto.length > 4000) { estadoEquipos.className = 'error'; estadoEquipos.textContent = 'Son demasiados equipos para el informe.'; return; }
    pendientes.equipos = texto;
    try { await guardarFicha(clave); await pintarInforme('Unidades agregadas a los equipos.'); } catch (x) { estadoEquipos.className = 'error'; estadoEquipos.textContent = `No se guardó. ${explicar(x)}`; }
  }
  function pintarEstados() {
    if (pauta.esContrato) return;
    const d = datosDeFicha(ficha, pendientes);
    const equipos = leerEquipos(d.equipos);
    const sinEstado = () => equipos.filter((e) => !datosDeFicha(ficha, pendientes).estados[e.codigo]?.estado);
    const agregar = !fija && faltanUnidades().length ? el('div', { className: 'barra-revision' }, el('button', { type: 'button', onclick: traerUnidades }, 'Traer las unidades identificadas en terreno'), equipos.length ? null : estadoEquipos) : null;
    cajaEstados.replaceChildren(...(agregar ? [agregar] : []), ...(equipos.length ? [
      ...equipos.map((e) => {
        const { estado = '', obs = '' } = d.estados[e.codigo] || {};
        const s = el('select', { disabled: fija, onchange: () => guardarEstados({ [e.codigo]: { estado: s.value } }) },
          el('option', { value: '' }, 'Falta indicar'), ...Object.entries(ESTADOS_EQUIPO).map(([v, t]) => el('option', { value: v }, t)));
        s.value = estado;
        s.setAttribute('aria-label', `Estado de ${e.codigo}`);
        const o = el('input', { value: obs, maxLength: 500, disabled: fija, placeholder: 'Observación (opcional si quedó operativo)', aria: `Observación de ${e.codigo}`, onchange: () => guardarEstados({ [e.codigo]: { obs: o.value.trim() } }) });
        return el('div', { className: 'equipo' }, el('b', {}, e.codigo), el('span', {}, e.nombre), s, o);
      }),
      el('div', { className: 'barra-revision' }, fija ? null : el('button', { type: 'button', onclick: async () => {
        const faltan = sinEstado();
        if (!faltan.length) return;
        await guardarEstados(Object.fromEntries(faltan.map((e) => [e.codigo, { estado: 'operativo' }])));
        pintarEstados();
      } }, 'Marcar los que faltan como operativos'), estadoEquipos),
    ] : [el('p', { className: 'suave' }, actual.contrato ? 'El contrato no tiene equipos. Agrégalos en «Datos del contrato» para llevar su estado y el historial.' : 'Agrega los equipos más arriba para indicar cómo quedó cada uno.')]));
  }
  const traer = el('button', { type: 'button', onclick: async () => {
    traer.disabled = true;
    estadoFicha.className = 'suave';
    estadoFicha.textContent = 'Consultando a Quempin…';
    try {
      await pedir('POST', `/api/pautas/${encodeURIComponent(clave)}/ficha`);
      if (actual && actual.clave === clave) await pintarInforme('Datos de Quempin actualizados. Se mantuvo lo corregido aquí.');
    } catch (x) { estadoFicha.className = 'error'; estadoFicha.textContent = explicar(x); } finally { traer.disabled = false; }
  } }, ficha.traida ? 'Actualizar desde Quempin' : 'Traer de Quempin');
  const explicaFicha = ficha.origen === 'contrato' ? 'Vienen del contrato. Si corriges uno, el cambio vale solo para este ciclo.'
    : !ficha.conectado ? 'Se guardan con el proyecto. Cuando se active la conexión con Quempin se llenarán con el N° de requerimiento.'
      : !actual.req ? 'Se guardan con el proyecto. Ponle el N° de requerimiento para traerlos de Quempin.'
        : 'Vienen de Quempin. Si corriges uno, vale lo que escribas; si lo borras, vuelve el de Quempin.';
  const datosBase = [
    el('datalist', { id: 'tipos-informe' }, ...TIPOS_INFORME.map((t) => el('option', { value: t }))),
    el('div', { className: 'ficha' }, ...CAMPOS_FICHA.map(campoFicha)),
    el('div', { className: 'barra-revision' }, ficha.conectado && actual.req ? traer : null, estadoFicha),
  ];
  if (pauta.esContrato) {
    panel.replaceChildren(
      el('p', { className: 'suave' }, 'Los ciclos de este contrato usan estos datos en su informe. El N° Doc. y la factura son de cada ciclo.'),
      el('p', { className: 'suave' }, explicaFicha), ...datosBase);
    return;
  }

  pintarEstados();
  const cuantas = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;
  const nombreDe = (iniciales) => (registro.personas && registro.personas[iniciales]) || iniciales;
  const estado = el('span', { className: 'suave' }, aviso || '');
  estado.setAttribute('role', 'status');
  const bajar = el('button', { type: 'button', className: 'principal', disabled: !informe.partidas, onclick: () => bajarInforme(clave, bajar, estado) }, 'Descargar Word');
  const { entrega } = pauta.avance;
  const tarde = entrega ? registro.fotos.filter((f) => f.recibida > entrega.t).length : 0;
  const cambiar = async (que, pregunta) => {
    if (cambios) { estado.className = 'error'; estado.textContent = 'Hay cambios sin guardar en la pauta. Guárdalos primero.'; return; }
    if (!confirm(pregunta)) return;
    try {
      await guardarFicha(clave);
      actual.version = pauta.version; // lo que se está viendo aquí
      await cambiarEstado(que);
      pintarBarra();
      await pintarInforme(que === 'entregar' ? 'Informe entregado. Ya no aparece en los celulares.' : 'Informe reabierto. Vuelve a verse en los celulares.');
    } catch (x) { estado.className = 'error'; estado.textContent = explicar(x); }
  };
  const entregar = el('button', { type: 'button', onclick: () => {
    const falta = [
      !datosDeFicha(ficha, pendientes).numero && 'no tiene N° Doc.',
      leerEquipos(datosDeFicha(ficha, pendientes).equipos).some((e) => !datosDeFicha(ficha, pendientes).estados[e.codigo]?.estado) && 'hay equipos sin estado',
      informe.fuera.length && `${cuantas(informe.fuera.length, 'partida queda', 'partidas quedan')} sin aprobar`,
      informe.sinReporte.length && 'faltan reportes de terreno',
    ].filter(Boolean);
    cambiar('entregar', `${falta.length ? `Ojo: ${falta.join(', ')}.\n\n` : ''}Al marcarlo como entregado, la pauta sale de los celulares y la revisión queda fija. ¿Continuar?`);
  } }, 'Marcar como entregado');
  const reabrir = el('button', { type: 'button', onclick: () => cambiar('reabrir', 'La pauta vuelve a los celulares y se puede revisar de nuevo. ¿Reabrir el informe?') }, 'Reabrir informe');

  panel.replaceChildren(...[
    entrega ? el('div', { className: 'reporte' }, el('b', {}, `Entregado el ${fechaCorta(new Date(entrega.t).toLocaleDateString('sv'))} por ${nombreDe(entrega.por)}.`),
      valores.factura ? ` Factura ${valores.factura}.` : ' Falta el N° de factura.',
      tarde ? el('p', { className: 'error' }, `${cuantas(tarde, 'foto llegó', 'fotos llegaron')} después de entregarlo. Reábrelo si hay que incluirlas.`) : null) : null,
    el('p', {}, el('b', {}, `Entran ${cuantas(informe.partidas, 'partida aprobada', 'partidas aprobadas')} y ${cuantas(informe.fotos.length, 'foto', 'fotos')}.`), ' Las fotos rechazadas no se incluyen.'),
    informe.fuera.length ? el('details', { className: 'reporte', open: informe.fuera.length <= 6 }, el('summary', {}, el('b', {}, `Quedan fuera ${cuantas(informe.fuera.length, 'partida', 'partidas')} sin aprobar`)),
      el('ul', {}, ...informe.fuera.map((t) => el('li', {}, `${t.numero} ${t.nombre}: ${t.motivo}`)))) : null,
    el('h3', {}, 'Jornadas que reúne'),
    ...(informe.jornadas.length ? informe.jornadas.map((j) => el('div', { className: 'jornada' }, el('b', {}, fechaCorta(j.visita)), el('span', {}, j.quienes.map(nombreDe).join(', ')),
      el('span', { className: 'suave' }, j.partidas.length ? `Tareas ${textoPartidas(j.partidas)}` : 'Sin fotos aprobadas'),
      ...j.notas.map((n) => el('p', { className: 'suave' }, `${nombreDe(n.por)} comenta: ${n.nota}`)))) : [el('p', { className: 'suave' }, 'Todavía no hay reportes ni fotos aprobadas.')]),
    informe.sinReporte.length ? el('p', { className: 'error' }, `Hay fotos sin su reporte enviado: ${informe.sinReporte.map((s) => `${nombreDe(s.por)}, ${fechaCorta(s.visita)}`).join('; ')}.`) : null,
    el('h3', {}, actual.contrato ? 'Datos del contrato' : 'Datos del requerimiento'),
    el('p', { className: 'suave' }, explicaFicha),
    ...datosBase,
    el('h3', {}, 'Estado de los equipos al terminar'),
    cajaEstados,
    el('h3', {}, 'Este informe'),
    el('p', { className: 'suave' }, 'Lo que quede en blanco sale marcado en amarillo en el Word. El N° de factura no se imprime: sirve para el seguimiento.'),
    el('div', { className: 'ficha' }, ...CAMPOS_INFORME.map(campoFicha)),
    el('div', { className: 'barra-revision' }, bajar, entrega ? reabrir : pauta.publicada ? entregar : null, estado),
    ...informe.grupos.filter((g) => g.tareas.length).flatMap((g) => [
      el('h3', {}, `${g.numero} ${g.nombre}`),
      ...g.tareas.map((t) => el('div', { className: 'fila-avance' },
        el('div', {}, el('b', {}, t.numero), el('span', {}, t.nombre)),
        el('div', { className: 'suave' }, t.descripcion || (t.noAplica ? t.observacion : 'Sin comentarios: habrá que describir lo realizado en el Word')),
        ...t.pares.map((par) => el('div', { className: 'par' }, ...par.map((f) => {
          const img = el('img', { alt: '', loading: 'lazy' });
          ponerImagen(img, f.id, true);
          return el('figure', {}, img, el('figcaption', {}, [MOMENTO[f.momento], fechaCorta(f.visita), f.autor].filter(Boolean).join(' · ')));
        }))))),
    ]),
  ].filter(Boolean));
}

// 1280 px alcanzan para imprimir a 13 cm, y un informe con cien fotos sigue pudiendo ir por correo.
async function fotoParaWord(id) {
  const r = await fetch(`${API}/api/fotos/${id}`, { headers: { authorization: `Bearer ${sesion.token}` } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return aJpeg(await createImageBitmap(await r.blob()), 1280);
}
async function aJpeg(mapa, tope) {
  const escala = Math.min(1, tope / Math.max(mapa.width, mapa.height));
  const lienzo = el('canvas', { width: Math.round(mapa.width * escala), height: Math.round(mapa.height * escala) });
  lienzo.getContext('2d').drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
  mapa.close();
  const blob = await new Promise((si) => lienzo.toBlob(si, 'image/jpeg', 0.82));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ancho: lienzo.width, alto: lienzo.height };
}
async function leerLogo() {
  const r = await fetch('logo.png');
  if (!r.ok) throw new Error('logo');
  const blob = await r.blob();
  const mapa = await createImageBitmap(blob);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ancho: mapa.width, alto: mapa.height };
}

async function bajarInforme(clave, boton, estado) {
  boton.disabled = true;
  estado.className = 'suave';
  estado.textContent = 'Preparando…';
  try {
    // Se vuelve a pedir: entre la vista previa y ahora alguien pudo rechazar una partida.
    await guardarFicha(clave).catch(() => {}); // si falla, igual va al Word lo que se ve en pantalla
    const [[registro, pauta], logo] = await Promise.all([pedirAvance(clave), leerLogo()]);
    const informe = armarInforme(gruposDe(pauta), pauta.avance, registro.fotos, registro.eventos);
    if (!informe.partidas) { await pintarInforme('Ya no quedan partidas aprobadas.'); return; }
    const fotos = new Map();
    const cola = [...informe.fotos];
    let hechas = 0;
    let malas = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let f = cola.shift(); f; f = cola.shift()) {
        try { fotos.set(f.id, await fotoParaWord(f.id)); } catch { malas++; }
        estado.textContent = `Reuniendo fotos: ${++hechas} de ${informe.fotos.length}`;
      }
    }));
    const d = { ...PREDETERMINADOS(), tipo: TIPOS_INFORME[0], ...sinVacios(datosDeFicha(pauta.ficha, pendientesFicha.get(clave))), personas: registro.personas, ciclo: pauta.contrato ? pauta.titulo : '' };
    if (pauta.contrato) d.historial = historialHasta(pauta.historial, clave, d, informe.jornadas.at(-1)?.visita, pauta.titulo);
    const titulo = pauta.contrato ? pauta.contrato.titulo : pauta.titulo;
    const bytes = crearDocx(informe, d, titulo, fotos, logo);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    if (!enEjecucion.length) await traerEnEjecucion(); // se pudo abrir la pauta sin pasar por la lista
    const req = pauta.contrato ? pauta.contrato.req : pauta.req;
    const { corto } = enEjecucion.find((p) => p.req === req) || {};
    el('a', { href: url, download: nombreArchivo({ ...d, corto, titulo }) }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (actual && actual.clave === clave) {
      await pintarInforme(malas ? `Descargado, pero ${malas === 1 ? 'una foto no se pudo cargar: está señalada' : `${malas} fotos no se pudieron cargar: están señaladas`} en el Word.` : 'Word descargado.');
    }
  } catch (x) {
    estado.className = 'error';
    estado.textContent = explicar(x);
  } finally { boton.disabled = false; }
}

// ---------- Ciclos de un contrato ----------

const mesActual = () => hoy().slice(0, 7);

// Lo próximo que toca en un contrato: su semana propuesta. Con un servicio anterior al calendario, o si todo va «En
// todos los ciclos» y no hay semanas que proponer, el mes.
function proximoDe(k, ciclos) {
  const { grupos } = k.contenido;
  if (!conCalendario || !grupos.some((g) => g.tareas.some((t) => cadaDe(g, t)))) {
    const p = proximoCiclo(grupos, ciclos, mesActual());
    return p && { ...p, ya: p.mes === mesActual() };
  }
  const esta = lunesDe(hoy());
  const v = visitasDe(k, ciclos, hoy(), sumarDias(esta, 800)).find((x) => !x.omitida);
  if (!v) return null;
  const semana = v.semana < esta ? esta : v.semana; // lo atrasado se hace ahora
  return { semana, mes: mesDeSemana(semana), tareas: tocanEnSemana(k, ciclos, semana).size, ya: semana === esta };
}
const cuandoToca = (p) => (p.semana ? (p.ya ? 'Toca esta semana' : `Próxima visita: semana del ${textoSemana(p.semana)}`)
  : p.ya ? 'Toca este mes' : `Próximo ciclo: ${nombreMes(p.mes)}`);

function pintarCiclos() {
  const ciclos = [...actual.ciclos].sort((a, b) => semanaDeCiclo(b).localeCompare(semanaDeCiclo(a)) || b.creado.localeCompare(a.creado));
  const proximo = proximoDe(actual, actual.ciclos);
  const cerrado = actual.estado === 'cerrada';
  const cuantas = proximo && `${proximo.tareas === 1 ? 'Toca 1 tarea' : `Tocan ${proximo.tareas} tareas`} del programa.`;
  const hayTareas = actual.contenido.grupos.some((g) => g.tareas.length);
  $('panel-ciclos').replaceChildren(
    cerrado ? '' : el('div', { className: 'proximo' },
      el('div', {}, el('b', {}, proximo ? cuandoToca(proximo) : 'Sin mantenciones por programar'),
        el('small', {}, cuantas || 'Puedes crear una visita correctiva.')),
      el('a', { href: `#/calendario/${encodeURIComponent(actual.clave)}` }, 'Ver calendario'),
      el('button', { type: 'button', onclick: () => abrirCicloNuevo(true) }, 'Visita correctiva'),
      proximo ? el('button', { type: 'button', className: 'principal', onclick: () => abrirCicloNuevo() }, 'Crear ciclo') : ''),
    ciclos.length ? el('div', { className: 'tabla-caja' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['Ciclo', 'Estado', 'Avance', 'N° Doc.', 'Factura', 'Último reporte'].map((t) => el('th', {}, t)))),
      el('tbody', {}, ...ciclos.map((c) => {
        const r = resumenDe(c);
        return el('tr', {},
          el('td', {}, el('a', { href: `#/p/${encodeURIComponent(c.clave)}` }, c.titulo), c.contenido.semana ? el('small', {}, `Semana del ${textoSemana(c.contenido.semana)}`) : c.titulo === nombreMes(c.mes) ? null : el('small', {}, nombreMes(c.mes))),
          el('td', {}, chapaEtapa(c, r)),
          el('td', { className: 'num' }, r.total ? `${r.realizadas} de ${r.total} (${r.porcentaje} %)` : '—'),
          el('td', {}, c.informe.numero || '—'), el('td', {}, c.informe.factura || '—'),
          el('td', {}, c.avance.reporte ? `${fechaCorta(c.avance.reporte.visita)} · ${c.avance.reporte.por}` : '—'));
      })))) : el('p', { className: 'vacio' }, hayTareas ? 'Todavía no hay ciclos. Crea el primero con «Crear ciclo». Cada uno tiene su pauta, su informe y su factura.' : 'Primero arma el programa: qué se revisa en este contrato y cada cuánto. Después crea aquí cada ciclo.'));
}

let nombrePuesto = '';
function abrirCicloNuevo(correctiva = false, semana = null) {
  if (cambios) { pestana('pauta'); pintarBarra(); $('p-error').textContent = 'Guarda el programa antes de crear un ciclo.'; return; }
  $('m-ciclo').textContent = '';
  $('f-ciclo').reset();
  $(correctiva ? 'y-correctiva' : 'y-programada').checked = true;
  // Una lista y no un campo de mes: Safari y Firefox lo muestran como texto, y había que escribir «2027-03»
  const ahora = mesActual();
  $('y-mes').replaceChildren(...Array.from({ length: 37 }, (_, i) => sumarMeses(ahora, i - 12)).map((m) => el('option', { value: m }, nombreMes(m))));
  nombrePuesto = '';
  $('y-caja-mes').hidden = $('y-mes').disabled = conCalendario;
  $('y-caja-semana').hidden = $('y-semana').disabled = !conCalendario;
  mesDeLaVisita();
  if (semana && conCalendario) { $('y-semana').value = semana; proponerCiclo(); }
  $('d-ciclo').showModal();
  if (correctiva) $('y-lista').focus();
}
// La mantención parte en la semana (o el mes) que toca; una correctiva es de ahora.
function mesDeLaVisita() {
  const proximo = $('y-correctiva').checked ? null : proximoDe(actual, actual.ciclos);
  $('y-semana').value = (proximo && proximo.semana) || lunesDe(hoy());
  $('y-mes').value = proximo ? proximo.mes : mesActual();
  if (!$('y-mes').value) $('y-mes').value = mesActual(); // toca más allá de la lista
  proponerCiclo();
}
for (const id of ['y-programada', 'y-correctiva']) $(id).addEventListener('change', mesDeLaVisita);
$('y-lista').addEventListener('input', contarCiclo);

function proponerCiclo() {
  const semana = conCalendario && $('y-semana').value ? lunesDe($('y-semana').value) : null;
  if (conCalendario && !semana) return; // a medio escribir
  const mes = semana ? mesDeSemana(semana) : $('y-mes').value;
  if (semana) $('y-cual').textContent = `Semana del ${textoSemana(semana)}`;
  const correctiva = $('y-correctiva').checked;
  if (!$('y-nombre').value || $('y-nombre').value === nombrePuesto) {
    nombrePuesto = nombreLibre(correctiva ? `Visita correctiva, ${nombreMes(mes).toLowerCase()}`
      : semana && actual.ciclos.some((c) => c.titulo === nombreMes(mes)) ? `Semana del ${fechaCorta(semana)}` : nombreMes(mes), actual.ciclos);
    $('y-nombre').value = nombrePuesto;
  }
  $('y-tareas').hidden = correctiva;
  $('y-caja-lista').hidden = !correctiva;
  const toca = tareasQueTocan(actual.contenido.grupos, actual.ciclos, mes);
  if (semana) {
    const ids = tocanEnSemana(actual, actual.ciclos, semana);
    const despues = proponer(actual, actual.ciclos, semana, sumarDias(semana, 800)).filter((o) => !o.omitida && o.semana > semana);
    for (const [id, x] of toca) { x.toca = ids.has(id); x.cuando = despues.find((o) => o.id === id)?.semana; }
  }
  const lapso = semana ? `la semana del ${textoSemana(semana)}` : `en ${nombreMes(mes).toLowerCase()}`;
  const cuantas = (si) => [...toca.values()].filter((x) => x.toca === si).length;
  const [si, no] = [cuantas(true), cuantas(false)];
  $('y-tareas').replaceChildren(
    ...(si ? [el('p', { className: 'rotulo' }, `${si === 1 ? 'Toca' : 'Tocan'} ${lapso} (${si})`), ...gruposCiclo(toca, true)] : [el('p', { className: 'nota' }, `Ninguna tarea toca ${semana ? 'esa semana' : 'este mes'} según el programa.`)]),
    ...(no ? [el('details', { open: !si }, el('summary', {}, `Todavía no ${no === 1 ? 'toca' : 'tocan'} (${no}). Márcalas si quieres adelantarlas`), ...gruposCiclo(toca, false))] : []));
  contarCiclo();
}
// Las tareas que tocan (o las que no), por grupo, con una casilla para el grupo entero.
function gruposCiclo(toca, si) {
  return actual.contenido.grupos.map((g) => [g, g.tareas.filter((t) => toca.get(t.id).toca === si)]).filter(([, tareas]) => tareas.length).map(([g, tareas]) => {
    const casillas = tareas.map((t) => el('input', { type: 'checkbox', value: t.id, checked: si }));
    const todas = el('input', { type: 'checkbox', className: 'del-grupo', checked: si });
    todas.addEventListener('change', () => { for (const c of casillas) c.checked = todas.checked; contarCiclo(); });
    for (const c of casillas) c.addEventListener('change', () => {
      const n = casillas.filter((x) => x.checked).length;
      todas.checked = n === casillas.length;
      todas.indeterminate = n > 0 && n < casillas.length;
      contarCiclo();
    });
    return el('fieldset', {}, el('label', { className: 'casilla' }, todas, el('b', {}, g.nombre)),
      ...tareas.map((t, k) => {
        const { cada, ultimo, cuando } = toca.get(t.id);
        const detalle = [NOMBRE_CADA[cada], ultimo ? `última vez: ${nombreMes(ultimo).toLowerCase()}` : 'primera vez', si ? '' : cuando ? `toca la semana del ${textoSemana(cuando)}` : ultimo && !conCalendario ? `toca en ${nombreMes(sumarMeses(ultimo, cada)).toLowerCase()}` : ''];
        return el('label', { className: 'casilla' }, casillas[k], el('span', {}, t.nombre, el('small', { className: 'suave' }, detalle.filter(Boolean).join(' · '))));
      }));
  });
}
const tareasCorrectiva = () => leerLista($('y-lista').value);
const elegidasCiclo = () => [...document.querySelectorAll('#y-tareas input:checked:not(.del-grupo)')].map((c) => c.value);
function contarCiclo() {
  const correctiva = $('y-correctiva').checked;
  const n = correctiva ? tareasCorrectiva().reduce((x, g) => x + g.tareas.length, 0) : elegidasCiclo().length;
  $('y-publicar').disabled = !n; // sin tareas no hay nada que mostrar en el celular
  const despues = (conCalendario ? $('y-semana').value > sumarDias(lunesDe(hoy()), 6) : $('y-mes').value > mesActual()) ? ' Si lo publicas ahora, los técnicos lo ven desde hoy: para prepararlo sin mostrarlo, guárdalo como borrador.' : '';
  $('y-cuenta').textContent = n ? `${n} ${n === 1 ? 'tarea' : 'tareas'} en este ciclo.${despues}`
    : correctiva ? 'Escribe al menos una tarea para publicarla, o guárdala como borrador.' : 'Marca al menos una tarea para publicarlo.';
}
$('y-mes').addEventListener('change', proponerCiclo);
$('y-semana').addEventListener('change', proponerCiclo);
$('f-ciclo').addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = e.submitter;
  const correctiva = $('y-correctiva').checked;
  $('m-ciclo').textContent = '';
  $('y-borrador').disabled = $('y-publicar').disabled = true;
  try {
    let { pauta } = await pedir('POST', rutaPauta(actual.clave, '/ciclos'), { nombre: $('y-nombre').value, ...(conCalendario ? { semana: $('y-semana').value } : { mes: $('y-mes').value }), tareas: correctiva ? [] : elegidasCiclo() });
    // Desde aquí el ciclo ya existe: si algo falla se abre en borrador, y ahí se ve qué falta.
    try {
      const grupos = correctiva ? tareasCorrectiva() : [];
      if (grupos.length) ({ pauta } = await pedir('PUT', rutaPauta(pauta.clave), { version: pauta.version, titulo: pauta.titulo, lugar: pauta.lugar, contenido: { ...pauta.contenido, grupos } }));
      if (boton === $('y-publicar')) await publicarPauta(pauta);
    } catch (x) { alert(`El ciclo se creó y quedó en borrador. ${explicar(x)}`); }
    $('d-ciclo').close();
    location.hash = `#/p/${encodeURIComponent(pauta.clave)}`;
  } catch (x) { $('m-ciclo').textContent = explicar(x); } finally { $('y-borrador').disabled = false; contarCiclo(); }
});

// Revisión (maqueta A, elegida por Cristóbal el 2026-12-30): las tareas a la izquierda, las fotos al centro y la decisión
// a la derecha. Al decidir se pasa sola a la siguiente por revisar.
let tareaVista = null;
let porRevisar = []; // ids, en el orden de la pauta
function siguienteRevision(id) {
  const otras = porRevisar.filter((x) => x !== id);
  const k = porRevisar.indexOf(id);
  return porRevisar.slice(k + 1)[0] || otras[0] || null;
}
const ORDEN_MOMENTO = ['antes', 'durante', 'despues'];
const ordenFoto = (f) => { const k = ORDEN_MOMENTO.indexOf(f.momento); return k < 0 ? 3 : k; };

function visor(t, todas, registro) {
  const persona = (i) => (registro.personas && registro.personas[i]) || i;
  const fotos = [...todas].sort((x, y) => ordenFoto(x) - ordenFoto(y) || x.tomada.localeCompare(y.tomada));
  const dias = new Set(todas.map((f) => `${f.autor} ${f.visita}`));
  const reportes = registro.eventos.filter((e) => e.tipo === 'reporte' && e.nota && dias.has(`${e.por} ${e.visita}`));
  return el('section', { className: 'visor caja', aria: `Fotos de ${t.nombre}` },
    fotos.length ? el('div', { className: `grandes${fotos.length === 1 ? ' una' : ''}` }, ...fotos.map((f) => {
      const img = el('img', { alt: '' });
      ponerImagen(img, f.id, false);
      return el('button', { type: 'button', className: f.rechazo ? 'foto-rechazada' : '', aria: `Ver foto de ${persona(f.autor)}${f.momento ? `, ${MOMENTO[f.momento]}` : ''}`, onclick: () => abrirFoto(f) }, img,
        f.momento || f.rechazo ? el('span', { className: 'momento' }, f.rechazo ? 'Rechazada' : MOMENTO[f.momento]) : null,
        el('span', { className: 'pie-foto' }, [persona(f.autor), fechaCorta(f.visita), f.comentario].filter(Boolean).join(' · ')));
    })) : el('p', { className: 'vacio' }, 'Sin fotos todavía.'),
    t.indicaciones ? el('div', { className: 'nota' }, el('b', {}, 'Lo que pedía la pauta'), t.indicaciones) : null,
    ...reportes.map((x) => el('div', { className: 'nota' }, el('b', {}, `Reporte de ${persona(x.por)}, ${fechaCorta(x.visita)}`), x.nota)));
}

async function pintarAvance() {
  const panel = $('panel-avance');
  const { clave } = actual;
  if (avancePintado !== clave) { tareaVista = null; panel.replaceChildren(el('p', { className: 'suave' }, 'Cargando…')); }
  let registro;
  let pauta;
  try {
    [registro, pauta] = await pedirAvance(clave);
  } catch (x) {
    avancePintado = null;
    panel.replaceChildren(el('p', { className: 'error' }, explicar(x)));
    return;
  }
  if (!actual || actual.clave !== clave) return;
  avancePintado = clave;
  pintarRevision(registro, pauta);
}

function pintarRevision(registro, pauta) {
  const panel = $('panel-avance');
  const todosLosGrupos = gruposDe(pauta);
  const unidades = unidadesDe(pauta.contenido, pauta.avance.unidades);
  if (!unidades.some((u) => u.id === unidadVista)) unidadVista = '';
  const grupos = unidadVista ? todosLosGrupos.filter((g) => g.unidad && g.unidad.id === unidadVista) : todosLosGrupos;
  const avance = (id) => avanceTarea(pauta.avance, id);
  const r = resumir(grupos, avance);
  const cuantos = { '': r.total + r.noAplica, 'por-revisar': r.porRevisar, rechazada: r.porCorregir, aprobada: r.aprobadas };
  const conocidas = new Set(todosLosGrupos.flatMap((g) => g.tareas.map((t) => t.id)));
  const sueltas = registro.fotos.filter((f) => !conocidas.has(f.tarea));
  const deTarea = (t) => registro.fotos.filter((f) => f.tarea === t.id);
  const persona = (i) => (registro.personas && registro.personas[i]) || i;
  porRevisar = grupos.flatMap((g) => g.tareas).filter((t) => revisionDe(avance(t.id)) === 'por-revisar').map((t) => t.id);
  const secciones = grupos.map((g) => [g, g.tareas.filter((t) => !filtro || revisionDe(avance(t.id)) === filtro)]).filter(([, ts]) => ts.length);
  const visibles = secciones.flatMap(([, ts]) => ts);
  if (!visibles.some((t) => t.id === tareaVista)) tareaVista = (visibles.find((t) => porRevisar.includes(t.id)) || visibles[0] || { id: null }).id;
  const chapa = (t) => { const v = revisionDe(avance(t.id)); return el('span', { className: `chapa ${v || 'sin-marca'}` }, REVISION[v] || (deTarea(t).length ? 'En curso' : 'Pendiente')); };
  const abrir = (id) => {
    tareaVista = id;
    errorRevision = null;
    pintarRevision(registro, pauta);
    $(`l-${id}`)?.focus({ preventScroll: true });
    if (matchMedia('(max-width: 760px)').matches) panel.scrollIntoView();
  };
  const lista = el('nav', { className: 'lista-tareas caja', aria: 'Tareas' }, ...secciones.flatMap(([g, ts]) => [el('p', { className: 'rotulo' }, g.unidad ? `${g.unidad.codigo} · ${g.nombre}` : g.corto),
    ...ts.map((t) => {
      const b = el('button', { type: 'button', id: `l-${t.id}`, onclick: () => abrir(t.id) }, el('span', {}, `${t.numero} ${t.nombre}`), chapa(t));
      if (t.id === tareaVista) b.setAttribute('aria-current', 'true');
      return b;
    })]));
  const t = visibles.find((x) => x.id === tareaVista);
  // La unidad la identifica el técnico; aquí se corrige, hasta entregar el informe
  const unidad = t && grupos.find((g) => g.tareas.includes(t)).unidad;
  const cajaUnidad = (u) => {
    const iguales = u.nombre && unidades.some((x) => x.id !== u.id && x.equipo === u.equipo && x.nombre.toLowerCase() === u.nombre.toLowerCase());
    const error = el('span', { className: 'error' }, iguales ? 'Hay otra unidad con el mismo identificador.' : '');
    const nombre = el('input', { maxLength: 80, value: u.nombre, placeholder: 'El técnico aún no la identifica', disabled: Boolean(pauta.avance.entrega), onchange: async () => {
      if (!nombre.value.trim()) { nombre.value = u.nombre; return; }
      try { await enviarEvento({ tipo: 'unidad', unidad: u.id, nombre: nombre.value.trim() }); await pintarAvance(); } catch (x) { error.textContent = explicar(x); }
    } });
    return el('label', {}, `Unidad ${u.codigo} · ${u.nombreEquipo}`, nombre, error);
  };
  let decision = null;
  if (t) {
    const a = avance(t.id);
    const todas = deTarea(t);
    const quien = a.por && a.estado !== 'pendiente' ? persona(a.por) : '';
    const queda = porRevisar.indexOf(t.id);
    decision = el('aside', { className: 'decision caja', aria: 'Decisión' }, el('h2', {}, `${t.numero} ${t.nombre}`),
      unidad ? cajaUnidad(unidad) : null,
      el('dl', {}, el('dt', {}, 'Fotos'), el('dd', { className: a.fotos < t.fotosMin && a.estado === 'realizada' ? 'error' : '' }, `${a.fotos}, se ${t.fotosMin === 1 ? 'pedía' : 'pedían'} ${t.fotosMin}`),
        ...(quien ? [el('dt', {}, a.estado === 'no-aplica' ? 'No aplica, según' : 'La hizo'), el('dd', {}, quien)] : []),
        ...(a.estado === 'no-aplica' && a.motivo ? [el('dt', {}, 'Motivo'), el('dd', {}, a.motivo)] : [])),
      pauta.avance.entrega ? null : controles(t, a, todas) || el('p', { className: 'suave' }, 'La tienen los técnicos.'),
      queda >= 0 ? el('p', { className: 'suave' }, `Tarea ${queda + 1} de ${porRevisar.length} por revisar`) : null);
  }
  const selectorUnidad = unidades.length ? el('select', { aria: 'Unidad', onchange: () => { unidadVista = selectorUnidad.value; tareaVista = null; pintarRevision(registro, pauta); } }, el('option', { value: '' }, `Todas las unidades (${unidades.length})`),
    ...unidades.map((u) => {
      const x = resumir(todosLosGrupos.filter((g) => g.unidad && g.unidad.id === u.id), avance);
      return el('option', { value: u.id }, `${u.codigo} · ${u.etiqueta} · ${x.realizadas} de ${x.total}${x.porRevisar ? ` · ${x.porRevisar} por revisar` : ''}`);
    })) : null;
  if (selectorUnidad) selectorUnidad.value = unidadVista;
  const antes = panel.querySelector('.lista-tareas')?.scrollTop || 0;
  panel.replaceChildren(...[
    pauta.avance.entrega ? el('p', { className: 'reporte' }, 'El informe ya se entregó: la revisión queda fija. Para cambiarla, reábrelo en «Informe».') : null,
    el('div', { className: 'barra-revision' }, ...FILTROS.map(([f, nombre]) => {
      const b = el('button', { type: 'button', textContent: `${nombre} (${cuantos[f]})`, onclick: () => { filtro = f; tareaVista = null; pintarRevision(registro, pauta); } });
      b.setAttribute('aria-pressed', String(f === filtro));
      return b;
    }), selectorUnidad, el('span', { className: 'empuja' }), el('button', { type: 'button', textContent: 'Actualizar', onclick: () => { errorRevision = null; pintarAvance(); } })),
    t ? el('div', { className: 'revisar' }, lista, visor(t, deTarea(t), registro), decision) : el('p', { className: 'vacio' }, 'No hay tareas en este estado.'),
    ...(sueltas.length && !filtro && !unidadVista ? [el('h3', {}, 'Fotos sin tarea'), mosaico(sueltas)] : []),
  ].filter(Boolean));
  const nueva = panel.querySelector('.lista-tareas');
  if (nueva) nueva.scrollTop = antes;
}

// Lo que pasó en obra: cuánto va y el reporte de cada jornada.
async function pintarTerreno() {
  const panel = $('panel-terreno');
  const { clave } = actual;
  if (!panel.childElementCount) panel.replaceChildren(el('p', { className: 'suave' }, 'Cargando…'));
  let registro;
  let pauta;
  try {
    [registro, pauta] = await pedirAvance(clave);
  } catch (x) {
    panel.replaceChildren(el('p', { className: 'error' }, explicar(x)));
    return;
  }
  if (!actual || actual.clave !== clave) return;
  const r = resumenDe(pauta);
  const reportes = registro.eventos.filter((e) => e.tipo === 'reporte').reverse();
  panel.replaceChildren(
    el('p', {}, el('b', {}, `${r.realizadas} de ${r.total} tareas realizadas (${r.porcentaje} %)`),
      ` · ${registro.fotos.length} ${registro.fotos.length === 1 ? 'foto' : 'fotos'}`, r.faltanFotos ? ` · ${r.faltanFotos} con menos fotos de las pedidas` : ''),
    el('h3', {}, 'Reportes de cada jornada'),
    ...(reportes.length ? reportes.map((x) => {
      const deEseDia = registro.fotos.filter((f) => f.visita === x.visita && f.autor === x.por);
      const despues = deEseDia.filter((f) => f.recibida > x.recibido).length;
      return el('div', { className: 'reporte' }, el('b', {}, `${fechaCorta(x.visita)} · ${(registro.personas && registro.personas[x.por]) || x.por}`),
        ` · ${deEseDia.length} ${deEseDia.length === 1 ? 'foto' : 'fotos'}`, despues ? ` (${despues} ${despues === 1 ? 'llegó' : 'llegaron'} después del reporte)` : '',
        x.nota ? el('p', {}, x.nota) : null);
    }) : [el('p', { className: 'suave' }, 'Todavía no llega ningún reporte.')]));
}

// ---------- Integrada en el Portal (2026-12-30, docs/ingreso-portal.md) ----------
// Dentro del Portal la oficina no muestra su cabecera y usa los colores y el tema del Portal. Solo si el Portal contesta:
// en otro marco, o con un Portal anterior, se ve como siempre.
const alPortal = (que) => { if (window.parent !== window) for (const p of PORTALES) window.parent.postMessage({ tipo: 'quempin-marco', ...que }, p); };
window.addEventListener('message', (e) => {
  if (!PORTALES.includes(e.origin) || e.source !== window.parent || !e.data || e.data.tipo !== 'quempin-marco' || !['dark', 'light'].includes(e.data.tema)) return;
  document.documentElement.classList.add('integrada');
  document.documentElement.dataset.tema = e.data.tema;
  $('pie-lista').append($('respaldo'));
});
alPortal({ que: 'hola' });
// Con una ventana abierta, el Portal oscurece también lo que rodea al marco
let velo = false;
new MutationObserver(() => {
  const abierto = Boolean(document.querySelector('dialog[open]'));
  if (abierto !== velo) { velo = abierto; alPortal({ que: 'velo', abierto }); }
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

if (sesion && new Date(sesion.vence) <= new Date()) sesion = null;
if (enPortal || !sesion) ingresar(); // en el Portal, aunque haya sesión: puede ser de otra persona
else entrar();
