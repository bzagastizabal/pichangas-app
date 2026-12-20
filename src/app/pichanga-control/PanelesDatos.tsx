// Matriz de enfrentamientos, estadísticas por equipo e historial con deshacer.
'use client';

import { useState } from 'react';
import {
  deshacer,
  estadisticas,
  formatearDuracion,
  liguilla,
  matrizCruces,
  colorDe,
  nombreDe,
  puedeDeshacer,
} from '@/lib/pichanga-control/motor';
import { colorEquipo, type Jornada, type MotivoFin } from '@/lib/pichanga-control/tipos';
import { BotonTactil, Chip, Panel, PuntoColor, Vacio, plural } from './piezas';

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
                  <PuntoColor color={a.color} tam="chico" /> {a.nombre}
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
                  <PuntoColor color={s.equipo.color} tam="chico" />{' '}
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
  // Sin `aplicar` el panel es de solo lectura (vista pública).
  aplicar?: (f: (j: Jornada, nowMs: number) => Jornada) => void;
}) {
  const puede = Boolean(aplicar) && puedeDeshacer(j);
  return (
    <Panel
      titulo="Historial"
      icono="📜"
      extra={
        <>
          <Chip tono="zinc">{plural(j.historial.length, 'partido')}</Chip>
          {puede && (
            <BotonTactil
              tono="ambar"
              className="px-3 py-1 text-xs"
              onClick={() => aplicar?.((x) => deshacer(x))}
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
                    className={`flex min-w-0 flex-1 items-center justify-end gap-1.5 truncate text-right ${ganoLocal ? 'font-bold' : 'text-zinc-400'}`}
                    style={ganoLocal ? { color: colorEquipo(colorDe(j, p.localId)).hex } : undefined}
                  >
                    {nombreDe(j, p.localId)}
                    <PuntoColor color={colorDe(j, p.localId)} tam="chico" />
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
                    className={`flex min-w-0 flex-1 items-center gap-1.5 truncate ${ganoVis ? 'font-bold' : 'text-zinc-400'}`}
                    style={ganoVis ? { color: colorEquipo(colorDe(j, p.visitanteId)).hex } : undefined}
                  >
                    <PuntoColor color={colorDe(j, p.visitanteId)} tam="chico" />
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

const MEDALLAS = ['🥇', '🥈', '🥉'];

/**
 * Resumen de cierre. Ordena por victorias, pero muestra también el porcentaje
 * y la cantidad de partidos: en una pichanga donde el ganador se queda nadie
 * juega lo mismo, y presentar la tabla como una clasificación limpia sería
 * mentir. Si la brecha es grande, lo dice.
 */
export function ResumenJornada({ j, ahora }: { j: Jornada; ahora: number }) {
  const filas = estadisticas(j, ahora);
  const l = liguilla(j);
  const jugados = filas.map((f) => f.jugados);
  const brecha = jugados.length ? Math.max(...jugados) - Math.min(...jugados) : 0;
  const conMarcador = j.historial.some((p) => p.conMarcador);

  const tabla = [...filas].sort((a, b) => {
    // El que todavía no jugó va al final: no "empata" con el que jugó y perdió.
    if ((a.jugados === 0) !== (b.jugados === 0)) return a.jugados === 0 ? 1 : -1;
    if (b.ganados !== a.ganados) return b.ganados - a.ganados;
    const pa = a.jugados ? a.ganados / a.jugados : 0;
    const pb = b.jugados ? b.ganados / b.jugados : 0;
    if (pb !== pa) return pb - pa;
    if (a.perdidos !== b.perdidos) return a.perdidos - b.perdidos;
    const da = a.puntosFavor - a.puntosContra;
    const db = b.puntosFavor - b.puntosContra;
    if (db !== da) return db - da;
    return a.equipo.orden - b.equipo.orden;
  });

  const fin = j.historial.at(-1)?.finMs ?? null;
  const duracionSeg =
    j.inicioMs != null ? Math.max(0, ((fin ?? ahora) - j.inicioMs) / 1000) : 0;
  const tiempoJugado = j.historial.reduce((a, p) => a + p.duracionSeg, 0);

  return (
    <Panel titulo="Resumen de la jornada" icono="🏁">
      <div className="grid gap-2 sm:grid-cols-4">
        <Dato etiqueta="Partidos" valor={String(j.historial.length)} />
        <Dato etiqueta="Equipos" valor={String(j.equipos.length)} />
        <Dato
          etiqueta="Cruces distintos"
          valor={`${l.crucesJugados}/${l.crucesTotales}`}
          nota={`${l.porcentaje}% de la liguilla`}
        />
        <Dato
          etiqueta="Duración"
          valor={formatearDuracion(duracionSeg)}
          nota={`${formatearDuracion(tiempoJugado)} de juego`}
        />
      </div>

      <div className="-mx-1 mt-4 overflow-x-auto px-1">
        <table className="w-full min-w-[30rem] text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-zinc-500">
              <th className="py-1 pr-2">#</th>
              <th className="py-1 pr-2">Equipo</th>
              <th className="py-1 pr-2 text-center">PJ</th>
              <th className="py-1 pr-2 text-center">G</th>
              <th className="py-1 pr-2 text-center">P</th>
              <th className="py-1 pr-2 text-center">E</th>
              <th className="py-1 pr-2 text-center">%</th>
              {conMarcador && <th className="py-1 pr-2 text-center">Puntos</th>}
              <th className="py-1 text-center">Cancha</th>
            </tr>
          </thead>
          <tbody>
            {tabla.map((f, i) => (
              <tr key={f.equipo.id} className="border-t border-white/5">
                <td className="py-1.5 pr-2 text-zinc-400">{MEDALLAS[i] ?? i + 1}</td>
                <td className="py-1.5 pr-2 font-semibold">
                  <PuntoColor color={f.equipo.color} tam="chico" /> {f.equipo.nombre}
                </td>
                <td className="py-1.5 pr-2 text-center tabular-nums text-zinc-300">{f.jugados}</td>
                <td className="py-1.5 pr-2 text-center tabular-nums font-semibold text-emerald-300">
                  {f.ganados}
                </td>
                <td className="py-1.5 pr-2 text-center tabular-nums text-zinc-400">{f.perdidos}</td>
                <td className="py-1.5 pr-2 text-center tabular-nums text-zinc-400">
                  {f.empatados}
                </td>
                <td className="py-1.5 pr-2 text-center tabular-nums text-zinc-300">
                  {f.jugados ? Math.round((f.ganados / f.jugados) * 100) : 0}%
                </td>
                {conMarcador && (
                  <td className="py-1.5 pr-2 text-center tabular-nums text-zinc-400">
                    {f.puntosFavor}:{f.puntosContra}
                  </td>
                )}
                <td className="py-1.5 text-center text-zinc-400">
                  {formatearDuracion(f.tiempoCanchaSeg)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {brecha > 1 && (
        <p className="mt-3 text-[11px] leading-relaxed text-amber-200/90">
          Entre el que más jugó y el que menos hay {brecha} partidos de diferencia, así que esto no
          es una clasificación justa: ordena por victorias y de ahí por porcentaje. En una pichanga
          donde el ganador se queda, jugar más es consecuencia de ganar.
        </p>
      )}
      {!conMarcador && (
        <p className="mt-2 text-[11px] text-zinc-500">
          No se llevó el marcador en esta jornada: solo se registró quién ganó.
        </p>
      )}
    </Panel>
  );
}

function Dato({ etiqueta, valor, nota }: { etiqueta: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2">
      <p className="text-[10px] uppercase tracking-wide text-zinc-500">{etiqueta}</p>
      <p className="font-[family-name:var(--font-orbitron)] text-xl font-bold text-white">{valor}</p>
      {nota && <p className="text-[10px] text-zinc-400">{nota}</p>}
    </div>
  );
}
