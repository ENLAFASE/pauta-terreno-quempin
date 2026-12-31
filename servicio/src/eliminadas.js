// Eliminar un proyecto desde la oficina (CM, 2026-12-30). Nada se borra: la pauta queda en «eliminadas» y sale de la
// oficina, de los celulares y de lo que se lleva Quempin. Un contrato se va con sus ciclos y vuelve con ellos.

import { respuesta } from './http.js';
import { entregaDe } from './ciclos.js';

// Para las consultas sobre «pautas p»
export const VIGENTE = 'p.clave NOT IN (SELECT clave FROM eliminadas)';

export const pautaVigente = (env, clave) => env.DB.prepare(`SELECT p.* FROM pautas p WHERE p.clave = ? AND ${VIGENTE}`).bind(clave).first();

export async function estaEliminada(env, clave) {
  return Boolean(await env.DB.prepare('SELECT 1 FROM eliminadas WHERE clave = ?').bind(clave).first());
}

// Los ciclos que se fueron con su contrato no van aparte.
export async function listarEliminadas(env) {
  const { results } = await env.DB.prepare(`SELECT e.clave, e.req, e.por, e.t, p.titulo, k.titulo AS contrato
      FROM eliminadas e JOIN pautas p ON p.clave = e.clave LEFT JOIN ciclos c ON c.clave = e.clave LEFT JOIN pautas k ON k.clave = c.contrato
     WHERE e.con IS NULL ORDER BY e.t DESC`).all();
  return results;
}

export async function eliminarPauta(env, p, version, persona) {
  if (p.version !== version) return respuesta({ error: 'version', por: p.modificado_por }, 409);
  // Un informe entregado respalda una factura: primero hay que reabrirlo.
  const { results: ciclos } = await env.DB.prepare('SELECT clave FROM ciclos WHERE contrato = ? AND clave NOT IN (SELECT clave FROM eliminadas)').bind(p.clave).all();
  for (const x of [p, ...ciclos]) if (await entregaDe(env, x.clave)) return respuesta({ error: 'entregada' }, 409);
  const ahora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO eliminadas (clave, req, con, por, t) SELECT clave, req, NULL, ?1, ?2 FROM pautas
      WHERE clave = ?3 AND version = ?4 ON CONFLICT DO NOTHING`).bind(persona.iniciales, ahora, p.clave, version),
    env.DB.prepare(`INSERT INTO eliminadas (clave, req, con, por, t) SELECT clave, NULL, contrato, ?1, ?2 FROM ciclos
      WHERE contrato = ?3 AND contrato IN (SELECT clave FROM eliminadas) ON CONFLICT DO NOTHING`).bind(persona.iniciales, ahora, p.clave),
    env.DB.prepare(`UPDATE pautas SET req = NULL, version = version + 1
      WHERE clave = ?1 AND version = ?2 AND clave IN (SELECT clave FROM eliminadas)`).bind(p.clave, version),
  ]);
  return (await estaEliminada(env, p.clave)) ? respuesta({ ok: true }) : respuesta({ error: 'version' }, 409);
}

// Si otro proyecto tomó el N° mientras tanto, vuelve sin él y se avisa quién lo tiene.
export async function recuperarPauta(env, clave) {
  const e = await env.DB.prepare('SELECT * FROM eliminadas WHERE clave = ?').bind(clave).first();
  if (!e) return respuesta({ error: 'proyecto' }, 404);
  if (await env.DB.prepare('SELECT 1 FROM ciclos WHERE clave = ? AND contrato IN (SELECT clave FROM eliminadas)').bind(clave).first()) {
    return respuesta({ error: 'contrato-eliminado' }, 409);
  }
  const otro = e.req ? await env.DB.prepare('SELECT titulo FROM pautas WHERE req = ?').bind(e.req).first() : null;
  await env.DB.batch([
    env.DB.prepare(`UPDATE pautas SET version = version + 1,
      req = CASE WHEN EXISTS (SELECT 1 FROM pautas WHERE req = ?2) THEN req ELSE COALESCE(?2, req) END WHERE clave = ?1`).bind(clave, e.req),
    env.DB.prepare('DELETE FROM eliminadas WHERE clave = ?1 OR con = ?1').bind(clave),
  ]);
  return respuesta({ ok: true, ocupado: otro ? { req: e.req, titulo: otro.titulo } : null });
}
