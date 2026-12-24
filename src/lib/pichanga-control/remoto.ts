// src/lib/pichanga-control/remoto.ts
// Sincronización de las jornadas con Supabase (SQL 42), desde el navegador.
//
// Es LOCAL PRIMERO a propósito: en la cancha la señal se cae, así que la
// jornada se opera siempre contra localStorage y la base es respaldo, historial
// y enlace público. De ahí las reglas de mezcla:
//   * jornada local con cambios sin subir  -> gana la local (se sube)
//   * jornada local limpia y remota nueva  -> gana la remota (se adopta)
//   * jornada que solo existe en un lado   -> se copia al otro
// Con un único operador por jornada esto no tiene casos ambiguos; si alguna vez
// hay dos, el último en escribir manda y queda registrado en `rev`.
//
// Si la migración 42 no corrió, todo devuelve 'sin_tabla' y la vista sigue
// funcionando en local (mismo criterio que el resto del proyecto).
'use client';

import { createClient } from '@/lib/supabase/client';
import { normalizarJornada } from './almacen';
import type { Marcador } from '@/lib/types';
import type { Jornada } from './tipos';

export type ResultadoSync =
  | { ok: true }
  | { ok: false; motivo: 'sin_tabla' | 'sin_permiso' | 'error'; detalle?: string };

export type FilaJornada = {
  id: string;
  slug: string;
  nombre: string;
  modalidad: string;
  iniciada: boolean;
  cerrada: boolean;
  es_demo: boolean;
  estado: unknown;
  marcador_id: string | null;
  creada_ms: number;
  actualizada_ms: number;
  rev: number;
};

const COLUMNAS =
  'id, slug, nombre, modalidad, iniciada, cerrada, es_demo, estado, marcador_id, creada_ms, actualizada_ms, rev';

function faltaLaTabla(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  const m = error.message ?? '';
  return /pichanga_jornadas/.test(m) && /(does not exist|schema cache)/i.test(m);
}

/** Fila de la base -> jornada del motor (ya normalizada y marcada como limpia). */
export function aJornada(fila: FilaJornada): Jornada | null {
  const base = normalizarJornada(fila.estado);
  if (!base) return null;
  return {
    ...base,
    id: fila.id,
    slug: fila.slug,
    nombre: fila.nombre,
    marcadorId: fila.marcador_id ?? base.marcadorId ?? null,
    actualizadaMs: fila.actualizada_ms,
    subidaMs: fila.actualizada_ms, // viene de la base: no hay nada que subir
    revRemota: fila.rev,
  };
}

function aFila(j: Jornada, perfilId: string): Record<string, unknown> {
  return {
    id: j.id,
    slug: j.slug,
    nombre: j.nombre,
    modalidad: j.modalidad,
    iniciada: j.iniciada,
    cerrada: j.cerrada,
    es_demo: j.esDemo,
    // La pila de deshacer es de la sesión: no viaja.
    estado: { ...j, pila: [] },
    marcador_id: j.marcadorId,
    creada_ms: j.creadaMs,
    actualizada_ms: j.actualizadaMs,
    creado_por: perfilId,
  };
}

export async function cargarJornadasRemotas(): Promise<
  { ok: true; jornadas: Jornada[] } | { ok: false; motivo: 'sin_tabla' | 'error' }
> {
  const { data, error } = await createClient()
    .from('pichanga_jornadas')
    .select(COLUMNAS)
    .order('creada_ms', { ascending: false })
    .limit(60);
  if (error) return { ok: false, motivo: faltaLaTabla(error) ? 'sin_tabla' : 'error' };
  const jornadas = ((data ?? []) as unknown as FilaJornada[])
    .map(aJornada)
    .filter((j): j is Jornada => j != null);
  return { ok: true, jornadas };
}

export async function cargarJornadaPorSlug(slug: string): Promise<Jornada | null> {
  const { data, error } = await createClient()
    .from('pichanga_jornadas')
    .select(COLUMNAS)
    .eq('slug', slug)
    .maybeSingle();
  if (error || !data) return null;
  return aJornada(data as unknown as FilaJornada);
}

/** Sube la jornada (insert o update). Devuelve el `rev` nuevo. */
export async function subirJornada(
  j: Jornada,
  perfilId: string,
): Promise<{ ok: true; rev: number } | { ok: false; motivo: 'sin_tabla' | 'sin_permiso' | 'error'; detalle?: string }> {
  const { data, error } = await createClient()
    .from('pichanga_jornadas')
    .upsert(aFila(j, perfilId), { onConflict: 'id' })
    .select('rev')
    .single();
  if (error) {
    if (faltaLaTabla(error)) return { ok: false, motivo: 'sin_tabla' };
    // RLS rechaza a quien no es admin: no es un fallo que haya que reintentar.
    const esRls = error.code === '42501' || /row-level security/i.test(error.message ?? '');
    return {
      ok: false,
      motivo: esRls ? 'sin_permiso' : 'error',
      detalle: error.message,
    };
  }
  return { ok: true, rev: (data as { rev: number }).rev };
}

export async function borrarJornadaRemota(id: string): Promise<boolean> {
  const { error } = await createClient().from('pichanga_jornadas').delete().eq('id', id);
  return !error;
}

/**
 * Mezcla lo remoto con lo local. No muta: devuelve la lista resultante y qué
 * jornadas quedaron pendientes de subir.
 */
export function mezclar(
  locales: Jornada[],
  remotas: Jornada[],
): { jornadas: Jornada[]; porSubir: Jornada[] } {
  const porId = new Map(locales.map((j) => [j.id, j]));
  for (const remota of remotas) {
    const local = porId.get(remota.id);
    if (!local) {
      porId.set(remota.id, remota);
      continue;
    }
    const localSucia = local.actualizadaMs > local.subidaMs;
    if (!localSucia && remota.actualizadaMs >= local.actualizadaMs) {
      porId.set(remota.id, remota);
    }
    // Si la local tiene cambios sin subir, se queda y se sube abajo.
  }
  const jornadas = [...porId.values()].sort((a, b) => b.creadaMs - a.creadaMs);
  const porSubir = jornadas.filter((j) => !j.esDemo && j.actualizadaMs > j.subidaMs);
  return { jornadas, porSubir };
}

// ---- marcador enlazado ----------------------------------------------------
// Nombres, puntos y duración se escriben directo (RLS de admin). El RELOJ no
// se toca aquí: va por la RPC atómica `marcador_reloj` (lib/marcador-acciones),
// que resuelve play/reset/ajuste con SELECT ... FOR UPDATE.

export async function cargarMarcador(id: string): Promise<Marcador | null> {
  const { data, error } = await createClient()
    .from('marcadores')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return null;
  return data as Marcador;
}

export async function empujarMarcador(
  id: string,
  datos: {
    nombreLocal?: string;
    nombreVisitante?: string;
    puntosLocal?: number;
    puntosVisitante?: number;
    faltasLocal?: number;
    faltasVisitante?: number;
    duracionSeg?: number;
    titulo?: string;
    colorLocal?: string;
    colorVisitante?: string;
  },
): Promise<boolean> {
  const fila: Record<string, unknown> = {};
  if (datos.nombreLocal != null) fila.nombre_local = datos.nombreLocal.slice(0, 40) || 'LOCAL';
  if (datos.nombreVisitante != null)
    fila.nombre_visitante = datos.nombreVisitante.slice(0, 40) || 'VISITANTE';
  if (datos.puntosLocal != null) fila.puntos_local = Math.max(0, datos.puntosLocal);
  if (datos.puntosVisitante != null) fila.puntos_visitante = Math.max(0, datos.puntosVisitante);
  // Las faltas de equipo del periodo en curso: la pantalla grande ya tiene el
  // casillero (y el BONUS), solo le faltaba quien se lo llenara.
  if (datos.faltasLocal != null) fila.faltas_local = Math.max(0, datos.faltasLocal);
  if (datos.faltasVisitante != null) fila.faltas_visitante = Math.max(0, datos.faltasVisitante);
  if (datos.duracionSeg != null) fila.duracion_periodo_seg = Math.max(30, Math.round(datos.duracionSeg));
  if (datos.titulo != null) fila.titulo = datos.titulo.slice(0, 60) || null;
  // El color del chaleco pinta el nombre en la pantalla grande.
  if (datos.colorLocal != null) fila.color_local = datos.colorLocal;
  if (datos.colorVisitante != null) fila.color_visitante = datos.colorVisitante;
  if (Object.keys(fila).length === 0) return true;

  const { error } = await createClient().from('marcadores').update(fila).eq('id', id);
  if (error && /titulo/.test(error.message)) {
    // SQL 32 sin correr: reintenta sin el título.
    delete fila.titulo;
    const r = await createClient().from('marcadores').update(fila).eq('id', id);
    return !r.error;
  }
  return !error;
}

/** Cambia el pack de voz del marcador enlazado (null = voz del sistema). */
export async function fijarVozMarcador(id: string, paqueteId: string | null): Promise<boolean> {
  const { error } = await createClient()
    .from('marcadores')
    .update({ voz_paquete_id: paqueteId })
    .eq('id', id);
  return !error;
}
