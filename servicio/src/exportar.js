// Lo que el sistema Quempin se lleva de la app: lo pide su procesador y lo publica para el Portal
// (docs/quempin.md). Va sin datos del cliente, sin montos y sin fotos. El orden es fijo y no lleva
// la hora: si nada cambió, la respuesta es idéntica.
import { respuesta } from './http.js';
import { iguales, sha256 } from './cuentas.js';
import { avances } from './pautas.js';
import { VIGENTE } from './eliminadas.js';
import { expandir, resumir, avanceTarea, etapaDe } from '../../app/pauta.js';

export async function exportar(req, env) {
  if (!env.EXPORT_TOKEN || env.EXPORT_TOKEN.length < 32) return respuesta({ error: 'sin-conexion' }, 503);
  const m = /^Bearer (\S{1,200})$/.exec(req.headers.get('authorization') || '');
  if (!m || !iguales(await sha256(m[1]), await sha256(env.EXPORT_TOKEN))) return respuesta({ error: 'token' }, 401);

  const [pautas, jornadas] = await env.DB.batch([
    env.DB.prepare(`SELECT p.clave, COALESCE(k.req, p.req) AS req, COALESCE(k.titulo, p.titulo) AS titulo, p.lugar, p.estado, p.publicado,
        c.contrato, c.mes, CASE WHEN k.clave IS NULL THEN '' ELSE p.titulo END AS ciclo,
        json_extract(f.propios, '$.numero') AS numero, json_extract(f.quempin, '$.numero') AS deQuempin, f.req AS fichaReq,
        json_extract(f.propios, '$.factura') AS factura
      FROM pautas p LEFT JOIN ciclos c ON c.clave = p.clave LEFT JOIN pautas k ON k.clave = c.contrato LEFT JOIN fichas f ON f.clave = p.clave
      WHERE p.publicado IS NOT NULL AND p.clave NOT IN (SELECT clave FROM contratos) AND ${VIGENTE} ORDER BY p.clave`),
    // Quién estuvo cada día: por sus fotos o por su reporte.
    env.DB.prepare(`SELECT clave, visita, autor AS por, 0 AS reporto FROM fotos
      UNION SELECT clave, visita, por, 1 FROM eventos WHERE tipo = 'reporte' ORDER BY 1, 2, 3, 4`),
  ]);
  const avance = await avances(env);
  const dias = new Map();
  for (const j of jornadas.results) {
    if (!dias.has(j.clave)) dias.set(j.clave, new Map());
    const d = dias.get(j.clave);
    if (!d.has(j.visita)) d.set(j.visita, { fecha: j.visita, personas: [], reportaron: [] });
    const x = d.get(j.visita);
    if (!x.personas.includes(j.por)) x.personas.push(j.por);
    if (j.reporto) x.reportaron.push(j.por);
  }

  const proyectos = pautas.results.map((p) => {
    const a = avance(p.clave);
    const r = resumir(expandir(JSON.parse(p.publicado)), (id) => avanceTarea(a, id));
    const factura = p.factura || '';
    return {
      clave: p.clave,
      req: p.req || '',
      titulo: p.titulo,
      lugar: p.lugar,
      contrato: p.contrato || '',
      ciclo: p.ciclo,
      mes: p.mes || '',
      etapa: etapaDe({ estado: p.estado, avance: a, informe: { factura } }, r),
      avance: r.porcentaje,
      tareas: { total: r.total, realizadas: r.realizadas, noAplican: r.noAplica, porRevisar: r.porRevisar, porCorregir: r.porCorregir, aprobadas: r.aprobadas },
      fotos: r.fotos,
      jornadas: [...(dias.get(p.clave) || new Map()).values()],
      informe: { numero: p.numero || (!p.contrato && p.fichaReq === p.req && p.deQuempin) || '', entregado: a.entrega ? a.entrega.t : '', factura },
    };
  });
  return respuesta({ version: 1, url: env.OFICINA_URL || '', proyectos });
}
