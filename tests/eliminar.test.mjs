// Eliminar un proyecto desde la oficina y recuperarlo (servicio/src/eliminadas.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './apoyo.mjs';

const uuid = (n) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const ruta = (clave) => `/api/pautas/${encodeURIComponent(clave)}`;
const contenido = { grupos: [{ id: 'grupoa1', nombre: 'Sala', tareas: [{ id: 'tareaa1', nombre: 'Quemador' }] }] };
const TOKEN = 'x'.repeat(40);

async function conObra() {
  const m = await montar();
  m.env.EXPORT_TOKEN = TOKEN;
  const accion = async (clave, que) => m.pedir('ip', 'POST', `${ruta(clave)}/${que}`, { version: (await m.pedir('ip', 'GET', ruta(clave))).pauta.version });
  const crear = async (titulo, req, mas = {}) => (await m.pedir('ip', 'POST', '/api/pautas', { titulo, req, contenido, ...mas })).pauta;
  const obra = await crear('Obra', '256');
  await accion(obra.clave, 'publicar');
  const lista = async () => { const r = await m.pedir('ip', 'GET', '/api/pautas'); return [r.pautas.map((p) => p.titulo).sort(), r.eliminadas.map((e) => e.titulo).sort()]; };
  const exporta = async () => (await m.pedir('ip', 'GET', '/api/export', undefined, { authorization: `Bearer ${TOKEN}` })).proyectos.map((p) => p.titulo);
  return { ...m, accion, crear, obra, lista, exporta };
}

test('eliminar saca el proyecto de todas partes, y recuperar lo devuelve con sus fotos', async () => {
  const m = await conObra();
  const { clave } = m.obra;
  await m.foto('tp', uuid(1), clave, 'tareaa1');
  assert.deepEqual(await m.exporta(), ['Obra']);
  assert.equal((await m.accion(clave, 'eliminar')).ok, true);
  assert.deepEqual(await m.lista(), [[], ['Obra']]);
  assert.deepEqual(await m.exporta(), []);
  assert.equal((await m.pedir('tp', 'GET', '/api/proyectos')).proyectos.length, 0);
  assert.equal((await m.pedir('ip', 'GET', ruta(clave))).estado, 404);
  assert.equal((await m.pedir('ip', 'PUT', ruta(clave), { version: 3, titulo: 'x', contenido })).estado, 404);
  assert.equal((await m.pedir('ip', 'PUT', `${ruta(clave)}/ficha`, { propios: { factura: '1' } })).estado, 404);
  assert.ok(!m.subidas.some((s) => s.startsWith('borrar')), 'SharePoint no se toca');
  // Lo que un celular tenía por subir no se pierde
  assert.equal((await m.foto('tp', uuid(2), clave, 'tareaa1')).archivo, 'nuevo');
  assert.equal((await m.pedir('ip', 'POST', `${ruta(clave)}/recuperar`)).ocupado, null);
  assert.deepEqual(await m.lista(), [['Obra'], []]);
  const { pauta } = await m.pedir('ip', 'GET', ruta(clave));
  assert.deepEqual([pauta.req, pauta.estado, pauta.avance.tareas.tareaa1.fotos], ['256', 'publicada', 2]);
});

test('un técnico no elimina ni recupera, y con otra versión no se elimina', async () => {
  const m = await conObra();
  for (const que of ['eliminar', 'recuperar']) assert.equal((await m.pedir('tp', 'POST', `${ruta(m.obra.clave)}/${que}`, { version: 2 })).estado, 403);
  assert.equal((await m.pedir('ip', 'POST', `${ruta(m.obra.clave)}/eliminar`, { version: 1 })).error, 'version');
  assert.equal((await m.pedir('ip', 'POST', `${ruta(m.obra.clave)}/recuperar`)).estado, 404);
  assert.deepEqual(await m.lista(), [['Obra'], []]);
});

test('el N° queda libre, y el recuperado no se lo quita a quien lo tomó', async () => {
  const m = await conObra();
  await m.accion(m.obra.clave, 'eliminar');
  const nueva = await m.crear('Obra nueva', '256');
  assert.match(nueva.clave, /^pau:/);
  assert.equal(nueva.avance.sinItem, 0);
  assert.deepEqual((await m.pedir('ip', 'POST', `${ruta(m.obra.clave)}/recuperar`)).ocupado, { req: '256', titulo: 'Obra nueva' });
  assert.equal((await m.pedir('ip', 'GET', ruta(m.obra.clave))).pauta.req, null);
  assert.equal((await m.pedir('ip', 'GET', ruta(nueva.clave))).pauta.req, '256');
});

test('un informe entregado no se elimina, tampoco con su contrato', async () => {
  const m = await conObra();
  await m.accion(m.obra.clave, 'entregar');
  assert.equal((await m.accion(m.obra.clave, 'eliminar')).error, 'entregada');
  await m.accion(m.obra.clave, 'reabrir');
  assert.equal((await m.accion(m.obra.clave, 'eliminar')).ok, true);
  const k = await m.crear('Contrato', '700', { contrato: true });
  const { pauta: c } = await m.pedir('ip', 'POST', `${ruta(k.clave)}/ciclos`, { nombre: 'Marzo', mes: '2027-03', tareas: ['tareaa1'] });
  await m.accion(c.clave, 'publicar');
  await m.accion(c.clave, 'entregar');
  assert.equal((await m.accion(k.clave, 'eliminar')).error, 'entregada');
});

test('un contrato se va y vuelve con sus ciclos, menos el que ya estaba eliminado', async () => {
  const m = await conObra();
  const k = await m.crear('Contrato', '700', { contrato: true });
  const ciclo = async (nombre, mes) => (await m.pedir('ip', 'POST', `${ruta(k.clave)}/ciclos`, { nombre, mes, tareas: ['tareaa1'] })).pauta;
  const marzo = await ciclo('Marzo', '2027-03');
  await ciclo('Abril', '2027-04');
  await m.accion(marzo.clave, 'eliminar');
  assert.ok((await ciclo('Marzo', '2027-03')).clave, 'el nombre de un ciclo eliminado se puede usar');
  await m.accion(k.clave, 'eliminar');
  assert.deepEqual(await m.lista(), [['Obra'], ['Contrato', 'Marzo']]);
  assert.equal((await m.pedir('ip', 'POST', `${ruta(marzo.clave)}/recuperar`)).error, 'contrato-eliminado');
  assert.equal((await m.pedir('ip', 'POST', `${ruta(k.clave)}/recuperar`)).ok, true);
  assert.deepEqual(await m.lista(), [['Abril', 'Contrato', 'Marzo', 'Obra'], ['Marzo']]);
});
