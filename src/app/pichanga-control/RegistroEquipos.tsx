// Alta de equipos por orden de llegada (regla 1) + modalidad + reglas del
// partido. La misma pieza sirve antes de iniciar y con la jornada en curso,
// donde además se usa para meter a un equipo que llegó tarde.
'use client';

import { useState } from 'react';
import {
  agregarEquipo,
  cambiarColorEquipo,
  cambiarModalidad,
  colorLibre,
  fijarReglas,
  formatearDuracion,
  iniciarJornada,
  moverEquipo,
  puedeQuitarEquipo,
  quitarEquipo,
  renombrarEquipo,
  validarNombreEquipo,
} from '@/lib/pichanga-control/motor';
import {
  colorEquipo,
  CRITERIOS_CRUCE,
  MAX_VUELTAS,
  MINIMO_EQUIPOS,
  MODALIDADES,
  REGLAS_TRIANGULAR,
  type ColorEquipoId,
  type CriterioCruce,
  type Jornada,
  type Modalidad,
} from '@/lib/pichanga-control/tipos';
import { BotonTactil, Chip, Panel, PuntoColor, SelectorColor } from './piezas';

export function RegistroEquipos({
  j,
  aplicar,
}: {
  j: Jornada;
  aplicar: (f: (j: Jornada, nowMs: number) => Jornada) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [borrador, setBorrador] = useState('');
  // Color elegido a mano para el PROXIMO equipo. null = el que toque por
  // paleta: lo normal es no tocarlo, y el que llega con chaleco rosado lo
  // cambia en dos toques.
  const [colorNuevo, setColorNuevo] = useState<ColorEquipoId | null>(null);
  const [coloreando, setColoreando] = useState<string | null>(null);
  const enCurso = j.iniciada;
  const faltan = Math.max(0, MINIMO_EQUIPOS - j.equipos.length);
  const usados = new Set(j.equipos.map((e) => e.color));
  const colorSugerido = colorNuevo ?? colorLibre(j);

  function agregar() {
    const problema = validarNombreEquipo(j, nombre);
    if (problema) {
      setError(problema);
      return;
    }
    aplicar((x, now) => agregarEquipo(x, nombre, now, colorSugerido));
    setNombre('');
    setColorNuevo(null);
    setError(null);
  }

  function guardarNombre(id: string) {
    const problema = validarNombreEquipo(j, borrador, id);
    if (problema) {
      setError(problema);
      return;
    }
    aplicar((x) => renombrarEquipo(x, id, borrador));
    setEditando(null);
    setError(null);
  }

  return (
    <div className="space-y-4">
      <Panel
        titulo={enCurso ? 'Equipos de la jornada' : 'Orden de llegada'}
        icono="👥"
        extra={<Chip tono="zinc">{j.equipos.length} equipos</Chip>}
      >
        <div className="flex gap-2">
          <input
            value={nombre}
            onChange={(e) => {
              setNombre(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') agregar();
            }}
            placeholder={enCurso ? 'Equipo que llegó tarde…' : 'Nombre del equipo…'}
            maxLength={28}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-base outline-none focus:border-orange-500/60"
          />
          <BotonTactil tono="solido-naranja" onClick={agregar} disabled={!nombre.trim()}>
            Agregar
          </BotonTactil>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-[11px] uppercase tracking-wide text-zinc-400">
            Chaleco: <span className={colorEquipo(colorSugerido).texto}>{colorEquipo(colorSugerido).nombre}</span>
          </span>
          <SelectorColor
            valor={colorSugerido}
            usados={usados}
            para="Próximo equipo"
            onElegir={setColorNuevo}
          />
        </div>
        {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
        {enCurso && (
          <p className="mt-2 text-[11px] text-zinc-400">
            Los equipos que se agreguen ahora entran al final de la cola y, por tener menos
            partidos jugados, el sistema los hace entrar pronto.
          </p>
        )}

        <ol className="mt-4 space-y-2">
          {j.equipos.map((e, i) => {
            const quitable = puedeQuitarEquipo(j, e.id);
            return (
              <li
                key={e.id}
                className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2"
              >
                <span className="w-7 shrink-0 text-center font-[family-name:var(--font-orbitron)] text-sm text-sky-300">
                  {e.orden}
                </span>
                {editando === e.id ? (
                  <>
                    <input
                      value={borrador}
                      autoFocus
                      onChange={(ev) => setBorrador(ev.target.value)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter') guardarNombre(e.id);
                        if (ev.key === 'Escape') setEditando(null);
                      }}
                      maxLength={28}
                      className="min-w-0 flex-1 rounded-lg border border-orange-500/50 bg-black/40 px-2 py-1 text-sm outline-none"
                    />
                    <button
                      onClick={() => guardarNombre(e.id)}
                      className="rounded-lg bg-emerald-600/80 px-2 py-1 text-xs"
                    >
                      Guardar
                    </button>
                    <button
                      onClick={() => setEditando(null)}
                      className="rounded-lg bg-white/10 px-2 py-1 text-xs"
                    >
                      ✕
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => setColoreando((c) => (c === e.id ? null : e.id))}
                      title={`Color: ${colorEquipo(e.color).nombre}`}
                      aria-label={`Cambiar el color de ${e.nombre}`}
                      className="shrink-0 rounded-full p-1 hover:bg-white/10"
                    >
                      <PuntoColor color={e.color} tam="grande" />
                    </button>
                    <span className={`min-w-0 flex-1 truncate font-semibold ${colorEquipo(e.color).texto}`}>
                      {e.nombre}
                    </span>
                    {!enCurso && (
                      <>
                        <button
                          onClick={() => aplicar((x) => moverEquipo(x, e.id, -1))}
                          disabled={i === 0}
                          aria-label={`Subir ${e.nombre}`}
                          className="rounded-lg bg-white/5 px-2 py-1 text-xs disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          onClick={() => aplicar((x) => moverEquipo(x, e.id, 1))}
                          disabled={i === j.equipos.length - 1}
                          aria-label={`Bajar ${e.nombre}`}
                          className="rounded-lg bg-white/5 px-2 py-1 text-xs disabled:opacity-30"
                        >
                          ↓
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => {
                        setEditando(e.id);
                        setBorrador(e.nombre);
                      }}
                      aria-label={`Renombrar ${e.nombre}`}
                      className="rounded-lg bg-white/5 px-2 py-1 text-xs"
                    >
                      ✏️
                    </button>
                    <button
                      onClick={() => {
                        if (quitable) aplicar((x, now) => quitarEquipo(x, e.id, now));
                      }}
                      disabled={!quitable}
                      title={
                        quitable
                          ? `Quitar ${e.nombre}`
                          : j.equipos.length <= MINIMO_EQUIPOS
                            ? `Hacen falta al menos ${MINIMO_EQUIPOS} equipos`
                            : 'Ya jugó o está en cancha: no se puede quitar'
                      }
                      aria-label={`Quitar ${e.nombre}`}
                      className="rounded-lg bg-white/5 px-2 py-1 text-xs disabled:opacity-25"
                    >
                      🗑️
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ol>
        {coloreando && (
          <div className="mt-2 rounded-xl border border-white/10 bg-black/30 p-3">
            <p className="mb-2 text-[11px] uppercase tracking-wide text-zinc-400">
              Color de {j.equipos.find((e) => e.id === coloreando)?.nombre}
            </p>
            <SelectorColor
              valor={j.equipos.find((e) => e.id === coloreando)?.color ?? 'naranja'}
              usados={usados}
              para={`Pintar ${j.equipos.find((e) => e.id === coloreando)?.nombre ?? ''}`}
              onElegir={(c) => {
                aplicar((x) => cambiarColorEquipo(x, coloreando, c));
                setColoreando(null);
              }}
            />
          </div>
        )}
        {j.equipos.length === 0 && (
          <p className="py-6 text-center text-sm text-zinc-500">
            Escribe el nombre del primer equipo que llegó.
          </p>
        )}

        {!enCurso && (
          <div className="mt-4">
            <BotonTactil
              tono="solido-ambar"
              className="w-full py-4 text-base"
              disabled={faltan > 0}
              onClick={() => aplicar((x, now) => iniciarJornada(x, now))}
            >
              {faltan > 0
                ? `Faltan ${faltan} equipo${faltan > 1 ? 's' : ''} para iniciar`
                : '🏀 Iniciar la jornada'}
            </BotonTactil>
            <p className="mt-2 text-center text-[11px] text-zinc-500">
              Mínimo {MINIMO_EQUIPOS} equipos. Con exactamente 3, nadie juega más de dos partidos
              seguidos.
            </p>
          </div>
        )}
      </Panel>

      <Panel titulo="Modalidad de rotación" icono="🔀">
        <div className="grid gap-2 sm:grid-cols-3">
          {MODALIDADES.map((m) => {
            const activa = j.modalidad === m.id;
            return (
              <button
                key={m.id}
                onClick={() => aplicar((x, now) => cambiarModalidad(x, m.id as Modalidad, now))}
                className={`rounded-xl border p-3 text-left transition ${
                  activa
                    ? 'border-orange-500/70 bg-orange-600/15'
                    : 'border-white/10 bg-black/20 hover:border-white/25'
                }`}
              >
                <p className="text-sm font-semibold">{m.nombre}</p>
                <p className="mt-1 text-[11px] text-zinc-400">{m.resumen}</p>
                <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">{m.detalle}</p>
                {m.garantizaLiguilla ? (
                  <p className="mt-2 text-[11px] text-emerald-300">✓ Completa la liguilla</p>
                ) : (
                  <p className="mt-2 text-[11px] text-amber-300/80">
                    ⚠ No garantiza la liguilla completa
                  </p>
                )}
              </button>
            );
          })}
        </div>
        {enCurso && (
          <p className="mt-2 text-[11px] text-zinc-400">
            Se puede cambiar a mitad de jornada: afecta al próximo enfrentamiento, no a lo ya
            jugado.
          </p>
        )}
      </Panel>

      <Panel titulo="Reglas del partido" icono="📏">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            etiqueta="Duración (minutos)"
            valor={j.reglas.duracionSeg / 60}
            paso={0.5}
            min={0.5}
            max={30}
            onCambio={(v) =>
              aplicar((x, now) => fijarReglas(x, { ...x.reglas, duracionSeg: v * 60 }, now))
            }
          />
          <Campo
            etiqueta="Cambio entre partidos (min)"
            valor={j.reglas.pausaSeg / 60}
            paso={0.5}
            min={0}
            max={10}
            onCambio={(v) =>
              aplicar((x, now) => fijarReglas(x, { ...x.reglas, pausaSeg: v * 60 }, now))
            }
          />
          <Campo
            etiqueta="Puntos para ganar"
            valor={j.reglas.puntosObjetivo}
            paso={1}
            min={1}
            max={99}
            deshabilitado={!j.reglas.llevarMarcador}
            onCambio={(v) =>
              aplicar((x, now) => fijarReglas(x, { ...x.reglas, puntosObjetivo: v }, now))
            }
          />
          <Campo
            etiqueta="Diferencia contra 0 (6-0)"
            valor={j.reglas.diferenciaKo}
            paso={1}
            min={0}
            max={99}
            deshabilitado={!j.reglas.llevarMarcador}
            onCambio={(v) =>
              aplicar((x, now) => fijarReglas(x, { ...x.reglas, diferenciaKo: v }, now))
            }
          />
        </div>
        <label className="mt-3 flex items-start gap-3 rounded-xl border border-white/10 bg-black/20 p-3">
          <input
            type="checkbox"
            checked={j.reglas.llevarMarcador}
            onChange={(e) =>
              aplicar((x, now) =>
                fijarReglas(x, { ...x.reglas, llevarMarcador: e.target.checked }, now),
              )
            }
            className="mt-0.5 h-5 w-5 accent-orange-600"
          />
          <span className="text-sm">
            Llevar el marcador
            <span className="mt-0.5 block text-[11px] text-zinc-400">
              Opcional. Apagado, el tablero solo pregunta quién ganó y el partido se cierra por
              tiempo o a mano; los cierres por {j.reglas.puntosObjetivo} puntos y por{' '}
              {j.reglas.diferenciaKo}-0 necesitan marcador.
            </span>
          </span>
        </label>
        <label className="mt-2 flex items-start gap-3 rounded-xl border border-white/10 bg-black/20 p-3">
          <input
            type="checkbox"
            checked={j.reglas.jugarAlTiempo}
            onChange={(e) =>
              aplicar((x, now) =>
                fijarReglas(x, { ...x.reglas, jugarAlTiempo: e.target.checked }, now),
              )
            }
            className="mt-0.5 h-5 w-5 accent-orange-600"
          />
          <span className="text-sm">
            Jugar al tiempo
            <span className="mt-0.5 block text-[11px] text-zinc-400">
              Se juega el reloj completo: se apagan los cierres por {j.reglas.puntosObjetivo} puntos
              y por {j.reglas.diferenciaKo}-0. Es lo que corresponde cuando el partido se divide en
              cuartos, porque cortar un cuarto antes deja la suma coja.
            </span>
          </span>
        </label>
      </Panel>

      {j.modalidad === 'todos_contra_todos' && <ReglasDeCruce j={j} aplicar={aplicar} />}
    </div>
  );
}

/**
 * Formato del cruce en "todos contra todos": cuantas veces se enfrenta cada
 * pareja, como se decide el ganador del cruce completo y si los
 * enfrentamientos van de corrido (cuartos de un partido) o intercalados.
 * Vive aparte del panel de reglas porque solo aplica a esta modalidad.
 */
function ReglasDeCruce({
  j,
  aplicar,
}: {
  j: Jornada;
  aplicar: (f: (j: Jornada, nowMs: number) => Jornada) => void;
}) {
  const r = j.reglas;
  const cruces = (j.equipos.length * (j.equipos.length - 1)) / 2;
  const total = cruces * r.vueltas;
  const minutos = Math.round((total * (r.duracionSeg + r.pausaSeg)) / 60);
  return (
    <Panel titulo="Formato del cruce" icono="🧩">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo
          etiqueta="Enfrentamientos por pareja"
          valor={r.vueltas}
          paso={1}
          min={1}
          max={MAX_VUELTAS}
          onCambio={(v) => aplicar((x, now) => fijarReglas(x, { ...x.reglas, vueltas: v }, now))}
        />
        <div>
          <span className="mb-1 block text-[11px] uppercase tracking-wide text-zinc-400">
            Quién gana el cruce
          </span>
          <div className="grid gap-1.5">
            {CRITERIOS_CRUCE.map((c) => {
              const activo = r.criterioCruce === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    aplicar((x, now) =>
                      fijarReglas(x, { ...x.reglas, criterioCruce: c.id as CriterioCruce }, now),
                    )
                  }
                  className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                    activo
                      ? 'border-orange-500/70 bg-orange-600/15'
                      : 'border-white/10 bg-black/20 hover:border-white/25'
                  }`}
                >
                  <span className="font-semibold">{c.nombre}</span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-zinc-400">
                    {c.detalle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <label className="mt-3 flex items-start gap-3 rounded-xl border border-white/10 bg-black/20 p-3">
        <input
          type="checkbox"
          checked={r.cruceSeguido}
          onChange={(e) =>
            aplicar((x, now) => fijarReglas(x, { ...x.reglas, cruceSeguido: e.target.checked }, now))
          }
          className="mt-0.5 h-5 w-5 accent-orange-600"
        />
        <span className="text-sm">
          De corrido (partido por cuartos)
          <span className="mt-0.5 block text-[11px] text-zinc-400">
            Los {r.vueltas} enfrentamientos de una pareja se juegan uno tras otro y el tercer equipo
            espera a que terminen. Apagado van intercalados, que es el triangular de siempre: nadie
            juega más de dos seguidos.
          </span>
        </span>
      </label>

      {r.vueltas > 1 && (
        <p className="mt-3 rounded-xl border border-sky-400/20 bg-sky-500/5 px-3 py-2 text-[11px] leading-relaxed text-sky-200/90">
          {j.equipos.length >= 2 ? (
            <>
              {cruces} cruces × {r.vueltas} = <strong>{total} enfrentamientos</strong> de{' '}
              {formatearDuracion(r.duracionSeg)}
              {total > 0 && <> · unos {minutos} min con los cambios</>}. El acta guarda cada
              enfrentamiento por separado y el cruce se resuelve con{' '}
              {r.criterioCruce === 'puntos' ? 'la suma de puntos' : 'los enfrentamientos ganados'}.
            </>
          ) : (
            <>Anota los equipos para ver cuántos enfrentamientos salen.</>
          )}
        </p>
      )}

      <button
        type="button"
        onClick={() => aplicar((x, now) => fijarReglas(x, { ...REGLAS_TRIANGULAR }, now))}
        className="mt-3 w-full rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
      >
        ⚡ Triangular 4×8: cuatro enfrentamientos de 8 min por pareja, al tiempo, ganador por suma
      </button>
    </Panel>
  );
}

function Campo({
  etiqueta,
  valor,
  paso,
  min,
  max,
  onCambio,
  deshabilitado,
}: {
  etiqueta: string;
  valor: number;
  paso: number;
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
        step={paso}
        min={min}
        max={max}
        disabled={deshabilitado}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v >= min && v <= max) onCambio(v);
        }}
        className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 font-[family-name:var(--font-orbitron)] outline-none focus:border-orange-500/60"
      />
    </label>
  );
}
