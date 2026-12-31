// Guardar el programa de un contrato: qué le llega al ciclo en curso.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cicloEnCurso, llevarAlCiclo } from '../app/oficina/programa.js';

const t = (id, nombre = id, mas = {}) => ({ id, nombre, cantidad: '', indicaciones: '', fotosMin: 1, ...mas });
const g = (id, tareas, mas = {}) => ({ id, nombre: id, ...mas, tareas });
const c = (grupos, equipos) => (equipos ? { grupos, equipos } : { grupos });
const ciclo = (grupos, mas = {}) => ({ estado: 'publicada', mes: '2027-03', creado: '1', contenido: c(grupos), avance: { tareas: {}, entrega: null }, ...mas });
const ids = (grupos) => grupos.map((x) => [x.id, x.tareas.map((y) => y.id)]);

test('lleva lo nuevo y lo corregido, sin la periodicidad', () => {
  const antes = c([g('g1', [t('a')], { cada: 3 })]);
  const despues = c([g('g1', [t('a', 'Limpiar'), t('b', 'b', { cada: 12 })], { cada: 3, nombre: 'Caldera' }), g('g2', [t('c')], { cada: 1 })]);
  const r = llevarAlCiclo(antes, despues, ciclo([g('g1', [t('a')])]));
  assert.equal(r.cambio, true);
  assert.deepEqual(r.contenido.grupos, [g('g1', [t('a', 'Limpiar'), t('b')], { nombre: 'Caldera' }), g('g2', [t('c')])]);
});

test('respeta lo ajustado en el ciclo y lo que se dejó fuera de él', () => {
  const antes = c([g('g1', [t('a'), t('b')])]);
  const despues = c([g('g1', [t('a', 'Otro'), t('b', 'Otro')])]);
  const r = llevarAlCiclo(antes, despues, ciclo([g('g1', [t('a', 'A mano'), t('x')])]));
  assert.equal(r.cambio, false);
  assert.deepEqual(ids(r.contenido.grupos), [['g1', ['a', 'x']]]);
});

test('quita lo que salió del programa, salvo con fotos o avances', () => {
  const antes = c([g('g1', [t('a'), t('b')]), g('g2', [t('c')])]);
  const k = ciclo(structuredClone(antes.grupos), { avance: { tareas: { 'b-3': { fotos: 1 } }, entrega: null } });
  assert.deepEqual(ids(llevarAlCiclo(antes, c([]), k).contenido.grupos), [['g1', ['b']]]);
  assert.deepEqual(ids(k.contenido.grupos), [['g1', ['a', 'b']], ['g2', ['c']]]); // no toca el original
});

test('el ciclo en curso es el más reciente abierto con tareas del programa', () => {
  const p = [g('g1', [t('a')])];
  const marzo = ciclo(p);
  const junio = ciclo(p, { mes: '2027-06' });
  const correctivo = ciclo([g('z', [t('z')])], { mes: '2027-07' });
  assert.equal(cicloEnCurso([marzo, junio, correctivo], c(p)), junio);
  assert.equal(cicloEnCurso([marzo, { ...junio, avance: { tareas: {}, entrega: { por: 'IP' } } }], c(p)), marzo);
  assert.equal(cicloEnCurso([{ ...marzo, estado: 'cerrada' }, correctivo], c(p)), null);
});

test('no adelanta un ciclo preparado si los técnicos ya ven otro', () => {
  const p = [g('g1', [t('a')])];
  const marzo = ciclo(p);
  const junio = ciclo(p, { mes: '2027-06', estado: 'borrador' });
  assert.equal(cicloEnCurso([junio, marzo], c(p)), marzo);
  assert.equal(cicloEnCurso([junio], c(p)), junio);
});

test('lleva las unidades de un equipo', () => {
  const antes = c([g('g1', [t('a')])]);
  const con = (n) => c([g('g1', [t('a')], { equipo: 'e1' })], [{ id: 'e1', nombre: 'Marmita', unidades: n }]);
  const r = llevarAlCiclo(antes, con(4), ciclo(antes.grupos));
  assert.deepEqual(r.contenido, con(4));
  assert.deepEqual(llevarAlCiclo(con(4), con(6), { ...ciclo([]), contenido: r.contenido }).contenido, con(6));
  assert.deepEqual(llevarAlCiclo(con(4), antes, { ...ciclo([]), contenido: r.contenido }).contenido, antes);
});
