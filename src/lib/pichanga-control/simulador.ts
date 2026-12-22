// src/lib/pichanga-control/simulador.ts
// Corre jornadas completas sobre el motor real (no una copia simplificada) para
// medir qué tan bien rota cada modalidad. El azar va con semilla: dos
// modalidades comparadas con la misma semilla reciben la MISMA secuencia de
// ganadores, así la diferencia que se ve es del algoritmo y no de la suerte.
//
// Los partidos simulados NO llevan marcador: inventar puntajes sería meter
// datos ficticios como si fueran resultados reales.

import {
  agregarEquipo,
  crearJornada,
  estadisticas,
  iniciarJornada,
  liguilla,
  nuevoSlug,
  registrarResultado,
} from './motor';
import {
  REGLAS_POR_DEFECTO,
  type Jornada,
  type Modalidad,
  type Reglas,
  type Resultado,
} from './tipos';

export const NOMBRES_DEMO = [
  'Los Titanes',
  'CMT',
  'Los Veteranos',
  'Trinitarios',
  'Los Halcones',
  'Lakers',
  'Warriors',
];

/** PRNG sembrado (mulberry32): mismo semilla, misma jornada. */
export function rngSembrado(semilla: number): () => number {
  let t = semilla >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export type OpcionesSimulacion = {
  nombres: string[];
  modalidad: Modalidad;
  maxPartidos: number;
  probEmpate: number; // 0..1
  semilla: number;
  reglas?: Partial<Reglas>;
  /** Corta en cuanto se completan todos los cruces únicos. */
  pararAlCompletar?: boolean;
};

export type ResumenSimulacion = {
  modalidad: Modalidad;
  equipos: number;
  partidos: number;
  crucesTotales: number;
  crucesJugados: number;
  porcentaje: number;
  completa: boolean;
  partidosHastaCompletar: number | null;
  repeticiones: number;
  minPartidos: number;
  maxPartidos: number;
  brecha: number; // max - min partidos por equipo (equidad)
  empates: number;
  retornos: number; // veces que se aplicó la regla 4/5
  topeSeguidos: number; // veces que la regla 7 obligó a descansar
  rotacionesPorCruce: number; // veces que el ganador salió para abrir un cruce
  minutosHastaCompletar: number | null;
  minutosJugados: number;
  esperaMaxSeg: number;
  conflictos: string[];
  jornada: Jornada;
};

export function simular(op: OpcionesSimulacion): ResumenSimulacion {
  const reglas: Reglas = {
    ...REGLAS_POR_DEFECTO,
    ...op.reglas,
    llevarMarcador: false,
  };
  const paso = (reglas.duracionSeg + reglas.pausaSeg) * 1000;
  let j = crearJornada({
    nombre: `Simulación ${op.nombres.length} equipos`,
    modalidad: op.modalidad,
    reglas,
    esDemo: true,
    creadaMs: 0,
  });
  for (const n of op.nombres) j = agregarEquipo(j, n, 0);
  let t = 0;
  j = iniciarJornada(j, t);

  const rnd = rngSembrado(op.semilla);
  const conflictos = new Set<string>();
  let empates = 0;
  let retornos = 0;
  let topeSeguidos = 0;
  let rotaciones = 0;
  let hastaCompletar: number | null = null;
  const totalCruces = (op.nombres.length * (op.nombres.length - 1)) / 2;

  for (let i = 0; i < op.maxPartidos; i++) {
    const cancha = j.cancha;
    if (!cancha) break;
    if (cancha.topeAplicado) topeSeguidos++;
    if (cancha.codigo === 'rotacion_cruces') rotaciones++;
    for (const c of cancha.conflictos) conflictos.add(c);

    t += paso;
    const x = rnd();
    const resultado: Resultado =
      x < op.probEmpate
        ? 'empate'
        : x < op.probEmpate + (1 - op.probEmpate) / 2
          ? 'local'
          : 'visitante';
    const monedaId = rnd() < 0.5 ? cancha.localId : cancha.visitanteId;
    const retornoAntes = j.retorno?.equipoId ?? null;
    // El reloj se consume completo: el partido duró lo que dura un partido.
    const conRelojGastado: Jornada = {
      ...j,
      reloj: { corriendo: false, inicioMs: null, restanteMs: 0 },
    };
    j = registrarResultado(
      conRelojGastado,
      { resultado, monedaId, motivoFin: 'tiempo' },
      t,
    );
    if (resultado === 'empate') empates++;
    if (j.retorno && j.retorno.equipoId !== retornoAntes) retornos++;
    const lig = liguilla(j);
    if (lig.completa && hastaCompletar == null) {
      hastaCompletar = j.historial.length;
      if (op.pararAlCompletar) break;
    }
  }

  const lig = liguilla(j);
  const stats = estadisticas(j, t);
  const jugados = stats.map((s) => s.jugados);
  const min = jugados.length ? Math.min(...jugados) : 0;
  const max = jugados.length ? Math.max(...jugados) : 0;
  return {
    modalidad: op.modalidad,
    equipos: op.nombres.length,
    partidos: j.historial.length,
    crucesTotales: totalCruces,
    crucesJugados: lig.crucesJugados,
    porcentaje: lig.porcentaje,
    completa: lig.completa,
    partidosHastaCompletar: hastaCompletar,
    repeticiones: lig.repeticiones,
    minPartidos: min,
    maxPartidos: max,
    brecha: max - min,
    empates,
    retornos,
    topeSeguidos,
    rotacionesPorCruce: rotaciones,
    minutosHastaCompletar:
      hastaCompletar == null
        ? null
        : Math.round((hastaCompletar * (reglas.duracionSeg + reglas.pausaSeg)) / 60),
    minutosJugados: Math.round((j.historial.length * (reglas.duracionSeg + reglas.pausaSeg)) / 60),
    esperaMaxSeg: stats.reduce((a, s) => Math.max(a, s.tiempoEsperaSeg), 0),
    conflictos: [...conflictos],
    jornada: j,
  };
}

export type ComparacionModalidad = {
  modalidad: Modalidad;
  corridas: number;
  porcentajePromedio: number;
  completaron: number;
  partidosHastaCompletar: number | null; // promedio de las que completaron
  repeticionesPromedio: number;
  brechaPromedio: number;
  brechaMax: number;
  minutosHastaCompletar: number | null;
  topeSeguidos: number;
  conflictos: string[];
};

/**
 * Compara las tres modalidades con las MISMAS semillas y el mismo tope de
 * partidos. `maxPartidos` por defecto: dos veces los cruces únicos, que es el
 * margen razonable de una jornada real de domingo.
 */
export function compararModalidades(op: {
  nombres: string[];
  corridas: number;
  maxPartidos?: number;
  probEmpate: number;
  semilla: number;
  reglas?: Partial<Reglas>;
}): ComparacionModalidad[] {
  const n = op.nombres.length;
  // Con varios enfrentamientos por pareja hacen falta mas partidos para que la
  // liguilla pueda cerrarse: si no, "todos contra todos" saldria incompleta por
  // falta de margen y no por la rotacion.
  const vueltas = Math.max(1, Math.round(op.reglas?.vueltas ?? 1));
  const tope = op.maxPartidos ?? Math.max(6, n * (n - 1) * vueltas);
  const modalidades: Modalidad[] = ['tradicional', 'todos_contra_todos', 'inteligente'];
  return modalidades.map((modalidad) => {
    const corridas: ResumenSimulacion[] = [];
    for (let k = 0; k < op.corridas; k++) {
      corridas.push(
        simular({
          nombres: op.nombres,
          modalidad,
          maxPartidos: tope,
          probEmpate: op.probEmpate,
          semilla: op.semilla + k * 7919,
          reglas: op.reglas,
        }),
      );
    }
    const prom = (f: (r: ResumenSimulacion) => number) =>
      corridas.reduce((a, r) => a + f(r), 0) / Math.max(1, corridas.length);
    const completaron = corridas.filter((r) => r.partidosHastaCompletar != null);
    const conflictos = new Set<string>();
    for (const r of corridas) for (const c of r.conflictos) conflictos.add(c);
    return {
      modalidad,
      corridas: corridas.length,
      porcentajePromedio: Math.round(prom((r) => r.porcentaje)),
      completaron: completaron.length,
      partidosHastaCompletar: completaron.length
        ? Math.round(
            (completaron.reduce((a, r) => a + (r.partidosHastaCompletar ?? 0), 0) /
              completaron.length) *
              10,
          ) / 10
        : null,
      repeticionesPromedio: Math.round(prom((r) => r.repeticiones) * 10) / 10,
      brechaPromedio: Math.round(prom((r) => r.brecha) * 10) / 10,
      brechaMax: corridas.reduce((a, r) => Math.max(a, r.brecha), 0),
      minutosHastaCompletar: completaron.length
        ? Math.round(
            completaron.reduce((a, r) => a + (r.minutosHastaCompletar ?? 0), 0) /
              completaron.length,
          )
        : null,
      topeSeguidos: corridas.reduce((a, r) => a + r.topeSeguidos, 0),
      conflictos: [...conflictos],
    };
  });
}

/** Jornada de demostración (marcada como demo, nunca como resultados reales). */
export function jornadaDemo(op?: {
  equipos?: number;
  modalidad?: Modalidad;
  partidos?: number;
  semilla?: number;
}): Jornada {
  const cuantos = Math.min(NOMBRES_DEMO.length, Math.max(3, op?.equipos ?? 7));
  const r = simular({
    nombres: NOMBRES_DEMO.slice(0, cuantos),
    modalidad: op?.modalidad ?? 'inteligente',
    maxPartidos: op?.partidos ?? 8,
    probEmpate: 0.12,
    semilla: op?.semilla ?? 20260311,
  });
  const ahora = Date.now();
  // Se re-sella con la fecha de hoy para que las esperas se vean coherentes.
  const corrimiento = ahora - (r.jornada.historial.at(-1)?.finMs ?? 0);
  return {
    ...r.jornada,
    id: `demo-${Math.random().toString(36).slice(2, 8)}`,
    slug: nuevoSlug(),
    nombre: 'Jornada de demostración',
    esDemo: true,
    creadaMs: ahora,
    inicioMs: (r.jornada.inicioMs ?? 0) + corrimiento,
    historial: r.jornada.historial.map((p) => ({ ...p, finMs: p.finMs + corrimiento })),
    esperaDesdeMs: Object.fromEntries(
      Object.entries(r.jornada.esperaDesdeMs).map(([k, v]) => [k, v == null ? null : v + corrimiento]),
    ),
    reglas: { ...r.jornada.reglas, llevarMarcador: true },
  };
}
