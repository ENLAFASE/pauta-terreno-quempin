// Guardar el programa de un contrato lo lleva a los celulares (pedido de Cristóbal, 2026-12-30). Al celular
// siguen yendo solo los ciclos: estas funciones dicen a cuál y con qué. Sin pantalla; pruebas en tests/programa.test.mjs.

import { enMeses, tareasQueTocan } from '../pauta.js';

const CAMPOS = ['nombre', 'cantidad', 'indicaciones', 'fotosMin'];
const tareasDe = (contenido) => contenido.grupos.flatMap((g) => g.tareas);
const sinCada = ({ cada, ...x }) => structuredClone(x); // la periodicidad es del programa, no del ciclo
// Solo si el ciclo tiene lo mismo que tenía el programa: lo ajustado a mano no se pisa.
function seguir(suyo, viejo, nuevo, campos) {
  for (const c of campos) {
    if (suyo[c] !== viejo[c] || nuevo[c] === viejo[c]) continue;
    if (nuevo[c] === undefined) delete suyo[c]; else suyo[c] = nuevo[c];
  }
}

// El ciclo en curso: el más reciente que ven los técnicos y que tiene tareas del programa; si no ven ninguno, el
// borrador más reciente. Una visita correctiva no cuenta, y un ciclo preparado para otro mes no se adelanta.
export function cicloEnCurso(ciclos, ...programas) {
  const ids = new Set(programas.flatMap(tareasDe).map((t) => t.id));
  return ciclos.filter((c) => c.estado !== 'cerrada' && !c.avance.entrega && tareasDe(c.contenido).some((t) => ids.has(t.id)))
    .sort((a, b) => (b.estado === 'publicada') - (a.estado === 'publicada') || (b.contenido.semana || b.mes).localeCompare(a.contenido.semana || a.mes) || b.creado.localeCompare(a.creado))[0] || null;
}

// Lleva al ciclo solo lo que cambió en el programa entre «antes» y «despues». Lo que la oficina ajustó en el
// ciclo se respeta: ni se pisa un texto distinto, ni vuelve una tarea que se dejó fuera de él.
export function llevarAlCiclo(antes, despues, ciclo) {
  const contenido = structuredClone(ciclo.contenido);
  const { grupos } = contenido;
  const viejas = new Map(tareasDe(antes).map((t) => [t.id, t]));
  const gruposViejos = new Map(antes.grupos.map((g) => [g.id, g]));
  const quedan = new Set(tareasDe(despues).map((t) => t.id));
  const enCiclo = new Map(tareasDe(contenido).map((t) => [t.id, t]));
  for (const g of despues.grupos) {
    const viejo = gruposViejos.get(g.id);
    let destino = grupos.find((x) => x.id === g.id);
    if (destino && viejo) seguir(destino, viejo, g, ['nombre', 'equipo']);
    for (const t of g.tareas) {
      const vieja = viejas.get(t.id);
      const suya = enCiclo.get(t.id);
      if (suya && vieja) {
        seguir(suya, vieja, t, CAMPOS);
      } else if (!suya && !vieja) {
        if (!destino) grupos.push(destino = { ...sinCada(g), tareas: [] });
        destino.tareas.push(sinCada(t));
      }
    }
  }
  // Lo quitado del programa sale del ciclo, salvo que ya tenga fotos o avances, en cualquiera de sus unidades.
  const usadas = Object.keys(ciclo.avance.tareas);
  const usada = (id) => usadas.some((x) => x === id || x.startsWith(`${id}-`));
  const vacios = new Set();
  for (const g of grupos) {
    const n = g.tareas.length;
    g.tareas = g.tareas.filter((t) => quedan.has(t.id) || !viejas.has(t.id) || usada(t.id));
    if (n && !g.tareas.length) vacios.add(g);
  }
  contenido.grupos = grupos.filter((g) => !vacios.has(g));
  // Los equipos de varias unidades que usan esos grupos
  const equipos = contenido.equipos || [];
  for (const e of despues.equipos || []) {
    const suyo = equipos.find((x) => x.id === e.id);
    const viejo = (antes.equipos || []).find((x) => x.id === e.id);
    if (!suyo) equipos.push(structuredClone(e)); else if (viejo) seguir(suyo, viejo, e, ['nombre', 'unidades']);
  }
  const enUso = equipos.filter((e) => contenido.grupos.some((g) => g.equipo === e.id));
  if (enUso.length) contenido.equipos = enUso; else delete contenido.equipos;
  return { contenido, cambio: JSON.stringify(contenido) !== JSON.stringify(ciclo.contenido) };
}

// ---------- Ordenar el programa ----------

// La periodicidad que vale: la propia o, si no tiene, la de su grupo.
export const cadaDe = (grupo, tarea) => (tarea.cada === undefined ? grupo.cada : tarea.cada) || 0;

// Deja la tarea en el lugar «k» de otro grupo (o del mismo). Si seguía la periodicidad de su grupo y la del nuevo
// es otra, se lleva la que tenía: ordenar la lista no puede cambiar cada cuánto se hace algo.
export function moverTarea(grupos, id, grupoId, k) {
  const de = grupos.find((g) => g.tareas.some((t) => t.id === id));
  const a = grupos.find((g) => g.id === grupoId);
  if (!de || !a) return false;
  const i = de.tareas.findIndex((t) => t.id === id);
  const lugar = Math.max(0, Math.min(de === a && k > i ? k - 1 : k, a.tareas.length));
  if (de === a && lugar === i) return false;
  const cada = cadaDe(de, de.tareas[i]);
  const [t] = de.tareas.splice(i, 1);
  if (cadaDe(a, t) !== cada) t.cada = cada;
  a.tareas.splice(lugar, 0, t);
  return true;
}

// Un lugar hacia arriba (-1) o abajo (1). En el borde pasa al grupo vecino.
export function correrTarea(grupos, id, d) {
  const g = grupos.findIndex((x) => x.tareas.some((t) => t.id === id));
  if (g < 0) return false;
  const i = grupos[g].tareas.findIndex((t) => t.id === id);
  const otro = i + d;
  if (otro >= 0 && otro < grupos[g].tareas.length) return moverTarea(grupos, id, grupos[g].id, d > 0 ? i + 2 : i - 1);
  const vecino = grupos[g + d];
  return vecino ? moverTarea(grupos, id, vecino.id, d > 0 ? 0 : vecino.tareas.length) : false;
}

export function correrGrupo(grupos, id, d) {
  const i = grupos.findIndex((g) => g.id === id);
  if (i < 0 || !grupos[i + d]) return false;
  [grupos[i], grupos[i + d]] = [grupos[i + d], grupos[i]];
  return true;
}

// ---------- Cada cuánto, para todas a la vez (2026-12-31) ----------

// La frecuencia que comparten todas las tareas, o null si varía. Sin tareas, la de los grupos.
export function cadaComun(grupos) {
  const todas = grupos.flatMap((g) => (g.tareas.length ? g.tareas.map((t) => cadaDe(g, t)) : [g.cada || 0]));
  return todas.length && todas.every((c) => c === todas[0]) ? todas[0] : null;
}

// La misma para todas: queda en el grupo, y así una tarea nueva también la sigue.
export function ponerCada(grupos, cada) {
  for (const g of grupos) {
    g.cada = cada;
    for (const t of g.tareas) delete t.cada;
  }
  return grupos;
}

// Un trabajo único no se repite: lo que se copia de un contrato llega sin su frecuencia.
export function sinFrecuencia(grupos) {
  for (const x of grupos.flatMap((g) => [g, ...g.tareas])) delete x.cada;
  return grupos;
}

// Los grupos que se agregan siguen la frecuencia del programa, si es una sola y no traen la suya.
export function heredarCada(grupos, nuevos) {
  const cada = cadaComun(grupos);
  if (cada) for (const g of nuevos) if (g.cada === undefined && g.tareas.every((t) => t.cada === undefined)) g.cada = cada;
  return nuevos;
}

// ---------- El próximo ciclo ----------

export function sumarMeses(mes, n) {
  const m = enMeses(mes) - 1 + n;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
}

// El primer mes desde «desde» en que toca algo y que todavía no tiene su ciclo, o null. Lo que va «En todos los
// ciclos» acompaña a los demás, no abre uno solo; si todo el programa es así, se propone un ciclo por mes.
export function proximoCiclo(grupos, ciclos, desde) {
  const ids = new Set(grupos.flatMap((g) => g.tareas).map((t) => t.id));
  if (!ids.size) return null;
  const ocupados = new Set(ciclos.filter((c) => tareasDe(c.contenido).some((t) => ids.has(t.id))).map((c) => c.mes));
  for (let i = 0; i <= 48; i += 1) {
    const mes = sumarMeses(desde, i);
    if (ocupados.has(mes)) continue;
    const todas = [...tareasQueTocan(grupos, ciclos, mes).values()];
    const mandan = todas.some((x) => x.cada) ? todas.filter((x) => x.cada) : todas;
    if (mandan.some((x) => x.toca)) return { mes, tareas: todas.filter((x) => x.toca).length };
  }
  return null;
}

// Dos ciclos de un contrato no pueden llamarse igual.
export function nombreLibre(nombre, ciclos) {
  const usados = new Set(ciclos.map((c) => c.titulo));
  let libre = nombre;
  for (let n = 2; usados.has(libre); n += 1) libre = `${nombre} (${n})`;
  return libre;
}
