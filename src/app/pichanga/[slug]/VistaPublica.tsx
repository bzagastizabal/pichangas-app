// Tablero de solo lectura para el grupo. Se suscribe a la fila de la jornada
// (Realtime) y repinta cuando el organizador registra un resultado.
'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import {
  colorDe,
  esFicha,
  formatearReloj,
  marcadorFicha,
  nombreDe,
  periodoEnCancha,
  restanteMs,
  vueltasDe,
} from '@/lib/pichanga-control/motor';
import { aJornada, type FilaJornada } from '@/lib/pichanga-control/remoto';
import { colorEquipo, MODALIDADES, type Jornada } from '@/lib/pichanga-control/tipos';
import { enBonus } from '@/lib/types';
import {
  PanelCruces,
  PanelEstadisticas,
  PanelHistorial,
  PanelMatriz,
  ResumenJornada,
} from '@/app/pichanga-control/PanelesDatos';
import {
  PanelCola,
  PanelLiguilla,
  PanelSiguiente,
} from '@/app/pichanga-control/PanelesRotacion';
import { PanelFicha } from '@/app/pichanga-control/FichaPartido';
import { Chip, Panel, plural } from '@/app/pichanga-control/piezas';
import { useAhora } from '@/app/pichanga-control/usePichanga';

type Pestana = 'matriz' | 'historial';

export function VistaPublica({ inicial }: { inicial: Jornada }) {
  const [j, setJ] = useState(inicial);
  const [pestana, setPestana] = useState<Pestana>('historial');
  const ahora = useAhora(j.reloj.corriendo ? 250 : 1000);

  useEffect(() => {
    const supabase = createClient();
    const ch = supabase
      .channel(`pichanga-publica:${inicial.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'pichanga_jornadas',
          filter: `id=eq.${inicial.id}`,
        },
        (payload) => {
          // `rev` sube en cada UPDATE (trigger de SQL 42): descarta atrasados.
          const fila = payload.new as FilaJornada;
          const nueva = aJornada(fila);
          if (!nueva) return;
          setJ((prev) => (fila.rev >= prev.revRemota ? nueva : prev));
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [inicial.id]);

  return (
    <div className="min-h-screen bg-[#060d1c] bg-[radial-gradient(ellipse_at_top,#132a52_0%,#070e1e_55%,#04080f_100%)] text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#070e1e]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
          <Image src="/cmt_insignia.png" alt="CMT" width={1500} height={1500} className="h-8 w-8" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-[family-name:var(--font-orbitron)] text-sm font-black uppercase tracking-wider text-orange-400">
              {j.nombre}
            </h1>
            <p className="truncate text-[11px] text-zinc-400">
              {MODALIDADES.find((m) => m.id === j.modalidad)?.nombre} ·{' '}
              {plural(j.equipos.length, 'equipo')} · {plural(j.historial.length, 'partido')}
            </p>
          </div>
          <Chip tono={j.cerrada ? 'verde' : 'cielo'}>{j.cerrada ? 'Jornada cerrada' : 'En vivo'}</Chip>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4">
        <PartidoEnVivo j={j} ahora={ahora} />

        {esFicha(j) ? (
          <PanelFicha j={j} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            <PanelSiguiente j={j} ahora={ahora} />
            <PanelCola j={j} ahora={ahora} />
            <PanelLiguilla j={j} />
          </div>
        )}

        {j.cerrada && <ResumenJornada j={j} ahora={ahora} />}

        {!esFicha(j) && vueltasDe(j) > 1 && <PanelCruces j={j} />}

        <PanelEstadisticas j={j} ahora={ahora} />

        <nav className="flex gap-1.5">
          {(esFicha(j)
            ? ([{ id: 'historial', texto: '📜 Historial' }] as const)
            : ([
                { id: 'historial', texto: '📜 Historial' },
                { id: 'matriz', texto: '🔢 Matriz' },
              ] as const)
          ).map((p) => (
            <button
              key={p.id}
              onClick={() => setPestana(p.id)}
              className={`rounded-full px-3 py-2 text-xs font-semibold ring-1 transition ${
                pestana === p.id
                  ? 'bg-orange-600 text-white ring-orange-400/60'
                  : 'bg-white/5 text-zinc-300 ring-white/15'
              }`}
            >
              {p.texto}
            </button>
          ))}
        </nav>

        {pestana === 'matriz' && !esFicha(j) ? <PanelMatriz j={j} /> : <PanelHistorial j={j} />}
      </main>

      <footer className="mx-auto max-w-6xl space-y-1 px-4 pb-10 text-center text-[11px] text-zinc-600">
        <p>Vista de solo lectura. La organiza el staff desde Pichanga Control.</p>
        <Link href="/dashboard" className="underline">
          CMT BasketBall Club
        </Link>
      </footer>
    </div>
  );
}

function PartidoEnVivo({ j, ahora }: { j: Jornada; ahora: number }) {
  const cancha = j.cancha;
  if (!cancha) {
    return (
      <Panel titulo="Partido actual" icono="🏀">
        <p className="py-6 text-center text-sm text-zinc-400">
          {j.cerrada ? 'La jornada terminó.' : 'Todavía no hay partido en cancha.'}
        </p>
      </Panel>
    );
  }
  // El reloj se deriva del instante en que el organizador le dio play. Si su
  // celular tiene la hora corrida, el valor se acota al rango del partido; el
  // tiempo exacto al segundo vive en el marcador enlazado (/marcador/<slug>).
  const restante = Math.min(j.reglas.duracionSeg * 1000, restanteMs(j, ahora));
  const conMarcador = j.reglas.llevarMarcador;
  // En la ficha el numero grande es el total del partido, igual que en el
  // tablero del organizador: el parcial del periodo vive en la ficha.
  const periodo = periodoEnCancha(j);
  const total = periodo ? marcadorFicha(j) : null;
  return (
    <Panel
      titulo={periodo ? `${periodo.nombre} de ${periodo.total}` : `Partido ${j.historial.length + 1}`}
      icono="🏀"
      extra={
        periodo ? (
          <Chip tono={periodo.extra ? 'violeta' : 'cielo'}>
            📋 {periodo.corta} de {periodo.total}
          </Chip>
        ) : (
          <Chip tono="zinc">{cancha.motivo}</Chip>
        )
      }
    >
      <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <div className="order-first flex flex-col items-center sm:order-none sm:col-start-2 sm:row-start-1">
          <p
            className={`font-[family-name:var(--font-orbitron)] text-5xl font-black leading-none tabular-nums sm:text-6xl ${
              restante === 0 ? 'text-red-500' : restante <= 60_000 ? 'text-red-400' : 'text-white'
            }`}
          >
            {formatearReloj(restante)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            {j.reloj.corriendo ? 'jugando' : 'detenido'}
          </p>
        </div>
        <Equipo
          nombre={nombreDe(j, cancha.localId)}
          color={colorDe(j, cancha.localId)}
          puntos={total ? total.local : j.puntosLocal}
          parcial={periodo ? { puntos: j.puntosLocal, etiqueta: periodo.corta } : null}
          conMarcador={conMarcador}
          faltas={j.reglas.llevarFaltas ? j.faltasLocal : null}
          className="sm:col-start-1 sm:row-start-1"
        />
        <Equipo
          nombre={nombreDe(j, cancha.visitanteId)}
          color={colorDe(j, cancha.visitanteId)}
          puntos={total ? total.visitante : j.puntosVisitante}
          parcial={periodo ? { puntos: j.puntosVisitante, etiqueta: periodo.corta } : null}
          conMarcador={conMarcador}
          faltas={j.reglas.llevarFaltas ? j.faltasVisitante : null}
          className="sm:col-start-3 sm:row-start-1"
        />
      </div>
    </Panel>
  );
}

function Equipo({
  nombre,
  color,
  puntos,
  parcial,
  conMarcador,
  faltas,
  className,
}: {
  nombre: string;
  color: string;
  puntos: number;
  parcial?: { puntos: number; etiqueta: string } | null;
  conMarcador: boolean;
  // Faltas de equipo del periodo en curso. null = la jornada no las lleva.
  faltas?: number | null;
  className?: string;
}) {
  const c = colorEquipo(color);
  return (
    <div
      className={`rounded-2xl border px-3 py-3 text-center ${className ?? ''}`}
      style={{ borderColor: `${c.hex}55`, backgroundColor: `${c.hex}12` }}
    >
      <p className="truncate text-lg font-bold sm:text-xl" style={{ color: c.hex }}>
        {nombre}
      </p>
      {conMarcador && (
        <p className="font-[family-name:var(--font-orbitron)] text-4xl font-black tabular-nums text-white sm:text-5xl">
          {puntos}
        </p>
      )}
      {conMarcador && parcial && (
        <p className="text-[11px] uppercase tracking-wide text-amber-300/90">
          {parcial.etiqueta}: <b className="tabular-nums">{parcial.puntos}</b>
        </p>
      )}
      {faltas != null && (
        <p
          className={`mt-1 text-[11px] uppercase tracking-wide ${
            enBonus(faltas) ? 'font-bold text-red-300' : 'text-zinc-400'
          }`}
        >
          Faltas: <b className="tabular-nums">{faltas}</b>
          {enBonus(faltas) && ' · bonus'}
        </p>
      )}
    </div>
  );
}
