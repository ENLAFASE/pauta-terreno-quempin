// Preinforme en Word (.docx) con las partidas aprobadas. Sigue el formato del Informe General de
// QUEMPIN (encabezado, tablas, numeración), pero se arma desde cero: la plantilla oficial trae
// datos de un cliente y este repo es público. Funciona igual en el navegador y en Node (tests).

import { avanceTarea, revisionDe, fechaCorta } from '../pauta.js';

const MOMENTO = { antes: 'Antes', durante: 'Durante', despues: 'Después' };
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// ---------- Datos del requerimiento ----------

export const TIPOS_INFORME = ['Informe general', 'Informe técnico de mantenimiento preventivo', 'Informe técnico de mantenimiento correctivo'];
// Los mismos nombres que CAMPOS_FICHA del servicio (lo revisa un test).
export const CAMPOS_FICHA = [['tipo', 'Tipo de informe'], ['licitacion', 'ID de licitación, si tiene'], ['referencia', 'Referencia del servicio'],
  ['cliente', 'Nombre o razón social'], ['rut', 'RUT del cliente'], ['direccion', 'Dirección'], ['contacto', 'Contacto'],
  ['alcance', 'Alcance según contrato (opcional)'], ['equipos', 'Equipos, uno por línea']];
// Propios de cada informe: un ciclo no los hereda del contrato. La factura no va en el Word.
export const CAMPOS_INFORME = [['numero', 'N° Doc.'], ['rev', 'Revisión'], ['fecha', 'Fecha del informe'], ['autor', 'Autor (iniciales)'],
  ['factura', 'N° de factura (control interno)'], ['mantenimiento', 'Tipo de mantenimiento'], ['observaciones', 'Observaciones y recomendaciones']];

export const TIPOS_MANTENIMIENTO = { P: 'Preventivo', C: 'Correctivo', 'Asistencia técnica': 'Asistencia técnica', 'P + Asistencia técnica': 'Preventivo y asistencia técnica', 'C + Asistencia técnica': 'Correctivo y asistencia técnica' };
export const ESTADOS_EQUIPO = { operativo: 'Operativo', inconveniente: 'Con inconveniente', 'no-incluido': 'No incluido en este informe' };

// «M1 = Marmita 1» → { codigo, nombre }. Sin código recibe uno libre (E1, E2…), que queda escrito al guardar.
export function leerEquipos(texto) {
  const filas = String(texto || '').split(/\r?\n/).map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean).map((l) => {
    const m = /^([A-Za-z0-9]{1,6})\s*(?:=|:|\s[-–])\s*(.+)$/.exec(l);
    return m ? { codigo: m[1].toUpperCase(), nombre: m[2] } : { codigo: '', nombre: l };
  });
  const usados = new Set();
  for (const f of filas) if (f.codigo && !usados.has(f.codigo)) usados.add(f.codigo); else f.codigo = '';
  let n = 0;
  for (const f of filas) if (!f.codigo) { do n++; while (usados.has(`E${n}`)); f.codigo = `E${n}`; usados.add(f.codigo); }
  return filas;
}
export const escribirEquipos = (equipos) => equipos.map((e) => `${e.codigo} = ${e.nombre}`).join('\n');

// Lo que se ve en la columna «Observaciones» del historial.
export function resumenEstados(equipos, estados) {
  const vistos = equipos.filter((e) => ['operativo', 'inconveniente'].includes(estados[e.codigo]?.estado));
  const notas = vistos.filter((e) => estados[e.codigo].obs || estados[e.codigo].estado === 'inconveniente')
    .map((e) => `${e.codigo}: ${estados[e.codigo].obs || 'Con inconveniente.'}`);
  if (notas.length) return notas.join('\n');
  return !vistos.length ? '' : vistos.length === equipos.length ? 'Todos los equipos operativos.' : 'Equipos revisados operativos.';
}

// Lo escrito por un ingeniero manda sobre lo que vino de Quempin o del contrato. «pendientes» es lo que aún no se guarda;
// un campo borrado (vacío) vuelve a ese dato.
export function datosDeFicha(ficha, pendientes = {}) {
  const d = {};
  for (const [campo] of [...CAMPOS_FICHA, ...CAMPOS_INFORME]) {
    d[campo] = (campo in pendientes ? pendientes[campo] : ficha.propios[campo]) || ficha.base[campo] || '';
  }
  d.estados = { ...ficha.propios.estados };
  for (const [codigo, e] of Object.entries(pendientes.estados || {})) d.estados[codigo] = { ...d.estados[codigo], ...e };
  return d;
}

// ---------- Qué entra ----------

// Antes a la izquierda y después a la derecha, como en los informes de hoy. Las demás van en orden.
export function parear(fotos) {
  const de = (m) => fotos.filter((f) => f.momento === m);
  const [antes, despues] = [de('antes'), de('despues')];
  const n = Math.min(antes.length, despues.length);
  const pares = antes.slice(0, n).map((f, i) => [f, despues[i]]);
  const usadas = new Set(pares.flat());
  const resto = fotos.filter((f) => !usadas.has(f));
  for (let i = 0; i < resto.length; i += 2) pares.push(resto.slice(i, i + 2));
  return pares;
}

// Solo lo aprobado, y sin las fotos rechazadas. Lo demás se devuelve en «fuera», para avisar.
// Las jornadas reúnen a todos los que trabajaron cada día: sus fotos aprobadas y sus reportes.
function armarJornadas(incluidas, fotos, eventos, numeros) {
  const dias = new Map();
  const de = (visita) => {
    if (!dias.has(visita)) dias.set(visita, { visita, quienes: new Set(), partidas: new Set(), notas: [], sinReporte: [] });
    return dias.get(visita);
  };
  for (const f of incluidas) {
    de(f.visita).quienes.add(f.autor);
    de(f.visita).partidas.add(numeros.get(f.tarea));
  }
  const reportes = new Map(); // vale el último de cada persona y día
  for (const e of eventos) if (e.tipo === 'reporte') reportes.set(`${e.visita} ${e.por}`, e);
  for (const e of reportes.values()) {
    de(e.visita).quienes.add(e.por);
    if (e.nota) de(e.visita).notas.push({ por: e.por, nota: e.nota });
  }
  const pendientes = new Set(fotos.map((f) => `${f.visita} ${f.autor}`).filter((k) => !reportes.has(k)));
  const orden = (a, b) => a.localeCompare(b, 'es', { numeric: true });
  return {
    jornadas: [...dias.values()].sort((a, b) => orden(a.visita, b.visita)).map((j) => ({ ...j, quienes: [...j.quienes].filter(Boolean).sort(orden), partidas: [...j.partidas].sort(orden) })),
    sinReporte: [...pendientes].sort(orden).map((k) => ({ visita: k.slice(0, 10), por: k.slice(11) })),
  };
}

// Con varias unidades la lista es larga: «U1: 1.1, 1.2; U2: 1.1».
export function textoPartidas(partidas) {
  const porUnidad = new Map();
  for (const x of partidas) {
    const [n, u = ''] = x.split(' ').reverse();
    porUnidad.set(u, [...(porUnidad.get(u) || []), n]);
  }
  return [...porUnidad].map(([u, ns]) => `${u ? `${u}: ` : ''}${ns.join(', ')}`).join('; ');
}

// «grupos» son los desplegados por expandir(): con número y, si corresponde, uno por unidad.
export function armarInforme(grupos, avance, fotos, eventos = []) {
  const fuera = [];
  const lista = grupos.map((g, i) => {
    const r = { numero: g.numero || String(i + 1), nombre: g.nombre, aprobadas: 0, total: 0, tareas: [] };
    for (const [k, t] of g.tareas.entries()) {
      const a = avanceTarea(avance, t.id);
      const revision = revisionDe(a);
      const numero = t.numero || `${i + 1}.${k + 1}`;
      const suyas = fotos.filter((f) => f.tarea === t.id && !f.rechazo);
      const aprobada = revision === 'aprobada';
      const noAplica = a.estado === 'no-aplica';
      if (!(aprobada && noAplica)) r.total++;
      if (!aprobada) {
        fuera.push({ numero, nombre: t.nombre, motivo: { rechazada: 'por corregir', 'por-revisar': 'por revisar' }[revision] || (suyas.length ? 'en curso' : 'pendiente') });
        continue;
      }
      if (!noAplica) r.aprobadas++;
      r.tareas.push({
        numero,
        nombre: t.nombre,
        cantidad: t.cantidad,
        noAplica,
        descripcion: [...new Set(suyas.map((f) => (f.comentario || '').trim()).filter(Boolean))].join('\n'),
        observacion: noAplica ? `No aplica: ${a.motivo}` : 'Realizado',
        pares: parear(suyas),
      });
    }
    return r;
  });
  const total = lista.reduce((n, g) => n + g.total, 0);
  const aprobadas = lista.reduce((n, g) => n + g.aprobadas, 0);
  const partidas = lista.reduce((n, g) => n + g.tareas.length, 0);
  const incluidas = lista.flatMap((g) => g.tareas.flatMap((t) => t.pares.flat()));
  const numeros = new Map(grupos.flatMap((g, i) => g.tareas.map((t, k) => [t.id, t.numero || `${i + 1}.${k + 1}`])));
  return { grupos: lista, total, aprobadas, partidas, fotos: incluidas, fuera, ...armarJornadas(incluidas, fotos, eventos, numeros) };
}

// ---------- Piezas de Word ----------

const x = (s) => String(s ?? '')
  // Un carácter de control pegado desde otro programa deja el Word ilegible.
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function corrida(texto, { negrita, cursiva, tam, color, pendiente } = {}) {
  const rpr = `${negrita ? '<w:b/>' : ''}${cursiva ? '<w:i/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}${tam ? `<w:sz w:val="${tam}"/>` : ''}${pendiente ? '<w:highlight w:val="yellow"/>' : ''}`;
  return String(texto ?? '').split(/\r?\n/).map((l, i) => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${x(l)}</w:t></w:r>`).join('');
}

function parrafo(contenido, { estilo, alinear, antes, despues, conSiguiente } = {}) {
  const ppr = `${estilo ? `<w:pStyle w:val="${estilo}"/>` : ''}${conSiguiente ? '<w:keepNext/>' : ''}${antes || despues ? `<w:spacing w:before="${antes || 0}" w:after="${despues || 0}"/>` : ''}${alinear ? `<w:jc w:val="${alinear}"/>` : ''}`;
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${contenido}</w:p>`;
}
const p = (texto, o = {}) => parrafo(corrida(texto, o), o);
// Un párrafo por línea: un salto dentro de texto justificado separa las palabras a lo ancho.
const lineas = (t) => String(t).trim().split(/\r?\n/).map((l) => p(l));
const vacio = () => '<w:p/>';
const salto = () => '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

// Lo que falta va en amarillo: se ve de inmediato qué completar en Word.
const oFalta = (texto, falta, o = {}) => (String(texto || '').trim() ? corrida(texto, o) : corrida(`[${falta}]`, { ...o, pendiente: true }));

function celda(contenido, { ancho, fondo, une, filas, vertical = 'top' } = {}) {
  return `<w:tc><w:tcPr><w:tcW w:w="${ancho}" w:type="dxa"/>${une ? `<w:gridSpan w:val="${une}"/>` : ''}${filas ? `<w:vMerge${filas === 'inicio' ? ' w:val="restart"' : ''}/>` : ''}${fondo ? `<w:shd w:val="clear" w:color="auto" w:fill="${fondo}"/>` : ''}<w:vAlign w:val="${vertical}"/></w:tcPr>${contenido}</w:tc>`;
}
function fila(celdas, { titulo, entera } = {}) {
  return `<w:tr>${titulo || entera ? `<w:trPr>${entera ? '<w:cantSplit/>' : ''}${titulo ? '<w:tblHeader/>' : ''}</w:trPr>` : ''}${celdas.join('')}</w:tr>`;
}
function tabla(anchos, filas, bordes = true) {
  const lados = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
  return `<w:tbl><w:tblPr><w:tblW w:w="${anchos.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${bordes ? `<w:tblBorders>${lados.map((l) => `<w:${l} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</w:tblBorders>` : ''}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${anchos.map((a) => `<w:gridCol w:w="${a}"/>`).join('')}</w:tblGrid>${filas.join('')}</w:tbl>`;
}

const GRIS = 'F1F1F1';
const VERDE = 'E1EED9';
const cab = (texto, ancho, o = {}) => celda(p(texto, { negrita: true, alinear: 'center' }), { ancho, fondo: GRIS, vertical: 'center', ...o });

function fichas(filas) {
  return tabla([2900, 7180], filas.map(([nombre, valor, falta]) => fila([
    celda(p(nombre, { negrita: true, alinear: 'left' }), { ancho: 2900, fondo: GRIS }),
    celda(parrafo(oFalta(valor, falta || 'Completar'), { alinear: 'left' }), { ancho: 7180 }),
  ])));
}

const EMU = 360000; // por centímetro
function imagen(rid, n, { ancho, alto }, maxAncho, maxAlto, nombre) {
  const escala = Math.min(maxAncho / ancho, maxAlto / alto);
  const [cx, cy] = [Math.round(ancho * escala * EMU), Math.round(alto * escala * EMU)];
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Imagen ${n}" descr="${x(nombre)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Imagen ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

// El tamaño va también en el código del campo: Word lo toma de ahí al actualizarlo.
const campo = (instruccion, muestra, o = {}) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r>${o.tam ? `<w:rPr><w:sz w:val="${o.tam}"/></w:rPr>` : ''}<w:instrText xml:space="preserve"> ${instruccion} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${corrida(muestra, o)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;

// ---------- El documento ----------

const porciento = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : 'N/A'); // un grupo donde nada aplicaba
// «07-10-2026», o «del 03-03-2027 al 07-03-2027 (4 jornadas)».
export function fechasDe(jornadas) {
  if (jornadas.length < 2) return jornadas.length ? fechaCorta(jornadas[0].visita) : '';
  return `Del ${fechaCorta(jornadas[0].visita)} al ${fechaCorta(jornadas.at(-1).visita)} (${jornadas.length} jornadas)`;
}
const mesDe = (iso) => `${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;

function cuerpo(informe, d, titulo, fotoXml) {
  const { grupos } = informe;
  const conTareas = grupos.filter((g) => g.tareas.length);
  const h1 = (t) => p(t.toUpperCase(), { estilo: 'Titulo1' });
  const h2 = (t) => p(t.toUpperCase(), { estilo: 'Titulo2' });
  const num = (t, ancho, o = {}) => celda(p(t, { alinear: 'right', negrita: o.negrita }), { ancho, ...o });
  const A = [700, 3980, 1350, 1350, 1350, 1350];
  const D = [700, 2900, 800, 3680, 2000];
  const F = [2200, 3940, 3940];
  const J = [1500, 5080, 3500];

  const portada = [
    p('QUEMPIN SPA', { negrita: true, tam: 28, alinear: 'center', antes: 200 }),
    p(d.tipo.toUpperCase(), { negrita: true, tam: 28, alinear: 'center', antes: 2600 }),
    p(`“${titulo.toUpperCase()}”`, { negrita: true, tam: 28, alinear: 'center', antes: 400 }),
    d.ciclo ? p(d.ciclo.toUpperCase(), { negrita: true, tam: 28, alinear: 'center', antes: 200 }) : '',
    d.licitacion ? p(`ID: ${d.licitacion}`, { negrita: true, tam: 28, alinear: 'center', antes: 500 }) : '',
    p(mesDe(informe.jornadas.length ? informe.jornadas.at(-1).visita : d.fecha), { negrita: true, alinear: 'center', antes: 4200 }),
    salto(),
    p('ÍNDICE', { negrita: true, tam: 28, alinear: 'left', despues: 120 }),
    parrafo(campo('TOC \\o "1-2" \\h \\z \\u', 'Clic derecho aquí y «Actualizar campos» para crear el índice.', { pendiente: true })),
    salto(),
  ];

  const datos = [
    h1('Datos del cliente'),
    fichas([['Nombre o Razón Social', d.cliente], ['RUT', d.rut], ['Dirección', d.direccion], ['Contacto', d.contacto],
      ['Referencia del servicio', d.referencia || titulo], ...(d.ciclo ? [['Ciclo del contrato', d.ciclo]] : []), ['Fecha de servicio', fechasDe(informe.jornadas)]]),
    ...(d.alcance ? [h2('Alcance del servicio'), ...lineas(d.alcance)] : []),
    h1('Resumen'),
    h2('Avance general'),
    p(`El avance general se presenta como la suma de toda tarea desarrollada en un 100%, frente al total de tareas que ${d.ciclo ? 'corresponden a este ciclo del contrato' : 'requiere el servicio completo'}. A continuación, se presenta el avance individual por cada grupo de tareas:`, { despues: 160 }),
    tabla(A, [
      fila([cab('ID', A[0], { filas: 'inicio' }), cab('SERVICIO', A[1], { filas: 'inicio' }), cab('TAREAS', A[2] * 2, { une: 2 }), cab('AVANCE', A[2] * 2, { une: 2 })], { titulo: true }),
      fila([cab('', A[0], { filas: 'sigue' }), cab('', A[1], { filas: 'sigue' }), cab('REALIZADAS', A[2]), cab('TOTALES', A[3]), cab('INDIVIDUAL', A[4]), cab('GENERAL', A[5])], { titulo: true }),
      ...grupos.map((g) => fila([celda(p(g.numero, { negrita: true }), { ancho: A[0] }), celda(p(g.nombre, { alinear: 'left' }), { ancho: A[1] }),
        num(String(g.aprobadas), A[2]), num(String(g.total), A[3]), num(porciento(g.aprobadas, g.total), A[4]), num(porciento(g.aprobadas, informe.total), A[5])])),
      fila([celda(p('SERVICIO COMPLETO', { negrita: true }), { ancho: A[0] + A[1], une: 2, fondo: VERDE }),
        num(String(informe.aprobadas), A[2], { fondo: VERDE, negrita: true }), num(String(informe.total), A[3], { fondo: VERDE, negrita: true }),
        num(porciento(informe.aprobadas, informe.total), A[4] * 2, { une: 2, fondo: VERDE, negrita: true })]),
    ]),
    ...(informe.jornadas.length ? [h2('Trabajo en terreno'),
      tabla(J, [
        fila([cab('FECHA', J[0]), cab('PERSONAL', J[1]), cab('TAREAS', J[2])], { titulo: true }),
        ...informe.jornadas.map((j) => fila([celda(p(fechaCorta(j.visita), { alinear: 'left' }), { ancho: J[0] }),
          celda(p(j.quienes.map((q) => (d.personas && d.personas[q]) || q).join(', '), { alinear: 'left' }), { ancho: J[1] }),
          celda(p(textoPartidas(j.partidas) || '—', { alinear: 'left' }), { ancho: J[2] })], { entera: true })),
      ])] : []),
  ];

  const detalle = [
    h1('Detalle de tareas o servicios contratados'),
    ...conTareas.flatMap((g) => [
      h2(g.nombre),
      tabla([2900, 1400], [['Actividades realizadas', `${g.aprobadas} / ${g.total}`], ['Porcentaje de avance', porciento(g.aprobadas, g.total)]].map(([a, b]) => fila([
        celda(p(a, { negrita: true, conSiguiente: true }), { ancho: 2900, fondo: GRIS }), num(b, 1400)]))),
      parrafo('', { conSiguiente: true }),
      tabla(D, [
        fila([cab('ID', D[0]), cab('TAREA', D[1]), cab('UN', D[2]), cab('DESCRIPCIÓN', D[3]), cab('OBSERVACIONES', D[4])], { titulo: true }),
        ...g.tareas.map((t) => fila([
          celda(p(t.numero, { negrita: true }), { ancho: D[0] }), celda(p(t.nombre, { alinear: 'left' }), { ancho: D[1] }), celda(p(t.cantidad, { alinear: 'center' }), { ancho: D[2] }),
          celda(parrafo(t.noAplica ? corrida(t.descripcion || '—') : oFalta(t.descripcion, 'Describir lo realizado'), { alinear: 'left' }), { ancho: D[3] }), celda(p(t.observacion, { alinear: 'left' }), { ancho: D[4] }),
        ], { entera: true })),
      ]),
    ]),
  ];

  const E = [800, 3300, 1700, 4280];
  const equipos = leerEquipos(d.equipos);
  const estados = d.estados || {};
  const entregados = equipos.filter((e) => estados[e.codigo]?.estado !== 'no-incluido');
  const entrega = [
    h1('Desarrollo de tareas y/o servicios'),
    h2('Condiciones de entrega de artefactos y equipos'),
    p('A continuación, se detalla el estado en que se entregan los equipos y/o artefactos intervenidos durante el servicio:', { despues: 160 }),
    tabla(E, [
      fila([cab('ID', E[0]), cab('EQUIPO', E[1]), cab('ESTADO', E[2]), cab('OBSERVACIONES', E[3])], { titulo: true }),
      ...(entregados.length ? entregados.map((e) => {
        const { estado, obs } = estados[e.codigo] || {};
        return fila([celda(p(e.codigo, { negrita: true, alinear: 'left' }), { ancho: E[0] }), celda(p(e.nombre, { alinear: 'left' }), { ancho: E[1] }),
          celda(parrafo(oFalta(ESTADOS_EQUIPO[estado], 'Estado'), { alinear: 'left' }), { ancho: E[2] }),
          celda(parrafo(oFalta(obs || (estado === 'operativo' ? 'Sin observaciones.' : ''), 'Observación'), { alinear: 'left' }), { ancho: E[3] })], { entera: true });
      }) : [fila(['1', '[Equipo]', '[Operativo]', '[Sin observaciones]'].map((t, i) => celda(p(t, { pendiente: i > 0, alinear: 'left' }), { ancho: E[i] })))]),
    ]),
    ...historial(d, equipos),
  ];

  const conFotos = conTareas.map((g) => ({ ...g, tareas: g.tareas.filter((t) => t.pares.length) })).filter((g) => g.tareas.length);
  const registro = [
    h2('Descripción del servicio y registro fotográfico'),
    conFotos.length ? tabla(F, [
      fila([cab('Descripción', F[0]), cab('Registro fotográfico', F[1] + F[2], { une: 2 })], { titulo: true }),
      ...conFotos.flatMap((g) => [
        fila([celda(p(`${g.numero} ${g.nombre}`, { negrita: true, alinear: 'left', conSiguiente: true }), { ancho: 10080, une: 3, fondo: GRIS })], { entera: true }),
        ...g.tareas.flatMap((t) => t.pares.map((par, i) => fila([
          celda(p(`${t.numero} ${t.nombre}${i ? ' (continuación)' : ''}`, { alinear: 'left' }), { ancho: F[0] }),
          ...(par.length === 2 ? par.map((f, k) => celda(fotoXml(f, 6.5), { ancho: F[k + 1] })) : [celda(fotoXml(par[0], 13), { ancho: F[1] + F[2], une: 2 })]),
        ], { entera: true }))),
      ]),
    ]) : p('Las partidas aprobadas no tienen fotos.', { pendiente: true }),
  ];

  return [...portada, ...datos, ...detalle, ...entrega, ...registro,
    h1('Observaciones y recomendaciones'), ...(d.observaciones ? lineas(d.observaciones) : [parrafo(oFalta('', 'Completar o eliminar esta sección'))]),
    h1('Anexos'), p('[Certificados, análisis de gases y actas, si corresponde]', { pendiente: true }),
    vacio()].join('');
}

// Una fila por ciclo y una columna por equipo, con los colores que ya usan los informes de contrato.
const COLOR_ESTADO = { operativo: 'A6A6A6', inconveniente: 'FF0000' };
function historial(d, equipos) {
  if (!d.ciclo || !equipos.length || !(d.historial || []).length) return [];
  // El código no se parte en dos líneas; los equipos que no caben a lo ancho siguen en otra tabla.
  const ancho = Math.max(480, 220 + 130 * Math.max(...equipos.map((e) => e.codigo.length)));
  const caben = Math.floor(3850 / ancho);
  const partes = [];
  for (let i = 0; i < equipos.length; i += caben) partes.push(equipos.slice(i, i + caben));
  const muestra = (estado, texto) => fila([celda(p(texto, { alinear: 'left', conSiguiente: true }), { ancho: 3600 }),
    celda(p(estado === 'inconveniente' ? 'X' : '', { alinear: 'center', negrita: true, conSiguiente: true }), { ancho: 700, fondo: COLOR_ESTADO[estado] })]);
  return [
    p('HISTORIAL DE MANTENIMIENTO', { estilo: 'Titulo2' }),
    p('En la siguiente tabla se presenta el estado de los equipos al finalizar cada servicio y el historial de mantenciones del contrato (P: preventivo, C: correctivo). El guion indica un equipo no incluido o sin registro en ese servicio.', { despues: 120, conSiguiente: true }),
    tabla([3600, 700], [muestra('operativo', 'Equipo operativo'), muestra('inconveniente', 'Equipo con inconveniente')]),
    ...partes.flatMap((parte) => {
      const H = [1050, ...parte.map(() => ancho), 0, 1700, 1250];
      H[H.length - 3] = 10080 - H.reduce((a, b) => a + b, 0);
      const obs = H.length - 3;
      return [parrafo('', { conSiguiente: true }), tabla(H, [
        fila(['FECHA', ...parte.map((e) => e.codigo), 'OBSERVACIONES', 'MANTENIMIENTO', 'INFORME'].map((t, i) => cab(t, H[i])), { titulo: true }),
        ...d.historial.map((h) => fila([
          celda(p(h.fecha ? fechaCorta(h.fecha) : h.titulo, { alinear: 'left' }), { ancho: H[0] }),
          ...parte.map((e, i) => {
            const { estado } = h.estados[e.codigo] || {};
            return celda(p(estado === 'inconveniente' ? 'X' : estado === 'operativo' ? '' : '—', { alinear: 'center', negrita: true }), { ancho: H[i + 1], fondo: COLOR_ESTADO[estado], vertical: 'center' });
          }),
          celda(p(resumenEstados(parte, h.estados), { alinear: 'left' }), { ancho: H[obs] }),
          celda(parrafo(oFalta(h.mantenimiento, 'Tipo'), { alinear: 'center' }), { ancho: H[obs + 1] }),
          celda(parrafo(oFalta(h.numero, 'N°'), { alinear: 'left' }), { ancho: H[obs + 2] }),
        ], { entera: true })),
      ])];
    }),
  ];
}

// Los ciclos hasta este, con lo que se ve ahora en pantalla para el actual.
// El archivo lleva el nombre corto del Portal; el título del Word, el completo (Enzo y CM, 2026-12-30). Sin corto, el completo.
export function nombreArchivo({ numero, corto, titulo, ciclo, fecha }) {
  const nombre = [numero, (corto || titulo).slice(0, 80), ciclo].filter(Boolean).join(' ').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  return `Preinforme ${nombre} ${fecha}.docx`;
}

export function historialHasta(lista, clave, d, fecha, titulo) {
  const yo = { clave, titulo, fecha: fecha || null, estados: d.estados, numero: d.numero, mantenimiento: d.mantenimiento };
  const mes = (lista.find((h) => h.clave === clave) || {}).mes;
  const corte = fecha || mes || '9999';
  // Una fecha y un mes se comparan por lo que tienen en común.
  const antes = (h) => { const f = h.fecha || h.mes; const n = Math.min(f.length, corte.length); return f.slice(0, n) <= corte.slice(0, n); };
  return [...lista.filter((h) => h.clave !== clave && antes(h)), yo];
}

const ESPACIOS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relaciones = (rs) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rs.map(([id, tipo, destino]) => `<Relationship Id="${id}" Type="${REL}/${tipo}" Target="${destino}"/>`).join('')}</Relationships>`;

const titulo = (n, tam, antes) => `<w:style w:type="paragraph" w:styleId="Titulo${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:numPr><w:ilvl w:val="${n - 1}"/><w:numId w:val="1"/></w:numPr><w:spacing w:before="${antes}" w:after="160"/><w:jc w:val="left"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${tam}"/></w:rPr></w:style>`;
const indice = (n) => `<w:style w:type="paragraph" w:styleId="TDC${n}"><w:name w:val="toc ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="39"/><w:pPr><w:tabs><w:tab w:val="left" w:pos="${n * 560}"/><w:tab w:val="right" w:leader="dot" w:pos="10070"/></w:tabs><w:spacing w:after="80"/><w:ind w:left="${(n - 1) * 280}"/></w:pPr></w:style>`;
const ESTILOS = `${XML}<w:styles ${ESPACIOS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial Narrow" w:hAnsi="Arial Narrow" w:cs="Arial Narrow" w:eastAsia="Arial Narrow"/><w:sz w:val="20"/><w:lang w:val="es-CL"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="both"/></w:pPr></w:style>${titulo(1, 32, 400)}${titulo(2, 24, 280)}${indice(1)}${indice(2)}</w:styles>`;
const NUMERACION = `${XML}<w:numbering ${ESPACIOS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>${['%1', '%1.%2'].map((t, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="Titulo${i + 1}"/><w:lvlText w:val="${t}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${i ? 576 : 432}" w:hanging="${i ? 576 : 432}"/></w:pPr></w:lvl>`).join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

function encabezado(d, nombre, logo) {
  const G = [1629, 6322, 785, 1344];
  const chico = { tam: 16 };
  const lineas = [['N° Doc:', oFalta(d.numero, 'N°', chico)], ['Rev:', corrida(d.rev || '1', chico)],
    ['Página:', `${campo('PAGE', '1', chico)}${corrida(' de ', chico)}${campo('NUMPAGES', '1', chico)}`],
    ['Fecha:', corrida(fechaCorta(d.fecha), chico)], ['Autor:', corrida(d.autor, chico)]];
  const izquierda = { alinear: 'left' };
  return `${XML}<w:hdr ${ESPACIOS}>${tabla(G, lineas.map(([n, v], i) => fila([
    celda(i ? vacio() : parrafo(imagen('rId1', 1, logo, 2.3, 1.7, 'QUEMPIN'), izquierda), { ancho: G[0], filas: i ? 'sigue' : 'inicio' }),
    celda(i ? vacio() : p(d.tipo.toUpperCase(), { ...chico, alinear: 'center' }) + p(`“${nombre.toUpperCase()}”`, { ...chico, negrita: true, alinear: 'center' }) + (d.ciclo ? p(d.ciclo.toUpperCase(), { ...chico, alinear: 'center' }) : ''), { ancho: G[1], filas: i ? 'sigue' : 'inicio' }),
    celda(p(n, { ...chico, ...izquierda }), { ancho: G[2] }), celda(parrafo(v, izquierda), { ancho: G[3] }),
  ])), false)}${vacio()}</w:hdr>`;
}

// imagenes: Map id → { bytes, ancho, alto } en JPEG. Una que falta queda señalada, no se omite callada.
export function crearDocx(informe, d, nombre, imagenes, logo) {
  const rels = [['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'], ['rId3', 'header', 'header1.xml'], ['rId4', 'settings', 'settings.xml']];
  const medios = [];
  let n = 10;
  const fotoXml = (f, maxAncho) => {
    const img = imagenes.get(f.id);
    const pie = [MOMENTO[f.momento], fechaCorta(f.visita)].filter(Boolean).join(' · ') + (f.comentario ? `\n${f.comentario}` : '');
    const texto = p(pie, { alinear: 'center', tam: 18, cursiva: true, antes: 40, despues: 60 });
    if (!img) return p('[No se pudo cargar esta foto]', { pendiente: true, alinear: 'center' }) + texto;
    n++;
    rels.push([`rId${n}`, 'image', `media/foto${n}.jpg`]);
    medios.push([`word/media/foto${n}.jpg`, img.bytes]);
    return parrafo(imagen(`rId${n}`, n, img, maxAncho, 7.5, pie), { alinear: 'center', antes: 60, conSiguiente: true }) + texto;
  };
  const documento = `${XML}<w:document ${ESPACIOS}><w:body>${cuerpo(informe, d, nombre, fotoXml)}<w:sectPr><w:headerReference w:type="default" r:id="rId3"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1080" w:bottom="1440" w:left="1080" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const tipo = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const partes = [['word/document.xml', `${tipo}.document.main+xml`], ['word/styles.xml', `${tipo}.styles+xml`], ['word/numbering.xml', `${tipo}.numbering+xml`],
    ['word/header1.xml', `${tipo}.header+xml`], ['word/settings.xml', `${tipo}.settings+xml`]];
  return zip([
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>${partes.map(([r, t]) => `<Override PartName="/${r}" ContentType="${t}"/>`).join('')}</Types>`],
    ['_rels/.rels', relaciones([['rId1', 'officeDocument', 'word/document.xml']])],
    ['word/document.xml', documento],
    ['word/_rels/document.xml.rels', relaciones(rels)],
    ['word/styles.xml', ESTILOS],
    ['word/numbering.xml', NUMERACION],
    ['word/settings.xml', `${XML}<w:settings ${ESPACIOS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`],
    ['word/header1.xml', encabezado(d, nombre, logo)],
    ['word/_rels/header1.xml.rels', relaciones([['rId1', 'image', 'media/logo.png']])],
    ['word/media/logo.png', logo.bytes],
    ...medios,
  ]);
}

// ---------- ZIP sin comprimir: lo que pesa son JPEG, que ya vienen comprimidos ----------

const TABLA_CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(archivos) {
  const codificar = new TextEncoder();
  const trozos = [];
  const central = [];
  let posicion = 0;
  const poner = (t) => { trozos.push(t); posicion += t.length; };
  for (const [ruta, contenido] of archivos) {
    const nombre = codificar.encode(ruta);
    const bytes = typeof contenido === 'string' ? codificar.encode(contenido) : contenido;
    // Desde «versión» hasta el largo del campo extra: igual en las dos cabeceras. 0x5C21 = 2026-01-01.
    const comun = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0x0800], [4, 0], [6, 0], [8, 0x5c21]].forEach(([d, v]) => comun.setUint16(d, v, true));
    comun.setUint32(10, crc32(bytes), true);
    comun.setUint32(14, bytes.length, true);
    comun.setUint32(18, bytes.length, true);
    comun.setUint16(22, nombre.length, true);
    const c = new Uint8Array(comun.buffer);
    const inicio = new Uint8Array(4);
    new DataView(inicio.buffer).setUint32(0, posicion, true);
    central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), c, new Uint8Array(10), inicio, nombre);
    poner(Uint8Array.of(0x50, 0x4b, 3, 4));
    poner(c);
    poner(nombre);
    poner(bytes);
  }
  const desde = posicion;
  central.forEach(poner);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, posicion - desde, true);
  fin.setUint32(16, desde, true);
  poner(new Uint8Array(fin.buffer));
  const todo = new Uint8Array(posicion);
  let i = 0;
  for (const t of trozos) { todo.set(t, i); i += t.length; }
  return todo;
}
