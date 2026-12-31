// Pautas, avances y reportes en D1 (diseño, revisiones 5 y 6). La pauta es del proyecto:
// cualquier cuenta la ve publicada y reporta en ella; solo ingenieros y administradores la editan.

import { respuesta, leerJson } from './http.js';
import { borrarArchivo } from './graph.js';
import { esContrato, contratoDe, marcarContrato, cambiarModalidad, crearCiclo, eventoEntrega, entregaDe, historialDe } from './ciclos.js';
import { expandir, MAX_UNIDADES } from '../../app/pauta.js';
import { esFecha, lunesDe, mesDeSemana, normalizarPlan } from '../../app/oficina/calendario.js';
import { VIGENTE, pautaVigente, estaEliminada, listarEliminadas, eliminarPauta, recuperarPauta } from './eliminadas.js';
import { rutaFichas, leerFichaDe, traerFicha } from './fichas.js';

export const CLAVE = /^(req|tag|pau):[^\s/\\]{1,80}$/;
const ID = /^[a-z0-9]{6,12}$/;
// En una pauta de varias unidades, la tarea de la unidad 3 termina en «-3» (app/pauta.js, expandir).
export const ID_TAREA = /^[a-z0-9]{6,12}(-[1-9]\d{0,2})?$/;
const ID_UNIDAD = /^[a-z0-9]{6,12}-[1-9]\d{0,2}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const REQ = /^[0-9A-Za-z-]{1,20}$/;
const MOMENTOS_FOTO = ['', 'antes', 'durante', 'despues', 'otro'];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const CADA = [0, 1, 2, 3, 4, 6, 12, 24, 's1', 's2']; // meses entre una vez y otra, o semanas (s1, s2); 0 = en todos los ciclos
const MAX_GRUPOS = 60;
const MAX_TAREAS = 500;
const MAX_REPETIDAS = 2000; // contando cada unidad
const MAX_EQUIPOS = 20;

export const puedeEditar = (persona) => persona.rol === 'ingeniero' || persona.rol === 'administrador';

const linea = (v, maximo) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, maximo) : '');
const parrafo = (v, maximo) => (typeof v === 'string' ? v.trim().slice(0, maximo) : '');

// Deja solo los campos conocidos. El id de cada tarea no cambia al reordenar ni al renombrar:
// de él cuelgan las fotos. El número que se ve (1.1, 1.2…) sale de la posición.
export function normalizarContenido(c) {
  const errores = [];
  const vistos = new Set();
  const id = (v) => {
    if (typeof v !== 'string' || !ID.test(v) || vistos.has(v)) errores.push('id');
    vistos.add(v);
    return v;
  };
  if (!c || !Array.isArray(c.grupos) || c.grupos.length > MAX_GRUPOS) return { errores: ['grupos'] };
  let tareas = 0;
  const cada = (x) => (x && CADA.includes(x.cada) ? { cada: x.cada } : {}); // sin «cada», una tarea sigue a su grupo
  const pedidos = Array.isArray(c.equipos) ? c.equipos : [];
  if (pedidos.length > MAX_EQUIPOS) errores.push('unidades');
  const equipos = pedidos.slice(0, MAX_EQUIPOS).map((e) => ({ id: id(e && e.id), nombre: linea(e && e.nombre, 80), unidades: Number(e && e.unidades) }));
  if (equipos.some((e) => !e.nombre || !Number.isInteger(e.unidades) || e.unidades < 2 || e.unidades > MAX_UNIDADES)) errores.push('unidades');
  const grupos = c.grupos.map((g) => ({
    id: id(g && g.id),
    nombre: linea(g && g.nombre, 200),
    ...cada(g),
    ...(g && equipos.some((e) => e.id === g.equipo) ? { equipo: g.equipo } : {}),
    tareas: (g && Array.isArray(g.tareas) ? g.tareas : []).map((t) => {
      tareas++;
      const fotosMin = Number(t && t.fotosMin);
      return {
        id: id(t && t.id),
        nombre: linea(t && t.nombre, 300),
        cantidad: linea(t && t.cantidad, 40),
        indicaciones: parrafo(t && t.indicaciones, 2000),
        fotosMin: Number.isInteger(fotosMin) && fotosMin >= 0 && fotosMin <= 20 ? fotosMin : 1,
        ...cada(t),
      };
    }),
  }));
  if (tareas > MAX_TAREAS) errores.push('tareas');
  if (grupos.some((g) => !g.nombre || g.tareas.some((t) => !t.nombre))) errores.push('nombre');
  // Sin varias unidades, el contenido queda igual que siempre.
  const usados = equipos.filter((e) => grupos.some((g) => g.equipo === e.id));
  const contenido = usados.length ? { grupos, equipos: usados } : { grupos };
  // Del calendario (app/oficina/calendario.js): lo decidido en un contrato y la semana de un ciclo.
  const plan = normalizarPlan(c.plan);
  if (plan) contenido.plan = plan;
  if (esFecha(c.semana)) contenido.semana = lunesDe(c.semana);
  if (!errores.length && tareasDe(contenido).length > MAX_REPETIDAS) errores.push('tareas');
  return { contenido, errores: [...new Set(errores)] };
}

// Todas las tareas que se pueden reportar: con varias unidades, las de cada una.
export function tareasDe(contenido) {
  return contenido ? expandir(contenido).flatMap((g) => g.tareas) : [];
}

export function validarEvento(e, ahora = new Date()) {
  const errores = [];
  if (!e || typeof e !== 'object') return { errores: ['evento'] };
  if (!CLAVE.test(e.clave || '')) errores.push('clave');
  const hecho = Date.parse(e.t);
  if (Number.isNaN(hecho)) errores.push('t');
  let datos = {};
  if (e.tipo === 'avance') {
    if (!ID_TAREA.test(e.tarea || '')) errores.push('tarea');
    if (!['realizada', 'no-aplica', 'pendiente'].includes(e.estado)) errores.push('estado');
    const motivo = parrafo(e.motivo, 500);
    if (e.estado === 'no-aplica' && !motivo) errores.push('motivo');
    datos = { estado: e.estado, motivo };
    // La revisión que el técnico tenía a la vista: solo así su marca responde a un rechazo.
    if (e.vio !== undefined) { if (UUID.test(e.vio)) datos.vio = e.vio; else errores.push('vio'); }
  } else if (e.tipo === 'reporte') {
    if (!FECHA.test(e.visita || '')) errores.push('visita');
    datos = { nota: parrafo(e.nota, 2000) };
  } else if (e.tipo === 'foto') {
    // Solo viajan los campos que cambiaron: así dos cambios seguidos no se pisan.
    if (!UUID.test(e.foto || '')) errores.push('foto');
    datos = { foto: e.foto };
    if (e.momento !== undefined) {
      if (!MOMENTOS_FOTO.includes(e.momento)) errores.push('momento');
      datos.momento = e.momento;
    }
    if (e.comentario !== undefined) datos.comentario = parrafo(e.comentario, 2000);
  } else if (e.tipo === 'unidad') {
    // Cómo se reconoce una unidad en terreno: su ubicación, el número del cliente, la serie…
    if (!ID_UNIDAD.test(e.unidad || '')) errores.push('unidad');
    datos = { nombre: linea(e.nombre, 80) };
    if (!datos.nombre) errores.push('nombre');
  } else if (e.tipo === 'borrar') {
    if (!UUID.test(e.foto || '')) errores.push('foto');
    datos = { foto: e.foto };
  } else if (e.tipo === 'revision') {
    if (!ID_TAREA.test(e.tarea || '')) errores.push('tarea');
    if (!['aprobada', 'rechazada', 'pendiente'].includes(e.estado)) errores.push('estado');
    const comentario = parrafo(e.comentario, 2000);
    if (e.estado === 'rechazada' && !comentario) errores.push('comentario');
    datos = { estado: e.estado, comentario };
  } else if (e.tipo === 'revision-foto') {
    if (!UUID.test(e.foto || '')) errores.push('foto');
    if (!['aceptada', 'rechazada'].includes(e.estado)) errores.push('estado');
    datos = { foto: e.foto, estado: e.estado, motivo: parrafo(e.motivo, 500) };
  } else {
    errores.push('tipo');
  }
  if (errores.length) return { errores };
  return {
    errores,
    evento: {
      tipo: e.tipo,
      clave: e.clave,
      tarea: e.tipo === 'unidad' ? e.unidad : e.tipo === 'avance' || e.tipo === 'revision' ? e.tarea : null,
      visita: e.tipo === 'reporte' ? e.visita : null,
      datos,
      // Un reloj adelantado no puede dejar su marca «ganando» para siempre.
      t: new Date(Math.min(hecho, ahora.getTime())).toISOString(),
    },
  };
}

// ---------- Rutas ----------

// Devuelve null si la ruta no es de pautas.
export async function rutaPautas(req, env, ruta, persona) {
  const metodo = req.method;
  if (metodo === 'GET' && ruta === '/api/proyectos') return listarProyectos(env);
  const fotos = /^\/api\/proyectos\/([^/]+)\/registro$/.exec(ruta);
  if (metodo === 'GET' && fotos) return registroDe(env, decodeURIComponent(fotos[1]), persona);
  const evento = /^\/api\/eventos\/([0-9a-f-]{36})$/.exec(ruta);
  if (metodo === 'PUT' && evento) return guardarEvento(req, env, evento[1], persona);

  if (ruta !== '/api/respaldo' && !/^\/api\/(pautas|requerimientos)(\/|$)/.test(ruta)) return null;
  if (!puedeEditar(persona)) return respuesta({ error: 'permiso' }, 403);
  if (metodo === 'GET' && ruta === '/api/respaldo') return respaldo(env);
  if (metodo === 'GET' && ruta === '/api/pautas') return listarPautas(env);
  if (metodo === 'POST' && ruta === '/api/pautas') return crearPauta(req, env, persona);
  const ficha = await rutaFichas(req, env, ruta, persona);
  if (ficha) return ficha;
  const una = /^\/api\/pautas\/([^/]+?)(?:\/(publicar|cerrar|reabrir|entregar|modalidad|ciclos|eliminar|recuperar))?$/.exec(ruta);
  if (!una) return null;
  const clave = decodeURIComponent(una[1]);
  if (metodo === 'GET' && !una[2]) return leerPauta(env, clave);
  if (metodo === 'PUT' && !una[2]) return guardarPauta(req, env, clave, persona);
  if (metodo === 'POST' && una[2] === 'recuperar') return recuperarPauta(env, clave);
  if (metodo === 'POST' && ['ciclos', 'modalidad', 'eliminar'].includes(una[2])) {
    const p = await pautaVigente(env, clave);
    if (!p) return respuesta({ error: 'proyecto' }, 404);
    if (una[2] === 'eliminar') return eliminarPauta(env, p, ((await leerJson(req)) || {}).version, persona);
    if (una[2] === 'ciclos') {
      const r = await crearCiclo(req, env, p, persona);
      return r.error || leerPauta(env, r.clave);
    }
    const r = await cambiarModalidad(env, p, ((await leerJson(req)) || {}).contrato === true);
    return r === 'ok' ? leerPauta(env, clave) : respuesta({ error: r }, 409);
  }
  if (metodo === 'POST' && una[2]) return cambiarEstado(req, env, clave, una[2], persona);
  return null;
}

// Por tarea: cuántas fotos tiene y la última marca («realizada», «no aplica» o «pendiente»).
export async function avances(env) {
  const [fotos, marcas, reportes, revisiones, rechazos, entregas, nombres, ciclos] = await env.DB.batch([
    env.DB.prepare('SELECT clave, tarea, COUNT(*) AS n FROM fotos GROUP BY clave, tarea'),
    // En SQLite, con MAX() las demás columnas salen de la fila del máximo.
    env.DB.prepare(`SELECT id, clave, tarea, datos, por, t, MAX(t || recibido) FROM eventos
                     WHERE tipo = 'avance' GROUP BY clave, tarea`),
    env.DB.prepare(`SELECT clave, visita, por, t, MAX(t || recibido) FROM eventos
                     WHERE tipo = 'reporte' GROUP BY clave`),
    env.DB.prepare(`SELECT id, clave, tarea, datos, por, recibido, MAX(recibido || t) FROM eventos
                     WHERE tipo = 'revision' GROUP BY clave, tarea`),
    env.DB.prepare(`SELECT f.clave, f.tarea, e.datos, MAX(e.recibido || e.t) FROM eventos e
                     JOIN fotos f ON f.id = json_extract(e.datos, '$.foto')
                     WHERE e.tipo = 'revision-foto' GROUP BY f.id`),
    env.DB.prepare("SELECT clave, datos, por, recibido FROM eventos WHERE tipo = 'entrega' ORDER BY recibido, rowid"),
    env.DB.prepare(`SELECT clave, tarea, datos, por, t, MAX(t || recibido) FROM eventos
                     WHERE tipo = 'unidad' GROUP BY clave, tarea ORDER BY t, recibido`),
    env.DB.prepare('SELECT clave, contrato FROM ciclos'),
  ]);
  const mapa = new Map();
  const de = (clave) => {
    if (!mapa.has(clave)) mapa.set(clave, { tareas: {}, unidades: {}, sinItem: 0, reporte: null, entrega: null });
    return mapa.get(clave);
  };
  const tarea = (clave, id) => (de(clave).tareas[id] ||= { fotos: 0, estado: 'pendiente' });
  for (const f of fotos.results) {
    if (f.tarea) tarea(f.clave, f.tarea).fotos = f.n;
    else de(f.clave).sinItem = f.n;
  }
  // Una foto rechazada no cuenta para las fotos pedidas.
  for (const r of rechazos.results) {
    if (!r.tarea || JSON.parse(r.datos).estado !== 'rechazada') continue;
    const x = tarea(r.clave, r.tarea);
    x.fotos--;
    x.rechazadas = (x.rechazadas || 0) + 1;
  }
  const vistas = new Map(); // tarea → la revisión a la que responde su última marca
  for (const m of marcas.results) {
    const { vio, ...datos } = JSON.parse(m.datos);
    Object.assign(tarea(m.clave, m.tarea), datos, { por: m.por, t: m.t, marca: m.id });
    vistas.set(`${m.clave} ${m.tarea}`, vio);
  }
  for (const r of revisiones.results) {
    const { estado, comentario } = JSON.parse(r.datos);
    if (estado === 'pendiente') continue;
    const x = tarea(r.clave, r.tarea);
    if (vistas.get(`${r.clave} ${r.tarea}`) === r.id) {
      if (estado === 'rechazada') x.corregida = comentario; // vuelve a la oficina para revisarla
      continue;
    }
    x.revision = { id: r.id, estado, comentario, por: r.por, recibido: r.recibido };
    if (estado === 'rechazada') Object.assign(x, { estado: 'pendiente', motivo: '' });
    else if (x.estado === 'pendiente') Object.assign(x, { estado: 'realizada', por: r.por });
  }
  // Las unidades de un contrato son las mismas en todos sus ciclos: se identifican una vez. Lo escrito
  // en el propio ciclo manda; si no hay nada, vale lo último que se escribió en otro.
  const contratoDeCiclo = new Map(ciclos.results.map((c) => [c.clave, c.contrato]));
  const delContrato = new Map();
  for (const n of nombres.results) {
    const x = { nombre: JSON.parse(n.datos).nombre, por: n.por };
    de(n.clave).unidades[n.tarea] = x;
    const k = contratoDeCiclo.get(n.clave);
    if (k) delContrato.set(k, { ...delContrato.get(k), [n.tarea]: x });
  }
  for (const c of ciclos.results) if (delContrato.has(c.contrato)) de(c.clave).unidades = { ...delContrato.get(c.contrato), ...de(c.clave).unidades };
  for (const r of reportes.results) de(r.clave).reporte = { visita: r.visita, por: r.por, t: r.t };
  for (const e of entregas.results) de(e.clave).entrega = JSON.parse(e.datos).entregada ? { por: e.por, t: e.recibido } : null;
  return (clave) => mapa.get(clave) || { tareas: {}, unidades: {}, sinItem: 0, reporte: null, entrega: null };
}

// Todo de una vez, para que el celular lo guarde y funcione sin señal.
async function listarProyectos(env) {
  const { results } = await env.DB.prepare(
    // En un ciclo, el técnico ve el nombre y el N° del contrato, y aparte el del ciclo.
    `SELECT p.clave, COALESCE(k.req, p.req) AS req, COALESCE(k.titulo, p.titulo) AS titulo, p.lugar, p.publicado, p.publicada,
            CASE WHEN k.clave IS NULL THEN NULL ELSE p.titulo END AS ciclo
       FROM pautas p LEFT JOIN ciclos c ON c.clave = p.clave LEFT JOIN pautas k ON k.clave = c.contrato
      WHERE p.estado = 'publicada' AND ${VIGENTE} ORDER BY 3, c.mes`,
  ).all();
  // Lo creado que los técnicos todavía no pueden abrir, solo con su nombre. Un contrato sale mientras ninguno de sus ciclos se haya publicado.
  const { results: enPreparacion } = await env.DB.prepare(
    `SELECT p.clave, p.req, p.titulo, p.lugar FROM pautas p
      WHERE p.estado = 'borrador' AND p.publicado IS NULL AND ${VIGENTE} AND p.clave NOT IN (SELECT clave FROM ciclos)
        AND NOT EXISTS (SELECT 1 FROM ciclos c JOIN pautas x ON x.clave = c.clave WHERE c.contrato = p.clave AND x.publicado IS NOT NULL)
      ORDER BY p.titulo`,
  ).all();
  const avance = await avances(env);
  return respuesta({
    t: new Date().toISOString(),
    enPreparacion,
    proyectos: results.map((p) => ({ ...p, publicado: undefined, ...JSON.parse(p.publicado), avance: avance(p.clave) })),
  });
}

async function registroDe(env, clave, persona) {
  const [fotos, eventos, usuarios] = await env.DB.batch([
    env.DB.prepare(`SELECT id, tarea, visita, momento, autor, tomada, origen, comentario, url, recibida
                      FROM fotos WHERE clave = ? ORDER BY tomada`).bind(clave),
    env.DB.prepare('SELECT id, tipo, tarea, visita, datos, por, t, recibido FROM eventos WHERE clave = ? ORDER BY t').bind(clave),
    env.DB.prepare('SELECT iniciales, nombre FROM usuarios'),
  ]);
  const lista = eventos.results.map(({ datos, ...e }) => ({ ...e, ...JSON.parse(datos) }));
  const rechazos = new Map();
  for (const e of lista.filter((x) => x.tipo === 'revision-foto').sort((a, b) => a.recibido.localeCompare(b.recibido))) rechazos.set(e.foto, e);
  return respuesta({
    fotos: fotos.results.map((f) => {
      const r = rechazos.get(f.id);
      return {
        ...f,
        // Cada técnico responde por lo suyo: el reporte de otro no cierra sus fotos.
        enviada: lista.some((e) => e.tipo === 'reporte' && e.por === f.autor && e.visita === f.visita && e.recibido >= f.recibida),
        rechazo: r && r.estado === 'rechazada' ? { por: r.por, motivo: r.motivo } : null,
      };
    }),
    eventos: lista,
    personas: puedeEditar(persona) ? Object.fromEntries(usuarios.results.map((u) => [u.iniciales, u.nombre])) : undefined,
  });
}

async function guardarEvento(req, env, id, persona) {
  const cuerpo = await leerJson(req);
  const { evento, errores } = validarEvento(cuerpo);
  if (!UUID.test(id)) errores.push('id');
  if (errores.length) return respuesta({ error: 'evento', errores }, 400);
  if (!(await existePauta(env, evento.clave))) return respuesta({ error: 'proyecto' }, 404);
  if (evento.tipo.startsWith('revision')) {
    if (!puedeEditar(persona)) return respuesta({ error: 'permiso' }, 403);
    if (await entregaDe(env, evento.clave)) return respuesta({ error: 'entregada' }, 409);
    evento.t = new Date().toISOString();
  }
  // El identificador sale en el informe: una vez entregado, queda fijo.
  if (evento.tipo === 'unidad' && await entregaDe(env, evento.clave)) return respuesta({ error: 'entregada' }, 409);
  if (evento.tipo === 'revision' && evento.datos.estado === 'aprobada' && !(await env.DB.prepare('SELECT 1 FROM eventos WHERE id = ?').bind(id).first())) {
    // Se aprueba lo que se vio: si mientras tanto llegó otra foto o cambió la marca, hay que mirar de nuevo.
    const visto = (cuerpo && cuerpo.visto) || {};
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM fotos WHERE clave = ? AND tarea = ?').bind(evento.clave, evento.tarea).first();
    const marca = await env.DB.prepare("SELECT id FROM eventos WHERE tipo = 'avance' AND clave = ? AND tarea = ? ORDER BY t DESC, recibido DESC LIMIT 1").bind(evento.clave, evento.tarea).first();
    if (visto.fotos !== n || (visto.marca || null) !== (marca ? marca.id : null)) return respuesta({ error: 'cambio' }, 409);
  }
  if (evento.tipo === 'revision-foto' && !(await env.DB.prepare('SELECT 1 FROM fotos WHERE id = ? AND clave = ?').bind(evento.datos.foto, evento.clave).first())) {
    return respuesta({ error: 'foto' }, 404);
  }
  if (evento.tipo === 'borrar') return eliminarFoto(env, id, evento, persona);
  if (evento.tipo === 'foto') {
    const f = await env.DB.prepare('SELECT autor FROM fotos WHERE id = ? AND clave = ?').bind(evento.datos.foto, evento.clave).first();
    if (!f) return respuesta({ error: 'foto' }, 404);
    if (f.autor !== persona.iniciales && !puedeEditar(persona)) return respuesta({ error: 'permiso' }, 403);
  }
  // Reintentar nunca repite: el id lo crea el celular.
  const r = await env.DB.prepare(
    `INSERT INTO eventos (id, tipo, clave, tarea, visita, datos, por, t, recibido)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
  ).bind(id, evento.tipo, evento.clave, evento.tarea, evento.visita, JSON.stringify(evento.datos),
    persona.iniciales, evento.t, new Date().toISOString()).run();
  if (evento.tipo === 'foto') await aplicarCambiosFoto(env, evento.datos.foto);
  return respuesta({ ok: true, estado: r.meta.changes ? 'nuevo' : 'existia' });
}

export async function fueEliminada(env, foto) {
  return Boolean(await env.DB.prepare("SELECT 1 FROM eventos WHERE tipo = 'borrar' AND json_extract(datos, '$.foto') = ?").bind(foto).first());
}

// Quien tomó la foto la puede eliminar hasta que su reporte de ese día llegue a la oficina.
// Desde ahí es evidencia entregada: solo la oficina la rechaza (Enzo, 2026-12-28).
async function eliminarFoto(env, id, evento, persona) {
  const { foto } = evento.datos;
  if (await fueEliminada(env, foto)) return respuesta({ ok: true, estado: 'existia' });
  const f = await env.DB.prepare('SELECT * FROM fotos WHERE id = ? AND clave = ?').bind(foto, evento.clave).first();
  if (f) {
    if (f.autor !== persona.iniciales) return respuesta({ error: 'permiso' }, 403);
    if (await entregaDe(env, f.clave)
      || await env.DB.prepare("SELECT 1 FROM eventos WHERE tipo = 'reporte' AND clave = ? AND por = ? AND visita = ? AND recibido >= ?").bind(f.clave, f.autor, f.visita, f.recibida).first()) {
      return respuesta({ error: 'reportada' }, 409);
    }
    await borrarArchivo(env, f.archivo);
  }
  // Queda quién la eliminó y cuándo, aunque no haya llegado: así un envío a medias no la revive.
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO eventos (id, tipo, clave, tarea, visita, datos, por, t, recibido)
      VALUES (?, 'borrar', ?, NULL, NULL, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`)
      .bind(id, evento.clave, JSON.stringify({ foto, tarea: f ? f.tarea : null }), persona.iniciales, evento.t, new Date().toISOString()),
    env.DB.prepare('DELETE FROM fotos WHERE id = ?').bind(foto),
  ]);
  return respuesta({ ok: true, estado: 'nuevo' });
}

// Cada campo queda con su último cambio, aunque los eventos lleguen desordenados o repetidos.
async function aplicarCambiosFoto(env, foto) {
  const ultimo = (campo) => `COALESCE((SELECT json_extract(datos, '$.${campo}') FROM eventos
     WHERE tipo = 'foto' AND clave = fotos.clave AND json_extract(datos, '$.foto') = fotos.id
       AND json_extract(datos, '$.${campo}') IS NOT NULL
     ORDER BY t DESC, recibido DESC LIMIT 1), ${campo})`;
  await env.DB.prepare(`UPDATE fotos SET momento = ${ultimo('momento')}, comentario = ${ultimo('comentario')} WHERE id = ?`).bind(foto).run();
}

export async function existePauta(env, clave) {
  return Boolean(await env.DB.prepare('SELECT 1 FROM pautas WHERE clave = ?').bind(clave).first());
}

function comoPauta(p, avance) {
  return {
    ...p,
    contenido: JSON.parse(p.contenido),
    publicado: undefined,
    sinPublicar: p.contenido !== p.publicado,
    avance,
  };
}

// Con lo que la oficina necesita para seguir cada informe: de qué contrato es, su N° y su factura.
async function conInforme(env, filtro = '1 = 1', ...valores) {
  const { results } = await env.DB.prepare(`SELECT p.*, c.mes, k.clave AS k_clave, k.titulo AS k_titulo, k.req AS k_req, x.clave AS x_clave,
           COALESCE(json_extract(f.propios, '$.numero'), CASE WHEN f.req = p.req THEN json_extract(f.quempin, '$.numero') END) AS numero,
           json_extract(f.propios, '$.factura') AS factura
      FROM pautas p LEFT JOIN ciclos c ON c.clave = p.clave LEFT JOIN pautas k ON k.clave = c.contrato
           LEFT JOIN contratos x ON x.clave = p.clave LEFT JOIN fichas f ON f.clave = p.clave
     WHERE ${filtro} AND ${VIGENTE} ORDER BY p.modificado DESC`).bind(...valores).all();
  const avance = await avances(env);
  return results.map(({ k_clave: clave, k_titulo: titulo, k_req: req, x_clave: contrato, numero, factura, ...p }) => ({
    ...comoPauta(p, avance(p.clave)), esContrato: Boolean(contrato), contrato: clave ? { clave, titulo, req } : null, informe: { numero, factura },
  }));
}

const listarPautas = async (env) => respuesta({ calendario: true, pautas: await conInforme(env), eliminadas: await listarEliminadas(env) });

async function leerPauta(env, clave) {
  const [p] = await conInforme(env, 'p.clave = ?', clave);
  if (!p) return respuesta({ error: 'proyecto' }, 404);
  const ciclos = p.esContrato ? await conInforme(env, 'c.contrato = ?', clave) : undefined;
  const historial = p.contrato ? await historialDe(env, p.contrato.clave) : undefined;
  return respuesta({ calendario: true, pauta: { ...p, ciclos, historial, ficha: await leerFichaDe(env, p) } });
}

function leerFicha(d) {
  const ficha = { titulo: linea(d && d.titulo, 200), lugar: linea(d && d.lugar, 200), req: linea(d && d.req, 20) || null };
  const errores = [];
  if (!ficha.titulo) errores.push('titulo');
  if (ficha.req && !REQ.test(ficha.req)) errores.push('req');
  return { ficha, errores };
}

const reqOcupado = (env, req, clave) => env.DB.prepare('SELECT clave, titulo FROM pautas WHERE req = ? AND clave <> ?')
  .bind(req, clave || '').first();

async function crearPauta(req, env, persona) {
  const d = await leerJson(req);
  const { ficha, errores } = leerFicha(d);
  const c = normalizarContenido((d && d.contenido) || { grupos: [] });
  errores.push(...c.errores);
  if (errores.length) return respuesta({ error: 'datos', errores }, 400);
  if (ficha.req) {
    const otro = await reqOcupado(env, ficha.req);
    if (otro) return respuesta({ error: 'req-ocupado', clave: otro.clave, titulo: otro.titulo }, 409);
  }
  // La clave no cambia nunca. Si el N° llega después, se guarda en «req» y las fotos siguen en su lugar.
  // La de un proyecto eliminado sigue siendo suya: de ella cuelgan sus fotos.
  const clave = ficha.req && !(await estaEliminada(env, `req:${ficha.req}`)) ? `req:${ficha.req}` : `pau:${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const ahora = new Date().toISOString();
  const r = await env.DB.prepare(
    `INSERT INTO pautas (clave, req, titulo, lugar, estado, version, contenido, creado, creado_por, modificado, modificado_por)
     VALUES (?, ?, ?, ?, 'borrador', 1, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
  ).bind(clave, ficha.req, ficha.titulo, ficha.lugar, JSON.stringify(c.contenido), ahora, persona.iniciales, ahora, persona.iniciales).run();
  if (!r.meta.changes) return respuesta({ error: 'req-ocupado', clave }, 409);
  if (d.contrato === true) await marcarContrato(env, clave);
  // Si Quempin no responde, la pauta se crea igual y los datos se traen después.
  if (ficha.req) await traerFicha(env, clave, ficha.req);
  return leerPauta(env, clave);
}

// Tareas que ya no están en el contenido nuevo pero tienen fotos o avances.
async function quitadasConEvidencia(env, p, contenido) {
  const quedan = new Set(tareasDe(contenido).map((t) => t.id));
  const antes = [...tareasDe(JSON.parse(p.contenido)), ...tareasDe(p.publicado && JSON.parse(p.publicado))];
  const quitadas = new Map(antes.filter((t) => !quedan.has(t.id)).map((t) => [t.id, t.numero.includes(' ') ? `${t.numero} ${t.nombre}` : t.nombre]));
  if (!quitadas.size) return [];
  const { results } = await env.DB.prepare(
    'SELECT tarea FROM fotos WHERE clave = ?1 UNION SELECT tarea FROM eventos WHERE clave = ?1',
  ).bind(p.clave).all();
  return results.filter((r) => quitadas.has(r.tarea)).map((r) => quitadas.get(r.tarea));
}

async function guardarPauta(req, env, clave, persona) {
  const d = await leerJson(req);
  const { ficha, errores } = leerFicha(d);
  const c = normalizarContenido(d && d.contenido);
  errores.push(...c.errores);
  if (errores.length) return respuesta({ error: 'datos', errores }, 400);
  const p = await pautaVigente(env, clave);
  if (!p) return respuesta({ error: 'proyecto' }, 404);
  if (p.version !== d.version) return respuesta({ error: 'version', por: p.modificado_por }, 409);
  if (await entregaDe(env, clave)) return respuesta({ error: 'entregada' }, 409);
  if (await contratoDe(env, clave)) ficha.req = null; // el N° es del contrato
  if (ficha.req) {
    const otro = await reqOcupado(env, ficha.req, clave);
    if (otro) return respuesta({ error: 'req-ocupado', clave: otro.clave, titulo: otro.titulo }, 409);
  }
  const tareas = await quitadasConEvidencia(env, p, c.contenido);
  if (tareas.length) return respuesta({ error: 'con-evidencia', tareas }, 409);
  const r = await env.DB.prepare(
    `UPDATE pautas SET req = ?, titulo = ?, lugar = ?, contenido = ?, version = version + 1, modificado = ?, modificado_por = ?
      WHERE clave = ? AND version = ?`,
  ).bind(ficha.req, ficha.titulo, ficha.lugar, JSON.stringify(c.contenido), new Date().toISOString(), persona.iniciales, clave, d.version).run();
  if (!r.meta.changes) return respuesta({ error: 'version' }, 409); // otra persona guardó entremedio
  // Un ciclo que cambia de semana puede cambiar de mes.
  if (c.contenido.semana) await env.DB.prepare('UPDATE ciclos SET mes = ? WHERE clave = ?').bind(mesDeSemana(c.contenido.semana), clave).run();
  if (ficha.req && ficha.req !== p.req) await traerFicha(env, clave, ficha.req);
  return leerPauta(env, clave);
}

async function cambiarEstado(req, env, clave, accion, persona) {
  const d = await leerJson(req);
  const p = await pautaVigente(env, clave);
  if (!p) return respuesta({ error: 'proyecto' }, 404);
  if (!d || p.version !== d.version) return respuesta({ error: 'version', por: p.modificado_por }, 409);
  const ahora = new Date().toISOString();
  let r;
  if (await esContrato(env, clave)) {
    // El programa no se publica: al celular van los ciclos.
    if (accion === 'publicar' || accion === 'entregar') return respuesta({ error: 'es-contrato' }, 400);
    if (accion === 'cerrar' && await env.DB.prepare(`SELECT 1 FROM ciclos c JOIN pautas p ON p.clave = c.clave WHERE c.contrato = ? AND p.estado = 'publicada' AND ${VIGENTE}`).bind(clave).first()) {
      return respuesta({ error: 'ciclos-abiertos' }, 409);
    }
    r = env.DB.prepare(`UPDATE pautas SET estado = '${accion === 'cerrar' ? 'cerrada' : 'borrador'}', version = version + 1,
                          modificado = ?1, modificado_por = ?2 WHERE clave = ?3 AND version = ?4`);
  } else if (accion === 'publicar') {
    if (await entregaDe(env, clave)) return respuesta({ error: 'entregada' }, 409);
    if (!tareasDe(JSON.parse(p.contenido)).length) return respuesta({ error: 'sin-tareas' }, 400);
    r = env.DB.prepare(`UPDATE pautas SET estado = 'publicada', publicado = contenido, publicada = ?1, version = version + 1,
                          modificado = ?1, modificado_por = ?2 WHERE clave = ?3 AND version = ?4`);
  } else {
    if (!p.publicado) return respuesta({ error: 'sin-publicar' }, 400);
    r = env.DB.prepare(`UPDATE pautas SET estado = '${accion === 'reabrir' ? 'publicada' : 'cerrada'}', version = version + 1,
                          modificado = ?1, modificado_por = ?2 WHERE clave = ?3 AND version = ?4`);
  }
  const hecho = await r.bind(ahora, persona.iniciales, clave, d.version).run();
  if (!hecho.meta.changes) return respuesta({ error: 'version' }, 409);
  if (accion === 'entregar' || (accion === 'reabrir' && await entregaDe(env, clave))) await eventoEntrega(env, clave, accion === 'entregar', persona).run();
  return leerPauta(env, clave);
}

// Copia completa de lo que vive en D1, sin cuentas ni sesiones.
async function respaldo(env) {
  const [pautas, contratos, ciclos, fichas, fotos, eventos, eliminadas] = await env.DB.batch(
    ['pautas', 'contratos', 'ciclos', 'fichas', 'fotos', 'eventos', 'eliminadas'].map((t) => env.DB.prepare(`SELECT * FROM ${t}`)),
  );
  return respuesta({ generado: new Date().toISOString(), pautas: pautas.results, contratos: contratos.results, ciclos: ciclos.results, fichas: fichas.results, fotos: fotos.results, eventos: eventos.results, eliminadas: eliminadas.results });
}
