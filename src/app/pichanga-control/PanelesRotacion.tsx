// Paneles que rodean al tablero: qué viene después (para cada resultado
// posible), cola de espera por prioridad, equipo con retorno pendiente y
// avance de la liguilla.
'use client';

import {
  contarCruces,
  crucesPendientes,
  estadisticas,
  formatearDuracion,
  liguilla,
  colorDe,
  nombreDe,
  previsiones,
  vecesEntre,
} from '@/lib/pichanga-control/motor';
import { colorEquipo, type Jornada } from '@/lib/pichanga-control/tipos';
import { Chip, Panel, PuntoColor, Vacio } from './piezas';

export function PanelSiguiente({ j, ahora }: { j: Jornada; ahora: number }) {
  const ramas = previsiones(j, ahora);
  return (
    <Panel titulo="Siguiente enfrentamiento" icono="⏭">
      {ramas.length === 0 ? (
        <Vacio>Se verá cuando haya un partido en cancha.</Vacio>
      ) : (
        <ul className="space-y-2">
          {ramas.map((r, i) => (
            <li key={i} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-zinc-400">{r.etiqueta}</p>
              {r.prop ? (
                <>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 font-[family-name:var(--font-orbitron)] text-sm">
                    <PuntoColor color={colorDe(j, r.prop.localId)} />
                    <span style={{ color: colorEquipo(colorDe(j, r.prop.localId)).hex }}>
                      {nombreDe(j, r.prop.localId)}
                    </span>
                    <span className="mx-1 text-zinc-500">vs</span>
                    <PuntoColor color={colorDe(j, r.prop.visitanteId)} />
                    <span style={{ color: colorEquipo(colorDe(j, r.prop.visitanteId)).hex }}>
                      {nombreDe(j, r.prop.visitanteId)}
                    </span>
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {r.prop.obligatorio && <Chip tono="violeta">🔁 Retorno obligatorio</Chip>}
                    {r.prop.nuevoCruce ? (
                      <Chip tono="verde">✨ Cruce nuevo</Chip>
                    ) : (
                      <Chip tono="ambar">♻️ {r.prop.repeticiones + 1}ª vez</Chip>
                    )}
                    {r.prop.topeAplicado && <Chip tono="rojo">🛑 Tope de 2 seguidos</Chip>}
                    {r.prop.sinDescanso && <Chip tono="ambar">⚠ Sin descanso</Chip>}
                  </div>
                </>
              ) : (
                <p className="mt-0.5 text-sm text-amber-200">
                  No se podría armar partido: faltan equipos disponibles.
                </p>
              )}
              {r.nota && <p className="mt-1 text-[11px] text-zinc-500">{r.nota}</p>}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-zinc-500">
        El sistema recalcula esto en cuanto registras el resultado: no hace falta elegir nada.
      </p>
    </Panel>
  );
}

export function PanelCola({ j, ahora }: { j: Jornada; ahora: number }) {
  const stats = estadisticas(j, ahora);
  const enCola = stats
    .filter((s) => s.posicionCola != null)
    .sort((a, b) => (a.posicionCola ?? 0) - (b.posicionCola ?? 0));
  const descansando = stats.filter((s) => s.descansando);
  return (
    <Panel
      titulo="Cola de espera"
      icono="⏳"
      extra={<Chip tono="zinc">{enCola.length} esperando</Chip>}
    >
      {enCola.length === 0 && descansando.length === 0 ? (
        <Vacio>Nadie esperando.</Vacio>
      ) : (
        <ol className="space-y-1.5">
          {enCola.map((s) => (
            <li
              key={s.equipo.id}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-2 py-1.5"
            >
              <span className="w-6 text-center font-[family-name:var(--font-orbitron)] text-xs text-sky-300">
                {s.posicionCola}
              </span>
              <PuntoColor color={s.equipo.color} />
              <span className="min-w-0 flex-1 truncate text-sm">{s.equipo.nombre}</span>
              {s.topeSeguidos && <Chip tono="rojo" titulo="Regla 7: jugó 2 seguidos">🛑</Chip>}
              <span className="text-[11px] text-zinc-400" title="Tiempo esperando">
                {formatearDuracion(s.tiempoEsperaSeg)}
              </span>
              <span
                className="w-14 text-right text-[11px] text-zinc-500"
                title="Partidos jugados"
              >
                {s.jugados} PJ
              </span>
            </li>
          ))}
        </ol>
      )}
      {descansando.map((s) => (
        <div
          key={s.equipo.id}
          className="mt-2 rounded-xl border border-violet-400/40 bg-violet-500/10 px-3 py-2"
        >
          <p className="flex items-center gap-2 text-sm font-semibold text-violet-100">
            <span>🔁</span>
            <PuntoColor color={s.equipo.color} />
            {s.equipo.nombre}
          </p>
          <p className="text-[11px] text-violet-200/80">
            Ganó dos consecutivas: descansa este partido y vuelve enfrentando al ganador.
          </p>
        </div>
      ))}
    </Panel>
  );
}

export function PanelLiguilla({ j }: { j: Jornada }) {
  const lig = liguilla(j);
  const pendientes = crucesPendientes(j);
  // Con varios enfrentamientos por pareja el avance se mide en
  // enfrentamientos: "2 de 3 cruces tocados" no dice nada si cada cruce son
  // cuatro partidos y recien van dos.
  const porEnfrentamientos = lig.vueltas > 1;
  const avance = porEnfrentamientos
    ? lig.enfrentamientosTotales === 0
      ? 0
      : Math.round((Math.min(lig.enfrentamientosJugados, lig.enfrentamientosTotales) / lig.enfrentamientosTotales) * 100)
    : lig.porcentaje;
  return (
    <Panel
      titulo="Liguilla"
      icono="🎯"
      extra={
        <Chip tono={lig.completa ? 'verde' : 'zinc'}>
          {porEnfrentamientos
            ? `${lig.crucesCompletos}/${lig.crucesTotales} cruces cerrados`
            : `${lig.crucesJugados}/${lig.crucesTotales} cruces`}
        </Chip>
      }
    >
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full transition-all ${
            lig.completa ? 'bg-emerald-500' : 'bg-orange-500'
          }`}
          style={{ width: `${avance}%` }}
        />
      </div>
      <p className="mt-2 text-sm">
        <b className="font-[family-name:var(--font-orbitron)]">{avance}%</b>{' '}
        {porEnfrentamientos ? (
          <>
            del formato · {lig.enfrentamientosJugados}/{lig.enfrentamientosTotales} enfrentamientos
          </>
        ) : (
          <>de los cruces posibles</>
        )}
        {lig.repeticiones > 0 && (
          <span className="text-zinc-400">
            {' '}
            · {lig.repeticiones} de más sobre lo que pide el formato
          </span>
        )}
      </p>
      {pendientes.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] text-sky-300">
            {pendientes.length === 1
              ? 'Ver el cruce que falta'
              : `Ver los ${pendientes.length} cruces que faltan`}
          </summary>
          <ul className="mt-2 grid gap-1 text-[11px] text-zinc-400 sm:grid-cols-2">
            {pendientes.map(([a, b]) => {
              const hechos = vecesEntre(contarCruces(j.historial), a, b);
              return (
                <li key={`${a}-${b}`}>
                  <PuntoColor color={colorDe(j, a)} tam="chico" /> {nombreDe(j, a)}{' '}
                  <span className="text-zinc-600">vs</span>{' '}
                  <PuntoColor color={colorDe(j, b)} tam="chico" /> {nombreDe(j, b)}
                  {porEnfrentamientos && (
                    <span className="text-zinc-600"> · faltan {lig.vueltas - hechos}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <p className="mt-3 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-[11px] leading-relaxed text-zinc-400">
        {lig.nota}
      </p>
    </Panel>
  );
}
