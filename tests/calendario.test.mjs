// El calendario de los contratos: qué semana se propone para cada tarea y qué pasa al cambiarla.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './apoyo.mjs';
import { lunesDe, mesDeSemana, semanasDelMes, proponer, visitasDe, tocanEnSemana, mover, normalizarPlan, inicioDe, esFecha } from '../app/oficina/calendario.js';

const tarea = (id, cada) => ({ id, nombre: id, ...(cada === undefined ? {} : { cada }) });
const contrato = (plan, ...tareas) => ({ estado: 'borrador', creado: '2027-03-10T12:00:00.000Z', contenido: { grupos: [{ id: 'grupoaaa', nombre: 'G', tareas }], ...(plan ? { plan } : {}) } });
const ciclo = (cuando, ids, mas = {}) => ({ mes: cuando.slice(0, 7), estado: 'publicada', avance: { tareas: {} }, ...mas,
  contenido: { grupos: [{ id: 'grupoaaa', nombre: 'G', tareas: ids.map((id) => tarea(id)) }], ...(cuando.length > 7 ? { semana: lunesDe(cuando) } : {}) } });
const semanas = (c, ciclos, hoy, hasta, id) => proponer(c, ciclos, hoy, hasta).filter((o) => !id || o.id === id).map((o) => o.semana);
const INICIO = { inicio: '2027-03-10' }; // miércoles; su lunes es el 8

test('semanas: el lunes, el mes en que cae el jueves y ninguna repetida en el año', () => {
  assert.equal(lunesDe('2027-03-10'), '2027-03-08');
  assert.equal(lunesDe('2027-03-14'), '2027-03-08');
  assert.equal(lunesDe('2027-03-08'), '2027-03-08');
  assert.equal(mesDeSemana('2027-03-29'), '2027-04');
  const todas = Array.from({ length: 12 }, (_, m) => semanasDelMes(`2027-${String(m + 1).padStart(2, '0')}`)).flat();
  assert.equal(todas.length, 52);
  assert.equal(new Set(todas).size, 52);
  assert.deepEqual([esFecha('2027-02-30'), esFecha('x'), esFecha('2028-02-29')], [false, false, true]);
});

test('desde marzo: el semestral cae en septiembre, el anual en marzo y el quincenal cada dos semanas', () => {
  const c = contrato(INICIO, tarea('semestral', 6), tarea('anualaaa', 12), tarea('quincenal', 's2'), tarea('siempreee', 0));
  const de = (id, hasta) => semanas(c, [], '2027-03-10', hasta, id);
  assert.deepEqual(de('semestral', '2028-04-01'), ['2027-03-08', '2027-09-06', '2028-03-06']);
  assert.deepEqual(de('anualaaa', '2028-04-01'), ['2027-03-08', '2028-03-06']);
  assert.deepEqual(de('quincenal', '2027-04-30'), ['2027-03-08', '2027-03-22', '2027-04-05', '2027-04-19']);
  assert.deepEqual(de('siempreee', '2028-04-01'), []);
  assert.equal(visitasDe(c, [], '2027-03-10', '2027-03-31')[0].tareas.length, 3, 'una sola visita por semana');
});

test('un 31 no se salta meses ni se corre después de febrero', () => {
  const c = contrato({ inicio: '2027-01-31' }, tarea('mensuall', 1));
  assert.deepEqual(semanas(c, [], '2027-01-31', '2027-05-31'), ['2027-01-25', '2027-02-22', '2027-03-29', '2027-04-26', '2027-05-31']);
});

test('un ciclo en su semana no mueve nada; hecho en otra, las siguientes se cuentan desde ahí', () => {
  const c = contrato(INICIO, tarea('semestral', 6));
  const primero = ciclo('2027-03-08', ['semestral']);
  assert.deepEqual(semanas(c, [primero], '2027-03-10', '2028-04-01'), ['2027-09-06', '2028-03-06']);
  assert.deepEqual(semanas(c, [primero, ciclo('2027-10-04', ['semestral'])], '2027-10-05', '2028-12-31'), ['2028-04-03', '2028-10-02']);
  // Cerrado sin hacerla: sigue tocando
  assert.deepEqual(semanas(c, [ciclo('2027-03-08', ['semestral'], { estado: 'cerrada' })], '2027-03-10', '2027-12-31'), ['2027-03-08', '2027-09-06']);
});

test('los ciclos de antes, solo con mes, también cuentan', () => {
  const c = contrato(INICIO, tarea('mensuall', 1));
  assert.deepEqual(semanas(c, [ciclo('2027-03', ['mensuall'])], '2027-03-20', '2027-05-31'), ['2027-04-05', '2027-05-10']);
  assert.equal(inicioDe(contrato(null, tarea('mensuall', 1)), [ciclo('2027-02', ['mensuall'])]), '2027-02-01');
  assert.equal(inicioDe(contrato(null), []), '2027-03-10');
});

test('lo atrasado aparece una vez, con lo último que se saltó', () => {
  const c = contrato(INICIO, tarea('mensuall', 1));
  const r = proponer(c, [], '2027-06-25', '2027-07-31');
  assert.deepEqual(r.map((o) => [o.semana, o.atrasada]), [['2027-06-07', true], ['2027-07-05', false]]);
  assert.deepEqual([...tocanEnSemana(c, [], '2027-06-21')], ['mensuall']);
  assert.deepEqual([...tocanEnSemana(c, [ciclo('2027-06-07', ['mensuall'])], '2027-06-21')], []);
});

test('mover una vez, mover las siguientes, omitir y volver a la propuesta', () => {
  const c = contrato(INICIO, tarea('trimestr', 3));
  const ver = (contenido) => semanas({ ...c, contenido }, [], '2027-03-10', '2027-12-31');
  assert.deepEqual(ver(c.contenido), ['2027-03-08', '2027-06-07', '2027-09-06', '2027-12-06']);
  const junio = proponer(c, [], '2027-03-10', '2027-12-31')[1];
  const una = mover(c.contenido, [junio], '2027-06-21');
  assert.deepEqual(ver(una), ['2027-03-08', '2027-06-21', '2027-09-06', '2027-12-06']);
  const sigue = mover(una, [junio], '2027-06-21', true);
  assert.equal(sigue.plan.cambios.length, 1);
  assert.deepEqual(ver(sigue), ['2027-03-08', '2027-06-21', '2027-09-20', '2027-12-20']);
  const omitida = mover(c.contenido, [junio], null);
  assert.deepEqual(proponer({ ...c, contenido: omitida }, [], '2027-03-10', '2027-12-31').map((o) => o.omitida), [false, true, false, false]);
  assert.deepEqual([...tocanEnSemana({ ...c, contenido: omitida }, [ciclo('2027-03-08', ['trimestr'])], '2027-06-07')], []);
  assert.deepEqual(ver(mover(sigue, [junio], junio.base)), ver(c.contenido));
  // Adelantar justo un período no puede dar vueltas
  assert.deepEqual(ver(mover(c.contenido, [junio], '2027-03-08', true)).slice(-2), ['2027-09-06', '2027-12-06']);
  // Hecha en la semana elegida: las siguientes no se corren
  assert.deepEqual(semanas({ ...c, contenido: una }, [ciclo('2027-03-08', ['trimestr']), ciclo('2027-06-21', ['trimestr'])], '2027-06-22', '2027-12-31'), ['2027-09-06', '2027-12-06']);
});

test('el plan que se guarda: solo campos conocidos y fechas de verdad', () => {
  assert.equal(normalizarPlan(null), null);
  assert.equal(normalizarPlan({ inicio: 'ayer', cambios: [{ t: 'x' }] }), null);
  assert.deepEqual(normalizarPlan({ inicio: '2027-03-10', otro: 1, cambios: [{ t: 'tareaaaa', de: '2027-06-09', a: null, sigue: true, z: 1 }, { t: 'tareaaaa', de: '2027-13-01', a: null }] }),
    { inicio: '2027-03-10', cambios: [{ t: 'tareaaaa', de: '2027-06-07', a: null }] });
});

test('en el servicio: el plan y las semanas se guardan, y un ciclo cambia de mes con su semana', async () => {
  const m = await montar();
  const contenido = { grupos: [{ id: 'grupoaaa', nombre: 'G', cada: 's2', tareas: [{ id: 'tareaaaa', nombre: 'T' }] }], plan: INICIO };
  const { pauta } = await m.pedir('ip', 'POST', '/api/pautas', { titulo: 'Contrato', lugar: '', contrato: true, contenido });
  assert.deepEqual([pauta.contenido.plan, pauta.contenido.grupos[0].cada], [INICIO, 's2']);
  assert.equal((await m.pedir('ip', 'GET', '/api/pautas')).calendario, true);
  const ruta = (c) => `/api/pautas/${encodeURIComponent(c)}`;
  const r = (await m.pedir('ip', 'POST', `${ruta(pauta.clave)}/ciclos`, { nombre: 'Uno', semana: '2027-03-31', tareas: ['tareaaaa'] })).pauta;
  assert.deepEqual([r.mes, r.contenido.semana, r.contenido.plan], ['2027-04', '2027-03-29', undefined]);
  const n = (await m.pedir('ip', 'PUT', ruta(r.clave), { version: r.version, titulo: r.titulo, lugar: '', contenido: { ...r.contenido, semana: '2027-05-10' } })).pauta;
  assert.deepEqual([n.mes, n.contenido.semana], ['2027-05', '2027-05-10']);
});
