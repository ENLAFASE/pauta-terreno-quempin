// Guardar el programa de un contrato: qué le llega al ciclo en curso.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cadaDe, cicloEnCurso, correrGrupo, correrTarea, llevarAlCiclo, moverTarea } from '../app/oficina/programa.js';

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

test('mover una tarea conserva cada cuánto se hace', () => {
  const p = [g('g1', [t('a'), t('b', 'b', { cada: 12 })], { cada: 3 }), g('g2', [t('c')], { cada: 1 })];
  assert.equal(moverTarea(p, 'a', 'g2', 1), true);
  assert.deepEqual(ids(p), [['g1', ['b']], ['g2', ['c', 'a']]]);
  assert.equal(cadaDe(p[1], p[1].tareas[1]), 3); // seguía al grupo trimestral
  moverTarea(p, 'b', 'g2', 0);
  assert.equal(p[1].tareas[0].cada, 12);
  const igual = [g('g1', [t('a')], { cada: 1 }), g('g2', [], { cada: 1 })];
  moverTarea(igual, 'a', 'g2', 0);
  assert.equal(igual[1].tareas[0].cada, undefined); // la misma periodicidad: sigue al grupo nuevo
});

test('subir y bajar pasa de un grupo al vecino y se detiene en los bordes', () => {
  const p = [g('g1', [t('a'), t('b')]), g('g2', [t('c')])];
  assert.equal(correrTarea(p, 'a', -1), false);
  correrTarea(p, 'a', 1);
  assert.deepEqual(ids(p), [['g1', ['b', 'a']], ['g2', ['c']]]);
  correrTarea(p, 'a', 1);
  assert.deepEqual(ids(p), [['g1', ['b']], ['g2', ['a', 'c']]]);
  correrTarea(p, 'a', -1);
  correrTarea(p, 'a', -1);
  assert.deepEqual(ids(p), [['g1', ['a', 'b']], ['g2', ['c']]]);
  assert.equal(correrTarea(p, 'c', 1), false);
});

test('soltar una tarea donde ya estaba no cambia nada', () => {
  const p = [g('g1', [t('a'), t('b'), t('c')])];
  assert.equal(moverTarea(p, 'b', 'g1', 1), false);
  assert.equal(moverTarea(p, 'b', 'g1', 2), false);
  assert.equal(moverTarea(p, 'a', 'g1', 3), true);
  assert.deepEqual(ids(p), [['g1', ['b', 'c', 'a']]]);
});

test('ordenar grupos', () => {
  const p = [g('g1', []), g('g2', [])];
  assert.equal(correrGrupo(p, 'g1', -1), false);
  assert.equal(correrGrupo(p, 'g1', 1), true);
  assert.deepEqual(ids(p), [['g2', []], ['g1', []]]);
});
