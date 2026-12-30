// Lo que el procesador de Quempin se lleva para el Portal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { montar } from './apoyo.mjs';
import servicio from '../servicio/src/index.js';

const TOKEN = 'token-inventado-para-los-tests-0123456789';
const uuid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const G = { grupos: [{ id: 'grupoa1', nombre: 'G', tareas: [{ id: 'tareaa1', nombre: 'T' }, { id: 'tareaa2', nombre: 'U' }] }] };
// Lo justo de JSON Schema que usa docs/terreno.schema.json. También reclama lo que el esquema no nombra.
function errores(e, v, donde = '') {
  const tipo = Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;
  if ('const' in e) return v === e.const ? [] : [donde];
  if (e.enum) return e.enum.includes(v) ? [] : [donde];
  if (tipo !== e.type) return [donde];
  if (tipo === 'string') return v.length < (e.minLength || 0) || (e.pattern && !new RegExp(e.pattern).test(v)) ? [donde] : [];
  if (tipo === 'integer') return v < (e.minimum ?? -Infinity) || v > (e.maximum ?? Infinity) ? [donde] : [];
  if (tipo === 'array') return v.flatMap((x, i) => errores(e.items, x, `${donde}[${i}]`));
  return [...e.required.filter((k) => !(k in v)).map((k) => `${donde}.${k} falta`),
    ...Object.entries(v).flatMap(([k, x]) => (e.properties[k] ? errores(e.properties[k], x, `${donde}.${k}`) : [`${donde}.${k} sobra`]))];
}
const ESQUEMA = JSON.parse(readFileSync(new URL('../docs/terreno.schema.json', import.meta.url), 'utf8'));
const pedir = async (env, token = TOKEN) => { const r = await servicio.fetch(new Request('https://x/api/export', { headers: token ? { authorization: `Bearer ${token}` } : {} }), env); return { estado: r.status, texto: await r.text() }; };

test('sin token configurado o con otro token no entrega nada', async () => {
  const m = await montar();
  assert.equal((await pedir(m.env)).estado, 503);
  m.env.EXPORT_TOKEN = 'corto';
  assert.equal((await pedir(m.env, 'corto')).estado, 503);
  m.env.EXPORT_TOKEN = TOKEN;
  for (const t of ['', 'otro', 'token-de-prueba-de-ip', `${TOKEN}x`]) assert.equal((await pedir(m.env, t)).estado, 401);
  assert.equal((await pedir(m.env)).estado, 200);
  assert.equal((await m.pedir('ip', 'GET', '/api/export')).estado, 401); // ni con sesión de ingeniero
});

test('entrega avance, jornadas e informe; no borradores, programas ni datos del cliente', async () => {
  const m = await montar();
  Object.assign(m.env, { EXPORT_TOKEN: TOKEN, OFICINA_URL: 'https://x/oficina/' });
  const crear = (o) => m.pedir('ip', 'POST', '/api/pautas', { contenido: G, ...o });
  await crear({ titulo: 'Borrador', req: '1' });
  await crear({ titulo: 'Obra', lugar: 'Lugar', req: '2' });
  await m.pedir('ip', 'POST', '/api/pautas/req%3A2/publicar', { version: 1 });
  const { pauta: k } = await crear({ titulo: 'Contrato', req: '3', contrato: true });
  const { pauta: c } = await m.pedir('ip', 'POST', `/api/pautas/${encodeURIComponent(k.clave)}/ciclos`, { nombre: 'Marzo 2027', mes: '2027-03', tareas: ['tareaa1'] });
  await m.pedir('ip', 'POST', `/api/pautas/${encodeURIComponent(c.clave)}/publicar`, { version: c.version });
  await m.pedir('ip', 'PUT', '/api/pautas/req%3A2/ficha', { propios: { numero: 'D-1', factura: 'F-1', cliente: 'Cliente Secreto', rut: '99999999-9' } });
  await m.foto('op', uuid(1), 'req:2', 'tareaa1');
  const evento = (u, n, e) => m.pedir(u, 'PUT', `/api/eventos/${uuid(n)}`, { clave: 'req:2', t: new Date().toISOString(), ...e });
  await evento('tp', 2, { tipo: 'avance', tarea: 'tareaa1', estado: 'realizada' });
  await evento('tp', 3, { tipo: 'reporte', visita: '2026-12-28', nota: 'Comentario interno' });
  const { texto } = await pedir(m.env);
  assert.deepEqual(errores(ESQUEMA, JSON.parse(texto)), []);
  assert.deepEqual(errores(ESQUEMA, { version: 1, url: 'https://x', proyectos: [{ otro: 1 }] }).length, 14); // el revisor sí reclama
  const { proyectos, ...sobre } = JSON.parse(texto);
  assert.deepEqual(sobre, { version: 1, url: 'https://x/oficina/' });
  assert.deepEqual(proyectos.map((p) => [p.clave === c.clave || p.clave, p.req, p.titulo, p.contrato, p.ciclo, p.mes, p.etapa]), [
    [true, '3', 'Contrato', k.clave, 'Marzo 2027', '2027-03', 'terreno'], ['req:2', '2', 'Obra', '', '', '', 'por-revisar']]);
  const o = proyectos[1];
  assert.deepEqual([o.avance, o.tareas.total, o.tareas.realizadas, o.tareas.porRevisar, o.fotos], [50, 2, 1, 1, 1]);
  assert.deepEqual(o.jornadas, [{ fecha: '2026-12-28', personas: ['OP', 'TP'], reportaron: ['TP'] }]);
  assert.deepEqual(o.informe, { numero: 'D-1', entregado: '', factura: 'F-1' });
  assert.doesNotMatch(texto, /Secreto|99999999|Comentario interno|Borrador/);
  assert.equal((await pedir(m.env)).texto, texto); // sin cambios, idéntico
  const { pauta: obra } = await m.pedir('ip', 'GET', '/api/pautas/req%3A2');
  await m.pedir('ip', 'POST', '/api/pautas/req%3A2/entregar', { version: obra.version });
  assert.equal(JSON.parse((await pedir(m.env)).texto).proyectos[1].etapa, 'facturada');
});
