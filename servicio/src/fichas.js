// Ficha de cada pauta: los datos del requerimiento y los de su informe. Guarda por separado lo que
// vino de Quempin y lo que corrigió un ingeniero, así volver a traerlos no borra correcciones.
// Solo la ven ingenieros y administradores: no viaja a los celulares.

import { respuesta, leerJson } from './http.js';
import { contratoDe, entregaDe } from './ciclos.js';
import { CAMPOS_FICHA, CAMPOS_INFORME, valorDe, conectado, buscarRequerimiento, listarProyectos, ErrorQuempin } from './quempin.js';

const REQ = /^[0-9A-Za-z-]{1,20}$/;

// «base» es lo que llega de afuera: de Quempin, o del contrato si la pauta es un ciclo.
export async function leerFichaDe(env, p) {
  const contrato = await contratoDe(env, p.clave);
  if (contrato) {
    const c = await leerFichaDe(env, contrato);
    const base = {};
    for (const campo of Object.keys(CAMPOS_FICHA)) if (c.propios[campo] || c.base[campo]) base[campo] = c.propios[campo] || c.base[campo];
    const f = await env.DB.prepare('SELECT propios FROM fichas WHERE clave = ?').bind(p.clave).first();
    return { origen: 'contrato', base, traida: null, propios: f ? JSON.parse(f.propios) : {}, conectado: false };
  }
  const f = await env.DB.prepare('SELECT * FROM fichas WHERE clave = ?').bind(p.clave).first();
  // Si la pauta cambió de N°, lo traído era de otro requerimiento y ya no vale.
  const vale = Boolean(f && f.quempin && f.req === p.req);
  return {
    origen: 'quempin',
    base: vale ? JSON.parse(f.quempin) : {},
    traida: vale ? f.traida : null,
    propios: f ? JSON.parse(f.propios) : {},
    conectado: conectado(env),
  };
}

// Devuelve qué pasó: «ok», «requerimiento» (no existe), «quempin» (no respondió) o «sin-conexion».
export async function traerFicha(env, clave, req) {
  if (!conectado(env)) return 'sin-conexion';
  let q;
  try {
    q = await buscarRequerimiento(env, req);
  } catch (x) {
    if (x instanceof ErrorQuempin) return 'quempin';
    throw x;
  }
  if (!q) return 'requerimiento';
  await env.DB.prepare(`INSERT INTO fichas (clave, req, quempin, traida) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT (clave) DO UPDATE SET req = ?2, quempin = ?3, traida = ?4`)
    .bind(clave, req, JSON.stringify(q.datos), new Date().toISOString()).run();
  return 'ok';
}

const ESTADO_HTTP = { requerimiento: 404, quempin: 502, 'sin-conexion': 503 };

export async function rutaFichas(req, env, ruta, persona) {
  if (req.method === 'GET' && ruta === '/api/requerimientos') {
    if (!conectado(env)) return respuesta({ error: 'sin-conexion' }, 503);
    try {
      return respuesta({ proyectos: await listarProyectos(env) });
    } catch (x) {
      if (x instanceof ErrorQuempin) return respuesta({ error: 'quempin' }, 502);
      throw x;
    }
  }
  const busca = /^\/api\/requerimientos\/([^/]+)$/.exec(ruta);
  if (req.method === 'GET' && busca) {
    const numero = decodeURIComponent(busca[1]);
    if (!REQ.test(numero)) return respuesta({ error: 'datos', errores: ['req'] }, 400);
    if (!conectado(env)) return respuesta({ error: 'sin-conexion' }, 503);
    try {
      const requerimiento = await buscarRequerimiento(env, numero);
      return requerimiento ? respuesta({ requerimiento }) : respuesta({ error: 'requerimiento' }, 404);
    } catch (x) {
      if (x instanceof ErrorQuempin) return respuesta({ error: 'quempin' }, 502);
      throw x;
    }
  }

  const una = /^\/api\/pautas\/([^/]+)\/ficha$/.exec(ruta);
  if (!una || !['PUT', 'POST'].includes(req.method)) return null;
  const p = await env.DB.prepare('SELECT clave, req FROM pautas WHERE clave = ?').bind(decodeURIComponent(una[1])).first();
  if (!p) return respuesta({ error: 'proyecto' }, 404);

  if (req.method === 'POST') { // volver a traer
    if (!p.req) return respuesta({ error: 'sin-req' }, 400);
    const r = await traerFicha(env, p.clave, p.req);
    return r === 'ok' ? respuesta({ ficha: await leerFichaDe(env, p) }) : respuesta({ error: r }, ESTADO_HTTP[r]);
  }

  // Llegan solo los campos que cambiaron. Vacío (null) = volver a lo que diga Quempin o el contrato.
  const d = await leerJson(req);
  const cambios = Object.entries((d && d.propios) || {});
  if (!cambios.length || cambios.some(([c]) => !Object.hasOwn(CAMPOS_FICHA, c) && !Object.hasOwn(CAMPOS_INFORME, c))) return respuesta({ error: 'datos', errores: ['ficha'] }, 400);
  // El informe entregado ya no cambia; la factura llega después.
  if (cambios.some(([c]) => c !== 'factura') && await entregaDe(env, p.clave)) return respuesta({ error: 'entregada' }, 409);
  const parche = JSON.stringify(Object.fromEntries(cambios.map(([c, v]) => [c, valorDe(c, v) || null])));
  // json_patch combina en la base: dos campos editados a la vez no se pisan.
  await env.DB.prepare(`INSERT INTO fichas (clave, propios, modificado, modificado_por) VALUES (?1, json_patch('{}', ?2), ?3, ?4)
    ON CONFLICT (clave) DO UPDATE SET propios = json_patch(propios, ?2), modificado = ?3, modificado_por = ?4`)
    .bind(p.clave, parche, new Date().toISOString(), persona.iniciales).run();
  return respuesta({ ficha: await leerFichaDe(env, p) });
}
