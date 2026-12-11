// Enlace de la jornada con el módulo Marcadores: el partido en cancha se
// proyecta en /marcador/<slug> con la pantalla grande que ya existe (bocina,
// avisos de voz, marca de agua, link de operador).
//
// Reparto de responsabilidades, para que no haya dos verdades:
//   * NOMBRES y PUNTOS van en un sentido: pichanga -> marcador. Un efecto
//     espeja el partido actual cada vez que cambia; la cuenta la lleva el
//     tablero, que es quien conoce las reglas.
//   * El RELOJ es compartido. Cada acción se aplica en local (el tablero tiene
//     que seguir funcionando sin señal) y se manda a la RPC atómica
//     `marcador_reloj`. Y al revés: si alguien edita el tiempo desde el dock
//     del marcador o desde el link de operador, aquí se ADOPTA ese tiempo.
//     Para que una cosa no pise a la otra, la adopción se ignora durante
//     GRACIA_MS después de una acción local (la fila todavía tiene el valor
//     viejo mientras la RPC viaja).
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { accionReloj, masNuevo } from '@/lib/marcador-acciones';
import { canalFast, type EventoFast } from '@/lib/marcador-broadcast';
import {
  adoptarReloj,
  ajustarReloj,
  enlazarMarcador,
  fijarRestante,
  nombreDe,
  pausa,
  play,
  reiniciarReloj,
  restanteMs,
} from '@/lib/pichanga-control/motor';
import { cargarMarcador, empujarMarcador, fijarVozMarcador } from '@/lib/pichanga-control/remoto';
import type { Jornada } from '@/lib/pichanga-control/tipos';
import type { Marcador } from '@/lib/types';
import { crearMarcadorDeJornada } from './acciones';

const GRACIA_MS = 1500;
const TOLERANCIA_MS = 1500;

export type EstadoEnlace = 'sin_enlace' | 'cargando' | 'ok' | 'sin_conexion';

export type RelojCompartido = {
  alternar: () => void;
  reiniciar: () => void;
  ajustar: (seg: number) => void;
  fijar: (ms: number) => void;
};

export type Enlace = {
  estado: EstadoEnlace;
  slug: string | null;
  reloj: RelojCompartido;
  enlazar: (vozPaqueteId?: string | null) => void;
  desenlazar: () => void;
  // Pack de voz de los avisos (SQL 37/43). null = voz sintetizada del sistema.
  vozPaqueteId: string | null;
  cambiarVoz: (vozPaqueteId: string | null) => void;
  trabajando: boolean;
  error: string | null;
};

/** ms restantes de un marcador, con el mismo cálculo sin drift del visor. */
function restanteDeMarcador(m: Marcador, nowMs: number): number {
  if (!m.reloj_corriendo || !m.reloj_inicio) return Math.max(0, m.reloj_restante_ms);
  return Math.max(0, m.reloj_restante_ms - (nowMs - new Date(m.reloj_inicio).getTime()));
}

export function useEnlaceMarcador({
  j,
  aplicar,
}: {
  j: Jornada | null;
  aplicar: (f: (j: Jornada, nowMs: number) => Jornada) => void;
}): Enlace {
  const marcadorId = j?.marcadorId ?? null;
  // Se guarda junto al id para no mostrar el marcador viejo si cambia el enlace.
  const [cache, setCache] = useState<{ id: string; m: Marcador } | null>(null);
  const [caido, setCaido] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const marcador = cache && cache.id === marcadorId ? cache.m : null;
  const canal = useRef<ReturnType<ReturnType<typeof createClient>['channel']> | null>(null);
  const ultimaAccion = useRef(0);
  const firmaPartido = useRef<string | null>(null);

  const estado: EstadoEnlace = !marcadorId
    ? 'sin_enlace'
    : caido === marcadorId
      ? 'sin_conexion'
      : marcador
        ? 'ok'
        : 'cargando';

  // --- carga + suscripción al marcador enlazado ---
  useEffect(() => {
    if (!marcadorId) return;
    const supabase = createClient();
    let vivo = true;

    void cargarMarcador(marcadorId).then((m) => {
      if (!vivo) return;
      if (m) setCache({ id: marcadorId, m });
      else setCaido(marcadorId); // expirado o borrado desde /admin/marcadores
    });

    const chDb = supabase
      .channel(`pichanga:${marcadorId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'marcadores', filter: `id=eq.${marcadorId}` },
        (payload) =>
          setCache((prev) => {
            const nuevo = payload.new as Marcador;
            if (prev && prev.id === marcadorId && !masNuevo(prev.m, nuevo)) return prev;
            return { id: marcadorId, m: nuevo };
          }),
      )
      .subscribe();
    canal.current = supabase.channel(canalFast(marcadorId));
    canal.current.subscribe();

    return () => {
      vivo = false;
      supabase.removeChannel(chDb);
      if (canal.current) supabase.removeChannel(canal.current);
      canal.current = null;
    };
  }, [marcadorId]);

  const emitir = useCallback((ev: EventoFast) => {
    canal.current?.send({ type: 'broadcast', event: 'ev', payload: ev });
  }, []);

  /** Manda la acción al marcador; si falla, el tablero sigue con su reloj. */
  const mandar = useCallback(
    async (accion: 'play' | 'reset' | 'ajuste', deltaSeg = 0) => {
      if (!marcadorId) return;
      ultimaAccion.current = Date.now();
      const r = await accionReloj(marcadorId, accion, deltaSeg);
      if (r) setCache({ id: marcadorId, m: r });
    },
    [marcadorId],
  );

  // --- reloj compartido ---
  const reloj: RelojCompartido = {
    alternar: useCallback(() => {
      if (!j) return;
      const puede = j.reloj.corriendo || restanteMs(j, Date.now()) > 0;
      aplicar((x, now) => (x.reloj.corriendo ? pausa(x, now) : play(x, now)));
      if (puede && marcadorId) {
        emitir({ t: 'play', nowMs: Date.now() });
        void mandar('play');
      }
    }, [j, aplicar, marcadorId, emitir, mandar]),

    reiniciar: useCallback(() => {
      aplicar((x) => reiniciarReloj(x));
      if (marcadorId) {
        emitir({ t: 'rReloj' });
        void mandar('reset');
      }
    }, [aplicar, marcadorId, emitir, mandar]),

    ajustar: useCallback(
      (seg: number) => {
        aplicar((x, now) => ajustarReloj(x, seg, now));
        if (marcadorId) {
          emitir({ t: 'ajuste', d: seg, nowMs: Date.now() });
          void mandar('ajuste', seg);
        }
      },
      [aplicar, marcadorId, emitir, mandar],
    ),

    fijar: useCallback(
      (ms: number) => {
        const objetivo = Math.max(0, Math.round(ms));
        aplicar((x, now) => fijarRestante(x, objetivo, now));
        if (marcadorId && marcador) {
          // La RPC solo sabe de ±segundos: el absoluto se expresa como delta.
          const delta = Math.round((objetivo - restanteDeMarcador(marcador, Date.now())) / 1000);
          if (delta !== 0) {
            emitir({ t: 'ajuste', d: delta, nowMs: Date.now() });
            void mandar('ajuste', delta);
          }
        }
      },
      [aplicar, marcadorId, marcador, emitir, mandar],
    ),
  };

  // --- adopción: alguien tocó el tiempo en el marcador, no aquí ---
  useEffect(() => {
    if (!marcador || !marcadorId || !j) return;
    if (Date.now() - ultimaAccion.current < GRACIA_MS) return;
    const ahora = Date.now();
    const remoto = restanteDeMarcador(marcador, ahora);
    const local = restanteMs(j, ahora);
    const difiere =
      Math.abs(remoto - local) > TOLERANCIA_MS || marcador.reloj_corriendo !== j.reloj.corriendo;
    if (!difiere) return;
    aplicar((x, now) =>
      adoptarReloj(x, { corriendo: marcador.reloj_corriendo, restanteMs: remoto }, now),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo reacciona a lo que llega del marcador
  }, [marcador, marcadorId, aplicar]);

  // --- espejo del partido actual: nombres, puntos y duración ---
  useEffect(() => {
    if (!marcadorId || !marcador || !j) return;
    const cancha = j.cancha;
    const nl = cancha ? nombreDe(j, cancha.localId) : 'LOCAL';
    const nv = cancha ? nombreDe(j, cancha.visitanteId) : 'VISITANTE';
    const cambios: Parameters<typeof empujarMarcador>[1] = {};
    if (nl !== marcador.nombre_local) cambios.nombreLocal = nl;
    if (nv !== marcador.nombre_visitante) cambios.nombreVisitante = nv;
    if (j.puntosLocal !== marcador.puntos_local) cambios.puntosLocal = j.puntosLocal;
    if (j.puntosVisitante !== marcador.puntos_visitante)
      cambios.puntosVisitante = j.puntosVisitante;
    if (j.reglas.duracionSeg !== marcador.duracion_periodo_seg)
      cambios.duracionSeg = j.reglas.duracionSeg;
    if (Object.keys(cambios).length === 0) return;
    // Los puntos también por el canal rápido: el proyector no espera a la DB.
    if (cambios.puntosLocal != null)
      emitir({ t: 'pts', eq: 'l', d: cambios.puntosLocal - marcador.puntos_local });
    if (cambios.puntosVisitante != null)
      emitir({ t: 'pts', eq: 'v', d: cambios.puntosVisitante - marcador.puntos_visitante });
    void empujarMarcador(marcadorId, cambios);
  }, [
    marcadorId,
    marcador,
    j,
    emitir,
  ]);

  // --- partido nuevo: el reloj del marcador vuelve al total ---
  useEffect(() => {
    if (!marcadorId || !j) return;
    const firma = `${j.historial.length}|${j.cancha?.localId ?? ''}|${j.cancha?.visitanteId ?? ''}`;
    if (firmaPartido.current === null) {
      firmaPartido.current = firma; // al montar no se toca nada
      return;
    }
    if (firmaPartido.current === firma) return;
    firmaPartido.current = firma;
    emitir({ t: 'rReloj' });
    void mandar('reset');
  }, [marcadorId, j, emitir, mandar]);

  const enlazar = useCallback(
    (vozPaqueteId?: string | null) => {
    if (trabajando || !j) return;
    setTrabajando(true);
    setError(null);
    const cancha = j.cancha;
    void crearMarcadorDeJornada({
      titulo: j.nombre,
      nombreLocal: cancha ? nombreDe(j, cancha.localId) : 'LOCAL',
      nombreVisitante: cancha ? nombreDe(j, cancha.visitanteId) : 'VISITANTE',
      duracionSeg: j.reglas.duracionSeg,
      vozPaqueteId,
    })
      .then((r) => {
        if (r.marcador) {
          setCaido(null);
          firmaPartido.current = null;
          aplicar((x) => enlazarMarcador(x, r.marcador!));
        } else {
          setError(r.error ?? 'No se pudo crear el marcador.');
        }
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Error inesperado.'))
      .finally(() => setTrabajando(false));
    },
    [j, aplicar, trabajando],
  );

  /** Cambia el pack de voz en caliente: el visor lo recarga por Realtime. */
  const cambiarVoz = useCallback(
    (vozPaqueteId: string | null) => {
      if (!marcadorId) return;
      setCache((prev) =>
        prev && prev.id === marcadorId
          ? { id: marcadorId, m: { ...prev.m, voz_paquete_id: vozPaqueteId } }
          : prev,
      );
      void fijarVozMarcador(marcadorId, vozPaqueteId);
    },
    [marcadorId],
  );

  const desenlazar = useCallback(() => {
    setCache(null);
    setCaido(null);
    setError(null);
    aplicar((x) => enlazarMarcador(x, null));
  }, [aplicar]);

  return {
    estado,
    slug: j?.marcadorSlug ?? null,
    reloj,
    enlazar,
    desenlazar,
    vozPaqueteId: marcador?.voz_paquete_id ?? null,
    cambiarVoz,
    trabajando,
    error,
  };
}
