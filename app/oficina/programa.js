// Guardar el programa de un contrato lo lleva a los celulares (pedido de Cristóbal, 2026-12-30). Al celular
// siguen yendo solo los ciclos: estas funciones dicen a cuál y con qué. Sin pantalla; pruebas en tests/programa.test.mjs.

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
    .sort((a, b) => (b.estado === 'publicada') - (a.estado === 'publicada') || b.mes.localeCompare(a.mes) || b.creado.localeCompare(a.creado))[0] || null;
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
