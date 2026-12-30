// Servicio con una base en memoria y sin red, para los tests.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import servicio from '../servicio/src/index.js';
import { sha256 } from '../servicio/src/cuentas.js';
import { olvidarToken } from '../servicio/src/graph.js';
import { codificarRegistro } from '../app/util.js';
// Lo que el servicio usa de D1: prepare, bind, first, all, run y batch.
function d1() {
  const base = new DatabaseSync(':memory:');
  base.exec(readFileSync(new URL('../servicio/esquema.sql', import.meta.url), 'utf8'));
  const sentencia = (sql, valores = []) => ({
    bind: (...v) => sentencia(sql, v),
    first: async () => base.prepare(sql).get(...valores) ?? null,
    all: async () => ({ results: base.prepare(sql).all(...valores).map((f) => ({ ...f })) }),
    run: async () => ({ meta: { changes: Number(base.prepare(sql).run(...valores).changes) } }),
  });
  return { base, prepare: (sql) => sentencia(sql), batch: (s) => Promise.all(s.map((x) => x.all())) };
}

export async function montar() {
  const DB = d1();
  const env = { DB, ORIGENES: '', CARPETA_BASE: 'Prueba', SITIO_ID: 's', TENANT_ID: 't', CLIENT_ID: 'c', GRAPH_CLIENT_SECRET: 'x' };
  const futuro = '2099-01-01T00:00:00.000Z';
  for (const [u, rol] of [['ip', 'ingeniero'], ['tp', 'tecnico'], ['op', 'tecnico']]) {
    DB.base.prepare(`INSERT INTO usuarios (usuario, nombre, iniciales, rol, hash, sal, iteraciones, vence_clave, creado)
      VALUES (?, ?, ?, ?, '', '', 1, ?, ?)`).run(u, u, u.toUpperCase(), rol, futuro, futuro);
    DB.base.prepare('INSERT INTO sesiones (id, usuario, creada, vence) VALUES (?, ?, ?, ?)').run(await sha256(`token-de-prueba-de-${u}`), u, futuro, futuro);
  }
  const subidas = [];
  olvidarToken();
  globalThis.fetch = async (url, o = {}) => {
    if (String(url).includes('/token')) return Response.json({ access_token: 'x', expires_in: 3600 });
    if (o.method === 'DELETE') { subidas.push(`borrar ${String(url).split('/').at(-1)}`); return new Response(null, { status: 204 }); }
    if (o.method === 'PUT') { subidas.push(decodeURIComponent(String(url))); return Response.json({ id: `a${subidas.length}`, webUrl: 'https://x/a' }, { status: 201 }); }
    return new Response('', { status: 404 });
  };
  const pedir = async (u, metodo, ruta, cuerpo, cabeceras = {}) => {
    const r = await servicio.fetch(new Request(`https://x${ruta}`, {
      method: metodo, headers: { authorization: `Bearer token-de-prueba-de-${u}`, ...cabeceras },
      body: cuerpo instanceof Uint8Array || cuerpo === undefined ? cuerpo : JSON.stringify(cuerpo),
    }), env);
    return { estado: r.status, ...(await r.json()) };
  };
  const foto = (u, id, clave, tarea) => pedir(u, 'PUT', `/api/fotos/${id}`, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
    'content-type': 'image/jpeg',
    'x-registro': codificarRegistro({ id, clave, tarea, tomada: '2026-12-28T10:00:00-03:00', momento: 'antes', origen: 'camara', dispositivo: 'abcdef' }),
  });
  return { env, pedir, foto, subidas };
}
