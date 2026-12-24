// Matriz de enfrentamientos, estadísticas por equipo e historial con deshacer.
'use client';

import { useState } from 'react';
import {
  cuartosDe,
  deshacer,
  editarPartido,
  esFicha,
  estadisticas,
  formatearDuracion,
  ladoDeSerie,
  liguilla,
  matrizCruces,
  colorDe,
  nombreDe,
  nombrePeriodo,
  puedeDeshacer,
  quitarPartido,
  resultadoDePuntos,
  seriesDeCruce,
  seriesGanadas,
  vueltasDe,
} from '@/lib/pichanga-control/motor';
import {
  colorEquipo,
  type Jornada,
  type MotivoFin,
  type Partido,
  type Resultado,
  type SerieCruce,
} from '@/lib/pichanga-control/tipos';
import { ResumenFicha } from './FichaPartido';
import { BotonTactil, Chip, Panel, PuntoColor, Vacio, plural } from './piezas';

export function PanelMatriz({ j }: { j: Jornada }) {
  const { equipos, veces } = matrizCruces(j);
  const enCancha = j.cancha ? [j.cancha.localId, j.cancha.visitanteId] : [];
  // Con el formato por cuartos un "✓2" no es una repetición sino la mitad del
  // cruce: el objetivo del formato es el que decide el color de la celda.
  const objetivo = vueltasDe(j);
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
                            : objetivo > 1
                              ? `${a.nombre} vs ${b.nombre}: ${v} de ${objetivo} enfrentamientos`
                              : `${a.nombre} vs ${b.nombre}: ${v} ${v === 1 ? 'vez' : 'veces'}`
                      }
                      className={`h-7 w-7 rounded-md text-[11px] ${
                        v < 0
                          ? 'bg-white/5 text-zinc-600'
                          : actual
                            ? 'bg-orange-600/60 text-white ring-1 ring-orange-300'
                            : v === 0
                              ? 'bg-white/5 text-zinc-500'
                              : v < objetivo
                                ? 'bg-sky-600/30 text-sky-200'
                                : v === objetivo
                                  ? 'bg-emerald-600/30 text-emerald-200'
                                  : 'bg-amber-500/30 text-amber-100'
                      }`}
                    >
                      {v < 0 ? '—' : v === 0 ? '○' : v === 1 && objetivo === 1 ? '✓' : `✓${v}`}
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
        {objetivo > 1 && <span className="text-sky-300">✓n va a medias</span>}
        <span className="text-emerald-300">
          {objetivo > 1 ? `✓${objetivo} cruce completo` : '✓ jugado'}
        </span>
        <span className="text-amber-200">✓n de más</span>
        <span className="text-orange-300">■ en cancha ahora</span>
      </div>
    </Panel>
  );
}

/**
 * Cruces completos ("series"): el resultado que importa cuando una pareja se
 * enfrenta varias veces. Cada enfrentamiento sigue en el acta por separado;
 * esto los suma y dice quién se llevó el partido, con el criterio elegido.
 * No se muestra con una sola vuelta: ahí el cruce ES el partido y repetirlo en
 * pantalla solo agrega ruido.
 */
export function PanelCruces({ j }: { j: Jornada }) {
  const objetivo = vueltasDe(j);
  if (objetivo <= 1) return null;
  const series = seriesDeCruce(j);
  const porPuntos = j.reglas.criterioCruce === 'puntos';
  const completos = series.filter((s) => s.completa).length;
  const totales = (j.equipos.length * (j.equipos.length - 1)) / 2;
  return (
    <Panel
      titulo="Cruces completos"
      icono="🧩"
      extra={
        <Chip tono={completos >= totales ? 'verde' : 'zinc'}>
          {completos}/{totales} cerrados
        </Chip>
      }
    >
      {series.length === 0 ? (
        <Vacio>Cada pareja juega {objetivo} enfrentamientos. Todavía no empieza ninguno.</Vacio>
      ) : (
        <ul className="space-y-2">
          {series.map((s) => (
            <FilaSerie key={`${s.aId}-${s.bId}`} j={j} s={s} />
          ))}
        </ul>
      )}
      <p className="mt-3 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-[11px] leading-relaxed text-zinc-400">
        {porPuntos
          ? 'El cruce lo gana quien sume más puntos entre todos sus enfrentamientos: son los cuartos de un mismo partido. '
          : 'El cruce lo gana quien se lleve más enfrentamientos; si quedan iguales, decide la suma de puntos. '}
        Cambiar el criterio en las reglas recalcula todos los cruces: nada de esto se guarda aparte,
        sale del acta.
      </p>
    </Panel>
  );
}

function FilaSerie({ j, s }: { j: Jornada; s: SerieCruce }) {
  const a = ladoDeSerie(s, s.aId);
  const b = ladoDeSerie(s, s.bId);
  const ca = colorEquipo(colorDe(j, s.aId));
  const cb = colorEquipo(colorDe(j, s.bId));
  const ganaA = s.ganadorId === s.aId;
  const ganaB = s.ganadorId === s.bId;
  const marcador = s.conMarcador ? `${a.favor}–${b.favor}` : '—';
  return (
    <li className="rounded-xl border border-white/10 bg-black/20 px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`font-semibold ${ganaA ? 'text-emerald-300' : ''}`} style={{ color: ganaA ? undefined : ca.hex }}>
          <PuntoColor color={colorDe(j, s.aId)} tam="chico" /> {nombreDe(j, s.aId)}
        </span>
        <span className="font-[family-name:var(--font-orbitron)] text-base font-bold tabular-nums">
          {marcador}
        </span>
        <span className={`font-semibold ${ganaB ? 'text-emerald-300' : ''}`} style={{ color: ganaB ? undefined : cb.hex }}>
          <PuntoColor color={colorDe(j, s.bId)} tam="chico" /> {nombreDe(j, s.bId)}
        </span>
        <Chip tono={s.completa ? 'verde' : 'cielo'}>
          {s.jugados}/{s.objetivo}
        </Chip>
        {!s.completa && <Chip tono="zinc">en curso</Chip>}
      </div>
      <p className="mt-1 text-[11px] text-zinc-400">
        Enfrentamientos {a.ganados}-{b.ganados}
        {s.empatados > 0 && ` · ${plural(s.empatados, 'empate', 'empates')}`} · {s.detalle}
        {s.completa && (
          <>
            {' · '}
            {s.ganadorId ? (
              <b className="text-emerald-300">Gana {nombreDe(j, s.ganadorId)}</b>
            ) : (
              <b className="text-amber-200">Cruce empatado</b>
            )}
          </>
        )}
      </p>
      <p className="mt-0.5 text-[11px] text-zinc-500">
        Partidos del acta: {s.numeros.map((x) => `#${x}`).join(' · ')}
      </p>
    </li>
  );
}

export function PanelEstadisticas({ j, ahora }: { j: Jornada; ahora: number }) {
  const [porVictorias, setPorVictorias] = useState(false);
  const stats = estadisticas(j, ahora);
  const conMarcador = j.historial.some((p) => p.conMarcador);
  const ficha = esFicha(j);
  // La columna de faltas aparece si se están contando o si el acta ya trae
  // alguna: una jornada vieja sin faltas no gana una columna de ceros.
  const conFaltas = j.reglas.llevarFaltas || stats.some((s) => s.faltas > 0);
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
              {conFaltas && (
                <th className="px-1 text-center" title="Faltas de equipo sumadas del acta">
                  Faltas
                </th>
              )}
              <th className="px-1 text-center" title="Tiempo en cancha">Cancha</th>
              {/* Esperar, entrar y los cruces que faltan son cosas de la
                  rotación: en una ficha de dos equipos no existen. */}
              {!ficha && (
                <>
                  <th className="px-1 text-center" title="Tiempo esperando">Espera</th>
                  <th className="px-1 text-center" title="Veces que entró a la cancha">Entradas</th>
                  {/* Se llamaba "Faltan": al lado de las faltas de equipo
                      eran dos cosas distintas con el mismo nombre. */}
                  <th className="px-1 text-center" title="Cruces que le faltan">Cruces</th>
                </>
              )}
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
                {conFaltas && (
                  <td className="px-1 text-center text-zinc-400">
                    {s.faltas > 0 ? s.faltas : <span className="text-zinc-600">—</span>}
                  </td>
                )}
                <td className="px-1 text-center text-zinc-400">
                  {formatearDuracion(s.tiempoCanchaSeg)}
                </td>
                {!ficha && (
                  <>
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
                  </>
                )}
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
  // Qué partido se está corrigiendo (por número). Solo con `aplicar`: la vista
  // pública del grupo es de lectura.
  const [editando, setEditando] = useState<number | null>(null);
  return (
    <Panel
      titulo="Historial"
      icono="📜"
      extra={
        <>
          <Chip tono="zinc">
            {plural(j.historial.length, esFicha(j) ? 'periodo' : 'partido')}
          </Chip>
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
                      {p.monedaId ? `🪙 Empate · prioridad ${nombreDe(j, p.monedaId)}` : '🤝 Empate'}
                    </Chip>
                  ) : (
                    <span>Ganó {nombreDe(j, ganoLocal ? p.localId : p.visitanteId)}</span>
                  )}
                  <span>· {MOTIVO[p.motivoFin]}</span>
                  {p.duracionSeg > 0 && <span>· {formatearDuracion(p.duracionSeg)}</span>}
                  {!p.conMarcador && <span>· sin marcador</span>}
                  {((p.faltasLocal ?? 0) > 0 || (p.faltasVisitante ?? 0) > 0) && (
                    <span title="Faltas de equipo cometidas en este periodo">
                      · faltas {p.faltasLocal ?? 0}-{p.faltasVisitante ?? 0}
                    </span>
                  )}
                  {p.obligatorio && <Chip tono="violeta">🔁 Retorno</Chip>}
                  {/* En la ficha los partidos del acta son los periodos de UNO
                      solo: "3ª vez" diría que se repitió un cruce que en
                      realidad es el tercer cuarto. */}
                  {esFicha(j) ? (
                    <Chip tono={p.repeticiones >= cuartosDe(j) ? 'violeta' : 'cielo'}>
                      📋 {nombrePeriodo(p.repeticiones, cuartosDe(j)).nombre}
                    </Chip>
                  ) : p.nuevoCruce ? (
                    <Chip tono="verde">✨ Cruce nuevo</Chip>
                  ) : (
                    <Chip tono="ambar">♻️ {p.repeticiones + 1}ª vez</Chip>
                  )}
                  {p.topeAplicado && <Chip tono="rojo">🛑 Tope</Chip>}
                  {aplicar && (
                    <button
                      onClick={() => setEditando((n) => (n === p.numero ? null : p.numero))}
                      title="Corregir el resultado de este partido"
                      className="ml-auto rounded-lg px-1.5 py-0.5 text-[11px] text-zinc-400 underline"
                    >
                      {editando === p.numero ? 'cerrar' : '✏️ corregir'}
                    </button>
                  )}
                </div>
                {aplicar && editando === p.numero && (
                  <EditorPartido
                    key={p.numero}
                    j={j}
                    p={p}
                    onGuardar={(cambios) => {
                      aplicar((x) => editarPartido(x, p.numero, cambios));
                      setEditando(null);
                    }}
                    onQuitar={() => {
                      aplicar((x) => quitarPartido(x, p.numero));
                      setEditando(null);
                    }}
                  />
                )}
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

/**
 * Corrige un partido del acta. Dos cosas se arreglan aquí y en ningún otro
 * lado: el partido que se registró SIN marcador cuando sí hubo puntos (el
 * historial decía "sin marcador" y el resultado se perdía), y el doble toque
 * en "Ganó X" que registra el mismo partido dos veces.
 *
 * El ganador lo dicen los puntos mientras haya marcador; sin marcador hay que
 * elegirlo, porque no hay de dónde deducirlo.
 */
function EditorPartido({
  j,
  p,
  onGuardar,
  onQuitar,
}: {
  j: Jornada;
  p: Partido;
  onGuardar: (cambios: {
    puntosLocal: number;
    puntosVisitante: number;
    faltasLocal: number;
    faltasVisitante: number;
    conMarcador: boolean;
    resultado: Resultado;
  }) => void;
  onQuitar: () => void;
}) {
  const [conMarcador, setConMarcador] = useState(p.conMarcador);
  const [local, setLocal] = useState(String(p.puntosLocal));
  const [visitante, setVisitante] = useState(String(p.puntosVisitante));
  const [faltasL, setFaltasL] = useState(String(p.faltasLocal ?? 0));
  const [faltasV, setFaltasV] = useState(String(p.faltasVisitante ?? 0));
  const [ganador, setGanador] = useState<Resultado>(p.resultado);
  const [confirmar, setConfirmar] = useState(false);

  const nl = Math.max(0, parseInt(local, 10) || 0);
  const nv = Math.max(0, parseInt(visitante, 10) || 0);
  const fl = Math.max(0, parseInt(faltasL, 10) || 0);
  const fv = Math.max(0, parseInt(faltasV, 10) || 0);
  const resultado = conMarcador ? resultadoDePuntos(nl, nv) : ganador;
  // Las faltas se editan si la jornada las lleva o si este partido ya traía
  // alguna anotada (se apagó la regla después de contarlas).
  const conFaltas =
    j.reglas.llevarFaltas || (p.faltasLocal ?? 0) > 0 || (p.faltasVisitante ?? 0) > 0;
  const nombreLocal = nombreDe(j, p.localId);
  const nombreVisitante = nombreDe(j, p.visitanteId);

  return (
    <div className="mt-2 space-y-2 rounded-xl bg-black/40 p-2 ring-1 ring-white/10">
      <label className="flex items-center gap-2 text-[11px] text-zinc-300">
        <input
          type="checkbox"
          checked={conMarcador}
          onChange={(e) => setConMarcador(e.target.checked)}
          className="h-4 w-4 accent-orange-500"
        />
        Se llevó el marcador (hubo puntos anotados)
      </label>

      {conMarcador && (
        <div className="flex items-center justify-center gap-2">
          <span className="max-w-[6rem] truncate text-[11px] text-zinc-400">{nombreLocal}</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={199}
            value={local}
            onChange={(e) => setLocal(e.target.value)}
            aria-label={`Puntos de ${nombreLocal}`}
            className="w-14 rounded-lg bg-white/5 px-2 py-1 text-center text-sm tabular-nums text-white ring-1 ring-white/15"
          />
          <span className="text-zinc-500">–</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={199}
            value={visitante}
            onChange={(e) => setVisitante(e.target.value)}
            aria-label={`Puntos de ${nombreVisitante}`}
            className="w-14 rounded-lg bg-white/5 px-2 py-1 text-center text-sm tabular-nums text-white ring-1 ring-white/15"
          />
          <span className="max-w-[6rem] truncate text-[11px] text-zinc-400">
            {nombreVisitante}
          </span>
        </div>
      )}

      {conFaltas && (
        <div className="flex items-center justify-center gap-2">
          <span className="text-[11px] uppercase tracking-wide text-zinc-500">Faltas</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={99}
            value={faltasL}
            onChange={(e) => setFaltasL(e.target.value)}
            aria-label={`Faltas de ${nombreLocal}`}
            className="w-12 rounded-lg bg-white/5 px-2 py-1 text-center text-sm tabular-nums text-white ring-1 ring-white/15"
          />
          <span className="text-zinc-500">–</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={99}
            value={faltasV}
            onChange={(e) => setFaltasV(e.target.value)}
            aria-label={`Faltas de ${nombreVisitante}`}
            className="w-12 rounded-lg bg-white/5 px-2 py-1 text-center text-sm tabular-nums text-white ring-1 ring-white/15"
          />
        </div>
      )}

      {conMarcador ? (
        <p className="text-center text-[11px] text-zinc-400">
          {resultado === 'empate' ? (
            <>🪙 Queda como empate</>
          ) : (
            <>Gana {nombreDe(j, resultado === 'local' ? p.localId : p.visitanteId)}</>
          )}
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-1">
          {(
            [
              ['local', nombreLocal],
              ['empate', 'Empate'],
              ['visitante', nombreVisitante],
            ] as Array<[Resultado, string]>
          ).map(([valor, texto]) => (
            <BotonTactil
              key={valor}
              tono={ganador === valor ? 'solido-ambar' : 'zinc'}
              className="max-w-[9rem] truncate px-2.5 py-1 text-[11px]"
              onClick={() => setGanador(valor)}
            >
              {texto}
            </BotonTactil>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <BotonTactil
          tono="solido-ambar"
          className="px-3 py-1.5 text-xs"
          onClick={() =>
            onGuardar({
              puntosLocal: nl,
              puntosVisitante: nv,
              faltasLocal: fl,
              faltasVisitante: fv,
              conMarcador,
              resultado,
            })
          }
        >
          Guardar
        </BotonTactil>
        {confirmar ? (
          <BotonTactil tono="rojo" className="px-3 py-1.5 text-xs" onClick={onQuitar}>
            Sí, quitar el partido {p.numero}
          </BotonTactil>
        ) : (
          <button
            onClick={() => setConfirmar(true)}
            className="text-[11px] text-red-300/80 underline"
          >
            quitar del acta
          </button>
        )}
      </div>

      <p className="text-[11px] leading-snug text-zinc-500">
        Corrige el acta: historial, estadísticas, matriz y podio. Los equipos que ya entraron y
        salieron de la cancha no cambian — eso ya pasó. Para arreglar el partido que acabas de
        registrar mal, usa ↩︎ Deshacer.
      </p>
    </div>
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
  // La ficha tiene su propio cierre: un partido entre dos equipos no se
  // resume con un podio.
  if (esFicha(j)) return <ResumenFicha j={j} ahora={ahora} />;
  const filas = estadisticas(j, ahora);
  const l = liguilla(j);
  const jugados = filas.map((f) => f.jugados);
  const brecha = jugados.length ? Math.max(...jugados) - Math.min(...jugados) : 0;
  const conMarcador = j.historial.some((p) => p.conMarcador);
  // Con varios enfrentamientos por pareja, lo que se gana son CRUCES: el
  // enfrentamiento suelto es un cuarto, y ordenar por cuartos ganados pondría
  // arriba a quien gana tres cuartos y pierde el partido por la suma.
  const porCruces = l.vueltas > 1;
  const cruces = porCruces ? seriesGanadas(j) : {};

  const tabla = [...filas].sort((a, b) => {
    // El que todavía no jugó va al final: no "empata" con el que jugó y perdió.
    if ((a.jugados === 0) !== (b.jugados === 0)) return a.jugados === 0 ? 1 : -1;
    if (porCruces) {
      const ca = cruces[a.equipo.id] ?? 0;
      const cb = cruces[b.equipo.id] ?? 0;
      if (cb !== ca) return cb - ca;
    }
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
          etiqueta={porCruces ? 'Cruces cerrados' : 'Cruces distintos'}
          valor={porCruces ? `${l.crucesCompletos}/${l.crucesTotales}` : `${l.crucesJugados}/${l.crucesTotales}`}
          nota={
            porCruces
              ? `${l.enfrentamientosJugados}/${l.enfrentamientosTotales} enfrentamientos`
              : `${l.porcentaje}% de la liguilla`
          }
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
              {porCruces && (
                <th className="py-1 pr-2 text-center" title="Cruces completos ganados">
                  Cruces
                </th>
              )}
              <th className="py-1 pr-2 text-center" title={porCruces ? 'Enfrentamientos jugados' : 'Partidos jugados'}>
                PJ
              </th>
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
                {porCruces && (
                  <td className="py-1.5 pr-2 text-center font-[family-name:var(--font-orbitron)] font-bold tabular-nums text-amber-200">
                    {cruces[f.equipo.id] ?? 0}
                  </td>
                )}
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

      {porCruces && (
        <p className="mt-3 text-[11px] leading-relaxed text-sky-200/90">
          El podio va por CRUCES ganados: cada pareja juega {l.vueltas} enfrentamientos y el cruce lo
          decide{' '}
          {j.reglas.criterioCruce === 'puntos'
            ? 'la suma de puntos'
            : 'quién ganó más enfrentamientos'}
          . Las columnas G/P/E cuentan enfrentamientos sueltos, que son los cuartos.
        </p>
      )}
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
