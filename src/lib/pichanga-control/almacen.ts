// src/lib/pichanga-control/almacen.ts
// Persistencia de las jornadas. Hoy es localStorage (la vista funciona sin
// cuenta y sin red, que es lo que se necesita en la cancha), pero todo pasa por
// la interfaz `Repositorio`: para sincronizar entre dispositivos basta con
// implementarla contra Supabase sin tocar el motor ni los componentes.
//
// La lectura es TOLERANTE a propósito: si una jornada guardada viene de una
// versión anterior del tipo, se rellena con valores por defecto en vez de
// perder la jornada del domingo pasado.

import { nuevoSlug } from './motor';
import {
  COLORES_EQUIPO,
  MAX_FALTAS,
  MAX_PRORROGAS,
  MAX_VUELTAS,
  REGLAS_POR_DEFECTO,
  type CriterioCruce,
  type Equipo,
  type Jornada,
  type Modalidad,
  type Partido,
} from './tipos';

export const CLAVE_ALMACEN = 'pichanga-control.v1';
export const VERSION = 1;
export const MAX_JORNADAS = 24; // se podan las más antiguas

export type Guardado = {
  version: number;
  jornadas: Jornada[];
  activaId: string | null;
};

export interface Repositorio {
  cargar(): Guardado;
  guardar(g: Guardado): void;
}

export function guardadoVacio(): Guardado {
  return { version: VERSION, jornadas: [], activaId: null };
}

const MODALIDADES_VALIDAS: Modalidad[] = [
  'tradicional',
  'todos_contra_todos',
  'inteligente',
  'partido',
];

function num(x: unknown, pordefecto: number): number {
  return typeof x === 'number' && Number.isFinite(x) ? x : pordefecto;
}

function texto(x: unknown, pordefecto: string): string {
  return typeof x === 'string' ? x : pordefecto;
}

function mapaNumeros(x: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
  }
  return out;
}

export function normalizarJornada(bruto: unknown): Jornada | null {
  if (!bruto || typeof bruto !== 'object') return null;
  const j = bruto as Record<string, unknown>;
  if (typeof j.id !== 'string' || !Array.isArray(j.equipos)) return null;
  const equipos = (j.equipos as unknown[])
    .map((e, i): Equipo | null => {
      const o = (e ?? {}) as Record<string, unknown>;
      if (typeof o.id !== 'string') return null;
      // Jornadas guardadas antes de los colores: se reparte la paleta por
      // orden de llegada en vez de pintarlas todas del mismo color.
      const color = COLORES_EQUIPO.find((c) => c.id === o.color)?.id
        ?? COLORES_EQUIPO[i % COLORES_EQUIPO.length].id;
      return { id: o.id, nombre: texto(o.nombre, `Equipo ${i + 1}`), orden: num(o.orden, i + 1), color };
    })
    .filter((e): e is Equipo => e != null);
  const reglasBrutas = (j.reglas ?? {}) as Record<string, unknown>;
  const historial = (Array.isArray(j.historial) ? j.historial : [])
    .filter((p): p is Partido => {
      const o = (p ?? {}) as Record<string, unknown>;
      return typeof o.localId === 'string' && typeof o.visitanteId === 'string';
    })
    .map((p, i) => ({
      ...p,
      numero: num(p.numero, i + 1),
      // Partidos guardados antes de las faltas: cero, que es lo que se contó.
      faltasLocal: Math.max(0, Math.min(MAX_FALTAS, num(p.faltasLocal, 0))),
      faltasVisitante: Math.max(0, Math.min(MAX_FALTAS, num(p.faltasVisitante, 0))),
      conMarcador: typeof p.conMarcador === 'boolean' ? p.conMarcador : p.puntosLocal > 0 || p.puntosVisitante > 0,
      repeticiones: num(p.repeticiones, 0),
      codigo: p.codigo ?? 'cola',
      topeAplicado: Boolean(p.topeAplicado),
      sinDescanso: Boolean(p.sinDescanso),
      reglas: Array.isArray(p.reglas) ? p.reglas : [],
      conflictos: Array.isArray(p.conflictos) ? p.conflictos : [],
    }));
  const modalidad = MODALIDADES_VALIDAS.includes(j.modalidad as Modalidad)
    ? (j.modalidad as Modalidad)
    : 'inteligente';
  const relojBruto = (j.reloj ?? {}) as Record<string, unknown>;
  const reglas = {
    duracionSeg: num(reglasBrutas.duracionSeg, REGLAS_POR_DEFECTO.duracionSeg),
    puntosObjetivo: num(reglasBrutas.puntosObjetivo, REGLAS_POR_DEFECTO.puntosObjetivo),
    diferenciaKo: num(reglasBrutas.diferenciaKo, REGLAS_POR_DEFECTO.diferenciaKo),
    pausaSeg: num(reglasBrutas.pausaSeg, REGLAS_POR_DEFECTO.pausaSeg),
    llevarMarcador:
      typeof reglasBrutas.llevarMarcador === 'boolean' ? reglasBrutas.llevarMarcador : true,
    // Jornadas guardadas antes del formato por cuartos: una vuelta, que es
    // exactamente lo que hacian.
    vueltas: Math.max(1, Math.min(MAX_VUELTAS, Math.round(num(reglasBrutas.vueltas, 1)))),
    criterioCruce:
      reglasBrutas.criterioCruce === 'enfrentamientos'
        ? ('enfrentamientos' as CriterioCruce)
        : ('puntos' as CriterioCruce),
    cruceSeguido: Boolean(reglasBrutas.cruceSeguido),
    jugarAlTiempo: Boolean(reglasBrutas.jugarAlTiempo),
    // Jornadas guardadas antes de las faltas de equipo: la ficha las cuenta
    // (es el acta de un partido), la pichanga de 5 min no.
    llevarFaltas:
      typeof reglasBrutas.llevarFaltas === 'boolean'
        ? reglasBrutas.llevarFaltas
        : modalidad === 'partido',
    // Jornadas guardadas antes de la ficha: sin tiempos extra.
    prorrogas: Math.max(0, Math.min(MAX_PRORROGAS, Math.round(num(reglasBrutas.prorrogas, 0)))),
  };
  const ids = new Set(equipos.map((e) => e.id));
  const creadaMs = num(j.creadaMs, Date.now());
  return {
    id: j.id,
    slug: typeof j.slug === 'string' && j.slug.length > 0 ? j.slug : nuevoSlug(),
    nombre: texto(j.nombre, 'Jornada'),
    creadaMs,
    marcadorId: typeof j.marcadorId === 'string' ? j.marcadorId : null,
    marcadorSlug: typeof j.marcadorSlug === 'string' ? j.marcadorSlug : null,
    actualizadaMs: num(j.actualizadaMs, creadaMs),
    subidaMs: num(j.subidaMs, 0),
    revRemota: num(j.revRemota, 0),
    inicioMs: typeof j.inicioMs === 'number' ? j.inicioMs : null,
    modalidad,
    reglas,
    esDemo: Boolean(j.esDemo),
    iniciada: Boolean(j.iniciada),
    cerrada: Boolean(j.cerrada),
    equipos,
    historial,
    cancha: (j.cancha ?? null) as Jornada['cancha'],
    puntosLocal: num(j.puntosLocal, 0),
    puntosVisitante: num(j.puntosVisitante, 0),
    faltasLocal: Math.max(0, Math.min(MAX_FALTAS, num(j.faltasLocal, 0))),
    faltasVisitante: Math.max(0, Math.min(MAX_FALTAS, num(j.faltasVisitante, 0))),
    reloj: {
      corriendo: Boolean(relojBruto.corriendo),
      inicioMs: typeof relojBruto.inicioMs === 'number' ? relojBruto.inicioMs : null,
      restanteMs: num(relojBruto.restanteMs, reglas.duracionSeg * 1000),
    },
    cola: (Array.isArray(j.cola) ? j.cola : []).filter(
      (x): x is string => typeof x === 'string' && ids.has(x),
    ),
    retorno:
      j.retorno && typeof j.retorno === 'object'
        ? {
            equipoId: texto((j.retorno as Record<string, unknown>).equipoId, ''),
            descansos: num((j.retorno as Record<string, unknown>).descansos, 0),
          }
        : null,
    victoriasEnCancha: mapaNumeros(j.victoriasEnCancha),
    rachaVictorias: mapaNumeros(j.rachaVictorias),
    esperaDesdeMs: Object.fromEntries(
      Object.entries((j.esperaDesdeMs ?? {}) as Record<string, unknown>).map(([k, v]) => [
        k,
        typeof v === 'number' ? v : null,
      ]),
    ),
    esperaAcumSeg: mapaNumeros(j.esperaAcumSeg),
    canchaAcumSeg: mapaNumeros(j.canchaAcumSeg),
    ingresos: mapaNumeros(j.ingresos),
    pila: [],
  };
}

export function normalizar(bruto: unknown): Guardado {
  if (!bruto || typeof bruto !== 'object') return guardadoVacio();
  const g = bruto as Record<string, unknown>;
  const jornadas = (Array.isArray(g.jornadas) ? g.jornadas : [])
    .map(normalizarJornada)
    .filter((j): j is Jornada => j != null);
  const activaId =
    typeof g.activaId === 'string' && jornadas.some((j) => j.id === g.activaId)
      ? g.activaId
      : (jornadas[0]?.id ?? null);
  return { version: VERSION, jornadas, activaId };
}

/** Deja las jornadas más recientes y recorta la pila de deshacer al guardar. */
export function paraGuardar(g: Guardado): Guardado {
  const jornadas = [...g.jornadas]
    .sort((a, b) => b.creadaMs - a.creadaMs)
    .slice(0, MAX_JORNADAS)
    // La pila de deshacer es de la sesión: guardarla multiplicaría el tamaño.
    .map((j) => ({ ...j, pila: [] }));
  return {
    version: VERSION,
    jornadas,
    activaId: jornadas.some((j) => j.id === g.activaId) ? g.activaId : (jornadas[0]?.id ?? null),
  };
}

export const repoLocal: Repositorio = {
  cargar() {
    if (typeof window === 'undefined') return guardadoVacio();
    try {
      const bruto = window.localStorage.getItem(CLAVE_ALMACEN);
      return bruto ? normalizar(JSON.parse(bruto)) : guardadoVacio();
    } catch {
      return guardadoVacio();
    }
  },
  guardar(g) {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(CLAVE_ALMACEN, JSON.stringify(paraGuardar(g)));
    } catch {
      // Cuota llena o modo privado: la jornada sigue viva en memoria.
    }
  },
};
