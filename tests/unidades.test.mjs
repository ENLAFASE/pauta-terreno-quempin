// Varias unidades de un mismo equipo: una pauta escrita una vez y repetida en cada unidad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './apoyo.mjs';
import { expandir, unidadesDe, copiarContenido, tareasQueTocan, resumir, avanceTarea } from '../app/pauta.js';
import { armarInforme, textoPartidas } from '../app/oficina/informe.js';
import { normalizarContenido } from '../servicio/src/pautas.js';

const uuid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const ruta = (clave) => `/api/pautas/${encodeURIComponent(clave)}`;
const contenido = (unidades = 3) => ({
  grupos: [
    { id: 'salaaaaa', nombre: 'Sala', tareas: [{ id: 'limpieza', nombre: 'Limpieza' }] },
    { id: 'diagnost', nombre: 'Diagnóstico', equipo: 'marmitaa', tareas: [{ id: 'revision', nombre: 'Revisión' }] },
    { id: 'cierreee', nombre: 'Cierre', equipo: 'marmitaa', tareas: [{ id: 'pruebaaa', nombre: 'Prueba' }] }],
  equipos: [{ id: 'marmitaa', nombre: 'Marmita', unidades }],
});

async function conPauta(unidades, extra = {}) {
  const m = await montar();
  let n = 500;
  const evento = (u, clave, e) => m.pedir(u, 'PUT', `/api/eventos/${uuid(++n)}`, { clave, t: new Date().toISOString(), ...e });
  const accion = async (clave, que) => { const { pauta: p } = await m.pedir('ip', 'GET', ruta(clave)); return m.pedir('ip', 'POST', `${ruta(clave)}/${que}`, { version: p.version }); };
  const { pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Ejemplo', req: '800', contenido: contenido(unidades), ...extra });
  const guardar = async (c) => { const { pauta: p } = await m.pedir('ip', 'GET', ruta(pauta.clave)); return m.pedir('ip', 'PUT', ruta(pauta.clave), { ...p, contenido: c }); };
  return { ...m, evento, accion, pauta, guardar };
}

test('se repiten por unidad, con un solo identificador para todos sus grupos', () => {
  const g = expandir(contenido(2), { 'marmitaa-2': { nombre: 'Cocina norte' } });
  assert.deepEqual(g.map((x) => [x.numero, x.nombre, x.tareas.map((t) => [t.id, t.numero])]), [
    ['1', 'Sala', [['limpieza', '1.1']]],
    ['U1 2', 'Marmita 1, sin identificar · Diagnóstico', [['revision', 'U1 2.1']]],
    ['U1 3', 'Marmita 1, sin identificar · Cierre', [['pruebaaa', 'U1 3.1']]],
    ['U2 2', 'Marmita Cocina norte · Diagnóstico', [['revision-2', 'U2 2.1']]],
    ['U2 3', 'Marmita Cocina norte · Cierre', [['pruebaaa-2', 'U2 3.1']]]]);
  const dos = { ...contenido(2), equipos: [...contenido(2).equipos, { id: 'hornoooo', nombre: 'Horno', unidades: 2 }] };
  assert.deepEqual(unidadesDe(dos).map((u) => u.codigo), ['A1', 'A2', 'B1', 'B2']);
});

test('la oficina guarda la cantidad; lo mal escrito se rechaza y lo que no se usa se quita', () => {
  assert.deepEqual(normalizarContenido(contenido(10)).contenido.equipos, [{ id: 'marmitaa', nombre: 'Marmita', unidades: 10 }]);
  for (const n of [1, 0, 101, 2.5, 'x']) assert.deepEqual(normalizarContenido(contenido(n)).errores, ['unidades'], String(n));
  const suelto = contenido(3);
  for (const g of suelto.grupos) delete g.equipo;
  assert.equal('equipos' in normalizarContenido(suelto).contenido, false);
  const largo = contenido(100);
  largo.grupos[1].tareas = Array.from({ length: 30 }, (_, i) => ({ id: `tarea${100 + i}`, nombre: 'x' }));
  assert.deepEqual(normalizarContenido(largo).errores, ['tareas']);
  largo.grupos[1].tareas[0].id = 'revision-2';
  assert.ok(normalizarContenido(largo).errores.includes('id'), 'el sufijo es de las unidades');
});

test('cada unidad lleva su avance, sus fotos y su identificador', async () => {
  const m = await conPauta(3);
  const { clave } = m.pauta;
  await m.accion(clave, 'publicar');
  assert.equal((await m.foto('tp', uuid(1), clave, 'revision-3')).estado, 200);
  await m.evento('tp', clave, { tipo: 'avance', tarea: 'revision-3', estado: 'realizada' });
  await m.evento('tp', clave, { tipo: 'unidad', unidad: 'marmitaa-3', nombre: '  Cocina   sur ' });
  const { proyectos: [p] } = await m.pedir('op', 'GET', '/api/proyectos');
  assert.deepEqual(p.avance.unidades, { 'marmitaa-3': { nombre: 'Cocina sur', por: 'TP' } });
  assert.deepEqual([p.avance.tareas['revision-3'].fotos, p.avance.tareas.revision], [1, undefined]);
  const r = resumir(expandir(p, p.avance.unidades), (id) => avanceTarea(p.avance, id));
  assert.deepEqual([r.total, r.realizadas], [7, 1]);
  assert.deepEqual((await m.evento('tp', clave, { tipo: 'unidad', unidad: 'marmitaa', nombre: 'x' })).errores, ['unidad']);
  assert.deepEqual((await m.evento('tp', clave, { tipo: 'unidad', unidad: 'marmitaa-1', nombre: ' ' })).errores, ['nombre']);
});

test('vale el último identificador escrito, aunque llegue antes, y queda fijo al entregar', async () => {
  const m = await conPauta(2);
  const { clave } = m.pauta;
  await m.accion(clave, 'publicar');
  await m.evento('tp', clave, { tipo: 'unidad', unidad: 'marmitaa-1', nombre: 'Nuevo', t: '2026-12-30T12:00:00.000Z' });
  await m.evento('op', clave, { tipo: 'unidad', unidad: 'marmitaa-1', nombre: 'Viejo', t: '2026-12-30T09:00:00.000Z' });
  assert.equal((await m.pedir('ip', 'GET', ruta(clave))).pauta.avance.unidades['marmitaa-1'].nombre, 'Nuevo');
  assert.equal((await m.accion(clave, 'entregar')).estado, 200);
  assert.equal((await m.evento('ip', clave, { tipo: 'unidad', unidad: 'marmitaa-1', nombre: 'Otro' })).error, 'entregada');
});

test('agregar unidades conserva lo hecho en la primera; no se quitan las que tienen evidencia', async () => {
  const m = await conPauta(3);
  const { clave } = m.pauta;
  await m.accion(clave, 'publicar');
  await m.foto('tp', uuid(1), clave, 'pruebaaa-2');
  const mal = await m.guardar(contenido(2)); // quita la 3, que no tiene nada
  assert.equal(mal.estado, 200);
  const sin = contenido(2);
  delete sin.equipos;
  for (const g of sin.grupos) delete g.equipo;
  const r = await m.guardar(sin);
  assert.deepEqual([r.error, r.tareas], ['con-evidencia', ['U2 3.1 Prueba']]);
  assert.equal((await m.guardar(contenido(5))).estado, 200);
});

test('en un contrato, las unidades se identifican una vez para todos los ciclos', async () => {
  const m = await conPauta(2, { contrato: true });
  const ciclo = async (nombre, mes, tareas) => (await m.pedir('ip', 'POST', `${ruta(m.pauta.clave)}/ciclos`, { nombre, mes, tareas })).pauta;
  const a = await ciclo('Marzo', '2027-03', ['revision', 'pruebaaa']);
  const b = await ciclo('Junio', '2027-06', ['revision']);
  const c = await ciclo('Sala', '2027-07', ['limpieza']);
  assert.deepEqual([a.contenido.equipos.length, b.contenido.equipos.length, 'equipos' in c.contenido], [1, 1, false]);
  await m.evento('tp', a.clave, { tipo: 'unidad', unidad: 'marmitaa-1', nombre: 'Norte' });
  const nombre = async (x) => (await m.pedir('ip', 'GET', ruta(x.clave))).pauta.avance.unidades['marmitaa-1']?.nombre;
  assert.equal(await nombre(b), 'Norte');
  await m.evento('tp', b.clave, { tipo: 'unidad', unidad: 'marmitaa-1', nombre: 'Norte 2', t: new Date(Date.now() + 1).toISOString() });
  assert.deepEqual([await nombre(a), await nombre(b)], ['Norte', 'Norte 2'], 'el ciclo ya hecho no cambia');
});

test('una tarea vuelve a tocar si faltó en alguna unidad', () => {
  const programa = contenido(2).grupos.map((g) => ({ ...g, cada: 12 }));
  const ciclo = (tareas) => [{ mes: '2027-03', estado: 'cerrada', contenido: contenido(2), avance: { tareas } }];
  const hecha = { fotos: 1, estado: 'realizada' };
  assert.equal(tareasQueTocan(programa, ciclo({ revision: hecha }), '2027-06').get('revision').toca, true);
  assert.equal(tareasQueTocan(programa, ciclo({ revision: hecha, 'revision-2': hecha }), '2027-06').get('revision').toca, false);
});

test('copiar una pauta copia sus unidades con ids nuevos', () => {
  const c = copiarContenido(contenido(4));
  assert.equal(c.equipos[0].unidades, 4);
  assert.notEqual(c.equipos[0].id, 'marmitaa');
  assert.deepEqual(c.grupos.map((g) => g.equipo), [undefined, c.equipos[0].id, c.equipos[0].id]);
});

test('el informe separa cada unidad y resume las tareas de la jornada', () => {
  const aprobada = { fotos: 1, estado: 'realizada', revision: { id: 'x', estado: 'aprobada', por: 'IP' } };
  const fotos = [{ id: 'f1', tarea: 'revision-2', visita: '2027-03-01', autor: 'TP', momento: '' }, { id: 'f2', tarea: 'pruebaaa-2', visita: '2027-03-01', autor: 'TP', momento: '' }];
  const i = armarInforme(expandir(contenido(2), { 'marmitaa-2': { nombre: 'Sur' } }), { tareas: { 'revision-2': aprobada, 'pruebaaa-2': aprobada } }, fotos);
  assert.deepEqual(i.grupos.map((g) => [g.numero, g.aprobadas, g.total]), [['1', 0, 1], ['U1 2', 0, 1], ['U1 3', 0, 1], ['U2 2', 1, 1], ['U2 3', 1, 1]]);
  assert.equal(i.grupos[3].nombre, 'Marmita Sur · Diagnóstico');
  assert.equal(textoPartidas(i.jornadas[0].partidas), 'U2: 2.1, 3.1');
  assert.equal(textoPartidas(['1.1', '1.2']), '1.1, 1.2');
});
