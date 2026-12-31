// El preinforme: qué entra, y que el .docx sea un archivo válido.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 as crcNode } from 'node:zlib';
import { armarInforme, parear, crearDocx, crc32 } from '../app/oficina/informe.js';

const foto = (id, tarea, momento = '', extra = {}) => ({ id, tarea, momento, comentario: '', visita: '2026-12-28', rechazo: null, ...extra });
const revision = (estado) => ({ id: 'r', estado, comentario: 'interno', por: 'IP' });
const grupos = [{ nombre: 'Sala', tareas: [{ id: 'a', nombre: 'Quemador <nuevo> & más', cantidad: '1 un.' }, { id: 'b', nombre: 'Gases' }, { id: 'c', nombre: 'Bomba' }] },
  { nombre: 'Red', tareas: [{ id: 'd', nombre: 'Purga' }, { id: 'e', nombre: 'Válvula' }] }];
const avance = { tareas: {
  a: { fotos: 2, estado: 'realizada', revision: revision('aprobada') },
  b: { fotos: 0, estado: 'no-aplica', motivo: 'Es eléctrica', revision: revision('aprobada') },
  c: { fotos: 1, estado: 'realizada' },
  d: { fotos: 1, estado: 'pendiente', revision: revision('rechazada') },
} };
const fotos = [foto('1', 'a', 'despues', { comentario: 'Limpio\u0002' }), foto('2', 'a', 'antes'), foto('3', 'a', 'antes', { rechazo: { por: 'IP' } }), foto('4', 'c'), foto('5', 'd')];

test('solo entra lo aprobado, sin fotos rechazadas, y lo demás se avisa', () => {
  const i = armarInforme(grupos, avance, fotos);
  assert.deepEqual([i.aprobadas, i.total, i.partidas], [1, 4, 2]); // lo que no aplica no cuenta en el total
  assert.deepEqual(i.fotos.map((f) => f.id), ['2', '1']); // antes a la izquierda
  assert.deepEqual(i.fuera.map((f) => [f.numero, f.motivo]), [['1.3', 'por revisar'], ['2.1', 'por corregir'], ['2.2', 'pendiente']]);
  assert.equal(i.grupos[0].tareas[1].observacion, 'No aplica: Es eléctrica');
});

test('parear: antes con después, y el resto en orden', () => {
  const ids = (l) => parear(l).map((p) => p.map((f) => f.id).join(''));
  assert.deepEqual(ids([foto('1', 'a', 'antes'), foto('2', 'a', 'antes'), foto('3', 'a', 'despues'), foto('4', 'a', 'durante')]), ['13', '24']);
  assert.deepEqual(ids([foto('1', 'a')]), ['1']);
  assert.deepEqual(ids([]), []);
});

test('el .docx tiene XML bien escapado, sin comentarios internos, y su ZIP cuadra', () => {
  const datos = { tipo: 'Informe general', fecha: '2026-12-29', autor: 'IP', observaciones: 'Línea 1\nLínea 2' };
  const bytes = crearDocx(armarInforme(grupos, avance, fotos), datos, 'Obra "X"', new Map([['1', { bytes: Uint8Array.of(255, 216, 255), ancho: 4, alto: 3 }]]), { bytes: Uint8Array.of(1, 2), ancho: 2, alto: 1 });
  const texto = new TextDecoder().decode(bytes);
  assert.match(texto, /Quemador &lt;nuevo&gt; &amp; más/);
  assert.match(texto, /No se pudo cargar esta foto/); // la foto 2 no llegó
  assert.doesNotMatch(texto, /interno|Limpio\u0002/);
  assert.equal(new DataView(bytes.buffer).getUint32(bytes.length - 22, true), 0x06054b50);
  const dato = new TextEncoder().encode('prueba ñ');
  assert.equal(crc32(dato), crcNode(dato));
});

test('el archivo lleva el nombre corto del Portal; sin él, el completo', async () => {
  const { nombreArchivo } = await import('../app/oficina/informe.js');
  const d = { numero: 'EJ-1/2', titulo: 'Mantención completa de la sala de calderas', ciclo: '', fecha: '2026-12-30' };
  assert.equal(nombreArchivo({ ...d, corto: 'Calderas: Liceo' }), 'Preinforme EJ-1 2 Calderas Liceo 2026-12-30.docx');
  assert.equal(nombreArchivo({ ...d, ciclo: 'Marzo 2027' }), 'Preinforme EJ-1 2 Mantención completa de la sala de calderas Marzo 2027 2026-12-30.docx');
});
