// App de terreno: ver la pauta de cualquier proyecto, sacar fotos de cada ítem y enviar el
// reporte de la visita, sin perder nada cuando no hay señal.
// Diseño: 2026-10-28-diseno-app-registro-fotografico.md, §4.4 y §8.

import { API } from './config.js';
import { fotos as colaFotos, eventos as colaEventos, datos } from './cola.js';
import { avanceTarea, expandir, unidadesDe, resumir, revisionDe, buscar, coincide, fechaCorta } from './pauta.js';
import {
  isoLocal, codificarRegistro, medidasReducidas, nuevoId, nuevoIdDispositivo,
  decidirTrasSubida, textoPendientes,
} from './util.js';

const $ = (id) => document.getElementById(id);

// localStorage puede fallar (modo privado, datos bloqueados): la app sigue, solo pide entrar de nuevo.
const guardado = {
  leer(clave) {
    try { return JSON.parse(localStorage.getItem(clave)); } catch { return null; }
  },
  escribir(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ }
  },
  borrar(clave) {
    try { localStorage.removeItem(clave); } catch { /* sin almacenamiento */ }
  },
};

let sesion = guardado.leer('sesion');
let dispositivo = guardado.leer('dispositivo');
if (!dispositivo) {
  dispositivo = nuevoIdDispositivo();
  guardado.escribir('dispositivo', dispositivo);
}
let subiendo = false;
let sinRed = !navigator.onLine;
let flujo = null;
let tomadasEnCamara = 0;
let claveYaPedida = false;
let proyectos = null; // { t, proyectos }: la última copia que entregó el servicio
let lugar = { pantalla: 'proyectos' }; // proyecto y tarea que están en pantalla

// ---------- Pantallas ----------

let renombrando = false; // el técnico está cambiando el identificador de la unidad en pantalla

const PANTALLAS = ['ingreso', 'clave', 'proyectos', 'proyecto', 'tarea', 'reporte', 'telefono'];
const fuera = () => !$('pantalla-ingreso').hidden || !$('pantalla-clave').hidden;

function mostrar(pantalla) {
  for (const p of PANTALLAS) $(`pantalla-${p}`).hidden = p !== pantalla;
  $('salir').hidden = pantalla === 'ingreso';
  $('estado').hidden = fuera();
  // Dentro de un proyecto, la cabecera es el botón de volver; nada más compite con él.
  const interior = !fuera() && pantalla !== 'proyectos';
  $('atras').hidden = !interior;
  $('marca').hidden = interior;
  $('quien').hidden = interior;
  if (interior) $('salir').hidden = true;
  $('quien').textContent = pantalla === 'ingreso' || !sesion ? '' : sesion.persona.nombre;
  const paso = { proyectos: 1, proyecto: 2, tarea: 2, reporte: 3 }[pantalla];
  $('pasos').hidden = !paso;
  for (const n of [1, 2, 3]) {
    const a = $(`paso-${n}`);
    if (n === paso) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
    a.classList.toggle('hecho', n < paso);
    const destino = n === 1 ? '#/' : lugar.clave && enlace(lugar.clave, n === 3 ? '/reporte' : '');
    if (destino && paso) a.href = destino; else a.removeAttribute('href');
  }
}

let temporizadorAviso = null;
function avisar(texto) {
  const a = $('aviso');
  a.textContent = texto;
  a.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { a.hidden = true; }, 2500);
}

function sesionVigente() {
  return Boolean(sesion && sesion.token && sesion.persona && new Date(sesion.vence) > new Date());
}

function api(ruta, opciones = {}) {
  const headers = { ...(opciones.headers || {}) };
  if (sesion && sesion.token) headers.authorization = `Bearer ${sesion.token}`;
  return fetch(API + ruta, { ...opciones, headers });
}

function entrar() {
  const p = sesion.persona;
  if (p.cambiarClave && !claveYaPedida) {
    claveYaPedida = true;
    $('motivo-clave').textContent = p.claveInicial
      ? 'Es tu primer ingreso o te resetearon la clave: elige una clave tuya.'
      : 'Tu clave venció. Cámbiala ahora; si estás en una visita, puedes hacerlo más tarde.';
    $('clave-despues').hidden = p.claveInicial;
    mostrar('clave');
    return;
  }
  abrirRuta();
  pintarAvisoClave();
  refrescarProyectos();
  subirPendientes();
}

function volverAIngreso(mensaje) {
  sesion = null;
  guardado.borrar('sesion');
  claveYaPedida = false;
  $('mensaje-ingreso').textContent = mensaje || '';
  mostrar('ingreso');
}

function pintarAvisoClave() {
  const p = sesion.persona;
  const aviso = $('aviso-clave');
  if (p.diasClave <= 0) aviso.textContent = 'Tu clave venció. Cámbiala la próxima vez que entres con señal.';
  else if (p.avisoClave) aviso.textContent = `Tu clave vence en ${p.diasClave} ${p.diasClave === 1 ? 'día' : 'días'}.`;
  aviso.hidden = !(p.avisoClave || p.diasClave <= 0);
}

// ---------- Ingreso y clave ----------

$('form-ingreso').addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = e.submitter || e.target.querySelector('button');
  boton.disabled = true;
  $('mensaje-ingreso').textContent = '';
  try {
    const r = await fetch(`${API}/api/sesion`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ usuario: $('usuario').value, clave: $('clave').value, dispositivo }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      sesion = j;
      guardado.escribir('sesion', sesion);
      $('clave').value = '';
      entrar();
    } else if (r.status === 429) {
      $('mensaje-ingreso').textContent = 'Demasiados intentos. Espera 15 minutos y vuelve a probar.';
    } else if (r.status === 401) {
      $('mensaje-ingreso').textContent = 'Usuario o clave incorrectos.';
    } else {
      $('mensaje-ingreso').textContent = 'El servicio no responde. Intenta de nuevo en un rato.';
    }
  } catch {
    $('mensaje-ingreso').textContent = 'Sin señal. Para entrar necesitas conexión (las fotos guardadas no se pierden).';
  } finally {
    boton.disabled = false;
  }
});

$('form-clave').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nueva = $('clave-nueva').value;
  if (nueva !== $('clave-repetir').value) {
    $('mensaje-clave').textContent = 'Las dos claves nuevas no coinciden.';
    return;
  }
  const boton = e.submitter || e.target.querySelector('button[type=submit]');
  boton.disabled = true;
  $('mensaje-clave').textContent = '';
  try {
    const r = await api('/api/clave', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ actual: $('clave-actual').value, nueva }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      sesion.persona = j.persona;
      guardado.escribir('sesion', sesion);
      for (const id of ['clave-actual', 'clave-nueva', 'clave-repetir']) $(id).value = '';
      avisar('Clave cambiada.');
      entrar();
    } else if (r.status === 401) {
      volverAIngreso('Tu sesión venció. Entra de nuevo.');
    } else if (j.error === 'clave-actual') {
      $('mensaje-clave').textContent = 'La clave actual no es correcta.';
    } else {
      $('mensaje-clave').textContent = j.mensaje || 'No se pudo cambiar la clave.';
    }
  } catch {
    $('mensaje-clave').textContent = 'Sin señal. Intenta cuando tengas conexión.';
  } finally {
    boton.disabled = false;
  }
});

$('clave-despues').addEventListener('click', () => {
  abrirRuta();
  pintarAvisoClave();
  refrescarProyectos();
  subirPendientes();
});

$('salir').addEventListener('click', async () => {
  const { fotos, eventos } = await mios();
  if ((fotos.length || eventos.length) && !confirm('Hay fotos o avances sin subir. ' +
    'Quedan guardados en este teléfono y se suben cuando vuelvas a entrar con tu cuenta. ¿Salir igual?')) return;
  api('/api/salir', { method: 'POST' }).catch(() => {});
  volverAIngreso('');
});

// ---------- Proyectos y navegación ----------

// Lo que este usuario tiene sin subir. Lo de otra cuenta espera a que esa persona entre.
async function mios() {
  const [fotos, eventos] = await Promise.all([colaFotos.listar(), colaEventos.listar()]);
  const usuario = sesion && sesion.persona.usuario;
  return {
    fotos: fotos.filter((f) => f.usuario === usuario),
    eventos: eventos.filter((e) => e.usuario === usuario),
    otras: fotos.filter((f) => f.usuario !== usuario).length,
  };
}

const proyectoDe = (clave) => proyectos && proyectos.proyectos.find((p) => p.clave === clave);

function avanceDe(p, { fotos, eventos }) {
  const f = fotos.filter((x) => x.registro.clave === p.clave && x.estado !== 'rechazada');
  const e = eventos.filter((x) => x.evento.clave === p.clave && x.estado !== 'rechazada');
  return (id) => avanceTarea(p.avance, id, f, e);
}

// Los identificadores de las unidades, con los que este teléfono aún no sube.
function nombresDe(p, { eventos }) {
  const nombres = { ...p.avance.unidades };
  for (const x of eventos) if (x.evento.tipo === 'unidad' && x.evento.clave === p.clave && x.estado !== 'rechazada') nombres[x.evento.unidad] = { nombre: x.evento.nombre };
  return nombres;
}
const gruposDe = (p, cola) => expandir(p, nombresDe(p, cola));
// La unidad a la que pertenece una tarea, o undefined.
const unidadDe = (p, tarea) => expandir(p).find((g) => g.unidad && g.tareas.some((t) => t.id === tarea))?.unidad;
// De una tarea se vuelve a su unidad; si no es de una unidad, a la pauta.
function antesDe({ clave, tarea }) {
  const p = tarea && proyectoDe(clave);
  const u = p && unidadDe(p, tarea);
  return enlace(clave, u ? `/u/${u.id}` : '');
}

async function refrescarProyectos(avisarError) {
  if (!sesionVigente()) return;
  try {
    const r = await api('/api/proyectos');
    if (r.status === 401) { volverAIngreso('Tu sesión venció. Entra de nuevo: lo guardado se sube después.'); return; }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    proyectos = await r.json();
    sinRed = false;
    await datos.escribir('proyectos', proyectos);
    if (avisarError) avisar('Proyectos actualizados.');
  } catch {
    if (avisarError) avisar('No se pudo actualizar. Se muestra lo guardado en el teléfono.');
  }
  pintar();
}
$('actualizar').addEventListener('click', () => refrescarProyectos(true));
$('buscar').addEventListener('input', () => pintar());

function leerRuta() {
  const [, p, resto, id] = /^#\/p\/([^/]+)(?:\/(t|u|suelta|reporte)(?:\/([^/]+))?)?$/.exec(location.hash) || [];
  if (p) {
    const clave = decodeURIComponent(p);
    if (resto === 'reporte') return { pantalla: 'reporte', clave };
    if (resto === 'u' && id) return { pantalla: 'proyecto', clave, unidad: id };
    if (resto === 'suelta' || resto === 't') return { pantalla: 'tarea', clave, tarea: id || null };
    return { pantalla: 'proyecto', clave };
  }
  return { pantalla: location.hash === '#/telefono' ? 'telefono' : 'proyectos' };
}

function abrirRuta() {
  if (!sesion) return;
  cerrarCamara();
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  const anterior = lugar;
  guardarComentarios();
  lugar = leerRuta();
  if (lugar.clave) {
    const recientes = (guardado.leer('recientes') || []).filter((c) => c !== lugar.clave);
    guardado.escribir('recientes', [lugar.clave, ...recientes].slice(0, 5));
  }
  if (lugar.clave !== anterior.clave) { registro = null; $('buscar-tarea').value = ''; }
  tarjetas.clear();
  $('tarea-galeria').replaceChildren();
  renombrando = false;
  $('unidad-nombre').value = '';
  $('unidad-error').textContent = '';
  $('rep-nota').value = '';
  $('rep-cuerpo').hidden = false;
  $('rep-listo').hidden = true;
  const aPauta = lugar.pantalla === 'tarea' || lugar.pantalla === 'reporte';
  $('atras').href = aPauta || lugar.unidad ? antesDe(lugar) : '#/';
  $('atras').textContent = $('atras').hash.includes('/u/') ? 'Volver a la unidad' : aPauta || lugar.unidad ? 'Volver a la pauta' : 'Volver a los proyectos';
  mostrar(lugar.pantalla);
  scrollTo(0, 0);
  const pintado = pintar();
  // De vuelta en la pauta, la lista queda en la tarea o la unidad que se acaba de ver.
  const vista = anterior.tarea || (!lugar.unidad && anterior.unidad);
  if (lugar.pantalla === 'proyecto' && anterior.clave === lugar.clave && vista) {
    pintado.then(() => {
      const item = $(`t-${vista}`);
      if (!item) return;
      lugar.vista = vista; // sigue destacada aunque la lista se vuelva a pintar
      item.classList.add('vista');
      item.scrollIntoView({ block: 'center' });
    });
  }
  if (lugar.pantalla === 'tarea' || lugar.pantalla === 'reporte') traerRegistro();
}
// El recorrido, para que «Volver» retroceda en vez de sumar pantallas: así el botón atrás del
// teléfono nunca devuelve a una tarea ya cerrada.
const camino = [location.hash || '#/'];
window.addEventListener('hashchange', () => {
  const aqui = location.hash || '#/';
  if (camino.at(-2) === aqui) camino.pop();
  else if (camino.at(-1) !== aqui) camino.push(aqui);
  if (!fuera()) abrirRuta();
});
function volverA(destino) {
  if (camino.at(-2) === destino) { history.back(); return; }
  camino.pop();
  location.replace(destino);
}
for (const id of ['atras', 'tarea-volver', 'rep-seguir', 'ir-unidades']) {
  $(id).addEventListener('click', (e) => { e.preventDefault(); volverA($(id).getAttribute('href')); });
}
$('buscar-tarea').addEventListener('input', () => pintar());

// Las fotos y avances que ya llegaron, de todas las personas. Solo con señal.
let registro = null;
async function traerRegistro() {
  const { clave } = lugar;
  try {
    const r = await api(`/api/proyectos/${encodeURIComponent(clave)}/registro`);
    if (!r.ok) return;
    const j = await r.json();
    if (lugar.clave !== clave) return;
    registro = j;
    pintar();
  } catch { /* sin señal: se muestra lo de este teléfono */ }
}

async function agregarEvento(evento, clave = lugar.clave) {
  await colaEventos.agregar({
    id: nuevoId(), usuario: sesion.persona.usuario, creada: Date.now(), estado: 'pendiente',
    evento: { ...evento, clave, t: new Date().toISOString() },
  });
  await pintar();
  subirPendientes();
}

// «vio» le dice a la oficina que esta marca responde a la revisión que estaba en pantalla.
async function marcar(estado, motivo) {
  const { revision } = avanceDe(proyectoDe(lugar.clave), await mios())(lugar.tarea);
  return agregarEvento({ tipo: 'avance', tarea: lugar.tarea, estado, motivo, vio: revision ? revision.id : undefined });
}

// Marcar termina la tarea: un solo toque la cierra y devuelve a la pauta.
$('marcar-realizada').addEventListener('click', async () => {
  const pauta = antesDe(lugar);
  $('marcar-realizada').disabled = true;
  await marcar('realizada').finally(() => { $('marcar-realizada').disabled = false; });
  avisar('Tarea realizada ✓');
  volverA(pauta);
});
$('unidad-cambiar').addEventListener('click', async () => {
  const p = proyectoDe(lugar.clave);
  $('unidad-nombre').value = (nombresDe(p, await mios())[lugar.unidad] || {}).nombre || '';
  renombrando = true;
  await pintar();
  $('unidad-nombre').focus();
});
$('f-unidad').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = proyectoDe(lugar.clave);
  const nombre = $('unidad-nombre').value.trim().replace(/\s+/g, ' ');
  if (!p || !nombre) return;
  const unidades = unidadesDe(p, nombresDe(p, await mios()));
  const esta = unidades.find((u) => u.id === lugar.unidad);
  const otra = esta && unidades.find((u) => u.equipo === esta.equipo && u.id !== esta.id && u.nombre.toLowerCase() === nombre.toLowerCase());
  if (otra) { $('unidad-error').textContent = `La unidad ${otra.n} ya se llama así. Usa otro para distinguirlas.`; return; }
  $('unidad-error').textContent = '';
  $('unidad-nombre').blur();
  renombrando = false;
  if (esta && esta.nombre !== nombre) await agregarEvento({ tipo: 'unidad', unidad: lugar.unidad, nombre });
  else await pintar();
});
$('quitar-marca').addEventListener('click', () => marcar('pendiente'));
$('marcar-noaplica').addEventListener('click', () => {
  $('motivo').value = '';
  $('d-motivo').showModal();
});
$('f-motivo').addEventListener('submit', (e) => {
  e.preventDefault();
  const motivo = $('motivo').value.trim();
  if (!motivo) return;
  $('d-motivo').close();
  const pauta = antesDe(lugar);
  marcar('no-aplica', motivo).then(() => { avisar('Marcada como «no aplica».'); volverA(pauta); });
});
$('motivo-cancelar').addEventListener('click', () => $('d-motivo').close());

$('rep-visita').addEventListener('change', () => pintar());
$('rep-enviar').addEventListener('click', async () => {
  $('rep-enviar').disabled = true;
  await agregarEvento({ tipo: 'reporte', visita: $('rep-visita').value, nota: $('rep-nota').value.trim() });
  $('rep-nota').value = '';
  $('rep-listo-titulo').textContent = 'Reporte guardado';
  $('rep-seguir').href = enlace(lugar.clave);
  $('rep-cuerpo').hidden = true;
  $('rep-listo').hidden = false;
  await pintar();
  scrollTo(0, 0);
  $('rep-listo-titulo').focus();
  $('rep-enviar').disabled = false;
});

// ---------- Tomar y guardar fotos ----------

async function decodificar(origen) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(origen, { imageOrientation: 'from-image' });
    } catch { /* se prueba con <img> */ }
  }
  const url = URL.createObjectURL(origen);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function medidas(fuente) {
  return {
    ancho: fuente.naturalWidth || fuente.videoWidth || fuente.width,
    alto: fuente.naturalHeight || fuente.videoHeight || fuente.height,
  };
}

function aJpeg(fuente, maximo, calidad) {
  const { ancho, alto } = medidas(fuente);
  const destino = medidasReducidas(ancho, alto, maximo);
  const lienzo = document.createElement('canvas');
  lienzo.width = destino.ancho;
  lienzo.height = destino.alto;
  lienzo.getContext('2d').drawImage(fuente, 0, 0, destino.ancho, destino.alto);
  return new Promise((resolver, rechazar) => {
    lienzo.toBlob((b) => (b ? resolver(b) : rechazar(new Error('jpeg'))), 'image/jpeg', calidad);
  });
}

function comoDataUrl(blob) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(lector.result);
    lector.onerror = () => rechazar(lector.error);
    lector.readAsDataURL(blob);
  });
}

// La foto se guarda de inmediato, sin preguntar nada: el momento y el comentario se ponen después,
// en la tarjeta de cada una, y son opcionales. El destino se fija antes de procesar: cambiar de pantalla mientras tanto no mueve la foto de ítem.
async function guardarFoto(fuente, origen, tomada, destino) {
  const foto = await aJpeg(fuente, 2048, 0.8);
  const miniatura = await comoDataUrl(await aJpeg(fuente, 240, 0.6));
  if (fuente.close) fuente.close();
  const id = nuevoId();
  const registroFoto = { id, clave: destino.clave, tomada, momento: '', origen, dispositivo };
  if (destino.tarea) registroFoto.tarea = destino.tarea;
  await colaFotos.agregar({
    id,
    usuario: sesion.persona.usuario,
    registro: registroFoto,
    bytes: await foto.arrayBuffer(),
    miniatura,
    creada: Date.now(),
    estado: 'pendiente',
    intentos: 0,
  });
}

// Que la última foto quede a la vista, lista para elegir su momento.
function mostrarUltima() {
  const f = $('tarea-galeria').firstElementChild;
  if (f) f.scrollIntoView({ block: 'center' });
}

async function guardarArchivos(archivos, origen) {
  const destino = { ...lugar };
  for (const archivo of archivos) {
    try {
      const fuente = await decodificar(archivo);
      // Desde la cámara del teléfono la foto es de ahora; desde la galería, la fecha del archivo.
      const tomada = isoLocal(origen === 'galeria' && archivo.lastModified ? new Date(archivo.lastModified) : new Date());
      await guardarFoto(fuente, origen, tomada, destino);
      await pintar();
    } catch (e) {
      console.error(e);
      avisar('No se pudo leer una foto (formato no compatible). Prueba con «Tomar foto».');
    }
  }
  mostrarUltima();
  subirPendientes();
}

$('archivo-camara').addEventListener('change', async (e) => {
  await guardarArchivos([...e.target.files], 'camara');
  e.target.value = '';
});
$('archivo-galeria').addEventListener('change', async (e) => {
  await guardarArchivos([...e.target.files], 'galeria');
  e.target.value = '';
});

// Cámara dentro de la app: más rápida para muchas fotos seguidas. Si el teléfono permite
// ImageCapture se toma la foto a resolución completa; si no, el cuadro del video.
$('abrir-camara').addEventListener('click', async () => {
  try {
    flujo = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      audio: false,
    });
  } catch {
    avisar('No se pudo abrir la cámara. Usa «Tomar foto».');
    return;
  }
  tomadasEnCamara = 0;
  $('tomadas').textContent = '';
  $('video').srcObject = flujo;
  $('camara').hidden = false;
  await $('video').play().catch(() => {});
});

$('disparar').addEventListener('click', async () => {
  const video = $('video');
  if (!flujo || !video.videoWidth) return;
  $('camara').classList.add('destello');
  setTimeout(() => $('camara').classList.remove('destello'), 120);
  const tomada = isoLocal();
  const destino = { ...lugar };
  try {
    let fuente = null;
    if ('ImageCapture' in window) {
      try {
        fuente = await decodificar(await new ImageCapture(flujo.getVideoTracks()[0]).takePhoto());
      } catch { /* se usa el cuadro del video */ }
    }
    await guardarFoto(fuente || video, 'camara', tomada, destino);
    tomadasEnCamara++;
    $('tomadas').textContent = `${tomadasEnCamara} ${tomadasEnCamara === 1 ? 'foto' : 'fotos'}`;
    // Si se volvió atrás con la cámara abierta, nadie apretó «Listo».
    if ($('camara').hidden) { await pintar(); subirPendientes(); }
  } catch (e) {
    console.error(e);
    avisar('No se pudo guardar la foto.');
  }
});

function cerrarCamara() {
  if (flujo) for (const t of flujo.getTracks()) t.stop();
  flujo = null;
  $('camara').hidden = true;
}
$('cerrar-camara').addEventListener('click', async () => {
  cerrarCamara();
  await pintar();
  if (tomadasEnCamara) mostrarUltima();
  subirPendientes();
});

// ---------- Subida ----------

// Manda uno a uno. Devuelve false si hay que parar (sin señal, sesión vencida o servicio caído).
async function mandar(cola, x, ruta, opciones, alSubir) {
  let r;
  try {
    r = await api(ruta, opciones);
  } catch {
    sinRed = true; // sin señal: se reintenta al volver la conexión
    return false;
  }
  sinRed = false;
  const decision = decidirTrasSubida(r.status);
  if (decision === 'subida') {
    await alSubir(await cola.quitar(x.id));
  } else if (decision === 'sesion') {
    volverAIngreso('Tu sesión venció. Entra de nuevo: lo guardado se sube después.');
    return false;
  } else if (decision === 'rechazada') {
    const j = await r.json().catch(() => ({}));
    if (j.error === 'reportada') {
      // El reporte de ese día ya había llegado, o la oficina ya entregó el informe: la foto vuelve a aparecer.
      await cola.quitar(x.id);
      avisar('Esa foto ya estaba en un reporte enviado. Pide a la oficina que la rechace.');
      return true;
    }
    await cola.cambiar(x.id, (y) => ({ ...y, estado: 'rechazada', error: [j.error, ...(j.errores || [])].filter(Boolean).join(', ') || `HTTP ${r.status}` }));
  } else {
    await cola.cambiar(x.id, (y) => ({ ...y, intentos: (y.intentos || 0) + 1, error: `HTTP ${r.status}` }));
    return false;
  }
  return true;
}

// Mientras no llegue la copia nueva del servicio, lo recién subido se suma a la guardada:
// así el avance no retrocede en pantalla.
async function sumarAlAvance(clave, tarea, cambio) {
  const p = proyectoDe(clave);
  if (!p) return;
  if (tarea) cambio(p.avance.tareas[tarea] ||= { fotos: 0, estado: 'pendiente' });
  await datos.escribir('proyectos', proyectos);
}

// Lo que este teléfono subió en esta sesión: la tarjeta sigue en pantalla sin esperar al servicio.
const subidas = new Map();
function recordar({ registro: r, miniatura }) {
  subidas.set(r.id, { ...r, tarea: r.tarea || null, visita: r.tomada.slice(0, 10), autor: sesion.persona.iniciales, miniatura });
}
async function recordarSubida(enviada, ultima) {
  recordar(ultima);
  // Si cambió mientras viajaba, el cambio sale aparte.
  const cambios = {};
  for (const c of ['momento', 'comentario']) if ((ultima.registro[c] || '') !== (enviada.registro[c] || '')) cambios[c] = ultima.registro[c] || '';
  if (Object.keys(cambios).length) await agregarEvento({ tipo: 'foto', foto: ultima.id, ...cambios }, ultima.registro.clave);
}
function anotarCambio({ foto, momento, comentario }) {
  for (const f of [subidas.get(foto), registro && registro.fotos.find((x) => x.id === foto)]) {
    if (f && momento !== undefined) f.momento = momento;
    if (f && comentario !== undefined) f.comentario = comentario;
  }
}

// Todas las fotos que se conocen de un proyecto: las de la oficina, las recién subidas y las de la
// cola, con los cambios que aún no viajan.
function fotosDe(clave, cola) {
  const yo = sesion.persona.iniciales;
  const todas = new Map();
  for (const f of subidas.values()) if (f.clave === clave) todas.set(f.id, f);
  for (const f of registro ? registro.fotos : []) todas.set(f.id, { ...todas.get(f.id), ...f });
  for (const f of cola.fotos) {
    if (f.registro.clave !== clave) continue;
    todas.set(f.id, { ...f.registro, tarea: f.registro.tarea || null, visita: f.registro.tomada.slice(0, 10), autor: yo,
      enCola: f.estado === 'rechazada' ? 'rechazada' : 'pendiente', miniatura: f.miniatura, bytes: f.bytes });
  }
  const eliminadas = new Set(cola.eventos.filter((x) => x.evento.tipo === 'borrar' && x.estado !== 'rechazada').map((x) => x.evento.foto));
  const lista = [...todas.values()].filter((f) => !eliminadas.has(f.id)).map((f) => ({ ...f, momento: f.momento || '', comentario: f.comentario || '', mia: f.autor === yo }));
  for (const { evento: e, estado } of cola.eventos) {
    const f = e.tipo === 'foto' && estado !== 'rechazada' && lista.find((x) => x.id === e.foto);
    if (f && e.momento !== undefined) f.momento = e.momento;
    if (f && e.comentario !== undefined) f.comentario = e.comentario;
  }
  return lista.sort((a, b) => Date.parse(a.tomada) - Date.parse(b.tomada));
}

async function cambiarFoto(f, cambios) {
  const enCola = await colaFotos.cambiar(f.id, (x) => ({ ...x, registro: { ...x.registro, ...cambios } }));
  if (enCola) await pintar();
  else await agregarEvento({ tipo: 'foto', foto: f.id, ...cambios }, f.clave || lugar.clave);
}

// Hasta que el reporte sale del teléfono, quien tomó la foto la puede eliminar.
async function eliminarFoto(f) {
  if (!confirm('¿Eliminar esta foto? No se puede deshacer.')) return;
  const clave = f.clave || lugar.clave;
  const estaba = await colaFotos.quitar(f.id);
  // Si nunca se intentó subir, la oficina no sabe de ella y no hay nada que avisar.
  if (estaba && !estaba.intentada) await pintar();
  else await agregarEvento({ tipo: 'borrar', foto: f.id, tarea: f.tarea || undefined }, clave);
}

// Lo que cambia en pantalla cuando un evento llega, mientras no venga la copia nueva del servicio.
async function eventoSubido({ evento: e }) {
  const conocidas = () => [...subidas.values(), ...(registro && lugar.clave === e.clave ? registro.fotos : [])];
  if (e.tipo === 'foto') { anotarCambio(e); return; }
  if (e.tipo === 'unidad') {
    const p = proyectoDe(e.clave);
    if (!p) return;
    p.avance.unidades = { ...p.avance.unidades, [e.unidad]: { nombre: e.nombre, por: sesion.persona.iniciales } };
    await datos.escribir('proyectos', proyectos);
    return;
  }
  if (e.tipo === 'reporte') {
    // Cada técnico reporta lo suyo: solo quedan enviadas sus propias fotos.
    for (const f of conocidas()) if (f.autor === sesion.persona.iniciales && f.visita === e.visita && (!f.clave || f.clave === e.clave)) f.enviada = true;
    return;
  }
  if (e.tipo === 'borrar') {
    subidas.delete(e.foto);
    if (registro) registro.fotos = registro.fotos.filter((f) => f.id !== e.foto);
    await sumarAlAvance(e.clave, e.tarea, (t) => { t.fotos = Math.max(0, t.fotos - 1); });
    return;
  }
  await sumarAlAvance(e.clave, e.tarea, (t) => {
    if (t.revision && t.revision.id !== e.vio) return;
    delete t.revision;
    Object.assign(t, { estado: e.estado, motivo: e.motivo, por: sesion.persona.iniciales });
  });
}

async function subirPendientes() {
  if (subiendo || !sesionVigente()) return;
  subiendo = true;
  let subio = 0;
  try {
    await pintar();
    const avanzar = async (cola, x, ruta, opciones, alSubir) => {
      const sigue = await mandar(cola, x, ruta, opciones, async (ultima) => { subio++; await alSubir(ultima); });
      await pintar();
      return sigue;
    };
    const evento = (x) => avanzar(colaEventos, x, `/api/eventos/${x.id}`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(x.evento),
    }, () => eventoSubido(x));

    const vivos = async () => {
      const { fotos, eventos } = await mios();
      return { fotos: fotos.filter((f) => f.estado !== 'rechazada'), eventos: eventos.filter((e) => e.estado !== 'rechazada') };
    };
    // Primero los avances y los cambios de fotos ya subidas, que pesan poco; después las fotos; al final, los reportes.
    for (const x of (await vivos()).eventos.filter((e) => e.evento.tipo !== 'reporte')) if (!(await evento(x))) return;
    for (const { id } of (await vivos()).fotos) {
      // Se relee justo antes de mandarla: puede haberse eliminado o cambiado recién.
      const f = await colaFotos.cambiar(id, (y) => ({ ...y, intentada: true }));
      if (!f) continue;
      recordar(f); // mientras esté en la cola manda la copia de la cola
      const sigue = await avanzar(colaFotos, f, `/api/fotos/${f.id}`, {
        method: 'PUT', headers: { 'content-type': 'image/jpeg', 'x-registro': codificarRegistro(f.registro) }, body: f.bytes,
      }, async (ultima) => {
        if (ultima) await recordarSubida(f, ultima); // si no está, se eliminó mientras viajaba
        guardado.escribir('subidas', (guardado.leer('subidas') || 0) + 1);
        await sumarAlAvance(f.registro.clave, f.registro.tarea, (t) => { t.fotos++; });
      });
      if (!sigue) return;
    }
    // Un reporte espera a que suban todas las fotos y los cambios de su proyecto que hay en este teléfono.
    const { fotos, eventos } = await vivos();
    for (const x of eventos.filter((e) => e.evento.tipo === 'reporte' && !fotos.some((f) => f.registro.clave === e.evento.clave)
      && !eventos.some((o) => o.evento.tipo !== 'reporte' && o.evento.clave === e.evento.clave))) {
      if (!(await evento(x))) return;
    }
  } finally {
    subiendo = false;
    await pintar();
    if (subio && sesion) {
      refrescarProyectos();
      if (lugar.pantalla === 'tarea' || lugar.pantalla === 'reporte') traerRegistro();
    }
  }
  // Lo que se agregó mientras se subía no espera al próximo turno.
  const quedan = await mios();
  if (subio && quedan.fotos.concat(quedan.eventos).some((x) => x.estado !== 'rechazada')) subirPendientes();
}

window.addEventListener('online', () => { sinRed = false; subirPendientes(); });
window.addEventListener('offline', () => { sinRed = true; pintar(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { subirPendientes(); refrescarProyectos(); } else guardarComentarios();
});
setInterval(() => {
  if (document.visibilityState === 'visible') subirPendientes();
}, 30000);
$('subir-ahora').addEventListener('click', () => subirPendientes());

// ---------- Lista y estado ----------

const NOMBRE_MOMENTO = { antes: 'Antes', durante: 'Durante', despues: 'Después', otro: 'Otro', '': '' };

function guardarEnTelefono(f) {
  const url = URL.createObjectURL(new Blob([f.bytes], { type: 'image/jpeg' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `terreno-${f.registro.tomada.slice(0, 10)}-${f.id.slice(0, 8)}.jpg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function el(etiqueta, props = {}, ...hijos) {
  const e = Object.assign(document.createElement(etiqueta), props);
  e.append(...hijos.filter((h) => h != null));
  return e;
}

const enlace = (clave, resto = '') => `#/p/${encodeURIComponent(clave)}${resto}`;
const cuantas = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;

// Pintar lee IndexedDB: si se pide de nuevo mientras tanto, se repite al final con lo último.
let pintando = null;
let repetir = false;
function pintar() {
  if (pintando) { repetir = true; return pintando; }
  pintando = (async () => {
    do {
      repetir = false;
      const cola = await mios();
      if (!sesion || fuera()) continue;
      pintarEstado(cola);
      ({ proyectos: pintarProyectos, proyecto: pintarProyecto, tarea: pintarTarea, reporte: pintarReporte, telefono: pintarTelefono })[lugar.pantalla](cola);
    } while (repetir);
  })().finally(() => { pintando = null; });
  return pintando;
}

function pintarEstado({ fotos, eventos }) {
  const vivas = (x) => x.estado !== 'rechazada';
  const nf = fotos.filter(vivas).length;
  const ne = eventos.filter(vivas).length;
  const rechazadas = fotos.length + eventos.length - nf - ne;
  const texto = nf ? textoPendientes(nf) : cuantas(ne, 'cambio por subir', 'cambios por subir');
  const estado = $('estado');
  if (nf || ne) {
    estado.textContent = sinRed ? `Sin señal · ${texto}` : subiendo ? `Subiendo… ${texto}` : texto;
    estado.className = `estado ${sinRed ? 'sinred' : 'espera'}`;
  } else if (rechazadas) {
    estado.textContent = 'Hay algo que no se pudo subir. Toca para verlo';
    estado.className = 'estado sinred';
  } else {
    estado.textContent = sinRed ? 'Sin señal · nada pendiente' : 'Todo subido ✓';
    estado.className = 'estado ok';
  }
}

function pintarProyectos(cola) {
  const caja = $('proyectos');
  $('actualizado').textContent = proyectos ? `Actualizado el ${new Date(proyectos.t).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short', hour12: false })}` : '';
  if (!proyectos) {
    caja.replaceChildren(el('p', { className: 'vacia' }, 'Conéctate una vez para descargar los proyectos. Después se ven sin señal.'));
    return;
  }
  const recientes = guardado.leer('recientes') || [];
  const orden = (p) => (recientes.includes(p.clave) ? recientes.indexOf(p.clave) : recientes.length);
  const vistos = buscar(proyectos.proyectos, $('buscar').value).sort((x, y) => orden(x) - orden(y));
  caja.replaceChildren(...vistos.map((p) => {
    const r = resumir(gruposDe(p, cola), avanceDe(p, cola));
    return el('a', { className: 'tarjeta', href: enlace(p.clave) },
      el('b', {}, p.titulo),
      p.ciclo ? el('b', { className: 'ciclo' }, p.ciclo) : null,
      el('span', {}, [p.lugar, p.req && `N° ${p.req}`].filter(Boolean).join(' · ')),
      barra(r.porcentaje),
      el('span', {}, `${r.realizadas} de ${r.total} tareas · ${cuantas(r.fotos, 'foto', 'fotos')}`),
      r.porCorregir ? el('small', { className: 'falta' }, `${cuantas(r.porCorregir, 'tarea', 'tareas')} por corregir`) : null);
  }));
  // Lo que la oficina ya creó y aún no publica: se ve, pero no se abre (pedido de Cristóbal, 2026-12-30).
  const preparando = proyectos.enPreparacion || [];
  const porVenir = buscar(preparando, $('buscar').value);
  if (porVenir.length) {
    caja.append(el('h2', {}, 'En preparación'), el('p', { className: 'nota' }, 'La oficina todavía no publica sus tareas.'),
      ...porVenir.map((p) => el('div', { className: 'tarjeta preparando' }, el('b', {}, p.titulo),
        el('span', {}, [p.lugar, p.req && `N° ${p.req}`].filter(Boolean).join(' · ')))));
  }
  if (!vistos.length && !porVenir.length) {
    caja.append(el('p', { className: 'vacia' }, proyectos.proyectos.length || preparando.length ? 'Ningún proyecto coincide con la búsqueda.' : 'Todavía no hay pautas publicadas.'));
  }
}

const nombreCompleto = (p) => [p.titulo, p.ciclo].filter(Boolean).join(' · ');

function barra(porcentaje) {
  const relleno = el('span');
  relleno.style.width = `${porcentaje}%`;
  return el('div', { className: 'barra' }, relleno);
}

// Un proyecto puede cerrarse o cambiar mientras alguien lo tiene abierto.
function sinProyecto() {
  avisar('Ese proyecto ya no está publicado.');
  location.hash = '#/';
}

function pintarProyecto(cola) {
  const p = proyectoDe(lugar.clave);
  if (!p) { if (proyectos) sinProyecto(); return; }
  const avance = avanceDe(p, cola);
  const unidad = lugar.unidad && unidadesDe(p, nombresDe(p, cola)).find((u) => u.id === lugar.unidad);
  if (lugar.unidad && !unidad) { avisar('Esa unidad cambió en la oficina.'); location.hash = enlace(p.clave); return; }
  const todos = gruposDe(p, cola);
  const grupos = unidad ? todos.filter((g) => g.unidad && g.unidad.id === unidad.id) : todos;
  const r = resumir(grupos, avance);
  $('proy-titulo').textContent = !unidad ? p.titulo : unidad.nombre ? `${unidad.nombreEquipo} ${unidad.nombre}` : `${unidad.nombreEquipo}, unidad ${unidad.n}`;
  const sobre = unidad ? `${unidad.codigo} · ${nombreCompleto(p)}` : p.ciclo || '';
  $('proy-ciclo').textContent = sobre;
  $('proy-ciclo').hidden = !sobre;
  $('proy-lugar').textContent = [p.lugar, p.req && `N° ${p.req}`].filter(Boolean).join(' · ');
  // Primero se identifica la unidad: sin eso no se sabe de cuál son las fotos.
  const identificar = Boolean(unidad) && (!unidad.nombre || renombrando);
  $('f-unidad').hidden = !identificar;
  $('unidad-cambiar').hidden = !unidad || identificar;
  $('grupos').hidden = identificar;
  $('proy-guia').hidden = identificar;
  $('ir-suelta').hidden = Boolean(unidad);
  $('ir-reporte').hidden = Boolean(unidad);
  $('ir-unidades').hidden = !unidad;
  $('ir-unidades').href = enlace(p.clave);
  $('proy-barra').style.width = `${r.porcentaje}%`;
  $('proy-texto').textContent = `${r.realizadas} de ${r.total} tareas realizadas`;
  $('ir-reporte').href = enlace(p.clave, '/reporte');
  $('ir-suelta').href = enlace(p.clave, '/suelta');
  const texto = $('buscar-tarea').value;
  const conUnidades = !unidad && todos.some((g) => g.unidad);
  $('proy-guia').textContent = conUnidades ? 'Toca la unidad o la tarea que quieres reportar.' : 'Toca la tarea que quieres reportar.';
  const filas = conUnidades ? unidadesDe(p).length + todos.filter((g) => !g.unidad).reduce((n, g) => n + g.tareas.length, 0) : grupos.reduce((n, g) => n + g.tareas.length, 0);
  $('buscar-tarea').hidden = identificar || filas <= 8;
  $('buscar-tarea').placeholder = conUnidades ? 'Buscar una unidad' : 'Buscar una tarea';
  $('buscar-tarea').setAttribute('aria-label', $('buscar-tarea').placeholder);
  $('proy-corregir').hidden = !r.porCorregir;
  $('proy-corregir').textContent = `La oficina pide corregir ${cuantas(r.porCorregir, 'tarea', 'tareas')}. Toca para verla${r.porCorregir === 1 ? '' : 's'}.`;
  const item = (t, numero) => {
    const a = avance(t.id);
    const faltan = t.fotosMin - a.fotos;
    const revision = revisionDe(a);
    const enCurso = a.estado === 'pendiente' && a.fotos > 0 && !revision;
    return el('a', { id: `t-${t.id}`, className: `item ${revision === 'rechazada' ? 'rechazada' : a.estado}${enCurso ? ' en-curso' : ''}${lugar.vista === t.id ? ' vista' : ''}`, href: enlace(p.clave, `/t/${t.id}`) },
      el('span', { className: 'marca-item', ariaLabel: revision === 'rechazada' ? 'Por corregir' : { realizada: 'Realizada', 'no-aplica': 'No aplica', pendiente: enCurso ? 'En curso' : 'Pendiente' }[a.estado], role: 'img' }, revision === 'rechazada' ? '!' : { realizada: '✓', 'no-aplica': '–', pendiente: enCurso ? '…' : '' }[a.estado]),
      el('span', { className: 'cuerpo' }, el('b', {}, `${numero} ${t.nombre}`),
        el('small', { className: revision === 'rechazada' || (a.estado === 'realizada' && faltan > 0) ? 'falta' : '' }, revision === 'rechazada' ? `Por corregir: ${a.revision.comentario}` : a.estado === 'no-aplica' ? `No aplica: ${a.motivo}`
          : [t.cantidad, faltan > 0 ? `${a.fotos} de ${cuantas(t.fotosMin, 'foto', 'fotos')}` : cuantas(a.fotos, 'foto', 'fotos'), enCurso && 'sin terminar', a.rechazadas && cuantas(a.rechazadas, 'foto rechazada', 'fotos rechazadas'), revision === 'aprobada' && 'aprobada'].filter(Boolean).join(' · '))));
  };
  // En la pauta, cada unidad es una fila; sus tareas están adentro.
  const filaUnidad = (u) => {
    const x = resumir(todos.filter((g) => g.unidad && g.unidad.id === u.id), avance);
    const estado = x.porCorregir ? 'rechazada' : x.realizadas === x.total ? 'realizada' : 'pendiente';
    const enCurso = estado === 'pendiente' && x.realizadas + x.fotos + x.noAplica > 0;
    return el('a', { id: `t-${u.id}`, className: `item ${estado}${enCurso ? ' en-curso' : ''}${lugar.vista === u.id ? ' vista' : ''}`, href: enlace(p.clave, `/u/${u.id}`) },
      el('span', { className: 'marca-item', ariaLabel: { rechazada: 'Por corregir', realizada: 'Realizada', pendiente: enCurso ? 'En curso' : 'Pendiente' }[estado], role: 'img' }, { rechazada: '!', realizada: '✓', pendiente: enCurso ? '…' : '' }[estado]),
      el('span', { className: 'cuerpo' }, el('b', {}, u.nombre || `Unidad ${u.n}`),
        el('small', { className: x.porCorregir ? 'falta' : '' }, [!u.nombre && 'Falta identificarla', x.porCorregir && `${cuantas(x.porCorregir, 'tarea', 'tareas')} por corregir`, `${x.realizadas} de ${x.total} tareas`, x.fotos && cuantas(x.fotos, 'foto', 'fotos')].filter(Boolean).join(' · '))));
  };
  const vistos = new Set();
  const secciones = grupos.flatMap((g) => {
    if (g.unidad && !unidad) {
      if (vistos.has(g.unidad.equipo)) return [];
      vistos.add(g.unidad.equipo);
      const suyas = unidadesDe(p, nombresDe(p, cola)).filter((u) => u.equipo === g.unidad.equipo);
      const visibles = suyas.filter((u) => coincide(texto, `${u.codigo} ${u.nombreEquipo} ${u.nombre || `unidad ${u.n}`}`));
      return visibles.length ? [el('section', {}, el('h2', {}, `${g.unidad.nombreEquipo} · ${suyas.length} unidades`), ...visibles.map(filaUnidad))] : [];
    }
    const tareas = g.tareas.map((t) => [t, t.numero.split(' ').at(-1)]).filter(([t, n]) => coincide(texto, `${n} ${t.nombre} ${g.nombre}`));
    return tareas.length ? [el('section', {}, el('h2', {}, `${g.numero.split(' ').at(-1)} ${g.corto}`), ...tareas.map(([t, n]) => item(t, n)))] : [];
  });
  $('grupos').replaceChildren(...(secciones.length ? secciones : [el('p', { className: 'vacia' }, 'Ninguna tarea coincide con la búsqueda.')]));
}

$('proy-corregir').addEventListener('click', () => {
  $('buscar-tarea').value = '';
  pintar().then(() => document.querySelector('.item.rechazada')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
});

function buscarTarea(grupos, id) {
  for (const g of grupos) {
    const tarea = g.tareas.find((t) => t.id === id);
    if (tarea) return { tarea, numero: tarea.numero, grupo: g.nombre };
  }
  return null;
}

function pintarTarea(cola) {
  const p = proyectoDe(lugar.clave);
  if (!p) { if (proyectos) sinProyecto(); return; }
  const x = lugar.tarea && buscarTarea(gruposDe(p, cola), lugar.tarea);
  if (lugar.tarea && !x) { avisar('Esa tarea cambió en la oficina.'); location.hash = enlace(p.clave); return; }
  $('tarea-numero').textContent = x ? `${x.numero} · ${x.grupo}` : nombreCompleto(p);
  $('tarea-nombre').textContent = x ? x.tarea.nombre : 'Foto que no es de ninguna tarea';
  $('tarea-indicaciones').textContent = x ? [x.tarea.cantidad && `Cantidad: ${x.tarea.cantidad}`, x.tarea.indicaciones].filter(Boolean).join('\n') : 'Escribe en cada foto qué muestra. La oficina la ordena después.';
  $('marcar-noaplica').hidden = true;
  $('tarea-marca').hidden = true;
  let marcada = !x;
  let aprobada = false;
  $('tarea-correccion').hidden = true;
  const fotos = fotosDe(p.clave, cola).filter((f) => f.tarea === lugar.tarea).reverse(); // la última, primero
  let cuenta = fotos.length ? cuantas(fotos.length, 'foto', 'fotos') : '';
  if (x) {
    const a = avanceDe(p, cola)(lugar.tarea);
    marcada = a.estado !== 'pendiente';
    aprobada = revisionDe(a) === 'aprobada';
    const corregir = revisionDe(a) === 'rechazada';
    $('tarea-correccion').hidden = !corregir;
    $('tarea-correccion').textContent = corregir ? `La oficina pide corregir (${a.revision.por}):\n${a.revision.comentario}` : '';
    $('marcar-realizada').textContent = corregir ? 'Ya la corregí' : 'Tarea realizada';
    $('quitar-marca').hidden = aprobada;
    cuenta = a.fotos < x.tarea.fotosMin ? `${a.fotos} de ${cuantas(x.tarea.fotosMin, 'foto pedida', 'fotos pedidas')}` : cuantas(a.fotos, 'foto', 'fotos');
    $('tarea-fotos').classList.toggle('lista-ok', a.fotos >= x.tarea.fotosMin);
    $('marcar-noaplica').hidden = marcada;
    $('tarea-marca').hidden = !marcada;
    $('tarea-marca-texto').textContent = aprobada ? `✓ Aprobada por la oficina${a.revision.comentario ? `: ${a.revision.comentario}` : ''}`
      : `${a.estado === 'realizada' ? '✓ Realizada' : `No aplica: ${a.motivo}`}${a.por ? ` · ${a.por}` : ''}`;
  }
  $('tarea-fotos').textContent = cuenta;
  $('marcar-realizada').hidden = marcada;
  $('tarea-volver').className = marcada ? 'boton' : 'boton secundario';
  $('tarea-volver').href = antesDe(lugar);
  $('tarea-volver').textContent = $('atras').textContent;
  pintarTarjetas(fotos.map((f) => ({ ...f, fija: f.enviada || aprobada })));
  const guardadas = p.avance.tareas[lugar.tarea] ? p.avance.tareas[lugar.tarea].fotos : 0;
  const ocultas = registro ? 0 : guardadas - fotos.filter((f) => !f.enCola).length;
  $('tarea-aviso').textContent = ocultas > 0 ? `Hay ${cuantas(ocultas, 'foto', 'fotos')} más en la oficina. Se ven con señal.` : '';
}

// Las tarjetas se reutilizan: volver a pintar no borra lo que alguien está escribiendo.
const tarjetas = new Map();
function pintarTarjetas(fotos) {
  const caja = $('tarea-galeria');
  const nodos = fotos.map((f) => {
    if (!tarjetas.has(f.id)) tarjetas.set(f.id, tarjetaFoto(f));
    const t = tarjetas.get(f.id);
    t.poner(f);
    return t.nodo;
  });
  for (const n of [...caja.children]) if (!nodos.includes(n)) n.remove();
  nodos.forEach((n, i) => { if (caja.children[i] !== n) caja.insertBefore(n, caja.children[i] || null); });
}

const textoRechazo = (f) => (f.rechazo ? `Rechazada por la oficina${f.rechazo.motivo ? `: ${f.rechazo.motivo}` : ''}` : '');

function tarjetaFoto(primera) {
  let f = primera;
  const img = el('img', { alt: '' });
  if (f.miniatura) img.src = f.miniatura; else ponerImagen(img, f.id, true);
  const estado = el('small');
  const ver = el('button', { type: 'button', className: 'foto-ver', ariaLabel: 'Ver la foto en grande', onclick: () => verGrande(f) }, img);
  if (!f.mia) {
    const nodo = el('div', { className: 'foto' }, ver, el('div', { className: 'foto-datos' }, estado));
    return { nodo, guardar() {}, poner(n) { f = n; estado.className = f.rechazo ? 'rechazada' : ''; estado.textContent = [NOMBRE_MOMENTO[f.momento], f.autor, f.comentario, textoRechazo(f)].filter(Boolean).join(' · '); } };
  }
  const botones = ['antes', 'durante', 'despues'].map((m) => el('button', {
    // Tocar de nuevo el momento elegido lo quita.
    type: 'button', textContent: NOMBRE_MOMENTO[m], onclick: () => cambiarFoto(f, { momento: f.momento === m ? '' : m }),
  }));
  const grupo = el('div', { className: 'momentos', role: 'group', ariaLabel: 'Momento de esta foto' }, ...botones);
  const comentario = el('input', { type: 'text', maxLength: 2000, value: f.comentario, placeholder: 'Comentario', ariaLabel: 'Comentario de esta foto', enterKeyHint: 'done' });
  const eliminar = el('button', { type: 'button', className: 'eliminar', textContent: 'Eliminar', onclick: () => eliminarFoto(f) });
  let puesto = f.comentario;
  const guardar = () => {
    const texto = comentario.value.trim();
    if (texto === puesto) return;
    puesto = texto;
    cambiarFoto(f, { comentario: texto });
  };
  comentario.addEventListener('change', guardar);
  comentario.addEventListener('keydown', (e) => { if (e.key === 'Enter') comentario.blur(); });
  return {
    nodo: el('div', { className: 'foto' }, ver, el('div', { className: 'foto-datos' }, comentario, el('div', { className: 'foto-pie' }, estado, eliminar)), grupo),
    guardar,
    poner(n) {
      f = n;
      ['antes', 'durante', 'despues'].forEach((m, i) => botones[i].setAttribute('aria-pressed', String(f.momento === m)));
      if (document.activeElement !== comentario && comentario.value.trim() === puesto) { comentario.value = f.comentario; puesto = f.comentario; }
      eliminar.hidden = Boolean(f.fija);
      estado.className = f.enCola === 'rechazada' || f.rechazo ? 'rechazada' : '';
      estado.textContent = { pendiente: 'Guardada, por subir', rechazada: 'No se pudo subir. Avisa al ingeniero.' }[f.enCola] || textoRechazo(f) || (f.enviada ? 'Enviada en el reporte ✓' : 'Subida ✓');
    },
  };
}
// Lo escrito se guarda también si se sale con el botón atrás o se cambia de app.
function guardarComentarios() { for (const t of tarjetas.values()) t.guardar(); }

const imagenes = new Map();
function ponerImagen(img, id, chica) {
  const llave = `${id}${chica ? '?chica' : ''}`;
  if (!imagenes.has(llave)) {
    imagenes.set(llave, api(`/api/fotos/${llave}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); })
      .then((b) => URL.createObjectURL(b)));
  }
  imagenes.get(llave).then((u) => { img.src = u; }, () => { imagenes.delete(llave); img.alt = 'Sin imagen'; });
}

function verGrande(f) {
  const img = $('foto-grande');
  img.removeAttribute('src');
  if (f.miniatura) img.src = f.miniatura;
  if (f.bytes) {
    const u = URL.createObjectURL(new Blob([f.bytes], { type: 'image/jpeg' }));
    img.onload = () => URL.revokeObjectURL(u);
    img.src = u;
  } else ponerImagen(img, f.id, false);
  $('foto-pie').textContent = [NOMBRE_MOMENTO[f.momento], f.autor, f.comentario, textoRechazo(f)].filter(Boolean).join(' · ');
  $('d-foto').showModal();
}

function galeria(fotos) {
  return fotos.map((f) => {
    const img = el('img', { alt: '' });
    if (f.miniatura) img.src = f.miniatura; else ponerImagen(img, f.id, true);
    const texto = [NOMBRE_MOMENTO[f.momento], { pendiente: 'por subir', rechazada: 'no subió' }[f.enCola] || f.autor, f.rechazo && 'rechazada'].filter(Boolean).join(' · ');
    return el('button', { type: 'button', onclick: () => verGrande(f) }, img, el('span', {}, texto));
  });
}
$('foto-cerrar').addEventListener('click', () => $('d-foto').close());

// Después de enviar: «guardado» mientras espera señal y «enviado» cuando de verdad llegó.
function pintarReporteListo({ fotos, eventos }) {
  const reportes = eventos.filter((e) => e.evento.tipo === 'reporte' && e.evento.clave === lugar.clave);
  if (reportes.at(-1)?.estado === 'rechazada') {
    $('rep-listo-titulo').textContent = 'No se pudo enviar el reporte';
    $('rep-listo-texto').textContent = 'Quedó guardado en este teléfono. Avisa al ingeniero.';
    return;
  }
  const espera = reportes.length > 0;
  const p = proyectoDe(lugar.clave);
  const r = p && resumir(gruposDe(p, { eventos }), avanceDe(p, { fotos, eventos }));
  const quedan = r ? r.total - r.realizadas : 0;
  $('rep-sigue').textContent = !r ? '' : quedan ? `${quedan === 1 ? 'Queda 1 tarea' : `Quedan ${quedan} tareas`} por hacer. El trabajo sigue abierto: en la próxima jornada continúas donde quedó y envías otro reporte.`
    : 'Todas las tareas están realizadas. La oficina las revisa y prepara el informe.';
  const faltan = fotos.filter((f) => f.registro.clave === lugar.clave && f.estado !== 'rechazada').length;
  $('rep-listo-titulo').textContent = !espera ? 'Reporte enviado' : sinRed ? 'Reporte guardado' : 'Enviando reporte…';
  $('rep-listo-texto').textContent = !espera ? 'Ya está en la oficina.'
    : sinRed ? 'Se envía solo apenas haya señal. No tienes que hacer nada más.'
      : faltan ? 'Se envía solo cuando terminen de subir las fotos. No tienes que hacer nada más.' : '';
}

function pintarReporte(cola) {
  if (!$('rep-listo').hidden) { pintarReporteListo(cola); return; }
  const p = proyectoDe(lugar.clave);
  if (!p) { if (proyectos) sinProyecto(); return; }
  $('rep-proyecto').textContent = nombreCompleto(p);
  const todas = fotosDe(p.clave, cola);
  const hoy = isoLocal().slice(0, 10);
  const mias = todas.filter((f) => f.mia);
  const dias = [...new Set([hoy, ...mias.map((f) => f.visita)])].sort().reverse();
  const elegido = dias.includes($('rep-visita').value) ? $('rep-visita').value : hoy;
  $('rep-visita').replaceChildren(...dias.map((d) => el('option', { value: d, selected: d === elegido }, d === hoy ? `Hoy, ${fechaCorta(d)}` : fechaCorta(d))));
  $('rep-dia').hidden = dias.length < 2; // con un solo día no hay nada que elegir

  const deEseDia = mias.filter((f) => f.visita === elegido);
  const deOtros = new Map(); // otros técnicos en la misma jornada: cada uno envía su propio reporte
  for (const f of todas) if (!f.mia && f.visita === elegido) deOtros.set(f.autor, (deOtros.get(f.autor) || 0) + 1);
  const avance = avanceDe(p, cola);
  const grupos = gruposDe(p, cola);
  const conocidas = new Set(grupos.flatMap((g) => g.tareas.map((t) => t.id)));
  const conFotos = [];
  const faltan = [];
  for (const g of grupos) {
    for (const t of g.tareas) {
      const a = avance(t.id);
      const nombre = `${t.numero} ${t.nombre}${g.unidad ? ` (${g.unidad.etiqueta})` : ''}`;
      const suyas = deEseDia.filter((f) => f.tarea === t.id);
      if (suyas.length) {
        conFotos.push(el('section', { className: 'rep-item' }, el('a', { href: enlace(p.clave, `/t/${t.id}`) }, nombre),
          el('small', {}, revisionDe(a) === 'rechazada' ? `Por corregir: ${a.revision.comentario}` : { realizada: 'Realizada', 'no-aplica': `No aplica: ${a.motivo}`, pendiente: 'Sin terminar' }[a.estado]),
          el('div', { className: 'galeria' }, ...galeria(suyas))));
      }
      if (a.estado === 'realizada' && a.fotos < t.fotosMin) faltan.push(nombre);
    }
  }
  const sueltas = deEseDia.filter((f) => !conocidas.has(f.tarea));
  if (sueltas.length) conFotos.push(el('section', { className: 'rep-item' }, el('b', {}, 'Fotos sin tarea'), el('div', { className: 'galeria' }, ...galeria(sueltas))));
  $('rep-items').replaceChildren(...conFotos);
  const n = deEseDia.length;
  $('rep-resumen').textContent = n ? `${cuantas(n, 'foto tuya', 'fotos tuyas')} ${elegido === hoy ? 'de hoy' : 'de ese día'}` : elegido === hoy ? 'Hoy todavía no tienes fotos.' : 'No tienes fotos de ese día.';
  $('rep-otros').hidden = !deOtros.size;
  $('rep-otros').textContent = `También trabajó en esta jornada: ${[...deOtros].map(([quien, k]) => `${quien} (${cuantas(k, 'foto', 'fotos')})`).join(', ')}. Cada uno envía su propio reporte.`;
  // En trabajos de varios días es fácil dejar una jornada sin reportar.
  const conReporte = new Set([...(registro ? registro.eventos.filter((e) => e.tipo === 'reporte' && e.por === sesion.persona.iniciales).map((e) => e.visita) : []),
    ...cola.eventos.filter((e) => e.evento.tipo === 'reporte' && e.evento.clave === p.clave && e.estado !== 'rechazada').map((e) => e.evento.visita)]);
  const sinReportar = registro ? dias.filter((d) => d !== hoy && d !== elegido && !conReporte.has(d)) : [];
  const avisos = [
    sinReportar.length && `Te falta enviar el reporte de otra jornada: ${sinReportar.map(fechaCorta).join(', ')}. Elígela arriba.`,
    !registro && 'Sin señal: aquí solo aparecen las fotos de este teléfono.',
    faltan.length && `Realizadas con menos fotos de las pedidas: ${faltan.join('; ')}.`,
  ].filter(Boolean);
  $('rep-aviso').hidden = !avisos.length;
  $('rep-aviso').textContent = avisos.join(' ');

  const enEspera = cola.eventos.some((e) => e.evento.tipo === 'reporte' && e.evento.clave === p.clave && e.evento.visita === elegido && e.estado !== 'rechazada');
  const enviado = registro && registro.eventos.filter((e) => e.tipo === 'reporte' && e.por === sesion.persona.iniciales && e.visita === elegido).at(-1);
  $('rep-enviar').textContent = enviado || enEspera ? 'Enviar de nuevo' : 'Enviar reporte';
  $('rep-anterior').textContent = enEspera ? 'El reporte de este día espera para enviarse.'
    : enviado ? 'Ya enviaste el reporte de este día. Si agregaste fotos después, envíalo de nuevo.' : '';
}

function pintarTelefono(cola) {
  const nombreProyecto = (clave) => { const p = proyectoDe(clave); return p ? nombreCompleto(p) : clave.startsWith('prueba:') ? 'Prueba' : clave; };
  const lista = $('lista');
  const filas = cola.fotos.slice().reverse().map((f) => {
    const rechazada = f.estado === 'rechazada';
    const detalle = el('div', { className: 'detalle' },
      el('b', {}, [f.registro.tomada.slice(11, 16), NOMBRE_MOMENTO[f.registro.momento || '']].filter(Boolean).join(' · ')),
      el('span', { className: rechazada ? 'rechazada' : '' }, rechazada ? `No se pudo subir (${f.error}). Guárdala y avisa al ingeniero.`
        : [nombreProyecto(f.registro.clave), f.registro.comentario].filter(Boolean).join(' · ')));
    if (rechazada) detalle.append(el('button', { type: 'button', className: 'boton secundario', textContent: 'Guardar en el teléfono', onclick: () => guardarEnTelefono(f) }));
    return el('li', {}, el('img', { src: f.miniatura, alt: '' }), detalle);
  });
  for (const e of cola.eventos) {
    const que = e.evento.tipo === 'reporte' ? `Reporte del ${fechaCorta(e.evento.visita)}` : { foto: 'Cambio en una foto', borrar: 'Foto eliminada', unidad: 'Identificador de una unidad' }[e.evento.tipo] || 'Avance de una tarea';
    filas.push(el('li', { className: 'sin-foto' }, el('div', { className: 'detalle' }, el('b', {}, que),
      el('span', { className: e.estado === 'rechazada' ? 'rechazada' : '' }, e.estado === 'rechazada' ? `No se pudo subir (${e.error}). Avisa al ingeniero.` : nombreProyecto(e.evento.clave)))));
  }
  lista.replaceChildren(...(filas.length ? filas : [el('li', { className: 'vacia' }, 'No hay nada esperando.')]));
  $('otras').hidden = cola.otras === 0;
  $('otras').textContent = `${cola.otras} ${cola.otras === 1 ? 'foto es' : 'fotos son'} de otra cuenta: se suben cuando esa persona entre en este teléfono.`;
  $('contador').textContent = `Subidas desde este teléfono: ${guardado.leer('subidas') || 0}.`;
}

// ---------- Inicio ----------

async function refrescarPersona() {
  try {
    const r = await api('/api/yo');
    if (r.status === 401) {
      volverAIngreso('Tu sesión venció. Entra de nuevo: las fotos guardadas se suben después.');
      return;
    }
    if (!r.ok) return;
    const j = await r.json();
    sesion.persona = j.persona;
    guardado.escribir('sesion', sesion);
    if (!fuera()) {
      if (j.persona.cambiarClave && !claveYaPedida) entrar();
      else pintarAvisoClave();
    }
  } catch { /* sin señal: se sigue con lo guardado */ }
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

proyectos = await datos.leer('proyectos').catch(() => null) || null;
if (sesionVigente()) {
  entrar();
  refrescarPersona();
} else {
  volverAIngreso(sesion ? 'Tu sesión venció. Entra de nuevo: las fotos guardadas se suben después.' : '');
}
