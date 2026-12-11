// Estado de Pichanga Control en el navegador.
//
// Vive en un store de módulo (no en useState) por dos razones: así se lee con
// useSyncExternalStore y la hidratación no se rompe (el servidor no tiene
// localStorage), y el estado sobrevive al remonte del componente al navegar.
// El guardado va con rebote para no serializar la jornada en cada punto.
//
// SINCRONÍA (SQL 42): localStorage sigue siendo el almacén de trabajo —en la
// cancha se cae la señal— y Supabase es respaldo, historial y enlace público.
// Se sube con rebote largo; si la migración no corrió o el usuario no es
// admin, la vista sigue funcionando en local y lo dice en la cabecera.
'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { guardadoVacio, repoLocal, type Guardado } from '@/lib/pichanga-control/almacen';
import { crearJornada } from '@/lib/pichanga-control/motor';
import {
  borrarJornadaRemota,
  cargarJornadasRemotas,
  mezclar,
  subirJornada,
} from '@/lib/pichanga-control/remoto';
import type { Jornada, Modalidad, Reglas } from '@/lib/pichanga-control/tipos';

const REBOTE_MS = 400;
const REBOTE_NUBE_MS = 1500;

export type EstadoSync =
  | 'apagado' // no hay sesión de admin: solo local
  | 'sincronizando'
  | 'guardado'
  | 'pendiente'
  | 'sin_tabla' // falta correr supabase/sql/42_pichanga_jornadas.sql
  | 'sin_permiso'
  | 'error';

export type Sync = { estado: EstadoSync; ultimaMs: number; detalle?: string };

type Estado = { guardado: Guardado; listo: boolean; sync: Sync };

const SYNC_APAGADO: Sync = { estado: 'apagado', ultimaMs: 0 };

// Instantánea del servidor: estable entre renders, como exige el hook.
const EN_SERVIDOR: Estado = { guardado: guardadoVacio(), listo: false, sync: SYNC_APAGADO };

let estado: Estado | null = null;
const oyentes = new Set<() => void>();
let temporizador: number | null = null;

// --- sincronía con Supabase ---
let perfilNube: string | null = null; // id del admin que firma las filas
let temporizadorNube: number | null = null;
let subiendo = false;

function leer(): Estado {
  if (estado == null) estado = { guardado: repoLocal.cargar(), listo: true, sync: SYNC_APAGADO };
  return estado;
}

function avisar(): void {
  for (const cb of oyentes) cb();
}

function suscribir(cb: () => void): () => void {
  oyentes.add(cb);
  return () => {
    oyentes.delete(cb);
  };
}

function programarGuardado(): void {
  if (temporizador != null) window.clearTimeout(temporizador);
  temporizador = window.setTimeout(() => {
    temporizador = null;
    repoLocal.guardar(leer().guardado);
  }, REBOTE_MS);
}

/** Guarda ya mismo (al ocultar la pestaña o salir de la vista). */
function volcar(): void {
  if (temporizador != null) {
    window.clearTimeout(temporizador);
    temporizador = null;
  }
  if (estado != null) repoLocal.guardar(estado.guardado);
}

function escribir(f: (g: Guardado) => Guardado, opciones?: { nube?: boolean }): void {
  estado = { ...leer(), guardado: f(leer().guardado), listo: true };
  programarGuardado();
  if (opciones?.nube !== false) programarNube();
  avisar();
}

function fijarSync(parcial: Partial<Sync>): void {
  estado = { ...leer(), sync: { ...leer().sync, ...parcial } };
  avisar();
}

function pendientes(g: Guardado): Jornada[] {
  // Las demos no se suben: son desechables y solo ensuciarían el historial.
  return g.jornadas.filter((j) => !j.esDemo && j.actualizadaMs > j.subidaMs);
}

function programarNube(): void {
  if (!perfilNube) return;
  if (temporizadorNube != null) window.clearTimeout(temporizadorNube);
  if (pendientes(leer().guardado).length === 0) return;
  fijarSync({ estado: 'pendiente' });
  temporizadorNube = window.setTimeout(() => {
    temporizadorNube = null;
    void empujarPendientes();
  }, REBOTE_NUBE_MS);
}

async function empujarPendientes(): Promise<void> {
  if (!perfilNube || subiendo) return;
  const lista = pendientes(leer().guardado);
  if (lista.length === 0) {
    fijarSync({ estado: 'guardado' });
    return;
  }
  subiendo = true;
  fijarSync({ estado: 'sincronizando' });
  for (const j of lista) {
    const sello = j.actualizadaMs; // puede avanzar mientras sube: se respeta este
    const r = await subirJornada(j, perfilNube);
    if (!r.ok) {
      subiendo = false;
      fijarSync({ estado: r.motivo, detalle: r.detalle });
      // Sin tabla o sin permiso no se arreglan reintentando: se queda en local.
      if (r.motivo !== 'error') perfilNube = null;
      return;
    }
    escribir(
      (g) => ({
        ...g,
        jornadas: g.jornadas.map((x) =>
          x.id === j.id ? { ...x, subidaMs: Math.max(x.subidaMs, sello), revRemota: r.rev } : x,
        ),
      }),
      { nube: false },
    );
  }
  subiendo = false;
  fijarSync({ estado: 'guardado', ultimaMs: Date.now(), detalle: undefined });
  if (pendientes(leer().guardado).length > 0) programarNube();
}

async function arrancarNube(perfilId: string): Promise<void> {
  if (perfilNube === perfilId) return;
  perfilNube = perfilId;
  fijarSync({ estado: 'sincronizando' });
  const r = await cargarJornadasRemotas();
  if (!r.ok) {
    fijarSync({ estado: r.motivo === 'sin_tabla' ? 'sin_tabla' : 'error' });
    if (r.motivo === 'sin_tabla') perfilNube = null;
    return;
  }
  escribir(
    (g) => {
      const { jornadas } = mezclar(g.jornadas, r.jornadas);
      return { ...g, jornadas, activaId: g.activaId ?? jornadas[0]?.id ?? null };
    },
    { nube: false },
  );
  await empujarPendientes();
}

export function usePichanga(perfilId: string | null) {
  const { guardado, listo, sync } = useSyncExternalStore(suscribir, leer, () => EN_SERVIDOR);

  // Cerrar la pestaña a media jornada no debe costar los últimos partidos.
  useEffect(() => {
    const alSalir = () => volcar();
    window.addEventListener('pagehide', alSalir);
    document.addEventListener('visibilitychange', alSalir);
    return () => {
      window.removeEventListener('pagehide', alSalir);
      document.removeEventListener('visibilitychange', alSalir);
      volcar();
    };
  }, []);

  useEffect(() => {
    if (perfilId) void arrancarNube(perfilId);
  }, [perfilId]);

  const jornada = guardado.jornadas.find((j) => j.id === guardado.activaId) ?? null;

  /** Corre una transición del motor sobre la jornada activa. */
  const aplicar = useCallback((f: (j: Jornada, nowMs: number) => Jornada) => {
    const ahora = Date.now();
    escribir((g) => ({
      ...g,
      jornadas: g.jornadas.map((j) => {
        if (j.id !== g.activaId) return j;
        const nueva = f(j, ahora);
        // El motor devuelve la MISMA referencia cuando la transición no
        // aplica: así un clic sin efecto no marca la jornada como sucia.
        return nueva === j ? j : { ...nueva, actualizadaMs: ahora };
      }),
    }));
  }, []);

  const crear = useCallback(
    (opciones?: { nombre?: string; modalidad?: Modalidad; reglas?: Partial<Reglas> }) => {
      const nueva = crearJornada(opciones);
      escribir((g) => ({ ...g, jornadas: [nueva, ...g.jornadas], activaId: nueva.id }));
    },
    [],
  );

  const importar = useCallback((j: Jornada) => {
    escribir((g) => ({ ...g, jornadas: [j, ...g.jornadas], activaId: j.id }));
  }, []);

  const elegir = useCallback((id: string) => {
    escribir((g) => (g.jornadas.some((j) => j.id === id) ? { ...g, activaId: id } : g), {
      nube: false,
    });
  }, []);

  const eliminar = useCallback((id: string) => {
    if (perfilNube) void borrarJornadaRemota(id);
    escribir((g) => {
      const jornadas = g.jornadas.filter((j) => j.id !== id);
      return {
        ...g,
        jornadas,
        activaId: g.activaId === id ? (jornadas[0]?.id ?? null) : g.activaId,
      };
    });
  }, []);

  /** Reintento manual desde la cabecera. */
  const sincronizar = useCallback(() => {
    if (perfilId) {
      perfilNube = perfilId;
      void empujarPendientes();
    }
  }, [perfilId]);

  return {
    listo,
    sync,
    jornadas: guardado.jornadas,
    jornada,
    aplicar,
    crear,
    importar,
    elegir,
    eliminar,
    sincronizar,
  };
}

/** Reloj de pared para refrescar el cronómetro y los tiempos de espera. */
export function useAhora(intervaloMs: number): number {
  const suscribirReloj = useCallback(
    (cb: () => void) => {
      const id = window.setInterval(cb, intervaloMs);
      return () => window.clearInterval(id);
    },
    [intervaloMs],
  );
  // Se redondea al intervalo para que la instantánea sea estable entre
  // renders del mismo tick (useSyncExternalStore lo exige).
  const ahora = useCallback(
    () => Math.floor(Date.now() / intervaloMs) * intervaloMs,
    [intervaloMs],
  );
  return useSyncExternalStore(suscribirReloj, ahora, () => 0);
}
