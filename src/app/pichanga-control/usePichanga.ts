// Estado de Pichanga Control en el navegador.
//
// Vive en un store de módulo (no en useState) por dos razones: así se lee con
// useSyncExternalStore y la hidratación no se rompe (el servidor no tiene
// localStorage), y el estado sobrevive al remonte del componente al navegar.
// El guardado va con rebote para no serializar la jornada en cada punto.
'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { guardadoVacio, repoLocal, type Guardado } from '@/lib/pichanga-control/almacen';
import { crearJornada } from '@/lib/pichanga-control/motor';
import type { Jornada, Modalidad, Reglas } from '@/lib/pichanga-control/tipos';

const REBOTE_MS = 400;

type Estado = { guardado: Guardado; listo: boolean };

// Instantánea del servidor: estable entre renders, como exige el hook.
const EN_SERVIDOR: Estado = { guardado: guardadoVacio(), listo: false };

let estado: Estado | null = null;
const oyentes = new Set<() => void>();
let temporizador: number | null = null;

function leer(): Estado {
  if (estado == null) estado = { guardado: repoLocal.cargar(), listo: true };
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

function escribir(f: (g: Guardado) => Guardado): void {
  estado = { guardado: f(leer().guardado), listo: true };
  programarGuardado();
  avisar();
}

export function usePichanga() {
  const { guardado, listo } = useSyncExternalStore(suscribir, leer, () => EN_SERVIDOR);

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

  const jornada = guardado.jornadas.find((j) => j.id === guardado.activaId) ?? null;

  /** Corre una transición del motor sobre la jornada activa. */
  const aplicar = useCallback((f: (j: Jornada, nowMs: number) => Jornada) => {
    const ahora = Date.now();
    escribir((g) => ({
      ...g,
      jornadas: g.jornadas.map((j) => (j.id === g.activaId ? f(j, ahora) : j)),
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
    escribir((g) => (g.jornadas.some((j) => j.id === id) ? { ...g, activaId: id } : g));
  }, []);

  const eliminar = useCallback((id: string) => {
    escribir((g) => {
      const jornadas = g.jornadas.filter((j) => j.id !== id);
      return {
        ...g,
        jornadas,
        activaId: g.activaId === id ? (jornadas[0]?.id ?? null) : g.activaId,
      };
    });
  }, []);

  return { listo, jornadas: guardado.jornadas, jornada, aplicar, crear, importar, elegir, eliminar };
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
