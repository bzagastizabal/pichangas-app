// Enlace de la jornada con el módulo Marcadores: el partido en cancha se
// proyecta en /marcador/<slug> con la pantalla grande que ya existe (bocina,
// avisos de voz, marca de agua, link de operador).
//
// Reparto de responsabilidades, para que no haya dos verdades:
//   * NOMBRES y COLORES van en un sentido: pichanga -> marcador. Los equipos
//     y sus chalecos los decide el tablero, que es quien conoce la rotacion.
//   * Los PUNTOS son compartidos. El tablero los empuja, pero si alguien anota
//     desde el panel del marcador o desde el link de operador, aqui se ADOPTA
//     esa cuenta: la alternativa era registrar el partido 0-0 (paso un 12-12
//     que quedo en el historial como "sin marcador").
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
  acumuladoFicha,
  adoptarReloj,
  ajustarReloj,
  colorDe,
  enlazarMarcador,
  fijarFaltas,
  fijarPuntos,
  marcadorFicha,
  fijarRestante,
  nombreDe,
  pausa,
  play,
  reiniciarReloj,
  restanteMs,
} from '@/lib/pichanga-control/motor';
import { cargarMarcador, empujarMarcador, fijarVozMarcador } from '@/lib/pichanga-control/remoto';
import { colorEquipo, type Jornada } from '@/lib/pichanga-control/tipos';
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
  // Dispara un aviso de prueba EN LA TV desde el celular del organizador.
  probarAvisos: () => void;
  // Respuesta de esa prueba: suena / la TV tiene el audio bloqueado / nadie
  // tiene el marcador abierto.
  pruebaTv: 'esperando' | 'sonando' | 'bloqueado' | 'sin_respuesta' | null;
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
  const [pruebaTv, setPruebaTv] = useState<Enlace['pruebaTv']>(null);
  const esperaPrueba = useRef<number | null>(null);

  const marcador = cache && cache.id === marcadorId ? cache.m : null;
  const canal = useRef<ReturnType<ReturnType<typeof createClient>['channel']> | null>(null);
  const ultimaAccion = useRef(0);
  const firmaPartido = useRef<string | null>(null);
  // Ultimos puntos VISTOS en la fila del marcador. La adopcion se dispara
  // porque la fila CAMBIO, no porque difiera del tablero: asi un empujon
  // nuestro todavia en vuelo no se confunde con una anotacion ajena.
  const puntosVistos = useRef<{ l: number; v: number } | null>(null);
  // Y los ultimos puntos vistos EN EL TABLERO. El espejo empuja porque el
  // tablero cambio, no porque difiera del marcador: en el render en el que se
  // adopta una anotacion ajena, el espejo todavia ve los puntos viejos y los
  // devolvia al marcador, borrando lo que acababa de llegar.
  const puntosLocales = useRef<{ l: number; v: number } | null>(null);
  // Mismo par de testigos para las FALTAS de equipo. Van por el periodo en
  // curso, no acumuladas: el casillero de faltas de la TV cuenta el cuarto,
  // igual que el del tablero, asi que aqui se comparan de frente.
  const faltasVistas = useRef<{ l: number; v: number } | null>(null);
  const faltasLocales = useRef<{ l: number; v: number } | null>(null);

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
    canal.current
      .on('broadcast', { event: 'ev' }, ({ payload }: { payload: EventoFast }) => {
        if (payload?.t !== 'audio') return;
        if (esperaPrueba.current) window.clearTimeout(esperaPrueba.current);
        setPruebaTv(payload.ok ? 'sonando' : 'bloqueado');
        window.setTimeout(() => setPruebaTv(null), 6000);
      })
      .subscribe();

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

  // --- adopción de puntos: anotaron desde el marcador, no desde aquí ---
  useEffect(() => {
    if (!marcador || !j) return;
    const previos = puntosVistos.current;
    const ahora = { l: marcador.puntos_local, v: marcador.puntos_visitante };
    puntosVistos.current = ahora;
    if (!previos) return; // primer vistazo: no hay cambio que adoptar
    if (previos.l === ahora.l && previos.v === ahora.v) return;
    // En la ficha el marcador lleva el TOTAL del partido: lo que se anota aquí
    // es el parcial del periodo, así que hay que descontar lo ya jugado.
    const mio = marcadorFicha(j);
    if (ahora.l === mio.local && ahora.v === mio.visitante) return;
    aplicar((x) => {
      const base = acumuladoFicha(x);
      return fijarPuntos(x, ahora.l - base.local, ahora.v - base.visitante);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo reacciona a lo que llega del marcador
  }, [marcador, aplicar]);

  // --- adopción de faltas: las cargó el operador del marcador ---
  useEffect(() => {
    if (!marcador || !j || !j.reglas.llevarFaltas) return;
    const previos = faltasVistas.current;
    const ahora = { l: marcador.faltas_local, v: marcador.faltas_visitante };
    faltasVistas.current = ahora;
    if (!previos) return;
    if (previos.l === ahora.l && previos.v === ahora.v) return;
    if (ahora.l === j.faltasLocal && ahora.v === j.faltasVisitante) return;
    aplicar((x) => fijarFaltas(x, ahora.l, ahora.v));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo reacciona a lo que llega del marcador
  }, [marcador, aplicar]);

  // --- espejo del partido actual: nombres, colores, puntos y duración ---
  useEffect(() => {
    if (!marcadorId || !marcador || !j) return;
    const cancha = j.cancha;
    const nl = cancha ? nombreDe(j, cancha.localId) : 'LOCAL';
    const nv = cancha ? nombreDe(j, cancha.visitanteId) : 'VISITANTE';
    const cl = cancha ? colorEquipo(colorDe(j, cancha.localId)).hex : '#ffffff';
    const cv = cancha ? colorEquipo(colorDe(j, cancha.visitanteId)).hex : '#ffffff';
    const cambios: Parameters<typeof empujarMarcador>[1] = {};
    if (nl !== marcador.nombre_local) cambios.nombreLocal = nl;
    if (nv !== marcador.nombre_visitante) cambios.nombreVisitante = nv;
    if (cl !== marcador.color_local) cambios.colorLocal = cl;
    if (cv !== marcador.color_visitante) cambios.colorVisitante = cv;
    // Lo que ve la TV: el marcador del partido. Fuera de la ficha es
    // exactamente `j.puntosLocal/Visitante` (el acumulado vale cero).
    const tv = marcadorFicha(j);
    const propios = { l: tv.local, v: tv.visitante };
    const previos = puntosLocales.current;
    puntosLocales.current = propios;
    // La primera vuelta sí empuja: el marcador recién creado arranca en 0-0 y
    // la jornada podría estar enlazándose a mitad de un partido.
    const anotaronAqui = !previos || previos.l !== propios.l || previos.v !== propios.v;
    if (anotaronAqui) {
      if (propios.l !== marcador.puntos_local) cambios.puntosLocal = propios.l;
      if (propios.v !== marcador.puntos_visitante) cambios.puntosVisitante = propios.v;
    }
    // Faltas de equipo: solo si la jornada las lleva. Si están apagadas, el
    // casillero de la TV es del operador y no se le pisa.
    if (j.reglas.llevarFaltas) {
      const mias = { l: j.faltasLocal, v: j.faltasVisitante };
      const antes = faltasLocales.current;
      faltasLocales.current = mias;
      if (!antes || antes.l !== mias.l || antes.v !== mias.v) {
        if (mias.l !== marcador.faltas_local) cambios.faltasLocal = mias.l;
        if (mias.v !== marcador.faltas_visitante) cambios.faltasVisitante = mias.v;
      }
    }
    if (j.reglas.duracionSeg !== marcador.duracion_periodo_seg)
      cambios.duracionSeg = j.reglas.duracionSeg;
    if (Object.keys(cambios).length === 0) return;
    // Los puntos también por el canal rápido: el proyector no espera a la DB.
    if (cambios.puntosLocal != null)
      emitir({ t: 'pts', eq: 'l', d: cambios.puntosLocal - marcador.puntos_local });
    if (cambios.puntosVisitante != null)
      emitir({ t: 'pts', eq: 'v', d: cambios.puntosVisitante - marcador.puntos_visitante });
    if (cambios.faltasLocal != null)
      emitir({ t: 'fal', eq: 'l', d: cambios.faltasLocal - marcador.faltas_local });
    if (cambios.faltasVisitante != null)
      emitir({ t: 'fal', eq: 'v', d: cambios.faltasVisitante - marcador.faltas_visitante });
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
      colorLocal: cancha ? colorEquipo(colorDe(j, cancha.localId)).hex : undefined,
      colorVisitante: cancha ? colorEquipo(colorDe(j, cancha.visitanteId)).hex : undefined,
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

  /**
   * Prueba de sonido a distancia. Antes la unica manera de saber si la TV
   * tenia el audio habilitado era caminar hasta ella y tocar la pantalla; el
   * domingo eso no pasa y el partido empieza mudo.
   */
  const probarAvisos = useCallback(() => {
    setPruebaTv('esperando');
    emitir({ t: 'probar', seg: 30 });
    if (esperaPrueba.current) window.clearTimeout(esperaPrueba.current);
    // Sin respuesta en 3 s no hay nadie escuchando: el marcador no está
    // abierto en ninguna pantalla (o se quedó sin señal).
    esperaPrueba.current = window.setTimeout(() => {
      setPruebaTv('sin_respuesta');
      window.setTimeout(() => setPruebaTv(null), 6000);
    }, 3000);
  }, [emitir]);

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
    probarAvisos,
    pruebaTv,
    trabajando,
    error,
  };
}
