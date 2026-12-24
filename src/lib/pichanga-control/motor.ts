// src/lib/pichanga-control/motor.ts
// Motor de rotación de la pichanga. Funciones PURAS: reciben la jornada y el
// instante (`nowMs`) y devuelven una jornada nueva. Nada de React, nada de
// Date.now() adentro — así el simulador puede correr una jornada completa en
// milisegundos y las pruebas (scripts/probar-rotacion.ts) son deterministas.
//
// Invariantes que sostienen todo el módulo:
//  - El estado es JSON serializable (se persiste tal cual).
//  - Nunca se muta: cada transición clona lo que cambia.
//  - `cola` NO contiene a los equipos que están en cancha ni al que descansa
//    con retorno pendiente (ese vive en `retorno`).
//  - `victoriasEnCancha` se reinicia al SALIR de la cancha (es la racha de la
//    regla 4); `rachaVictorias` es la racha real de victorias del equipo.

import {
  DESCANSOS_OBLIGATORIOS,
  EQUIPOS_CON_TOPE_SEGUIDOS,
  LIMITE_PARTIDOS_SEGUIDOS,
  LIMITE_VICTORIAS,
  MAX_DESHACER,
  MAX_FALTAS,
  MAX_PRORROGAS,
  MAX_VUELTAS,
  PRORROGA_SEG,
  REGLAS_POR_DEFECTO,
  COLORES_EQUIPO,
  minimoEquipos,
  type CodigoDecision,
  type CriterioCruce,
  type ColorEquipoId,
  type Enfrentamiento,
  type Equipo,
  type Ficha,
  type EstadisticaEquipo,
  type Instantanea,
  type Jornada,
  type Lado,
  type Liguilla,
  type Matriz,
  type Modalidad,
  type MotivoFin,
  type Partido,
  type PeriodoFicha,
  type Reglas,
  type Reloj,
  type Resultado,
  type Retorno,
  type SerieCruce,
  type TipoPeriodo,
} from './tipos';

// ---- utilidades -----------------------------------------------------------

export function nuevoId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

/** Slug del enlace público: 12 hex (~48 bits), no adivinable. */
export function nuevoSlug(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  return Math.random().toString(16).slice(2, 14).padEnd(12, '0');
}

function clavePar(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Veces que se enfrentó cada par, indexado por clave normalizada. */
export function contarCruces(historial: Partido[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const p of historial) {
    const k = clavePar(p.localId, p.visitanteId);
    m[k] = (m[k] ?? 0) + 1;
  }
  return m;
}

/**
 * Cuantos enfrentamientos pide el formato por pareja. Solo "todos contra
 * todos" y la ficha de partido los multiplican: en las otras modalidades manda
 * la cola y repetir un cruce no es un objetivo, es un efecto.
 */
export function vueltasDe(j: Jornada): number {
  if (j.modalidad === 'partido') return cuartosDe(j) + prorrogasDe(j);
  if (j.modalidad !== 'todos_contra_todos') return 1;
  return cuartosDe(j);
}

/** Periodos que pide el formato, SIN los tiempos extra. */
export function cuartosDe(j: Jornada): number {
  const v = Math.round(j.reglas.vueltas ?? 1);
  return Math.max(1, Math.min(MAX_VUELTAS, Number.isFinite(v) ? v : 1));
}

/** Tiempos extra ya concedidos (solo la ficha de partido los usa). */
export function prorrogasDe(j: Jornada): number {
  if (j.modalidad !== 'partido') return 0;
  const n = Math.round(j.reglas.prorrogas ?? 0);
  return Math.max(0, Math.min(MAX_PRORROGAS, Number.isFinite(n) ? n : 0));
}

/** True si la jornada es una ficha de un solo partido entre dos equipos. */
export function esFicha(j: Jornada): boolean {
  return j.modalidad === 'partido';
}

/**
 * Los dos equipos de la ficha: los dos primeros por orden de llegada. Si hay
 * mas anotados (se cambio de modalidad a mitad), los demas no juegan y la
 * pantalla lo avisa; elegir otros dos se hace reordenando la lista.
 */
export function equiposDeFicha(j: Jornada): [Equipo, Equipo] | null {
  const [a, b] = [...j.equipos].sort((x, y) => x.orden - y.orden);
  return a && b ? [a, b] : null;
}

/** Como se llaman los periodos de este formato. */
export function tipoPeriodo(cuartos: number): TipoPeriodo {
  if (cuartos === 4) return 'cuarto';
  if (cuartos === 2) return 'tiempo';
  return 'periodo';
}

/**
 * Nombre del periodo numero `indice` (0-based). Los que pasan del formato son
 * tiempo extra: con 4 cuartos y una prorroga, el quinto periodo es TE1.
 */
export function nombrePeriodo(
  indice: number,
  cuartos: number,
): { corta: string; nombre: string; extra: boolean } {
  if (indice >= cuartos) {
    const n = indice - cuartos + 1;
    return { corta: `TE${n}`, nombre: `Tiempo extra ${n}`, extra: true };
  }
  const tipo = tipoPeriodo(cuartos);
  const inicial = tipo === 'cuarto' ? 'C' : tipo === 'tiempo' ? 'T' : 'P';
  const palabra = tipo === 'cuarto' ? 'Cuarto' : tipo === 'tiempo' ? 'Tiempo' : 'Periodo';
  return { corta: `${inicial}${indice + 1}`, nombre: `${palabra} ${indice + 1}`, extra: false };
}

/** True si la pareja todavia debe enfrentamientos para cerrar su cruce. */
export function crucePendiente(j: Jornada, a: string, b: string): boolean {
  return vecesEntre(contarCruces(j.historial), a, b) < vueltasDe(j);
}

export function vecesEntre(
  cruces: Record<string, number>,
  a: string,
  b: string,
): number {
  return cruces[clavePar(a, b)] ?? 0;
}

export function jugadosPorEquipo(historial: Partido[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const p of historial) {
    m[p.localId] = (m[p.localId] ?? 0) + 1;
    m[p.visitanteId] = (m[p.visitanteId] ?? 0) + 1;
  }
  return m;
}

/**
 * Regla 7: con EXACTAMENTE 3 equipos nadie juega mas de 2 partidos seguidos.
 * Devuelve el tope o null si no aplica (4+ equipos: la cola ya lo evita).
 */
export function topePartidosSeguidos(cantidadEquipos: number): number | null {
  return cantidadEquipos === EQUIPOS_CON_TOPE_SEGUIDOS ? LIMITE_PARTIDOS_SEGUIDOS : null;
}

/** Partidos consecutivos que jugo el equipo, contando desde el ultimo. */
/**
 * Enfrentamientos consecutivos de la misma pareja, colapsados: los cuatro
 * cuartos de A vs B son UN partido, no cuatro. Solo sirve para el tope de la
 * regla 7; el acta sigue contando enfrentamientos uno por uno.
 */
function seriesSeguidas(historial: Partido[]): { a: string; b: string }[] {
  const out: { a: string; b: string }[] = [];
  for (const p of historial) {
    const u = out[out.length - 1];
    const mismo =
      u &&
      ((u.a === p.localId && u.b === p.visitanteId) ||
        (u.a === p.visitanteId && u.b === p.localId));
    if (!mismo) out.push({ a: p.localId, b: p.visitanteId });
  }
  return out;
}

/**
 * Partidos seguidos para la regla 7, en la unidad que corresponde al formato.
 * Con "de corrido" un partido es la serie entera: si contaramos cuartos, el
 * tope de dos saltaria en el segundo cuarto y partiria el partido al medio.
 */
export function seguidosParaTope(j: Jornada, id: string): number {
  if (vueltasDe(j) > 1 && j.reglas.cruceSeguido) {
    const series = seriesSeguidas(j.historial);
    let n = 0;
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i].a !== id && series[i].b !== id) break;
      n++;
    }
    return n;
  }
  return partidosSeguidos(j.historial, id);
}

export function partidosSeguidos(historial: Partido[], id: string): number {
  let n = 0;
  for (let i = historial.length - 1; i >= 0; i--) {
    const p = historial[i];
    if (p.localId === id || p.visitanteId === id) n++;
    else break;
  }
  return n;
}

/** 1 si el equipo jugó el partido inmediatamente anterior. */
function jugoElUltimo(historial: Partido[], id: string): number {
  return partidosSeguidos(historial, id) >= 1 ? 1 : 0;
}

export function equipoPorId(j: Jornada, id: string): Equipo | null {
  return j.equipos.find((e) => e.id === id) ?? null;
}

export function nombreDe(j: Jornada, id: string): string {
  return equipoPorId(j, id)?.nombre ?? '¿?';
}

function ordenDe(j: Jornada, id: string): number {
  return equipoPorId(j, id)?.orden ?? 999;
}

/** Espera acumulada + la que corre ahora mismo, en segundos. */
export function esperaSeg(j: Jornada, id: string, nowMs: number): number {
  const acum = j.esperaAcumSeg[id] ?? 0;
  const desde = j.esperaDesdeMs[id];
  if (desde == null) return acum;
  return acum + Math.max(0, (nowMs - desde) / 1000);
}

/** Compara dos claves lexicográficas (menor = mejor). */
function menorClave(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}

// ---- reloj ----------------------------------------------------------------

export function relojNuevo(duracionSeg: number): Reloj {
  return { corriendo: false, inicioMs: null, restanteMs: Math.max(0, duracionSeg) * 1000 };
}

export function restanteMs(j: Jornada, nowMs: number): number {
  const r = j.reloj;
  if (!r.corriendo || r.inicioMs == null) return Math.max(0, r.restanteMs);
  return Math.max(0, r.restanteMs - (nowMs - r.inicioMs));
}

export function transcurridoSeg(j: Jornada, nowMs: number): number {
  const total = j.reglas.duracionSeg * 1000;
  return Math.max(0, Math.round((total - restanteMs(j, nowMs)) / 1000));
}

/** ¿Este partido ya arrancó? (reloj tocado o puntos anotados) */
export function partidoEmpezado(j: Jornada, nowMs: number): boolean {
  if (j.puntosLocal > 0 || j.puntosVisitante > 0) return true;
  if (j.reloj.corriendo) return true;
  return restanteMs(j, nowMs) < j.reglas.duracionSeg * 1000;
}

export function play(j: Jornada, nowMs: number): Jornada {
  if (!j.cancha || j.cerrada || j.reloj.corriendo) return j;
  if (restanteMs(j, nowMs) <= 0) return j;
  return { ...j, reloj: { corriendo: true, inicioMs: nowMs, restanteMs: j.reloj.restanteMs } };
}

export function pausa(j: Jornada, nowMs: number): Jornada {
  if (!j.reloj.corriendo) return j;
  return { ...j, reloj: { corriendo: false, inicioMs: null, restanteMs: restanteMs(j, nowMs) } };
}

export function reiniciarReloj(j: Jornada): Jornada {
  return { ...j, reloj: relojNuevo(j.reglas.duracionSeg) };
}

export function ajustarReloj(j: Jornada, deltaSeg: number, nowMs: number): Jornada {
  // No pausa: corregir el tiempo a media pichanga no deberia detener el
  // partido, y asi coincide con lo que hace el reloj del marcador enlazado
  // (RPC marcador_reloj, accion 'ajuste').
  const tope = j.reglas.duracionSeg * 1000;
  return fijarRestante(j, Math.min(tope, restanteMs(j, nowMs) + deltaSeg * 1000), nowMs);
}

/** Pone el reloj en un tiempo exacto conservando si corre o no. */
export function fijarRestante(j: Jornada, ms: number, nowMs: number): Jornada {
  const restante = Math.max(0, Math.round(ms));
  return {
    ...j,
    reloj: {
      corriendo: j.reloj.corriendo && restante > 0,
      inicioMs: j.reloj.corriendo && restante > 0 ? nowMs : null,
      restanteMs: restante,
    },
  };
}

/**
 * Adopta el reloj de una fuente externa (el marcador enlazado, que tambien se
 * puede operar desde su propio dock o desde el link de operador). Reancla el
 * inicio a `nowMs` porque el `restanteMs` que llega ya esta calculado a ahora.
 */
export function adoptarReloj(
  j: Jornada,
  externo: { corriendo: boolean; restanteMs: number },
  nowMs: number,
): Jornada {
  const restante = Math.max(0, Math.round(externo.restanteMs));
  const corriendo = externo.corriendo && restante > 0;
  return { ...j, reloj: { corriendo, inicioMs: corriendo ? nowMs : null, restanteMs: restante } };
}

/** Enlace con el modulo Marcadores: guarda (o borra) el marcador proyectado. */
export function enlazarMarcador(
  j: Jornada,
  marcador: { id: string; slug: string } | null,
): Jornada {
  return { ...j, marcadorId: marcador?.id ?? null, marcadorSlug: marcador?.slug ?? null };
}

export function formatearReloj(ms: number): string {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function formatearDuracion(seg: number): string {
  const s = Math.max(0, Math.round(seg));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

// ---- alta de la jornada y de los equipos ---------------------------------

export function crearJornada(opciones?: {
  nombre?: string;
  modalidad?: Modalidad;
  reglas?: Partial<Reglas>;
  esDemo?: boolean;
  creadaMs?: number;
}): Jornada {
  const creadaMs = opciones?.creadaMs ?? Date.now();
  const modalidad = opciones?.modalidad ?? 'inteligente';
  return {
    id: nuevoId(),
    slug: nuevoSlug(),
    nombre: opciones?.nombre?.trim() || nombrePorFecha(creadaMs, modalidad === 'partido'),
    creadaMs,
    marcadorId: null,
    marcadorSlug: null,
    actualizadaMs: creadaMs,
    subidaMs: 0,
    revRemota: 0,
    inicioMs: null,
    modalidad,
    reglas: { ...REGLAS_POR_DEFECTO, ...opciones?.reglas },
    esDemo: opciones?.esDemo ?? false,
    iniciada: false,
    cerrada: false,
    equipos: [],
    historial: [],
    cancha: null,
    puntosLocal: 0,
    puntosVisitante: 0,
    faltasLocal: 0,
    faltasVisitante: 0,
    reloj: relojNuevo(opciones?.reglas?.duracionSeg ?? REGLAS_POR_DEFECTO.duracionSeg),
    cola: [],
    retorno: null,
    victoriasEnCancha: {},
    rachaVictorias: {},
    esperaDesdeMs: {},
    esperaAcumSeg: {},
    canchaAcumSeg: {},
    ingresos: {},
    pila: [],
  };
}

function nombrePorFecha(ms: number, ficha = false): string {
  const d = new Date(ms);
  const fecha = d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
  return `${ficha ? 'Partido' : 'Pichanga'} del ${fecha}`;
}

/** Devuelve el error de validación o null si el nombre sirve. */
export function validarNombreEquipo(j: Jornada, nombre: string, idActual?: string): string | null {
  const n = nombre.trim();
  if (n.length === 0) return 'Escribe el nombre del equipo.';
  if (n.length > 28) return 'Máximo 28 caracteres.';
  const repetido = j.equipos.some(
    (e) => e.id !== idActual && e.nombre.toLocaleLowerCase('es') === n.toLocaleLowerCase('es'),
  );
  if (repetido) return 'Ya hay un equipo con ese nombre.';
  return null;
}

/**
 * Agrega un equipo. Antes de iniciar se limita a la lista; con la jornada en
 * curso lo mete al final de la cola (equipo que llegó tarde: pasa seguido los
 * domingos y dejarlo fuera obligaría a reiniciar la jornada).
 */
/**
 * Primer color de la paleta que nadie esta usando. Si ya se acabaron (mas de
 * 10 equipos) se reparte por orden de llegada, que al menos no deja dos
 * seguidos iguales.
 */
export function colorLibre(j: Jornada): ColorEquipoId {
  const usados = new Set(j.equipos.map((e) => e.color));
  const libre = COLORES_EQUIPO.find((c) => !usados.has(c.id));
  return libre ? libre.id : COLORES_EQUIPO[j.equipos.length % COLORES_EQUIPO.length].id;
}

export function cambiarColorEquipo(j: Jornada, id: string, color: ColorEquipoId): Jornada {
  if (!j.equipos.some((e) => e.id === id && e.color !== color)) return j;
  return { ...j, equipos: j.equipos.map((e) => (e.id === id ? { ...e, color } : e)) };
}

export function colorDe(j: Jornada, id: string): ColorEquipoId {
  return j.equipos.find((e) => e.id === id)?.color ?? COLORES_EQUIPO[0].id;
}

export function agregarEquipo(
  j: Jornada,
  nombre: string,
  nowMs: number,
  color?: ColorEquipoId,
): Jornada {
  if (validarNombreEquipo(j, nombre)) return j;
  const equipo: Equipo = {
    id: nuevoId(),
    nombre: nombre.trim(),
    orden: j.equipos.length + 1,
    color: color ?? colorLibre(j),
  };
  const base: Jornada = {
    ...j,
    equipos: [...j.equipos, equipo],
    victoriasEnCancha: { ...j.victoriasEnCancha, [equipo.id]: 0 },
    rachaVictorias: { ...j.rachaVictorias, [equipo.id]: 0 },
    esperaAcumSeg: { ...j.esperaAcumSeg, [equipo.id]: 0 },
    canchaAcumSeg: { ...j.canchaAcumSeg, [equipo.id]: 0 },
    ingresos: { ...j.ingresos, [equipo.id]: 0 },
    esperaDesdeMs: { ...j.esperaDesdeMs, [equipo.id]: j.iniciada ? nowMs : null },
  };
  if (!j.iniciada) return base;
  const conCola: Jornada = { ...base, cola: [...base.cola, equipo.id] };
  // Si la cancha estaba vacía por falta de equipos, ahora puede armarse.
  return conCola.cancha ? conCola : conCanchaNueva(conCola, null, nowMs);
}

export function renombrarEquipo(j: Jornada, id: string, nombre: string): Jornada {
  if (validarNombreEquipo(j, nombre, id)) return j;
  return {
    ...j,
    equipos: j.equipos.map((e) => (e.id === id ? { ...e, nombre: nombre.trim() } : e)),
  };
}

/** True si el equipo se puede quitar (no jugó y no está en cancha). */
export function puedeQuitarEquipo(j: Jornada, id: string): boolean {
  if (!j.iniciada) return true;
  if (j.equipos.length <= minimoEquipos(j.modalidad)) return false;
  if (j.cancha && (j.cancha.localId === id || j.cancha.visitanteId === id)) return false;
  return !j.historial.some((p) => p.localId === id || p.visitanteId === id);
}

export function quitarEquipo(j: Jornada, id: string, nowMs: number): Jornada {
  if (!puedeQuitarEquipo(j, id)) return j;
  const equipos = j.equipos
    .filter((e) => e.id !== id)
    .map((e, i) => ({ ...e, orden: i + 1 }));
  const base: Jornada = {
    ...j,
    equipos,
    cola: j.cola.filter((x) => x !== id),
    retorno: j.retorno?.equipoId === id ? null : j.retorno,
  };
  if (!j.iniciada || base.cancha) return base;
  return conCanchaNueva(base, null, nowMs);
}

/** Corrige el orden de llegada (antes de iniciar). delta -1 = sube. */
export function moverEquipo(j: Jornada, id: string, delta: number): Jornada {
  if (j.iniciada) return j;
  const i = j.equipos.findIndex((e) => e.id === id);
  const destino = i + delta;
  if (i < 0 || destino < 0 || destino >= j.equipos.length) return j;
  const lista = [...j.equipos];
  const [mov] = lista.splice(i, 1);
  lista.splice(destino, 0, mov);
  return { ...j, equipos: lista.map((e, k) => ({ ...e, orden: k + 1 })) };
}

export function renombrarJornada(j: Jornada, nombre: string): Jornada {
  const n = nombre.trim();
  return n ? { ...j, nombre: n } : j;
}

export function iniciarJornada(j: Jornada, nowMs: number): Jornada {
  if (j.iniciada || j.equipos.length < minimoEquipos(j.modalidad)) return j;
  const cero = Object.fromEntries(j.equipos.map((e) => [e.id, 0]));
  const base: Jornada = {
    ...j,
    iniciada: true,
    inicioMs: nowMs,
    historial: [],
    cola: j.equipos.map((e) => e.id), // regla 1: orden de llegada
    retorno: null,
    victoriasEnCancha: { ...cero },
    rachaVictorias: { ...cero },
    esperaAcumSeg: { ...cero },
    canchaAcumSeg: { ...cero },
    ingresos: { ...cero },
    esperaDesdeMs: Object.fromEntries(j.equipos.map((e) => [e.id, nowMs])),
    puntosLocal: 0,
    puntosVisitante: 0,
    reloj: relojNuevo(j.reglas.duracionSeg),
    pila: [],
  };
  return conCanchaNueva(base, null, nowMs);
}

export function cerrarJornada(j: Jornada, nowMs: number): Jornada {
  return { ...pausa(j, nowMs), cerrada: true };
}

export function reabrirJornada(j: Jornada): Jornada {
  return { ...j, cerrada: false };
}

/** Borra resultados y vuelve a empezar con los mismos equipos. */
export function reiniciarJornada(j: Jornada, nowMs: number): Jornada {
  const limpia: Jornada = {
    ...j,
    iniciada: false,
    cerrada: false,
    inicioMs: null,
    historial: [],
    cancha: null,
    cola: [],
    retorno: null,
    pila: [],
  };
  return iniciarJornada(limpia, nowMs);
}

export function cambiarModalidad(j: Jornada, modalidad: Modalidad, nowMs: number): Jornada {
  if (j.modalidad === modalidad) return j;
  const base: Jornada = { ...j, modalidad };
  if (!j.iniciada || !j.cancha || partidoEmpezado(j, nowMs)) return base;
  return recalcularCancha(base, nowMs);
}

/**
 * Agrega un tiempo extra a la ficha. El reloj del proximo periodo pasa a durar
 * `duracionSeg` (5 min por defecto): los periodos ya jugados guardan su propia
 * duracion en el acta, asi que cambiarla ahora no los toca.
 */
export function agregarProrroga(j: Jornada, nowMs: number, duracionSeg = PRORROGA_SEG): Jornada {
  if (!esFicha(j) || j.cerrada) return j;
  if (prorrogasDe(j) >= MAX_PRORROGAS) return j;
  const reglas: Reglas = {
    ...j.reglas,
    prorrogas: prorrogasDe(j) + 1,
    duracionSeg: Math.max(30, Math.round(duracionSeg)),
  };
  const base = fijarReglas(j, reglas, nowMs);
  // La cancha quedo vacia al cerrarse el ultimo periodo: hay que armar el extra.
  return base.cancha ? base : conCanchaNueva(base, null, nowMs);
}

export function fijarReglas(j: Jornada, reglas: Reglas, nowMs: number): Jornada {
  const base: Jornada = { ...j, reglas };
  if (partidoEmpezado(j, nowMs)) return base; // no toca un reloj en curso
  return { ...base, reloj: relojNuevo(reglas.duracionSeg) };
}

// ---- marcador -------------------------------------------------------------

export function sumarPuntos(j: Jornada, lado: Lado, n: number): Jornada {
  if (!j.cancha || j.cerrada || !j.reglas.llevarMarcador) return j;
  if (lado === 'local') {
    return { ...j, puntosLocal: Math.max(0, j.puntosLocal + n) };
  }
  return { ...j, puntosVisitante: Math.max(0, j.puntosVisitante + n) };
}

/**
 * Escribe el marcador tal cual. Lo usa la adopcion desde el marcador de la TV:
 * si el que anota esta en la pantalla grande (o en el link de operador), la
 * cuenta buena es la suya y el tablero tiene que enterarse, o el partido se
 * registra 0-0 como si nadie hubiera anotado.
 */
export function fijarPuntos(j: Jornada, local: number, visitante: number): Jornada {
  const l = Math.max(0, Math.round(local));
  const v = Math.max(0, Math.round(visitante));
  if (j.puntosLocal === l && j.puntosVisitante === v) return j;
  return { ...j, puntosLocal: l, puntosVisitante: v };
}

export function reiniciarPuntos(j: Jornada): Jornada {
  return { ...j, puntosLocal: 0, puntosVisitante: 0 };
}

// ---- faltas de equipo -----------------------------------------------------
//
// Se cuentan POR PERIODO: cada cuarto arranca en cero y la quinta falta del
// cuarto pone al rival en bonus. Por eso viven junto al marcador en curso y se
// guardan en el acta al cerrar el periodo, igual que el parcial.

export function sumarFalta(j: Jornada, lado: Lado, n: number): Jornada {
  if (!j.cancha || j.cerrada || !j.reglas.llevarFaltas) return j;
  const tope = (v: number) => Math.max(0, Math.min(MAX_FALTAS, v + n));
  return lado === 'local'
    ? { ...j, faltasLocal: tope(j.faltasLocal) }
    : { ...j, faltasVisitante: tope(j.faltasVisitante) };
}

/** Escribe las faltas tal cual: lo usa la adopcion desde el marcador de la TV. */
export function fijarFaltas(j: Jornada, local: number, visitante: number): Jornada {
  const l = Math.max(0, Math.min(MAX_FALTAS, Math.round(local)));
  const v = Math.max(0, Math.min(MAX_FALTAS, Math.round(visitante)));
  if (j.faltasLocal === l && j.faltasVisitante === v) return j;
  return { ...j, faltasLocal: l, faltasVisitante: v };
}

export function reiniciarFaltas(j: Jornada): Jornada {
  return { ...j, faltasLocal: 0, faltasVisitante: 0 };
}

/**
 * Regla 2: 11 puntos o 6-0 cierran el partido antes del tiempo. `jugarAlTiempo`
 * los apaga: en un partido por cuartos cortar el cuarto a los 11 puntos deja
 * la serie coja (los otros cuartos se jugaron completos).
 */
export function finPorRegla(j: Jornada): { motivo: MotivoFin; ganador: Lado } | null {
  const { puntosObjetivo, diferenciaKo } = j.reglas;
  if (!j.reglas.llevarMarcador || j.reglas.jugarAlTiempo) return null;
  const pl = j.puntosLocal;
  const pv = j.puntosVisitante;
  if (diferenciaKo > 0 && pv === 0 && pl >= diferenciaKo) return { motivo: 'ko', ganador: 'local' };
  if (diferenciaKo > 0 && pl === 0 && pv >= diferenciaKo) return { motivo: 'ko', ganador: 'visitante' };
  if (pl >= puntosObjetivo && pl > pv) return { motivo: 'puntos', ganador: 'local' };
  if (pv >= puntosObjetivo && pv > pl) return { motivo: 'puntos', ganador: 'visitante' };
  return null;
}

export function puedeRegistrar(j: Jornada): boolean {
  return Boolean(j.cancha) && j.iniciada && !j.cerrada;
}

// ---- selección del próximo enfrentamiento --------------------------------
//
// Prioridad (requisito 4.E):
//   1. Retorno obligatorio del equipo que ganó dos consecutivas.
//   2. Evitar cruces ya jugados mientras existan pendientes.
//   3. Menos partidos jugados.
//   4. Más tiempo esperando.
//   5. Orden de llegada como desempate.

function ordenarRetadores(
  j: Jornada,
  ids: string[],
  cruces: Record<string, number>,
  jugados: Record<string, number>,
  nowMs: number,
  contra?: string,
): string[] {
  const clave = (x: string): number[] => [
    contra ? vecesEntre(cruces, contra, x) : 0,
    jugoElUltimo(j.historial, x), // regla 6: primero los que descansaron
    jugados[x] ?? 0,
    -Math.round(esperaSeg(j, x, nowMs)),
    ordenDe(j, x),
  ];
  return [...ids].sort((a, b) => (menorClave(clave(a), clave(b)) ? -1 : 1));
}

/**
 * Mejor pareja posible entre `ids`. Con `soloPendientes` descarta las que ya
 * cumplieron los enfrentamientos que pide el formato (`objetivo`): con una
 * vuelta es "no repetir cruces"; con cuatro, "todavia le faltan cuartos".
 */
function mejorPar(
  j: Jornada,
  ids: string[],
  cruces: Record<string, number>,
  jugados: Record<string, number>,
  nowMs: number,
  soloPendientes: boolean,
  objetivo = 1,
): [string, string] | null {
  let mejor: [string, string] | null = null;
  let mejorClave: number[] | null = null;
  for (let i = 0; i < ids.length; i++) {
    for (let k = i + 1; k < ids.length; k++) {
      const a = ids[i];
      const b = ids[k];
      const v = vecesEntre(cruces, a, b);
      if (soloPendientes && v >= objetivo) continue;
      const ja = jugados[a] ?? 0;
      const jb = jugados[b] ?? 0;
      const clave = [
        v,
        jugoElUltimo(j.historial, a) + jugoElUltimo(j.historial, b),
        ja + jb,
        Math.max(ja, jb),
        -Math.round(esperaSeg(j, a, nowMs) + esperaSeg(j, b, nowMs)),
        ordenDe(j, a) + ordenDe(j, b),
        Math.min(ordenDe(j, a), ordenDe(j, b)),
      ];
      if (!mejorClave || menorClave(clave, mejorClave)) {
        mejor = ordenDe(j, a) <= ordenDe(j, b) ? [a, b] : [b, a];
        mejorClave = clave;
      }
    }
  }
  return mejor;
}

/**
 * Elige el próximo enfrentamiento. `permanece` es el ganador que se quedó en
 * cancha (null si la cancha está vacía). Devuelve null si no hay forma de
 * armar un partido; el motivo queda explicado en los conflictos del tablero.
 */
export function seleccionar(
  j: Jornada,
  permanece: string | null,
  nowMs: number,
): Enfrentamiento | null {
  const cruces = contarCruces(j.historial);
  const jugados = jugadosPorEquipo(j.historial);
  const vivos = new Set(j.equipos.map((e) => e.id));
  const reglas: string[] = [];
  const conflictos: string[] = [];
  const nombre = (id: string) => nombreDe(j, id);

  let topeAplicado = false;
  const arma = (
    localId: string,
    visitanteId: string,
    motivo: string,
    codigo: CodigoDecision,
    obligatorio = false,
  ): Enfrentamiento => {
    const v = vecesEntre(cruces, localId, visitanteId);
    // Reglas 3 y 6: el ganador que se queda SÍ juega seguido (es su premio);
    // cualquier otro que venga de jugar el partido anterior debería descansar.
    // Los cuartos de un mismo partido se juegan seguidos por definicion: ahi
    // "acaba de jugar" no es un conflicto que haya que avisar.
    const sinAire =
      codigo === 'cuarto'
        ? []
        : [localId, visitanteId].filter(
            (id) => id !== enCancha && jugoElUltimo(j.historial, id) === 1,
          );
    const avisos = [...conflictos];
    if (sinAire.length > 0) {
      avisos.push(
        `${sinAire.map(nombre).join(' y ')} ${sinAire.length > 1 ? 'acaban' : 'acaba'} de jugar y ` +
          `${sinAire.length > 1 ? 'les tocaría' : 'le tocaría'} descansar, pero con los equipos ` +
          'disponibles no se puede armar el partido de otra forma sin repetir un cruce que falta.',
      );
    }
    return {
      localId,
      visitanteId,
      codigo,
      topeAplicado,
      sinDescanso: sinAire.length > 0,
      obligatorio,
      nuevoCruce: v === 0,
      repeticiones: v,
      motivo,
      reglas: [...reglas],
      conflictos: avisos,
    };
  };

  // Equipos disponibles. `esperando` y `enCancha` se recortan abajo si la
  // regla 7 obliga a que alguien descanse.
  let esperando = j.cola.filter((id) => vivos.has(id));
  let enCancha = permanece && vivos.has(permanece) ? permanece : null;
  const r: Retorno | null = j.retorno && vivos.has(j.retorno.equipoId) ? j.retorno : null;

  // --- 0. ficha de partido: siempre los mismos dos, periodo tras periodo ---
  // No hay cola ni rotacion que resolver: el partido es uno solo y lo unico
  // que decide el motor es que periodo toca. Cuando se jugaron todos, no hay
  // mas partido (y la ficha ofrece el tiempo extra si quedaron iguales).
  if (esFicha(j)) {
    const dos = equiposDeFicha(j);
    if (!dos) {
      conflictos.push('La ficha de partido necesita dos equipos anotados.');
      return null;
    }
    const [a, b] = dos;
    const cuartos = cuartosDe(j);
    const total = vueltasDe(j);
    const hechos = vecesEntre(cruces, a.id, b.id);
    if (hechos >= total) {
      conflictos.push(
        `El partido terminó: se jugaron los ${total} periodos. Cierra la jornada para ver la ` +
          'ficha final, o agrega un tiempo extra si quedaron iguales.',
      );
      return null;
    }
    if (j.equipos.length > 2) {
      conflictos.push(
        'La ficha es de dos equipos y hay ' +
          `${j.equipos.length} anotados: juegan ${a.nombre} y ${b.nombre} (los dos primeros por ` +
          'orden de llegada). Para cambiarlos, reordena la lista en "Equipos y reglas".',
      );
    }
    const et = nombrePeriodo(hechos, cuartos);
    reglas.push(
      `Ficha de partido: ${a.nombre} vs ${b.nombre}, ${et.nombre.toLowerCase()} de ${total}.`,
    );
    if (et.extra) reglas.push('Tiempo extra: el partido terminó empatado en la suma.');
    return arma(a.id, b.id, `${et.nombre} de ${total}`, 'cuarto');
  }

  // --- 1. partido por cuartos "de corrido": el cruce en curso manda ---
  // Mientras a la pareja le falten cuartos no se rota; el tercer equipo espera
  // a que terminen. Va ANTES del tope de la regla 7 porque los cuartos de un
  // mismo partido no son partidos seguidos.
  const objetivo = vueltasDe(j);
  if (objetivo > 1 && j.reglas.cruceSeguido && !r) {
    const ult = j.historial[j.historial.length - 1];
    if (ult && vivos.has(ult.localId) && vivos.has(ult.visitanteId)) {
      const hechos = vecesEntre(cruces, ult.localId, ult.visitanteId);
      const puestos = [ult.localId, ult.visitanteId].every(
        (id) => id === enCancha || esperando.includes(id),
      );
      if (hechos < objetivo && puestos) {
        reglas.push(
          `Partido por cuartos: ${nombre(ult.localId)} vs ${nombre(ult.visitanteId)} lleva ` +
            `${hechos} de ${objetivo} enfrentamientos.`,
        );
        return arma(
          ult.localId,
          ult.visitanteId,
          `Cuarto ${hechos + 1} de ${objetivo}`,
          'cuarto',
        );
      }
    }
  }

  // --- 2. regla 7: con 3 equipos, nadie juega mas de 2 partidos seguidos ---
  const tope = topePartidosSeguidos(j.equipos.length);
  if (tope != null) {
    const topados = j.equipos
      .map((e) => e.id)
      .filter((id) => id !== r?.equipoId && seguidosParaTope(j, id) >= tope);
    if (topados.length > 0) {
      const quedan = esperando.filter((id) => !topados.includes(id));
      const permTopado = enCancha != null && topados.includes(enCancha);
      const disponibles =
        quedan.length + (enCancha && !permTopado ? 1 : 0) + (r ? 1 : 0);
      if (disponibles >= 2) {
        if (permTopado && enCancha) {
          conflictos.push(
            `${nombre(enCancha)} ganó, pero ya jugó ${tope} partidos seguidos. Con tres equipos ` +
              `nadie juega más de ${tope} veces corridas (regla 7), así que sale a descansar ` +
              'aunque la regla 3 diría que se queda.',
          );
          enCancha = null;
        }
        for (const id of topados) {
          if (id === permanece) continue;
          reglas.push(
            `${nombre(id)} descansa este partido: jugó ${tope} seguidos (tope con tres equipos).`,
          );
        }
        esperando = quedan;
        topeAplicado = true;
      } else {
        conflictos.push(
          `No hay equipos suficientes para aplicar el tope de ${tope} partidos seguidos ` +
            '(regla 7): se ignora para que la pichanga pueda continuar.',
        );
      }
    }
  }

  // --- 3. retorno obligatorio (regla 5) ---
  if (r) {
    const disponiblesSinEl = esperando.length + (enCancha ? 1 : 0);
    const descansoCumplido = r.descansos >= DESCANSOS_OBLIGATORIOS;
    if (!descansoCumplido && disponiblesSinEl >= 2) {
      reglas.push(
        `${nombre(r.equipoId)} está descansando (ganó dos seguidas): vuelve contra el ganador de este partido.`,
      );
    } else {
      if (!descansoCumplido) {
        conflictos.push(
          `No hay equipos suficientes para que ${nombre(r.equipoId)} descanse un partido completo ` +
            `(regla 5: descansa uno y vuelve). Alternativa aplicada: entra ahora y su racha vuelve a cero.`,
        );
      }
      let rival = enCancha;
      if (rival) {
        reglas.push(
          `Retorno obligatorio: ${nombre(r.equipoId)} ganó dos consecutivas, descansó un partido y ` +
            `vuelve contra el ganador (${nombre(rival)}).`,
        );
      } else if (esperando.length > 0) {
        rival = esperando[0];
        conflictos.push(
          `El partido del descanso no dejó ganador, así que no hay "ganador" al que deba volver ` +
            `${nombre(r.equipoId)} (regla 5 vs regla 6). Alternativa aplicada: entra contra ` +
            `${nombre(rival)}, que tiene la prioridad de ingreso.`,
        );
      }
      if (rival) {
        return arma(
          rival,
          r.equipoId,
          `Retorno obligatorio de ${nombre(r.equipoId)}`,
          'retorno',
          true,
        );
      }
      conflictos.push(`No hay ningún rival disponible para ${nombre(r.equipoId)}.`);
      return null;
    }
  }

  // --- 4. el ganador se queda (reglas 3 y 4.D) ---
  if (enCancha) {
    if (esperando.length === 0) {
      conflictos.push(
        'No hay equipos disponibles para entrar. Agrega un equipo o registra el resultado para seguir.',
      );
      return null;
    }
    if (j.modalidad === 'inteligente') {
      const nuevos = esperando.filter((x) => vecesEntre(cruces, enCancha, x) === 0);
      if (nuevos.length > 0) {
        reglas.push(`${nombre(enCancha)} se queda en cancha: ganó y le faltan cruces.`);
        reglas.push(
          'Entre los que esperan manda: cruce pendiente, menos partidos, más espera, orden de llegada.',
        );
        const x = ordenarRetadores(j, nuevos, cruces, jugados, nowMs)[0];
        return arma(
          enCancha,
          x,
          `Cruce nuevo: ${nombre(enCancha)} nunca jugó contra ${nombre(x)}`,
          'cruce_nuevo',
        );
      }
      const par = mejorPar(j, esperando, cruces, jugados, nowMs, true);
      if (par) {
        conflictos.push(
          `${nombre(enCancha)} ya se enfrentó a todos los equipos que esperan: la regla 3 ` +
            '("el ganador se queda") choca con la prioridad de no repetir cruces. Alternativa ' +
            `aplicada: ${nombre(enCancha)} sale y entra el cruce pendiente ${nombre(par[0])} vs ${nombre(par[1])}.`,
        );
        return arma(par[0], par[1], 'Rotación para abrir un cruce que falta', 'rotacion_cruces');
      }
      reglas.push('Ya se jugaron todos los cruces posibles: se repite el menos jugado.');
      const x = ordenarRetadores(j, esperando, cruces, jugados, nowMs, enCancha)[0];
      return arma(enCancha, x, 'Se repite el cruce menos jugado', 'repeticion');
    }
    // Tradicional: cola pura (ya viene ordenada por salida, o sea por espera).
    reglas.push('Pichanga tradicional: el ganador se queda y entra el siguiente de la cola.');
    const x = esperando[0];
    if (vecesEntre(cruces, enCancha, x) > 0) {
      reglas.push(
        'En esta modalidad los cruces repetidos están permitidos: manda la cola, no la liguilla.',
      );
    }
    return arma(enCancha, x, `Entra ${nombre(x)}, el siguiente de la cola`, 'cola');
  }

  // --- 5. cancha vacía: hay que armar los dos lados ---
  if (esperando.length < 2) {
    conflictos.push('Hacen falta al menos dos equipos disponibles para armar un partido.');
    return null;
  }
  if (j.modalidad === 'tradicional') {
    reglas.push('Pichanga tradicional: entran los dos primeros de la cola (orden de llegada).');
    return arma(esperando[0], esperando[1], 'Entran los dos primeros de la cola', 'cola');
  }
  const pendiente = mejorPar(j, esperando, cruces, jugados, nowMs, true, objetivo);
  if (pendiente) {
    const hechos = vecesEntre(cruces, pendiente[0], pendiente[1]);
    if (hechos === 0) {
      reglas.push('Se prioriza un cruce que todavía no se jugó.');
      reglas.push('Desempate: menos partidos jugados, más tiempo esperando, orden de llegada.');
      return arma(
        pendiente[0],
        pendiente[1],
        `Cruce pendiente: ${nombre(pendiente[0])} nunca jugó contra ${nombre(pendiente[1])}`,
        'par_pendiente',
      );
    }
    reglas.push(
      `El formato pide ${objetivo} enfrentamientos por pareja: a este cruce le faltan ` +
        `${objetivo - hechos}.`,
    );
    reglas.push('Entre los cruces que deben enfrentamientos entra el que menos lleva jugados.');
    return arma(
      pendiente[0],
      pendiente[1],
      `Enfrentamiento ${hechos + 1} de ${objetivo}: ${nombre(pendiente[0])} vs ${nombre(pendiente[1])}`,
      'cuarto',
    );
  }
  const cualquiera = mejorPar(j, esperando, cruces, jugados, nowMs, false);
  if (!cualquiera) {
    conflictos.push('No se pudo armar ningún enfrentamiento con los equipos disponibles.');
    return null;
  }
  conflictos.push(
    'Ya se jugaron todos los cruces únicos posibles entre los equipos que esperan. ' +
      'Alternativa aplicada: se repite el cruce menos jugado.',
  );
  return arma(cualquiera[0], cualquiera[1], 'Se repite el cruce menos jugado', 'repeticion');
}

// ---- transiciones ---------------------------------------------------------

function sinPila(j: Jornada): Instantanea {
  const { pila, ...resto } = j;
  void pila; // la pila de deshacer no entra dentro de las instantáneas
  return resto;
}

/**
 * Estado del retorno después de mover equipos dentro/fuera de la cancha.
 *  - Si el equipo que volvía ENTRA a la cancha, el retorno se consumió.
 *  - Si un ajuste manual (o un cambio de modalidad) lo SACA de la cancha, se
 *    le devuelve el retorno: la regla 5 le garantizó ese partido.
 */
function retornoTras(j: Jornada, dentro: string[], fuera: string[]): Retorno | null {
  if (j.retorno) return dentro.includes(j.retorno.equipoId) ? null : j.retorno;
  // En las propuestas de retorno el que vuelve siempre es el visitante.
  if (j.cancha?.obligatorio && fuera.includes(j.cancha.visitanteId)) {
    return { equipoId: j.cancha.visitanteId, descansos: DESCANSOS_OBLIGATORIOS };
  }
  return null;
}

/**
 * Pide una propuesta al selector y hace la contabilidad de entrar/salir de la
 * cancha (cola, esperas, ingresos). Si el selector decide rotar al ganador
 * (modo inteligente), ese ganador vuelve a la cola aquí.
 */
function conCanchaNueva(j: Jornada, permanece: string | null, nowMs: number): Jornada {
  const prop = seleccionar(j, permanece, nowMs);
  if (!prop) {
    const cola = permanece && !j.cola.includes(permanece) ? [...j.cola, permanece] : j.cola;
    const esperaDesdeMs = { ...j.esperaDesdeMs };
    if (permanece) esperaDesdeMs[permanece] = esperaDesdeMs[permanece] ?? nowMs;
    return { ...j, cancha: null, cola, esperaDesdeMs };
  }
  const dentro = [prop.localId, prop.visitanteId];
  const esperaDesdeMs = { ...j.esperaDesdeMs };
  const esperaAcumSeg = { ...j.esperaAcumSeg };
  const ingresos = { ...j.ingresos };
  const victoriasEnCancha = { ...j.victoriasEnCancha };
  let cola = j.cola.filter((id) => !dentro.includes(id));

  // El ganador que el selector decidió sacar vuelve al final de la cola.
  if (permanece && !dentro.includes(permanece)) {
    cola = [...cola, permanece];
    esperaDesdeMs[permanece] = nowMs;
    victoriasEnCancha[permanece] = 0;
  }
  for (const id of dentro) {
    if (id === permanece) continue; // ya estaba en cancha
    const desde = esperaDesdeMs[id];
    if (desde != null) {
      esperaAcumSeg[id] = (esperaAcumSeg[id] ?? 0) + Math.max(0, (nowMs - desde) / 1000);
    }
    esperaDesdeMs[id] = null;
    ingresos[id] = (ingresos[id] ?? 0) + 1;
  }
  return {
    ...j,
    cancha: prop,
    cola,
    retorno: retornoTras(j, dentro, []),
    esperaDesdeMs,
    esperaAcumSeg,
    ingresos,
    victoriasEnCancha,
    puntosLocal: 0,
    puntosVisitante: 0,
    faltasLocal: 0,
    faltasVisitante: 0,
    reloj: relojNuevo(j.reglas.duracionSeg),
  };
}

/** Quién se quedó en cancha tras el último resultado (para recalcular). */
function permaneceActual(j: Jornada): string | null {
  const ult = j.historial[j.historial.length - 1];
  if (!ult || !j.cancha) return null;
  const g =
    ult.resultado === 'local' ? ult.localId : ult.resultado === 'visitante' ? ult.visitanteId : null;
  if (!g) return null;
  return g === j.cancha.localId || g === j.cancha.visitanteId ? g : null;
}

/** Vuelve a pedir la propuesta para el partido que todavía no empezó. */
export function recalcularCancha(j: Jornada, nowMs: number): Jornada {
  if (!j.iniciada || !j.cancha) return j;
  const perm = permaneceActual(j);
  const fuera = [j.cancha.localId, j.cancha.visitanteId].filter((id) => id !== perm);
  const esperaDesdeMs = { ...j.esperaDesdeMs };
  const ingresos = { ...j.ingresos };
  for (const id of fuera) {
    esperaDesdeMs[id] = nowMs;
    ingresos[id] = Math.max(0, (ingresos[id] ?? 0) - 1);
  }
  const base: Jornada = {
    ...j,
    cancha: null,
    cola: [...fuera, ...j.cola.filter((id) => !fuera.includes(id))],
    retorno: retornoTras(j, [], fuera),
    esperaDesdeMs,
    ingresos,
  };
  return conCanchaNueva(base, perm, nowMs);
}

/**
 * Fija un enfrentamiento a mano (el organizador manda). Mantiene coherentes la
 * cola y las esperas; si había un retorno obligatorio pendiente, se avisa y
 * queda para el siguiente partido.
 */
export function fijarEnfrentamiento(
  j: Jornada,
  localId: string,
  visitanteId: string,
  nowMs: number,
): Jornada {
  if (!j.iniciada || j.cerrada || localId === visitanteId) return j;
  const vivos = new Set(j.equipos.map((e) => e.id));
  if (!vivos.has(localId) || !vivos.has(visitanteId)) return j;
  const enCancha = j.cancha ? [j.cancha.localId, j.cancha.visitanteId] : [];
  const salen = enCancha.filter((id) => id !== localId && id !== visitanteId);
  const entran = [localId, visitanteId].filter((id) => !enCancha.includes(id));

  const esperaDesdeMs = { ...j.esperaDesdeMs };
  const esperaAcumSeg = { ...j.esperaAcumSeg };
  const ingresos = { ...j.ingresos };
  const victoriasEnCancha = { ...j.victoriasEnCancha };
  for (const id of salen) {
    esperaDesdeMs[id] = nowMs;
    ingresos[id] = Math.max(0, (ingresos[id] ?? 0) - 1);
    victoriasEnCancha[id] = 0;
  }
  for (const id of entran) {
    const desde = esperaDesdeMs[id];
    if (desde != null) {
      esperaAcumSeg[id] = (esperaAcumSeg[id] ?? 0) + Math.max(0, (nowMs - desde) / 1000);
    }
    esperaDesdeMs[id] = null;
    ingresos[id] = (ingresos[id] ?? 0) + 1;
  }
  const cruces = contarCruces(j.historial);
  const v = vecesEntre(cruces, localId, visitanteId);
  const retorno = retornoTras(j, [localId, visitanteId], salen);
  const conflictos: string[] = [];
  if (retorno && retorno.descansos >= DESCANSOS_OBLIGATORIOS) {
    conflictos.push(
      `${nombreDe(j, retorno.equipoId)} tenía el retorno obligatorio de la regla 5: ` +
        'queda pendiente para el siguiente partido.',
    );
  }
  const cancha: Enfrentamiento = {
    localId,
    visitanteId,
    codigo: 'manual',
    topeAplicado: false,
    sinDescanso: [localId, visitanteId].some(
      (id) => partidosSeguidos(j.historial, id) >= 1 && !enCancha.includes(id),
    ),
    obligatorio: false,
    nuevoCruce: v === 0,
    repeticiones: v,
    motivo: 'Enfrentamiento fijado a mano',
    reglas: ['Lo eligió el organizador, no el sistema.'],
    conflictos,
  };
  return {
    ...j,
    cancha,
    retorno,
    cola: [...salen, ...j.cola.filter((id) => id !== localId && id !== visitanteId)],
    esperaDesdeMs,
    esperaAcumSeg,
    ingresos,
    victoriasEnCancha,
    puntosLocal: 0,
    puntosVisitante: 0,
    faltasLocal: 0,
    faltasVisitante: 0,
    reloj: relojNuevo(j.reglas.duracionSeg),
  };
}

/**
 * Registra el resultado del partido en cancha y deja armado el siguiente.
 * No hace nada si no hay dos equipos asignados (requisito 7).
 */
export function registrarResultado(
  j: Jornada,
  opciones: { resultado: Resultado; monedaId?: string | null; motivoFin?: MotivoFin },
  nowMs: number,
): Jornada {
  if (!puedeRegistrar(j) || !j.cancha) return j;
  const { localId, visitanteId } = j.cancha;
  const { resultado } = opciones;
  const fin = finPorRegla(j);
  const motivoFin: MotivoFin =
    opciones.motivoFin ?? (fin ? fin.motivo : restanteMs(j, nowMs) <= 0 ? 'tiempo' : 'manual');
  // La moneda solo decide la PRIORIDAD DE INGRESO tras un empate (regla 6). En
  // la ficha no hay cola a la que volver: un periodo empatado se anota y ya.
  const monedaId =
    resultado === 'empate' && !esFicha(j)
      ? opciones.monedaId === visitanteId
        ? visitanteId
        : localId
      : null;

  const conMarcador =
    j.reglas.llevarMarcador && (j.puntosLocal > 0 || j.puntosVisitante > 0);
  const faltas = j.reglas.llevarFaltas;
  const partido: Partido = {
    ...j.cancha,
    numero: j.historial.length + 1,
    puntosLocal: j.puntosLocal,
    puntosVisitante: j.puntosVisitante,
    faltasLocal: faltas ? j.faltasLocal : 0,
    faltasVisitante: faltas ? j.faltasVisitante : 0,
    conMarcador,
    resultado,
    motivoFin,
    duracionSeg: transcurridoSeg(j, nowMs),
    monedaId,
    finMs: nowMs,
  };
  const instantanea = sinPila(pausa(j, nowMs));

  const ganadorId =
    resultado === 'local' ? localId : resultado === 'visitante' ? visitanteId : null;
  const perdedorId = ganadorId ? (ganadorId === localId ? visitanteId : localId) : null;

  const rachaVictorias = { ...j.rachaVictorias };
  const victoriasEnCancha = { ...j.victoriasEnCancha };
  const canchaAcumSeg = { ...j.canchaAcumSeg };
  const esperaDesdeMs = { ...j.esperaDesdeMs };
  canchaAcumSeg[localId] = (canchaAcumSeg[localId] ?? 0) + partido.duracionSeg;
  canchaAcumSeg[visitanteId] = (canchaAcumSeg[visitanteId] ?? 0) + partido.duracionSeg;

  // Regla 5 en curso: si el que descansa no jugó este partido, ya descansó uno.
  let retorno: Retorno | null = j.retorno;
  if (retorno) {
    retorno =
      retorno.equipoId === localId || retorno.equipoId === visitanteId
        ? null // jugó: el retorno se consumió
        : { ...retorno, descansos: retorno.descansos + 1 };
  }

  const salen: string[] = [];
  let permanece: string | null = null;

  if (!ganadorId || !perdedorId) {
    // Regla 6: empate por tiempo — los dos descansan, la moneda da prioridad.
    rachaVictorias[localId] = 0;
    rachaVictorias[visitanteId] = 0;
    victoriasEnCancha[localId] = 0;
    victoriasEnCancha[visitanteId] = 0;
    const primero = monedaId ?? localId;
    const segundo = primero === localId ? visitanteId : localId;
    salen.push(primero, segundo);
  } else {
    rachaVictorias[ganadorId] = (rachaVictorias[ganadorId] ?? 0) + 1;
    rachaVictorias[perdedorId] = 0;
    victoriasEnCancha[ganadorId] = (victoriasEnCancha[ganadorId] ?? 0) + 1;
    victoriasEnCancha[perdedorId] = 0;
    salen.push(perdedorId); // regla 3: el perdedor sale
    const seguidas = victoriasEnCancha[ganadorId] ?? 0;
    // La ficha tambien: con dos equipos, dejar "al ganador en cancha" haria
    // que a las dos victorias saltara la regla 4 y pidiera un descanso que no
    // tiene con quien cumplirse.
    const vaciarCancha = j.modalidad === 'todos_contra_todos' || esFicha(j);
    if (vaciarCancha) {
      victoriasEnCancha[ganadorId] = 0;
      salen.push(ganadorId);
    } else if (seguidas >= LIMITE_VICTORIAS) {
      // Regla 4 + 5: sale obligado y descansa un partido con retorno garantizado.
      victoriasEnCancha[ganadorId] = 0;
      if (retorno) {
        // Defensivo: ya había uno descansando. El nuevo espera al frente.
        salen.unshift(ganadorId);
      } else {
        retorno = { equipoId: ganadorId, descansos: 0 };
      }
    } else {
      permanece = ganadorId;
    }
  }
  for (const id of salen) esperaDesdeMs[id] = nowMs;

  const base: Jornada = {
    ...j,
    historial: [...j.historial, partido],
    cancha: null,
    cola: [...j.cola.filter((id) => !salen.includes(id)), ...salen],
    retorno,
    rachaVictorias,
    victoriasEnCancha,
    canchaAcumSeg,
    esperaDesdeMs,
    puntosLocal: 0,
    puntosVisitante: 0,
    faltasLocal: 0,
    faltasVisitante: 0,
    reloj: relojNuevo(j.reglas.duracionSeg),
    pila: [...j.pila, instantanea].slice(-MAX_DESHACER),
  };
  return conCanchaNueva(base, permanece, nowMs);
}

export function puedeDeshacer(j: Jornada): boolean {
  return j.pila.length > 0;
}

/** Deshace el último resultado restaurando el estado completo anterior. */
export function deshacer(j: Jornada): Jornada {
  const previa = j.pila[j.pila.length - 1];
  if (!previa) return j;
  return { ...previa, pila: j.pila.slice(0, -1) };
}

// ---- corregir el acta -----------------------------------------------------
//
// Editar un partido YA REGISTRADO corrige el acta, no la rotación: las
// estadísticas, la matriz, la liguilla y el podio se derivan de `historial`,
// así que arreglar un resultado los arregla a todos. La rotación en cambio ya
// pasó en la cancha — los equipos entraron y salieron de verdad — y no se
// recalcula: eso sería reescribir la tarde. Por eso `editarPartido` no toca
// cola, cancha, rachas ni retorno. Para corregir el partido que ACABA de
// registrarse mal está Deshacer, que sí devuelve la rotación.

/** Ganador que dicen los puntos. Empate si son iguales. */
export function resultadoDePuntos(local: number, visitante: number): Resultado {
  if (local > visitante) return 'local';
  if (visitante > local) return 'visitante';
  return 'empate';
}

export type EdicionPartido = {
  puntosLocal?: number;
  puntosVisitante?: number;
  // Las faltas se corrigen igual que los puntos: "esa quinta falta era del
  // otro equipo" es lo que se discute mientras se juega.
  faltasLocal?: number;
  faltasVisitante?: number;
  conMarcador?: boolean;
  resultado?: Resultado;
};

/**
 * Corrige un partido del historial por su `numero`. Si queda con marcador y no
 * se pidió un resultado explícito, el ganador lo dicen los puntos: un acta que
 * diga "12-7, ganó el visitante" no se la cree nadie.
 */
export function editarPartido(j: Jornada, numero: number, cambios: EdicionPartido): Jornada {
  const i = j.historial.findIndex((p) => p.numero === numero);
  if (i < 0) return j;
  const p = j.historial[i];
  const conMarcador = cambios.conMarcador ?? p.conMarcador;
  const puntosLocal = Math.max(0, Math.round(cambios.puntosLocal ?? p.puntosLocal));
  const puntosVisitante = Math.max(0, Math.round(cambios.puntosVisitante ?? p.puntosVisitante));
  const resultado =
    cambios.resultado ??
    (conMarcador ? resultadoDePuntos(puntosLocal, puntosVisitante) : p.resultado);
  const tope = (v: number) => Math.max(0, Math.min(MAX_FALTAS, Math.round(v)));
  const corregido: Partido = {
    ...p,
    conMarcador,
    puntosLocal: conMarcador ? puntosLocal : 0,
    puntosVisitante: conMarcador ? puntosVisitante : 0,
    faltasLocal: tope(cambios.faltasLocal ?? p.faltasLocal ?? 0),
    faltasVisitante: tope(cambios.faltasVisitante ?? p.faltasVisitante ?? 0),
    resultado,
    // La moneda solo tiene sentido en un empate; si deja de serlo, se va.
    monedaId: resultado === 'empate' ? p.monedaId : null,
    // El motivo deja de ser el que fue: esto se escribió a mano.
    motivoFin: 'manual',
  };
  const historial = [...j.historial];
  historial[i] = corregido;
  return { ...j, historial };
}

/**
 * Quita un partido del acta y renumera. Para el doble toque en "Ganó X", que
 * registra el mismo partido dos veces y desordena las estadísticas.
 */
export function quitarPartido(j: Jornada, numero: number): Jornada {
  if (!j.historial.some((p) => p.numero === numero)) return j;
  const historial = j.historial
    .filter((p) => p.numero !== numero)
    .map((p, i) => ({ ...p, numero: i + 1 }));
  return { ...j, historial };
}

// ---- lecturas derivadas ---------------------------------------------------

export type Prevision = {
  etiqueta: string;
  nota: string;
  prop: Enfrentamiento | null;
};

/**
 * Qué enfrentamiento recomienda el sistema DESPUÉS del partido en cancha,
 * para cada resultado posible. Se calcula corriendo el motor sobre copias.
 */
export function previsiones(j: Jornada, nowMs: number): Prevision[] {
  if (!j.cancha || !j.iniciada) return [];
  const { localId, visitanteId } = j.cancha;
  const sinHistoria: Jornada = { ...j, pila: [] };
  const correr = (resultado: Resultado, monedaId?: string) =>
    registrarResultado(sinHistoria, { resultado, monedaId, motivoFin: 'manual' }, nowMs).cancha;

  const out: Prevision[] = [
    {
      etiqueta: `Si gana ${nombreDe(j, localId)}`,
      nota: '',
      prop: correr('local'),
    },
    {
      etiqueta: `Si gana ${nombreDe(j, visitanteId)}`,
      nota: '',
      prop: correr('visitante'),
    },
  ];
  const a = correr('empate', localId);
  const b = correr('empate', visitanteId);
  const mismo =
    a && b && a.localId === b.localId && a.visitanteId === b.visitanteId;
  if (mismo || !a || !b) {
    out.push({
      etiqueta: 'Si empatan',
      nota: 'Los dos descansan (regla 6); la moneda solo decide la prioridad de ingreso.',
      prop: a,
    });
  } else {
    out.push({
      etiqueta: `Si empatan y la moneda la gana ${nombreDe(j, localId)}`,
      nota: 'Regla 6: los dos descansan.',
      prop: a,
    });
    out.push({
      etiqueta: `Si empatan y la moneda la gana ${nombreDe(j, visitanteId)}`,
      nota: 'Regla 6: los dos descansan.',
      prop: b,
    });
  }
  return out;
}

export function estadisticas(j: Jornada, nowMs: number): EstadisticaEquipo[] {
  const cruces = contarCruces(j.historial);
  const tope = topePartidosSeguidos(j.equipos.length);
  const objetivo = vueltasDe(j);
  return j.equipos.map((equipo) => {
    const id = equipo.id;
    let ganados = 0;
    let perdidos = 0;
    let empatados = 0;
    let jugados = 0;
    let puntosFavor = 0;
    let puntosContra = 0;
    let faltas = 0;
    for (const p of j.historial) {
      if (p.localId !== id && p.visitanteId !== id) continue;
      jugados++;
      const suyoLocal = p.localId === id;
      faltas += (suyoLocal ? p.faltasLocal : p.faltasVisitante) ?? 0;
      if (p.conMarcador) {
        const esLocal = p.localId === id;
        puntosFavor += esLocal ? p.puntosLocal : p.puntosVisitante;
        puntosContra += esLocal ? p.puntosVisitante : p.puntosLocal;
      }
      if (p.resultado === 'empate') empatados++;
      else if (
        (p.resultado === 'local' && p.localId === id) ||
        (p.resultado === 'visitante' && p.visitanteId === id)
      ) {
        ganados++;
      } else perdidos++;
    }
    const enCancha = Boolean(
      j.cancha && (j.cancha.localId === id || j.cancha.visitanteId === id),
    );
    const seguidos = partidosSeguidos(j.historial, id);
    const posicion = j.cola.indexOf(id);
    // El tope se evalua en la unidad del formato: con cuartos de corrido, dos
    // partidos seguidos son dos SERIES, no dos cuartos.
    const topado = tope != null && seguidosParaTope(j, id) >= tope;
    return {
      equipo,
      jugados,
      ganados,
      perdidos,
      empatados,
      rachaVictorias: j.rachaVictorias[id] ?? 0,
      victoriasEnCancha: j.victoriasEnCancha[id] ?? 0,
      partidosSeguidos: seguidos,
      topeSeguidos: topado,
      tiempoCanchaSeg: j.canchaAcumSeg[id] ?? 0,
      tiempoEsperaSeg: esperaSeg(j, id, nowMs),
      puntosFavor,
      puntosContra,
      faltas,
      ingresos: j.ingresos[id] ?? 0,
      enCancha,
      descansando: j.retorno?.equipoId === id,
      posicionCola: posicion >= 0 ? posicion + 1 : null,
      rivalesPendientes: j.equipos
        .filter((o) => o.id !== id && vecesEntre(cruces, id, o.id) < objetivo)
        .map((o) => o.id),
    };
  });
}

export function matrizCruces(j: Jornada): Matriz {
  const cruces = contarCruces(j.historial);
  const veces = j.equipos.map((a) =>
    j.equipos.map((b) => (a.id === b.id ? -1 : vecesEntre(cruces, a.id, b.id))),
  );
  return { equipos: j.equipos, veces };
}

export function liguilla(j: Jornada): Liguilla {
  const n = j.equipos.length;
  const crucesTotales = (n * (n - 1)) / 2;
  const vueltas = vueltasDe(j);
  const cruces = contarCruces(j.historial);
  let jugados = 0;
  let completos = 0;
  let enfrentamientos = 0;
  let repeticiones = 0;
  const vivos = new Set(j.equipos.map((e) => e.id));
  for (const [clave, v] of Object.entries(cruces)) {
    const [a, b] = clave.split('|');
    if (!vivos.has(a) || !vivos.has(b)) continue;
    jugados++;
    enfrentamientos += v;
    if (v >= vueltas) completos++;
    // Repeticion = lo que sobra del formato. Con una vuelta es "jugaron dos
    // veces"; con cuatro, "jugaron un quinto cuarto".
    repeticiones += Math.max(0, v - vueltas);
  }
  const porFormato =
    vueltas > 1
      ? `El formato pide ${vueltas} enfrentamientos por pareja: ${crucesTotales} cruces × ${vueltas} = ` +
        `${crucesTotales * vueltas} partidos de ${formatearDuracion(j.reglas.duracionSeg)}. ` +
        (j.reglas.cruceSeguido
          ? 'Van de corrido, como los cuartos de un partido.'
          : 'Van intercalados: entre cuarto y cuarto se juegan los otros cruces.')
      : '';
  const nota =
    j.modalidad === 'partido'
      ? `Ficha de partido: ${vueltas} periodos de ${formatearDuracion(j.reglas.duracionSeg)} entre ` +
        'dos equipos. No hay liguilla que completar.'
      : j.modalidad === 'todos_contra_todos'
      ? (porFormato ||
          `Esta modalidad completa los ${crucesTotales} cruces en exactamente ${crucesTotales} partidos, sin repetir ninguno.`)
      : j.modalidad === 'tradicional'
        ? 'La pichanga tradicional NO garantiza la liguilla completa: manda la cola y los cruces repetidos están permitidos. Cambia a "Rotación inteligente" o "Todos contra todos" si quieres que todos se enfrenten.'
        : 'Prioriza los cruces que faltan, pero no se puede garantizar la liguilla completa: la permanencia del ganador y el descanso obligatorio pueden dejar cruces sin jugar. Mídelo en el simulador.';
  return {
    crucesTotales,
    crucesJugados: jugados,
    crucesPendientes: Math.max(0, crucesTotales - jugados),
    repeticiones,
    porcentaje: crucesTotales === 0 ? 0 : Math.round((jugados / crucesTotales) * 100),
    completa: crucesTotales > 0 && completos >= crucesTotales,
    nota,
    vueltas,
    enfrentamientosTotales: crucesTotales * vueltas,
    enfrentamientosJugados: enfrentamientos,
    crucesCompletos: completos,
  };
}

/**
 * Pares a los que todavía les faltan enfrentamientos. Con una vuelta son los
 * que no se enfrentaron nunca; con varias, los que no completaron su cruce.
 */
export function crucesPendientes(j: Jornada): [string, string][] {
  const cruces = contarCruces(j.historial);
  const objetivo = vueltasDe(j);
  const out: [string, string][] = [];
  for (let i = 0; i < j.equipos.length; i++) {
    for (let k = i + 1; k < j.equipos.length; k++) {
      const a = j.equipos[i];
      const b = j.equipos[k];
      if (vecesEntre(cruces, a.id, b.id) < objetivo) out.push([a.id, b.id]);
    }
  }
  return out;
}

// ---- cruces completos (las "series") -------------------------------------
//
// Con varias vueltas el resultado que importa no es el del enfrentamiento
// suelto sino el del CRUCE: los cuatro de 8 min que el club juega como un
// partido de cuatro cuartos. Se deriva del historial, igual que todo lo demas,
// asi que corregir el acta corrige tambien las series.

function decidirSerie(s: SerieCruce, criterio: CriterioCruce): void {
  const may = (x: number, y: number) => `${Math.max(x, y)}-${Math.min(x, y)}`;
  // Sin marcador no hay suma posible: se cae a enfrentamientos ganados, que es
  // lo unico que quedo registrado.
  if (criterio === 'puntos' && s.conMarcador) {
    s.criterio = 'puntos';
    if (s.puntosA === s.puntosB) {
      s.ganadorId = null;
      s.detalle = `Empate en la suma: ${s.puntosA}-${s.puntosB}`;
      return;
    }
    s.ganadorId = s.puntosA > s.puntosB ? s.aId : s.bId;
    s.detalle = `Suma de puntos ${may(s.puntosA, s.puntosB)}`;
    return;
  }
  s.criterio = 'enfrentamientos';
  if (s.ganadosA !== s.ganadosB) {
    s.ganadorId = s.ganadosA > s.ganadosB ? s.aId : s.bId;
    s.detalle = `Enfrentamientos ganados ${may(s.ganadosA, s.ganadosB)}`;
    return;
  }
  if (s.conMarcador && s.puntosA !== s.puntosB) {
    s.ganadorId = s.puntosA > s.puntosB ? s.aId : s.bId;
    s.detalle =
      `Empate a ${s.ganadosA} enfrentamientos: desempata la suma de puntos ` +
      `(${may(s.puntosA, s.puntosB)})`;
    return;
  }
  s.ganadorId = null;
  s.detalle = s.jugados === 0 ? 'Todavía no se juega' : `Empate a ${s.ganadosA} enfrentamientos`;
}

function serieVacia(aId: string, bId: string, objetivo: number): SerieCruce {
  return {
    aId,
    bId,
    numeros: [],
    jugados: 0,
    objetivo,
    puntosA: 0,
    puntosB: 0,
    ganadosA: 0,
    ganadosB: 0,
    empatados: 0,
    conMarcador: false,
    completa: false,
    ganadorId: null,
    criterio: 'enfrentamientos',
    detalle: 'Todavía no se juega',
  };
}

/** Todos los cruces con al menos un enfrentamiento, en orden de aparición. */
export function seriesDeCruce(j: Jornada): SerieCruce[] {
  const objetivo = vueltasDe(j);
  const mapa = new Map<string, SerieCruce>();
  for (const p of j.historial) {
    const clave = clavePar(p.localId, p.visitanteId);
    let s = mapa.get(clave);
    if (!s) {
      const [aId, bId] = clave.split('|');
      s = serieVacia(aId, bId, objetivo);
      mapa.set(clave, s);
    }
    const aEsLocal = p.localId === s.aId;
    s.numeros.push(p.numero);
    s.jugados++;
    if (p.conMarcador) {
      s.conMarcador = true;
      s.puntosA += aEsLocal ? p.puntosLocal : p.puntosVisitante;
      s.puntosB += aEsLocal ? p.puntosVisitante : p.puntosLocal;
    }
    if (p.resultado === 'empate') s.empatados++;
    else {
      const gano = p.resultado === 'local' ? p.localId : p.visitanteId;
      if (gano === s.aId) s.ganadosA++;
      else s.ganadosB++;
    }
  }
  const out = [...mapa.values()];
  for (const s of out) {
    s.completa = s.jugados >= objetivo;
    decidirSerie(s, j.reglas.criterioCruce);
  }
  return out.sort((x, y) => (x.numeros[0] ?? 0) - (y.numeros[0] ?? 0));
}

/** La serie del cruce que está en cancha (vacía si es el primer cuarto). */
export function serieEnCancha(j: Jornada): SerieCruce | null {
  if (!j.cancha) return null;
  const { localId, visitanteId } = j.cancha;
  const clave = clavePar(localId, visitanteId);
  const hecha = seriesDeCruce(j).find((s) => clavePar(s.aId, s.bId) === clave);
  if (hecha) return hecha;
  const [aId, bId] = clave.split('|');
  return serieVacia(aId, bId, vueltasDe(j));
}

/** Lo que lleva un equipo dentro de una serie, visto desde su lado. */
export function ladoDeSerie(
  s: SerieCruce,
  id: string,
): { favor: number; contra: number; ganados: number; perdidos: number } {
  const esA = s.aId === id;
  return {
    favor: esA ? s.puntosA : s.puntosB,
    contra: esA ? s.puntosB : s.puntosA,
    ganados: esA ? s.ganadosA : s.ganadosB,
    perdidos: esA ? s.ganadosB : s.ganadosA,
  };
}

/** Series ganadas / empatadas / perdidas por equipo (solo cruces completos). */
export function seriesGanadas(j: Jornada): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of j.equipos) out[e.id] = 0;
  for (const s of seriesDeCruce(j)) {
    if (!s.completa || !s.ganadorId) continue;
    out[s.ganadorId] = (out[s.ganadorId] ?? 0) + 1;
  }
  return out;
}

// ---- ficha de partido (modalidad `partido`) -------------------------------
//
// Mismo principio que las series: la ficha NO se guarda, se deriva del
// historial. Cada periodo es un partido del acta con su parcial, y el
// resultado del partido sale de sumarlos. Asi, corregir un cuarto desde el
// historial corrige el total, el ganador y el podio.

function mismoCruce(p: { localId: string; visitanteId: string }, a: string, b: string): boolean {
  return (p.localId === a && p.visitanteId === b) || (p.localId === b && p.visitanteId === a);
}

/**
 * Puntos de los periodos YA CERRADOS del partido en cancha, orientados a los
 * lados de la cancha. Es lo que convierte cuatro parciales en un marcador de
 * partido: el tablero y la TV muestran `acumulado + lo que va del periodo`,
 * que es el numero que la gente espera ver en un partido de basquet.
 *
 * Solo la ficha lo usa: en el triangular intercalado los cuartos de un cruce
 * se juegan con otros partidos en medio, y ahi acumular confundiria.
 */
export function acumuladoFicha(j: Jornada): { local: number; visitante: number } {
  if (!esFicha(j) || !j.cancha) return { local: 0, visitante: 0 };
  const { localId, visitanteId } = j.cancha;
  let local = 0;
  let visitante = 0;
  for (const p of j.historial) {
    if (!p.conMarcador || !mismoCruce(p, localId, visitanteId)) continue;
    const derecho = p.localId === localId;
    local += derecho ? p.puntosLocal : p.puntosVisitante;
    visitante += derecho ? p.puntosVisitante : p.puntosLocal;
  }
  return { local, visitante };
}

/**
 * Que periodo de la ficha se esta jugando. Fuera de la ficha devuelve null:
 * en las otras modalidades el partido en cancha no es parte de nada mayor.
 */
export function periodoEnCancha(
  j: Jornada,
): { indice: number; corta: string; nombre: string; extra: boolean; total: number } | null {
  if (!esFicha(j) || !j.cancha) return null;
  const { localId, visitanteId } = j.cancha;
  const indice = j.historial.filter((p) => mismoCruce(p, localId, visitanteId)).length;
  return { indice, ...nombrePeriodo(indice, cuartosDe(j)), total: vueltasDe(j) };
}

/** Marcador del PARTIDO ahora mismo: lo acumulado mas el periodo en curso. */
export function marcadorFicha(j: Jornada): { local: number; visitante: number } {
  const acum = acumuladoFicha(j);
  return { local: acum.local + j.puntosLocal, visitante: acum.visitante + j.puntosVisitante };
}

/** El acta completa del partido: un periodo por fila, jugados y por jugar. */
export function fichaDePartido(j: Jornada): Ficha | null {
  const dos = equiposDeFicha(j);
  if (!dos) return null;
  const [a, b] = dos;
  const cuartos = cuartosDe(j);
  const prorrogas = prorrogasDe(j);
  const jugadosDelCruce = j.historial.filter((p) => mismoCruce(p, a.id, b.id));
  // Si alguien bajo los periodos despues de jugarlos, la ficha muestra todo lo
  // que se jugo: esconder un cuarto del acta seria perder un resultado real.
  const total = Math.max(cuartos + prorrogas, jugadosDelCruce.length);
  const enCanchaAhora = Boolean(j.cancha && mismoCruce(j.cancha, a.id, b.id));

  const periodos: PeriodoFicha[] = [];
  let puntosA = 0;
  let puntosB = 0;
  let ganadosA = 0;
  let ganadosB = 0;
  let empatados = 0;
  let conMarcador = false;
  let faltasA = 0;
  let faltasB = 0;
  let conFaltas = false;
  let duracionSeg = 0;
  for (let i = 0; i < total; i++) {
    const et = nombrePeriodo(i, cuartos);
    const p = jugadosDelCruce[i];
    if (!p) {
      periodos.push({
        indice: i,
        ...et,
        numero: null,
        jugado: false,
        enCurso: enCanchaAhora && i === jugadosDelCruce.length,
        puntosA: 0,
        puntosB: 0,
        faltasA: 0,
        faltasB: 0,
        conMarcador: false,
        resultado: null,
        duracionSeg: 0,
      });
      continue;
    }
    const derecho = p.localId === a.id;
    const pa = p.conMarcador ? (derecho ? p.puntosLocal : p.puntosVisitante) : 0;
    const pb = p.conMarcador ? (derecho ? p.puntosVisitante : p.puntosLocal) : 0;
    // Jornadas guardadas antes de las faltas no traen los campos: `?? 0`.
    const fa = (derecho ? p.faltasLocal : p.faltasVisitante) ?? 0;
    const fb = (derecho ? p.faltasVisitante : p.faltasLocal) ?? 0;
    puntosA += pa;
    puntosB += pb;
    faltasA += fa;
    faltasB += fb;
    if (fa > 0 || fb > 0) conFaltas = true;
    if (p.conMarcador) conMarcador = true;
    duracionSeg += p.duracionSeg;
    if (p.resultado === 'empate') empatados++;
    else {
      const gano = p.resultado === 'local' ? p.localId : p.visitanteId;
      if (gano === a.id) ganadosA++;
      else ganadosB++;
    }
    periodos.push({
      indice: i,
      ...et,
      numero: p.numero,
      jugado: true,
      enCurso: false,
      puntosA: pa,
      puntosB: pb,
      faltasA: fa,
      faltasB: fb,
      conMarcador: p.conMarcador,
      resultado: p.resultado,
      duracionSeg: p.duracionSeg,
    });
  }

  // El ganador se decide igual que un cruce: la ficha es una serie con nombre
  // de partido, asi que comparten la regla (y el "cae a periodos ganados"
  // cuando no se llevo marcador).
  const serie: SerieCruce = {
    aId: a.id,
    bId: b.id,
    numeros: periodos.filter((x) => x.numero != null).map((x) => x.numero as number),
    jugados: jugadosDelCruce.length,
    objetivo: total,
    puntosA,
    puntosB,
    ganadosA,
    ganadosB,
    empatados,
    conMarcador,
    completa: jugadosDelCruce.length >= total,
    ganadorId: null,
    criterio: 'puntos',
    detalle: '',
  };
  decidirSerie(serie, j.reglas.criterioCruce);

  return {
    aId: a.id,
    bId: b.id,
    tipo: tipoPeriodo(cuartos),
    cuartos,
    prorrogas,
    total,
    periodos,
    jugados: jugadosDelCruce.length,
    puntosA,
    puntosB,
    ganadosA,
    ganadosB,
    empatados,
    conMarcador,
    faltasA,
    faltasB,
    // Tambien cuenta como "con faltas" si se estan contando ahora mismo: en el
    // primer cuarto todavia no hay ninguna anotada y la fila igual tiene que
    // aparecer, o el contador del tablero no se refleja en la ficha.
    conFaltas: conFaltas || j.reglas.llevarFaltas,
    completo: serie.completa,
    ganadorId: serie.ganadorId,
    empatado: serie.completa && serie.ganadorId == null,
    detalle: serie.detalle,
    duracionSeg,
  };
}
