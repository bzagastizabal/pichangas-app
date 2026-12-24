// Simulador: corre jornadas completas sobre el MISMO motor que usa el tablero
// para comparar modalidades antes de decidir cómo se juega el domingo.
'use client';

import { useState } from 'react';
import {
  compararModalidades,
  NOMBRES_DEMO,
  simular,
  type ComparacionModalidad,
  type ResumenSimulacion,
} from '@/lib/pichanga-control/simulador';
import { MODALIDADES, type Jornada, type Modalidad } from '@/lib/pichanga-control/tipos';
import { BotonTactil, Chip, Panel } from './piezas';

const MAX_EQUIPOS = 12;

export function PanelSimulador({
  j,
  onCargar,
}: {
  j: Jornada | null;
  onCargar: (jornada: Jornada) => void;
}) {
  const [equipos, setEquipos] = useState(Math.max(3, j?.equipos.length ?? 7));
  const [corridas, setCorridas] = useState(25);
  const [empates, setEmpates] = useState(15);
  const [semilla, setSemilla] = useState(4242);
  const [usarMisEquipos, setUsarMisEquipos] = useState((j?.equipos.length ?? 0) >= 3);
  const [comparacion, setComparacion] = useState<ComparacionModalidad[] | null>(null);
  const [detalle, setDetalle] = useState<ResumenSimulacion | null>(null);

  const propios = j?.equipos.map((e) => e.nombre) ?? [];
  const nombres =
    usarMisEquipos && propios.length >= 3
      ? propios
      : Array.from({ length: equipos }, (_, i) => NOMBRES_DEMO[i] ?? `Equipo ${i + 1}`);
  const cuantos = nombres.length;
  const cruces = (cuantos * (cuantos - 1)) / 2;

  function comparar() {
    setDetalle(null);
    setComparacion(
      compararModalidades({
        nombres,
        corridas,
        probEmpate: empates / 100,
        semilla,
      }),
    );
  }

  function unaJornada(modalidad: Modalidad) {
    setComparacion(null);
    setDetalle(
      simular({
        nombres,
        modalidad,
        maxPartidos: Math.max(6, cuantos * (cuantos - 1)),
        probEmpate: empates / 100,
        semilla,
        pararAlCompletar: true,
      }),
    );
  }

  return (
    <div className="space-y-4">
      <Panel titulo="Simulador de jornadas" icono="🧪">
        <p className="mb-3 text-[11px] leading-relaxed text-zinc-400">
          Corre jornadas enteras con resultados al azar para medir cuántos cruces completa cada
          modalidad, qué tan parejo reparte los partidos y cuánto tiempo haría falta. Las corridas
          usan la misma semilla, así que las tres modalidades reciben exactamente la misma
          secuencia de ganadores: lo que cambia es el algoritmo, no la suerte. Los partidos
          simulados no inventan marcadores.
        </p>

        {propios.length >= 3 && (
          <label className="mb-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={usarMisEquipos}
              onChange={(e) => setUsarMisEquipos(e.target.checked)}
              className="h-4 w-4 accent-orange-600"
            />
            Usar mis {propios.length} equipos ({propios.slice(0, 3).join(', ')}
            {propios.length > 3 ? '…' : ''})
          </label>
        )}

        <div className="grid gap-3 sm:grid-cols-4">
          <Num
            etiqueta="Equipos"
            valor={cuantos}
            min={3}
            max={MAX_EQUIPOS}
            deshabilitado={usarMisEquipos && propios.length >= 3}
            onCambio={setEquipos}
          />
          <Num etiqueta="Corridas" valor={corridas} min={1} max={200} onCambio={setCorridas} />
          <Num etiqueta="% de empates" valor={empates} min={0} max={60} onCambio={setEmpates} />
          <Num etiqueta="Semilla" valor={semilla} min={1} max={999999} onCambio={setSemilla} />
        </div>

        <p className="mt-2 text-[11px] text-zinc-500">
          Con {cuantos} equipos hay <b>{cruces}</b> enfrentamientos únicos ({cuantos}×
          {cuantos - 1}÷2).
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <BotonTactil tono="solido-naranja" onClick={comparar}>
            Comparar las 3 modalidades
          </BotonTactil>
          {/* La ficha de partido no entra: no hay rotación que medir (dos
              equipos, un partido) y el simulador compara justamente eso. */}
          {MODALIDADES.filter((m) => m.id !== 'partido').map((m) => (
            <BotonTactil key={m.id} tono="zinc" onClick={() => unaJornada(m.id)}>
              Simular: {m.nombre}
            </BotonTactil>
          ))}
        </div>
      </Panel>

      {comparacion && (
        <Panel titulo={`Comparación · ${cuantos} equipos · ${corridas} corridas`} icono="⚖️">
          <div className="-mx-4 overflow-x-auto px-4">
            <table className="w-full min-w-[40rem] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="py-1 pr-2">Modalidad</th>
                  <th className="px-2 text-center">Liguilla</th>
                  <th className="px-2 text-center" title="Corridas que llegaron al 100%">
                    Completan
                  </th>
                  <th className="px-2 text-center" title="Partidos necesarios para el 100%">
                    Partidos
                  </th>
                  <th className="px-2 text-center" title="Minutos estimados">Tiempo</th>
                  <th className="px-2 text-center" title="Cruces repetidos">Repetidos</th>
                  <th className="px-2 text-center" title="Diferencia entre el que más y el que menos jugó">
                    Brecha
                  </th>
                </tr>
              </thead>
              <tbody>
                {comparacion.map((c) => {
                  const meta = MODALIDADES.find((m) => m.id === c.modalidad);
                  const mejor = Math.max(...comparacion.map((x) => x.porcentajePromedio));
                  return (
                    <tr key={c.modalidad} className="border-t border-white/5">
                      <td className="py-2 pr-2">
                        <span className="font-semibold">{meta?.nombre}</span>
                        {c.porcentajePromedio === mejor && (
                          <Chip tono="verde">
                            <span className="ml-1">mejor</span>
                          </Chip>
                        )}
                      </td>
                      <td className="px-2 text-center font-[family-name:var(--font-orbitron)]">
                        {c.porcentajePromedio}%
                      </td>
                      <td className="px-2 text-center text-zinc-300">
                        {c.completaron}/{c.corridas}
                      </td>
                      <td className="px-2 text-center text-zinc-300">
                        {c.partidosHastaCompletar ?? '—'}
                      </td>
                      <td className="px-2 text-center text-zinc-300">
                        {c.minutosHastaCompletar != null ? `${c.minutosHastaCompletar} min` : '—'}
                      </td>
                      <td className="px-2 text-center text-zinc-300">{c.repeticionesPromedio}</td>
                      <td className="px-2 text-center text-zinc-300">
                        {c.brechaPromedio} <span className="text-zinc-600">(máx {c.brechaMax})</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">
            «Brecha» es la diferencia de partidos entre el equipo que más jugó y el que menos. En
            «todos contra todos» es 0 porque la cancha se vacía cada partido; en las otras dos, un
            equipo en racha juega más, que es exactamente lo que dice la regla «el ganador se
            queda».
          </p>
          {comparacion.some((c) => c.conflictos.length > 0) && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[11px] text-sky-300">
                Conflictos de reglas detectados en las corridas
              </summary>
              <ul className="mt-2 space-y-1 text-[11px] text-amber-100/80">
                {[...new Set(comparacion.flatMap((c) => c.conflictos))].map((c, i) => (
                  <li key={i}>⚠️ {c}</li>
                ))}
              </ul>
            </details>
          )}
        </Panel>
      )}

      {detalle && (
        <Panel
          titulo={`Jornada simulada · ${MODALIDADES.find((m) => m.id === detalle.modalidad)?.nombre}`}
          icono="🎲"
          extra={
            <BotonTactil
              tono="ambar"
              className="px-3 py-1 text-xs"
              onClick={() =>
                onCargar({
                  ...detalle.jornada,
                  id: `sim-${Math.random().toString(36).slice(2, 8)}`,
                  nombre: `Simulación · ${detalle.equipos} equipos`,
                  esDemo: true,
                  creadaMs: Date.now(),
                })
              }
              titulo="Abrirla como jornada de demostración para revisar la matriz y el historial"
            >
              Abrir como demo
            </BotonTactil>
          }
        >
          <div className="grid gap-2 sm:grid-cols-3">
            <Dato etiqueta="Partidos jugados" valor={String(detalle.partidos)} />
            <Dato
              etiqueta="Liguilla"
              valor={`${detalle.porcentaje}% (${detalle.crucesJugados}/${detalle.crucesTotales})`}
            />
            <Dato
              etiqueta="Partidos para el 100%"
              valor={detalle.partidosHastaCompletar?.toString() ?? 'no se completó'}
            />
            <Dato
              etiqueta="Tiempo estimado"
              valor={
                detalle.minutosHastaCompletar != null
                  ? `${detalle.minutosHastaCompletar} min`
                  : `${detalle.minutosJugados} min y sin completar`
              }
            />
            <Dato
              etiqueta="Partidos por equipo"
              valor={`${detalle.minPartidos} a ${detalle.maxPartidos} (brecha ${detalle.brecha})`}
            />
            <Dato etiqueta="Cruces repetidos" valor={String(detalle.repeticiones)} />
            <Dato etiqueta="Empates" valor={String(detalle.empates)} />
            <Dato etiqueta="Retornos obligatorios" valor={String(detalle.retornos)} />
            <Dato
              etiqueta="Topes de 2 seguidos"
              valor={detalle.equipos === 3 ? String(detalle.topeSeguidos) : 'no aplica'}
            />
          </div>
          {detalle.conflictos.length > 0 && (
            <ul className="mt-3 space-y-1 text-[11px] text-amber-100/80">
              {detalle.conflictos.map((c, i) => (
                <li key={i}>⚠️ {c}</li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </div>
  );
}

function Num({
  etiqueta,
  valor,
  min,
  max,
  onCambio,
  deshabilitado,
}: {
  etiqueta: string;
  valor: number;
  min: number;
  max: number;
  onCambio: (v: number) => void;
  deshabilitado?: boolean;
}) {
  return (
    <label className={`block ${deshabilitado ? 'opacity-40' : ''}`}>
      <span className="mb-1 block text-[11px] uppercase tracking-wide text-zinc-400">
        {etiqueta}
      </span>
      <input
        type="number"
        value={valor}
        min={min}
        max={max}
        disabled={deshabilitado}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v >= min && v <= max) onCambio(Math.round(v));
        }}
        className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 font-[family-name:var(--font-orbitron)] outline-none focus:border-orange-500/60"
      />
    </label>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2">
      <p className="text-[10px] uppercase tracking-wide text-zinc-500">{etiqueta}</p>
      <p className="mt-0.5 text-sm font-semibold">{valor}</p>
    </div>
  );
}
