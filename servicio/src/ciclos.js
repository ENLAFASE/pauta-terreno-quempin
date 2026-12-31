// Dos modalidades de trabajo (Enzo, 2026-12-28), y una sola regla: una pauta = un informe.
//   Trabajo único: una pauta, con las jornadas y los técnicos que hagan falta.
//   Contrato: su «pauta» es el programa (qué se hace y cada cuánto) y no se publica. De él se crean
//   ciclos, y cada ciclo es una pauta propia, con su alcance, sus reportes, su informe y su factura.
// Las tareas de un ciclo conservan el id del programa: así se sabe cuándo se hizo cada una por última vez.

import { respuesta, leerJson } from './http.js';
import { esFecha, lunesDe, mesDeSemana } from '../../app/oficina/calendario.js';

const MES = /^20\d{2}-(0[1-9]|1[0-2])$/;

export const esContrato = async (env, clave) => Boolean(await env.DB.prepare('SELECT 1 FROM contratos WHERE clave = ?').bind(clave).first());

// El contrato del que es un ciclo, o null.
export function contratoDe(env, clave) {
  return env.DB.prepare(`SELECT p.clave, p.req, p.titulo, p.lugar, p.contenido, c.mes FROM ciclos c
    JOIN pautas p ON p.clave = c.contrato WHERE c.clave = ?`).bind(clave).first();
}

export const marcarContrato = (env, clave) => env.DB.prepare('INSERT INTO contratos (clave) VALUES (?) ON CONFLICT DO NOTHING').bind(clave).run();

// Solo mientras no se haya usado: después, cambiarla dejaría fotos o ciclos sin lugar.
export async function cambiarModalidad(env, p, contrato) {
  const usada = await env.DB.prepare(`SELECT 1 FROM ciclos WHERE contrato = ?1 OR clave = ?1
    UNION SELECT 1 FROM fotos WHERE clave = ?1 UNION SELECT 1 FROM eventos WHERE clave = ?1`).bind(p.clave).first();
  if (p.publicado || usada) return 'en-uso';
  if (contrato) await marcarContrato(env, p.clave);
  else await env.DB.prepare('DELETE FROM contratos WHERE clave = ?').bind(p.clave).run();
  return 'ok';
}

// Devuelve { clave } del ciclo nuevo, o { error: respuesta }.
export async function crearCiclo(req, env, contrato, persona) {
  const mal = (cuerpo, estado) => ({ error: respuesta(cuerpo, estado) });
  if (!(await esContrato(env, contrato.clave))) return mal({ error: 'no-es-contrato' }, 400);
  if (contrato.estado === 'cerrada') return mal({ error: 'contrato-cerrado' }, 409);
  const d = (await leerJson(req)) || {};
  const nombre = typeof d.nombre === 'string' ? d.nombre.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
  // Con semana, el mes sale de ella; una oficina anterior al calendario manda solo el mes.
  const semana = esFecha(d.semana) ? lunesDe(d.semana) : null;
  if (semana) d.mes = mesDeSemana(semana);
  const errores = [];
  if (!nombre) errores.push('nombre-ciclo');
  if (!MES.test(d.mes || '')) errores.push('mes');
  if (!Array.isArray(d.tareas)) errores.push('tareas');
  if (errores.length) return mal({ error: 'datos', errores }, 400);
  const elegidas = new Set(d.tareas);
  const programa = JSON.parse(contrato.contenido);
  const grupos = programa.grupos
    .map(({ cada, ...g }) => ({ ...g, tareas: g.tareas.filter((t) => elegidas.has(t.id)).map(({ cada: _, ...t }) => t) }))
    .filter((g) => g.tareas.length);
  const equipos = (programa.equipos || []).filter((e) => grupos.some((g) => g.equipo === e.id));
  const base = contrato.req || contrato.clave.split(':')[1];
  const clave = `pau:${base.slice(0, 40)}-${d.mes}-${crypto.randomUUID().slice(0, 4)}`;
  const ahora = new Date().toISOString();
  // El nombre se revisa dentro del INSERT: dos clics seguidos no crean dos ciclos.
  const r = await env.DB.prepare(`INSERT INTO pautas (clave, req, titulo, lugar, estado, version, contenido, creado, creado_por, modificado, modificado_por)
    SELECT ?1, NULL, ?2, ?3, 'borrador', 1, ?4, ?5, ?6, ?5, ?6
     WHERE NOT EXISTS (SELECT 1 FROM ciclos c JOIN pautas p ON p.clave = c.clave WHERE c.contrato = ?7 AND p.titulo = ?2 AND p.clave NOT IN (SELECT clave FROM eliminadas))`)
    .bind(clave, nombre, contrato.lugar, JSON.stringify({ grupos, ...(equipos.length ? { equipos } : {}), ...(semana ? { semana } : {}) }), ahora, persona.iniciales, contrato.clave).run();
  if (!r.meta.changes) return mal({ error: 'ciclo-repetido' }, 409);
  await env.DB.prepare('INSERT INTO ciclos (clave, contrato, mes) VALUES (?, ?, ?)').bind(clave, contrato.clave, d.mes).run();
  return { clave };
}

// Una fila por ciclo del contrato con informe, para el historial de mantenimiento. La fecha es la última jornada.
export async function historialDe(env, contrato) {
  const { results } = await env.DB.prepare(`SELECT p.clave, p.titulo, c.mes, f.propios,
      (SELECT MAX(visita) FROM (SELECT visita FROM fotos WHERE clave = p.clave
        UNION ALL SELECT visita FROM eventos WHERE clave = p.clave AND tipo = 'reporte')) AS fecha
     FROM ciclos c JOIN pautas p ON p.clave = c.clave JOIN fichas f ON f.clave = c.clave WHERE c.contrato = ? AND p.clave NOT IN (SELECT clave FROM eliminadas)`).bind(contrato).all();
  return results.map(({ propios, ...x }) => {
    const { estados = {}, numero = '', mantenimiento = '' } = JSON.parse(propios);
    return { ...x, estados, numero, mantenimiento };
  }).filter((x) => x.numero || Object.keys(x.estados).length)
    .sort((a, b) => (a.fecha || a.mes).localeCompare(b.fecha || b.mes));
}

// Entregar cierra la pauta y congela la revisión: el informe es lo que se factura. Queda como evento,
// así se conserva quién y cuándo, también si se reabre.
export function eventoEntrega(env, clave, entregada, persona) {
  const ahora = new Date().toISOString();
  return env.DB.prepare(`INSERT INTO eventos (id, tipo, clave, tarea, visita, datos, por, t, recibido) VALUES (?, 'entrega', ?, NULL, NULL, ?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), clave, JSON.stringify({ entregada }), persona.iniciales, ahora, ahora);
}
export async function entregaDe(env, clave) {
  const e = await env.DB.prepare("SELECT datos, por, recibido FROM eventos WHERE tipo = 'entrega' AND clave = ? ORDER BY recibido DESC, rowid DESC LIMIT 1").bind(clave).first();
  return e && JSON.parse(e.datos).entregada ? { por: e.por, t: e.recibido } : null;
}
