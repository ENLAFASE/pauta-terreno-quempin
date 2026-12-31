// Funciones de la pauta que comparten la app y la web de oficina (con tests en Node).

const LETRAS = 'abcdefghijkmnpqrstuvwxyz23456789';

// Id corto y fijo de un grupo o tarea. El número que se ve (1.1) sale de la posición.
export function nuevoIdTarea() {
  return [...crypto.getRandomValues(new Uint8Array(10))].map((b) => LETRAS[b % LETRAS.length]).join('');
}

export function tareaNueva(nombre = '', extra = {}) {
  return { id: nuevoIdTarea(), nombre, cantidad: '', indicaciones: '', fotosMin: 1, ...extra };
}

export function grupoNuevo(nombre = '', tareas = []) {
  return { id: nuevoIdTarea(), nombre, tareas };
}

// Copia de otra pauta o plantilla: ids nuevos, para que no comparta evidencia.
export function copiarGrupos(grupos) {
  // La periodicidad del grupo también se copia: sin ella, las tareas que la seguían quedaban «En todos los ciclos».
  return grupos.map((g) => ({
    ...grupoNuevo(g.nombre, g.tareas.map((t) => ({ ...tareaNueva(), ...t, id: nuevoIdTarea() }))),
    ...(g.cada === undefined ? {} : { cada: g.cada }),
  }));
}

// Lo mismo con sus equipos de varias unidades. Los identificadores de cada unidad no se copian: son del otro proyecto.
export function copiarContenido({ grupos, equipos = [] }) {
  const nuevos = new Map(equipos.map((e) => [e.id, { ...e, id: nuevoIdTarea() }]));
  return {
    grupos: copiarGrupos(grupos).map((g, i) => (nuevos.has(grupos[i].equipo) ? { ...g, equipo: nuevos.get(grupos[i].equipo).id } : g)),
    equipos: [...nuevos.values()],
  };
}

// ---------- Varias unidades de un mismo equipo ----------

// La oficina dice cuántas unidades hay («Marmita», 10) y qué grupos se repiten en cada una; el técnico
// identifica cada unidad en el celular. La pauta se guarda una sola vez y aquí se despliega. La unidad 1
// conserva el id de la tarea: si las unidades se agregan con el trabajo empezado, lo hecho queda en ella.
export const MAX_UNIDADES = 100;
const idEnUnidad = (id, n) => (n === 1 ? id : `${id}-${n}`);

// «nombres»: id de la unidad → { nombre }, de avance.unidades.
export function unidadesDe({ equipos = [] }, nombres = {}) {
  return equipos.flatMap((e, i) => {
    const letra = equipos.length > 1 ? String.fromCharCode(65 + i) : 'U';
    return Array.from({ length: e.unidades }, (_, k) => {
      const id = `${e.id}-${k + 1}`;
      const nombre = (nombres[id] && nombres[id].nombre) || '';
      return { id, equipo: e.id, n: k + 1, codigo: `${letra}${k + 1}`, nombreEquipo: e.nombre, nombre, etiqueta: nombre ? `${e.nombre} ${nombre}` : `${e.nombre} ${k + 1}, sin identificar` };
    });
  });
}

// Los grupos como se trabajan y se informan: numerados, y los de un equipo repetidos por unidad (U3 1.2).
export function expandir(contenido, nombres = {}) {
  const unidades = unidadesDe(contenido, nombres);
  const numerados = contenido.grupos.map((g, i) => ({ ...g, corto: g.nombre, numero: String(i + 1), tareas: g.tareas.map((t, k) => ({ ...t, numero: `${i + 1}.${k + 1}` })) }));
  const vistos = new Set();
  return numerados.flatMap((g) => {
    const suyas = g.equipo ? unidades.filter((u) => u.equipo === g.equipo) : [];
    if (!suyas.length) return [g];
    if (vistos.has(g.equipo)) return [];
    vistos.add(g.equipo);
    // Por unidad, no por grupo: así se trabaja en terreno y así se lee el informe.
    return suyas.flatMap((u) => numerados.filter((x) => x.equipo === g.equipo).map((x) => ({
      ...x,
      id: idEnUnidad(x.id, u.n),
      numero: `${u.codigo} ${x.numero}`,
      nombre: `${u.etiqueta} · ${x.corto}`,
      unidad: u,
      tareas: x.tareas.map((t) => ({ ...t, id: idEnUnidad(t.id, u.n), numero: `${u.codigo} ${t.numero}` })),
    })));
  });
}

// Lee una lista pegada desde Word, Excel o el Formulador:
//   «1 Sala de calderas» o una línea sin número → grupo
//   «1.1 Limpieza del quemador», «- Limpieza» o una línea con sangría → tarea
export function leerLista(texto) {
  const grupos = [];
  const lineas = String(texto || '').split(/\r?\n/).filter((l) => l.trim());
  const hayMarcas = lineas.some((l) => /^\s*(\d+\.\d+|[-•*·])/.test(l) || /^\s+\S/.test(l));
  for (const l of lineas) {
    const limpia = l.trim().replace(/\s+/g, ' ');
    const tarea = /^(?:\d+(?:\.\d+)+[.)]?|[-•*·])\s*(.+)$/.exec(limpia);
    const esTarea = Boolean(tarea) || /^\s+\S/.test(l) || !hayMarcas;
    const nombre = tarea ? tarea[1] : limpia.replace(/^\d+[.)]?\s+/, '');
    if (!esTarea) {
      grupos.push(grupoNuevo(nombre.slice(0, 200)));
      continue;
    }
    if (!grupos.length) grupos.push(grupoNuevo('Trabajos'));
    grupos.at(-1).tareas.push(tareaNueva(nombre.slice(0, 300)));
  }
  return grupos;
}

const VACIA = { fotos: 0, estado: 'pendiente' };

// Lo que ya sabe el servicio más lo que este teléfono todavía no sube.
export function avanceTarea(avance, tareaId, fotosLocales = [], eventosLocales = []) {
  const base = (avance && avance.tareas[tareaId]) || VACIA;
  const borradas = eventosLocales.filter((e) => e.evento.tipo === 'borrar' && e.evento.tarea === tareaId).length;
  const propias = fotosLocales.filter((f) => f.registro.tarea === tareaId).length;
  const marca = eventosLocales.filter((e) => e.evento.tipo === 'avance' && e.evento.tarea === tareaId).at(-1);
  const responde = marca && base.revision && marca.evento.vio === base.revision.id;
  const revision = (!responde && base.revision) || null;
  const vale = marca && !revision; // con una revisión que no se había visto, manda la oficina
  return {
    fotos: Math.max(0, base.fotos + propias - borradas),
    sinSubir: propias,
    estado: vale ? marca.evento.estado : base.estado,
    motivo: vale ? marca.evento.motivo : base.motivo,
    por: vale ? null : base.por,
    revision,
    rechazadas: base.rechazadas || 0,
    corregida: base.corregida,
    marca: base.marca || null,
  };
}

// En qué va la revisión de la oficina. Vacío: el técnico todavía no la da por hecha.
export function revisionDe(a) {
  if (a.revision) return a.revision.estado;
  return a.estado === 'pendiente' ? '' : 'por-revisar';
}

// Todas las tareas pesan lo mismo; las que no aplican no cuentan (diseño, §3, punto 8).
export function resumir(grupos, avanceDe) {
  const r = { total: 0, realizadas: 0, noAplica: 0, conFotos: 0, faltanFotos: 0, fotos: 0, aprobadas: 0, porRevisar: 0, porCorregir: 0 };
  for (const t of grupos.flatMap((g) => g.tareas)) {
    const a = avanceDe(t.id);
    r.fotos += a.fotos;
    const revision = revisionDe(a);
    if (revision === 'aprobada') r.aprobadas++;
    if (revision === 'por-revisar') r.porRevisar++;
    if (revision === 'rechazada') r.porCorregir++;
    if (a.estado === 'no-aplica') { r.noAplica++; continue; }
    r.total++;
    if (a.fotos) r.conFotos++;
    if (a.estado === 'realizada') {
      r.realizadas++;
      if (a.fotos < t.fotosMin) r.faltanFotos++;
    }
  }
  r.porcentaje = r.total ? Math.round((r.realizadas / r.total) * 100) : 0;
  return r;
}

// ---------- Contratos por ciclos ----------

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const nombreMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
export const enMeses = (mes) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7));

// La tarea en un ciclo: con varias unidades, una por unidad. Vacío si el ciclo no la incluye.
export function idsEnCiclo(c, id) {
  const x = c.contenido.grupos.find((y) => y.tareas.some((z) => z.id === id));
  const e = x && x.equipo && (c.contenido.equipos || []).find((y) => y.id === x.equipo);
  return x ? Array.from({ length: e ? e.unidades : 1 }, (_, k) => idEnUnidad(id, k + 1)) : [];
}

// Qué tareas del programa corresponden a un ciclo de ese mes. Es una propuesta: la decide el ingeniero.
// Una tarea que quedó sin hacer en un ciclo ya cerrado vuelve a tocar en el siguiente.
export function tareasQueTocan(grupos, ciclos, mes) {
  const r = new Map();
  for (const g of grupos) {
    for (const t of g.tareas) {
      const cada = t.cada ?? g.cada ?? 0;
      // Con varias unidades, está hecha cuando se hizo en todas.
      const enCiclo = (c) => idsEnCiclo(c, t.id);
      const hechas = ciclos.filter((c) => c.mes <= mes && enCiclo(c).length
        && (c.estado !== 'cerrada' || enCiclo(c).every((id) => avanceTarea(c.avance, id).estado !== 'pendiente'))).map((c) => c.mes).sort();
      const ultimo = hechas.at(-1) || null;
      r.set(t.id, { cada, ultimo, toca: !cada || typeof cada === 'string' || !ultimo || enMeses(mes) - enMeses(ultimo) >= cada });
    }
  }
  return r;
}

// En qué va el informe de una pauta, desde el terreno hasta la factura.
export function etapaDe(p, r) {
  if (p.esContrato) return p.estado === 'cerrada' ? 'contrato-cerrado' : 'contrato';
  if (p.avance.entrega) return p.informe && p.informe.factura ? 'facturada' : 'entregada';
  if (p.estado !== 'publicada') return p.estado;
  if (r.total + r.noAplica > 0 && r.aprobadas === r.total + r.noAplica) return 'lista';
  return r.porRevisar ? 'por-revisar' : 'terreno';
}

const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function coincide(texto, donde) {
  return normal(texto).split(/\s+/).filter(Boolean).every((x) => normal(donde).includes(x));
}

export function buscar(proyectos, texto) {
  return proyectos.filter((p) => coincide(texto, `${p.titulo} ${p.lugar} ${p.req || ''} ${p.ciclo || ''} ${p.contrato ? `${p.contrato.titulo} ${p.contrato.req || ''}` : ''}`));
}

export function fechaCorta(iso) {
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}-${m}-${a}`;
}
