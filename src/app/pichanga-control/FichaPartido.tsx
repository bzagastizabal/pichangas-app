// Ficha del partido (modalidad `partido`): el acta de UN partido entre dos
// equipos, con el parcial de cada periodo y el total. Es la misma pieza para
// el organizador y para el enlace público del grupo; sin `aplicar` queda en
// solo lectura (la vista pública no concede tiempos extra).
'use client';

import {
  colorDe,
  esFicha,
  fichaDePartido,
  formatearDuracion,
  nombreDe,
  agregarProrroga,
} from '@/lib/pichanga-control/motor';
import { colorEquipo, MAX_PRORROGAS, PRORROGA_SEG, type Jornada } from '@/lib/pichanga-control/tipos';
import { enBonus, FALTAS_BONUS } from '@/lib/types';
import { BotonTactil, Chip, Panel, PuntoColor } from './piezas';

export function PanelFicha({
  j,
  aplicar,
}: {
  j: Jornada;
  aplicar?: (f: (j: Jornada, nowMs: number) => Jornada) => void;
}) {
  const ficha = esFicha(j) ? fichaDePartido(j) : null;
  if (!ficha) return null;

  // Parcial en vivo del periodo que se está jugando: la columna del cuarto en
  // curso tiene que moverse con el marcador, o la ficha va siempre un cuarto
  // atrás de lo que pasa en la cancha.
  const enCurso = ficha.periodos.find((p) => p.enCurso) ?? null;
  const vivoA =
    enCurso && j.cancha ? (j.cancha.localId === ficha.aId ? j.puntosLocal : j.puntosVisitante) : 0;
  const vivoB =
    enCurso && j.cancha ? (j.cancha.localId === ficha.aId ? j.puntosVisitante : j.puntosLocal) : 0;
  // Lo jugado mas lo que va del periodo en curso: el total de la ficha es el
  // marcador del partido, no la suma de los cuartos cerrados.
  const totalA = ficha.puntosA + vivoA;
  const totalB = ficha.puntosB + vivoB;
  // Faltas de equipo del periodo abierto, orientadas a los lados de la ficha.
  const faltasVivoA =
    enCurso && j.cancha ? (j.cancha.localId === ficha.aId ? j.faltasLocal : j.faltasVisitante) : 0;
  const faltasVivoB =
    enCurso && j.cancha ? (j.cancha.localId === ficha.aId ? j.faltasVisitante : j.faltasLocal) : 0;

  const ca = colorEquipo(colorDe(j, ficha.aId));
  const cb = colorEquipo(colorDe(j, ficha.bId));
  const puedeExtra = Boolean(aplicar) && !j.cerrada && ficha.prorrogas < MAX_PRORROGAS;

  return (
    <Panel
      titulo="Ficha del partido"
      icono="📋"
      extra={
        <>
          {ficha.completo ? (
            <Chip tono={ficha.empatado ? 'ambar' : 'verde'}>
              {ficha.empatado ? '🤝 Empatado' : '🏁 Final'}
            </Chip>
          ) : (
            <Chip tono="cielo" titulo="Periodos jugados de los que pide el formato">
              {ficha.jugados}/{ficha.total} jugados
            </Chip>
          )}
          {ficha.prorrogas > 0 && (
            <Chip tono="violeta" titulo="Tiempos extra agregados a este partido">
              ⏱ +{ficha.prorrogas} TE
            </Chip>
          )}
        </>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[22rem] border-collapse text-center text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-zinc-400">
              <th className="pb-2 pr-2 text-left font-medium">Equipo</th>
              {ficha.periodos.map((p) => (
                <th
                  key={p.indice}
                  title={p.nombre}
                  className={`px-1.5 pb-2 font-medium ${
                    p.enCurso ? 'text-amber-300' : p.extra ? 'text-violet-300' : ''
                  }`}
                >
                  {p.corta}
                </th>
              ))}
              <th className="pb-2 pl-2 font-semibold text-sky-200">Total</th>
            </tr>
          </thead>
          <tbody className="font-[family-name:var(--font-orbitron)] tabular-nums">
            <FilaFicha
              nombre={nombreDe(j, ficha.aId)}
              color={colorDe(j, ficha.aId)}
              hex={ca.hex}
              periodos={ficha.periodos.map((p) => ({
                ...p,
                puntos: p.enCurso ? vivoA : p.puntosA,
                gano: p.jugado && p.puntosA > p.puntosB,
              }))}
              total={totalA}
              ganando={totalA > totalB}
            />
            <FilaFicha
              nombre={nombreDe(j, ficha.bId)}
              color={colorDe(j, ficha.bId)}
              hex={cb.hex}
              periodos={ficha.periodos.map((p) => ({
                ...p,
                puntos: p.enCurso ? vivoB : p.puntosB,
                gano: p.jugado && p.puntosB > p.puntosA,
              }))}
              total={totalB}
              ganando={totalB > totalA}
            />
          </tbody>
          {/* Las faltas de equipo van en su propio cuerpo: son otra cuenta, se
              reinician con cada periodo y no se suman al marcador. */}
          {ficha.conFaltas && (
            <tbody className="tabular-nums">
              <FilaFaltas
                color={colorDe(j, ficha.aId)}
                nombre={nombreDe(j, ficha.aId)}
                periodos={ficha.periodos.map((p) => ({
                  indice: p.indice,
                  enCurso: p.enCurso,
                  jugado: p.jugado,
                  faltas: p.enCurso ? faltasVivoA : p.faltasA,
                }))}
                total={ficha.faltasA + faltasVivoA}
              />
              <FilaFaltas
                color={colorDe(j, ficha.bId)}
                nombre={nombreDe(j, ficha.bId)}
                periodos={ficha.periodos.map((p) => ({
                  indice: p.indice,
                  enCurso: p.enCurso,
                  jugado: p.jugado,
                  faltas: p.enCurso ? faltasVivoB : p.faltasB,
                }))}
                total={ficha.faltasB + faltasVivoB}
              />
            </tbody>
          )}
        </table>
      </div>

      {ficha.conFaltas && (
        <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
          Faltas de equipo por {ficha.tipo}: vuelven a cero en cada uno y a la{' '}
          {FALTAS_BONUS}ª el rival tira libres.
        </p>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">
        {ficha.jugados === 0
          ? `Formato: ${ficha.cuartos} ${ficha.tipo === 'cuarto' ? 'cuartos' : ficha.tipo === 'tiempo' ? 'tiempos' : 'periodos'} de ${formatearDuracion(j.reglas.duracionSeg)}. Cada uno arranca en cero y el total los suma.`
          : `${ficha.jugados} de ${ficha.total} jugados · ${formatearDuracion(ficha.duracionSeg)} de juego · ` +
            `periodos ganados ${ficha.ganadosA}-${ficha.ganadosB}` +
            (ficha.empatados > 0 ? ` (${ficha.empatados} empatados)` : '')}
      </p>

      {ficha.completo && (
        <div
          className={`mt-3 rounded-xl border px-3 py-2 text-sm ${
            ficha.empatado
              ? 'border-amber-400/40 bg-amber-400/10 text-amber-100'
              : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-100'
          }`}
        >
          {ficha.ganadorId ? (
            <p>
              🏆 Ganó <b>{nombreDe(j, ficha.ganadorId)}</b> · {ficha.detalle}
            </p>
          ) : (
            <p>
              🤝 Terminaron iguales ({ficha.puntosA}-{ficha.puntosB}).{' '}
              {puedeExtra
                ? 'Agrega un tiempo extra para desempatar.'
                : 'El partido queda empatado.'}
            </p>
          )}
          {ficha.empatado && puedeExtra && aplicar && (
            <BotonTactil
              tono="solido-ambar"
              className="mt-2 w-full py-3"
              onClick={() => aplicar((x, now) => agregarProrroga(x, now))}
            >
              ➕ Tiempo extra de {Math.round(PRORROGA_SEG / 60)} min
            </BotonTactil>
          )}
        </div>
      )}
    </Panel>
  );
}

function FilaFicha({
  nombre,
  color,
  hex,
  periodos,
  total,
  ganando,
}: {
  nombre: string;
  color: string;
  hex: string;
  periodos: {
    indice: number;
    puntos: number;
    jugado: boolean;
    enCurso: boolean;
    conMarcador: boolean;
    gano: boolean;
  }[];
  total: number;
  ganando: boolean;
}) {
  return (
    <tr className="border-t border-white/10">
      <td className="py-2 pr-2 text-left">
        <span className="flex items-center gap-1.5">
          <PuntoColor color={color} />
          <span className="truncate font-sans text-sm font-semibold" style={{ color: hex }}>
            {nombre}
          </span>
        </span>
      </td>
      {periodos.map((p) => (
        <td
          key={p.indice}
          className={`px-1.5 py-2 ${
            p.enCurso
              ? 'animate-glow-soft rounded-lg bg-amber-400/10 font-bold text-amber-200'
              : !p.jugado
                ? 'text-zinc-600'
                : p.gano
                  ? 'font-bold text-white'
                  : 'text-zinc-300'
          }`}
        >
          {p.jugado || p.enCurso ? (p.jugado && !p.conMarcador ? '–' : p.puntos) : '·'}
        </td>
      ))}
      <td
        className={`pl-2 text-lg font-black ${ganando ? 'text-emerald-300' : 'text-white'}`}
      >
        {total}
      </td>
    </tr>
  );
}

/**
 * Faltas de equipo de un equipo, periodo por periodo. Se pinta en rojo el
 * periodo en el que llego al bonus: eso es lo que se mira en el acta despues,
 * cuando alguien pregunta por que tiraron tantos libres en el ultimo cuarto.
 */
function FilaFaltas({
  color,
  nombre,
  periodos,
  total,
}: {
  color: string;
  nombre: string;
  periodos: { indice: number; enCurso: boolean; jugado: boolean; faltas: number }[];
  total: number;
}) {
  return (
    <tr className="border-t border-white/5 text-[11px] text-zinc-400">
      <td className="py-1.5 pr-2 text-left">
        <span className="flex items-center gap-1.5">
          <PuntoColor color={color} tam="chico" />
          <span className="font-sans uppercase tracking-wide" title={`Faltas de ${nombre}`}>
            Faltas{' '}
            {/* En pantalla ancha el nombre despeja de quién es la fila; en el
                celular manda el punto del chaleco, que es como se los nombra. */}
            <span className="hidden normal-case text-zinc-500 sm:inline">{nombre}</span>
          </span>
        </span>
      </td>
      {periodos.map((p) => (
        <td
          key={p.indice}
          className={`px-1.5 py-1.5 ${
            enBonus(p.faltas)
              ? 'font-bold text-red-300'
              : p.enCurso
                ? 'text-amber-200/80'
                : !p.jugado
                  ? 'text-zinc-600'
                  : ''
          }`}
        >
          {p.jugado || p.enCurso ? p.faltas : '·'}
        </td>
      ))}
      <td className="pl-2 font-semibold text-zinc-300">{total}</td>
    </tr>
  );
}

/**
 * Resumen de cierre de una ficha. El podio de la pichanga no sirve aquí: con
 * dos equipos y un partido, "ordenar por victorias" es decir dos veces el
 * mismo resultado, y contar los cuartos como partidos jugados miente.
 */
export function ResumenFicha({ j, ahora }: { j: Jornada; ahora: number }) {
  const ficha = fichaDePartido(j);
  if (!ficha) return null;
  const fin = j.historial.at(-1)?.finMs ?? null;
  const total = j.inicioMs != null ? Math.max(0, ((fin ?? ahora) - j.inicioMs) / 1000) : 0;
  const ca = colorEquipo(colorDe(j, ficha.aId));
  const cb = colorEquipo(colorDe(j, ficha.bId));
  const palabra =
    ficha.tipo === 'cuarto' ? 'cuartos' : ficha.tipo === 'tiempo' ? 'tiempos' : 'periodos';
  return (
    <Panel titulo="Resultado final" icono="🏁">
      <p className="flex flex-wrap items-baseline justify-center gap-3 font-[family-name:var(--font-orbitron)] text-3xl font-black tabular-nums">
        <span className="text-right text-base sm:text-xl" style={{ color: ca.hex }}>
          {nombreDe(j, ficha.aId)}
        </span>
        <span className={ficha.puntosA >= ficha.puntosB ? 'text-emerald-300' : 'text-white'}>
          {ficha.puntosA}
        </span>
        <span className="text-zinc-500">–</span>
        <span className={ficha.puntosB >= ficha.puntosA ? 'text-emerald-300' : 'text-white'}>
          {ficha.puntosB}
        </span>
        <span className="text-base sm:text-xl" style={{ color: cb.hex }}>
          {nombreDe(j, ficha.bId)}
        </span>
      </p>
      <p className="mt-2 text-center text-sm">
        {ficha.ganadorId ? (
          <>
            🏆 Ganó <b>{nombreDe(j, ficha.ganadorId)}</b> · {ficha.detalle}
          </>
        ) : (
          <>🤝 Empate · {ficha.detalle}</>
        )}
      </p>
      <div
        className={`mt-3 grid gap-2 ${
          ficha.conFaltas ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
        }`}
      >
        <Dato
          etiqueta={palabra[0].toUpperCase() + palabra.slice(1)}
          valor={`${ficha.jugados}/${ficha.total}`}
          nota={
            ficha.prorrogas > 0
              ? `${ficha.cuartos} + ${ficha.prorrogas} de tiempo extra`
              : `de ${formatearDuracion(j.reglas.duracionSeg)}`
          }
        />
        <Dato
          etiqueta={`${palabra[0].toUpperCase()}${palabra.slice(1)} ganados`}
          valor={`${ficha.ganadosA}-${ficha.ganadosB}`}
          nota={ficha.empatados > 0 ? `${ficha.empatados} empatados` : undefined}
        />
        <Dato
          etiqueta="Duración"
          valor={formatearDuracion(total)}
          nota={`${formatearDuracion(ficha.duracionSeg)} de juego`}
        />
        {ficha.conFaltas && (
          <Dato
            etiqueta="Faltas de equipo"
            valor={`${ficha.faltasA}-${ficha.faltasB}`}
            nota={`sumadas de los ${ficha.jugados} ${palabra}`}
          />
        )}
      </div>
      {!ficha.conMarcador && (
        <p className="mt-2 text-[11px] text-zinc-500">
          No se llevó el marcador: solo se registró quién ganó cada {palabra.slice(0, -1)}.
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
