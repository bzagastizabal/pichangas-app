// Matriz de enfrentamientos, estadísticas por equipo e historial con deshacer.
'use client';

import { useState } from 'react';
import {
  deshacer,
  estadisticas,
  formatearDuracion,
  matrizCruces,
  nombreDe,
  puedeDeshacer,
} from '@/lib/pichanga-control/motor';
import type { Jornada, MotivoFin } from '@/lib/pichanga-control/tipos';
import { BotonTactil, Chip, Panel, Vacio } from './piezas';

export function PanelMatriz({ j }: { j: Jornada }) {
  const { equipos, veces } = matrizCruces(j);
  const enCancha = j.cancha ? [j.cancha.localId, j.cancha.visitanteId] : [];
  if (equipos.length === 0) return null;
  return (
    <Panel titulo="Matriz de enfrentamientos" icono="🔢">
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="border-separate border-spacing-0.5 text-center text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-[#0d1a33] p-1 text-left text-[10px] font-normal text-zinc-500">
                vs
              </th>
              {equipos.map((e) => (
                <th
                  key={e.id}
                  title={e.nombre}
                  className="p-1 text-[10px] font-normal text-sky-300/80"
                >
                  {e.orden}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {equipos.map((a, i) => (
              <tr key={a.id}>
                <th className="sticky left-0 z-10 max-w-[7rem] truncate bg-[#0d1a33] p-1 text-left text-[11px] font-medium">
                  <span className="mr-1 text-sky-300/80">{a.orden}</span>
                  {a.nombre}
                </th>
                {equipos.map((b, k) => {
                  const v = veces[i][k];
                  const actual =
                    enCancha.includes(a.id) && enCancha.includes(b.id) && a.id !== b.id;
                  return (
                    <td
                      key={b.id}
                      title={
                        v < 0
                          ? ''
                          : v === 0
                            ? `Pendiente: ${a.nombre} vs ${b.nombre}`
                            : `${a.nombre} vs ${b.nombre}: ${v} ${v === 1 ? 'vez' : 'veces'}`
                      }
                      className={`h-7 w-7 rounded-md text-[11px] ${
                        v < 0
                          ? 'bg-white/5 text-zinc-600'
                          : actual
                            ? 'bg-orange-600/60 text-white ring-1 ring-orange-300'
                            : v === 0
                              ? 'bg-white/5 text-zinc-500'
                              : v === 1
                                ? 'bg-emerald-600/30 text-emerald-200'
                                : 'bg-amber-500/30 text-amber-100'
                      }`}
                    >
                      {v < 0 ? '—' : v === 0 ? '○' : v === 1 ? '✓' : `✓${v}`}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-zinc-400">
        <span>○ pendiente</span>
        <span className="text-emerald-300">✓ jugado</span>
        <span className="text-amber-200">✓n repetido</span>
        <span className="text-orange-300">■ en cancha ahora</span>
      </div>
    </Panel>
  );
}

export function PanelEstadisticas({ j, ahora }: { j: Jornada; ahora: number }) {
  const [porVictorias, setPorVictorias] = useState(false);
  const stats = estadisticas(j, ahora);
  const conMarcador = j.historial.some((p) => p.conMarcador);
  const lista = porVictorias
    ? [...stats].sort(
        (a, b) =>
          b.ganados - a.ganados ||
          a.perdidos - b.perdidos ||
          b.jugados - a.jugados ||
          a.equipo.orden - b.equipo.orden,
      )
    : stats;
  return (
    <Panel
      titulo="Estadísticas"
      icono="📊"
      extra={
        <button
          onClick={() => setPorVictorias((v) => !v)}
          className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] ring-1 ring-white/15"
        >
          Orden: {porVictorias ? 'victorias' : 'llegada'}
        </button>
      }
    >
      <div className="-mx-4 overflow-x-auto px-4">
        <table className="w-full min-w-[42rem] text-left text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="py-1 pr-2">Equipo</th>
              <th className="px-1 text-center" title="Partidos jugados">PJ</th>
              <th className="px-1 text-center">G</th>
              <th className="px-1 text-center">P</th>
              <th className="px-1 text-center">E</th>
              <th className="px-1 text-center" title="Victorias consecutivas">Racha</th>
              {conMarcador && (
                <th className="px-1 text-center" title="Puntos a favor y en contra">
                  Puntos
                </th>
              )}
              <th className="px-1 text-center" title="Tiempo en cancha">Cancha</th>
              <th className="px-1 text-center" title="Tiempo esperando">Espera</th>
              <th className="px-1 text-center" title="Veces que entró a la cancha">Entradas</th>
              <th className="px-1 text-center" title="Cruces que le faltan">Faltan</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((s) => (
              <tr
                key={s.equipo.id}
                className={`border-t border-white/5 ${
                  s.enCancha ? 'bg-orange-600/10' : s.descansando ? 'bg-violet-500/10' : ''
                }`}
              >
                <td className="max-w-[9rem] truncate py-1.5 pr-2">
                  <span className="mr-1 text-[10px] text-sky-300/70">{s.equipo.orden}</span>
                  {s.equipo.nombre}
                  {s.enCancha && <span className="ml-1" title="En cancha">🏀</span>}
                  {s.descansando && <span className="ml-1" title="Descansando">🔁</span>}
                </td>
                <td className="px-1 text-center font-[family-name:var(--font-orbitron)]">{s.jugados}</td>
                <td className="px-1 text-center text-emerald-300">{s.ganados}</td>
                <td className="px-1 text-center text-red-300">{s.perdidos}</td>
                <td className="px-1 text-center text-zinc-400">{s.empatados}</td>
                <td className="px-1 text-center">
                  {s.rachaVictorias > 0 ? (
                    <span className={s.rachaVictorias >= 2 ? 'text-amber-300' : ''}>
                      {'🔥'.repeat(Math.min(3, s.rachaVictorias))} {s.rachaVictorias}
                    </span>
                  ) : (
                    <span className="text-zinc-600">—</span>
                  )}
                </td>
                {conMarcador && (
                  <td className="px-1 text-center text-zinc-300">
                    {s.puntosFavor}–{s.puntosContra}
                  </td>
                )}
                <td className="px-1 text-center text-zinc-400">
                  {formatearDuracion(s.tiempoCanchaSeg)}
                </td>
                <td className="px-1 text-center text-zinc-400">
                  {formatearDuracion(s.tiempoEsperaSeg)}
                </td>
                <td className="px-1 text-center text-zinc-400">{s.ingresos}</td>
                <td className="px-1 text-center">
                  {s.rivalesPendientes.length === 0 ? (
                    <span className="text-emerald-400" title="Ya jugó contra todos">✓</span>
                  ) : (
                    <span
                      className="text-zinc-300"
                      title={s.rivalesPendientes.map((r) => nombreDe(j, r)).join(', ')}
                    >
                      {s.rivalesPendientes.length}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

const MOTIVO: Record<MotivoFin, string> = {
  puntos: 'por puntos',
  ko: 'por diferencia',
  tiempo: 'por tiempo',
  manual: 'a mano',
};

export function PanelHistorial({
  j,
  aplicar,
}: {
  j: Jornada;
  aplicar: (f: (j: Jornada, nowMs: number) => Jornada) => void;
}) {
  const puede = puedeDeshacer(j);
  return (
    <Panel
      titulo="Historial"
      icono="📜"
      extra={
        <>
          <Chip tono="zinc">{j.historial.length} partidos</Chip>
          {puede && (
            <BotonTactil
              tono="ambar"
              className="px-3 py-1 text-xs"
              onClick={() => aplicar((x) => deshacer(x))}
              titulo="Deshacer el último resultado y restaurar el estado anterior"
            >
              ↩︎ Deshacer
            </BotonTactil>
          )}
        </>
      }
    >
      {j.historial.length === 0 ? (
        <Vacio>Todavía no se jugó ningún partido.</Vacio>
      ) : (
        <ul className="space-y-1.5">
          {[...j.historial].reverse().map((p) => {
            const ganoLocal = p.resultado === 'local';
            const ganoVis = p.resultado === 'visitante';
            return (
              <li
                key={p.numero}
                className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm"
              >
                <div className="flex items-center gap-2">
                  <span className="w-7 shrink-0 text-center font-[family-name:var(--font-orbitron)] text-[11px] text-zinc-500">
                    {p.numero}
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-right ${ganoLocal ? 'font-bold text-orange-300' : 'text-zinc-400'}`}
                  >
                    {nombreDe(j, p.localId)}
                  </span>
                  <span className="shrink-0 font-[family-name:var(--font-orbitron)] text-xs">
                    {p.conMarcador ? (
                      <>
                        {p.puntosLocal} <span className="text-zinc-600">–</span> {p.puntosVisitante}
                      </>
                    ) : (
                      <span className="text-zinc-600">vs</span>
                    )}
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate ${ganoVis ? 'font-bold text-sky-300' : 'text-zinc-400'}`}
                  >
                    {nombreDe(j, p.visitanteId)}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1 pl-9 text-[11px] text-zinc-500">
                  {p.resultado === 'empate' ? (
                    <Chip tono="ambar">
                      🪙 Empate{p.monedaId ? ` · prioridad ${nombreDe(j, p.monedaId)}` : ''}
                    </Chip>
                  ) : (
                    <span>Ganó {nombreDe(j, ganoLocal ? p.localId : p.visitanteId)}</span>
                  )}
                  <span>· {MOTIVO[p.motivoFin]}</span>
                  {p.duracionSeg > 0 && <span>· {formatearDuracion(p.duracionSeg)}</span>}
                  {!p.conMarcador && <span>· sin marcador</span>}
                  {p.obligatorio && <Chip tono="violeta">🔁 Retorno</Chip>}
                  {p.nuevoCruce ? (
                    <Chip tono="verde">✨ Cruce nuevo</Chip>
                  ) : (
                    <Chip tono="ambar">♻️ {p.repeticiones + 1}ª vez</Chip>
                  )}
                  {p.topeAplicado && <Chip tono="rojo">🛑 Tope</Chip>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!puede && j.historial.length > 0 && (
        <p className="mt-2 text-[11px] text-zinc-500">
          Deshacer solo funciona durante la sesión: al recargar la página el historial queda
          cerrado.
        </p>
      )}
    </Panel>
  );
}
