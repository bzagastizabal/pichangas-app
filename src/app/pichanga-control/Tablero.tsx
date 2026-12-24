// Tablero del partido en cancha: reloj de 5 min, marcador opcional, botones de
// resultado y el lanzamiento de moneda del empate (regla 6).
'use client';

import { useEffect, useState } from 'react';
import { desbloquearAudio, tocarBeep, tocarBocina } from '@/lib/audio-marcador';
import {
  acumuladoFicha,
  esFicha,
  fichaDePartido,
  fijarEnfrentamiento,
  finPorRegla,
  formatearReloj,
  colorDe,
  ladoDeSerie,
  nombreDe,
  partidoEmpezado,
  periodoEnCancha,
  pausa,
  registrarResultado,
  resultadoDePuntos,
  restanteMs,
  serieEnCancha,
  sumarFalta,
  sumarPuntos,
  vueltasDe,
} from '@/lib/pichanga-control/motor';
import { colorEquipo } from '@/lib/pichanga-control/tipos';
import type { CodigoDecision, Jornada, Lado, SerieCruce } from '@/lib/pichanga-control/tipos';
import { enBonus, FALTAS_BONUS } from '@/lib/types';
import { Avisos, BotonTactil, Chip, Panel, type Tono } from './piezas';
import { useAvisosPartido } from './useAvisosPartido';
import { etiquetaSeg } from '@/lib/cronometro-avisos';
import type { Enlace } from './useEnlaceMarcador';

const ETIQUETA_CODIGO: Record<CodigoDecision, { texto: string; tono: Tono }> = {
  retorno: { texto: '🔁 Retorno obligatorio', tono: 'violeta' },
  cruce_nuevo: { texto: '✨ Cruce nuevo', tono: 'verde' },
  par_pendiente: { texto: '✨ Cruce que faltaba', tono: 'verde' },
  rotacion_cruces: { texto: '🔀 Rotación por cruces pendientes', tono: 'cielo' },
  repeticion: { texto: '♻️ Cruce repetido', tono: 'ambar' },
  cuarto: { texto: '🧩 Cuarto del cruce', tono: 'cielo' },
  cola: { texto: '📋 Siguiente de la cola', tono: 'zinc' },
  manual: { texto: '✋ Fijado a mano', tono: 'zinc' },
};

export function Tablero({
  j,
  aplicar,
  ahora,
  sonido,
  modoTv,
  enlace,
}: {
  j: Jornada;
  aplicar: (f: (j: Jornada, nowMs: number) => Jornada) => void;
  ahora: number;
  sonido: boolean;
  modoTv: boolean;
  enlace: Enlace;
}) {
  const [empate, setEmpate] = useState<{ ganadorId: string | null; girando: boolean } | null>(null);
  const [cambiando, setCambiando] = useState(false);
  const [editandoTiempo, setEditandoTiempo] = useState(false);

  const cancha = j.cancha;
  const restante = cancha ? restanteMs(j, ahora) : 0;
  const corriendo = j.reloj.corriendo;

  // Bocina al llegar a cero: se programa con un timeout exacto en vez de
  // vigilar el reloj de pared, así no depende del intervalo de refresco.
  useEffect(() => {
    if (!corriendo) return;
    const falta = Math.max(0, j.reloj.restanteMs - (Date.now() - (j.reloj.inicioMs ?? Date.now())));
    const id = window.setTimeout(() => {
      aplicar((x, now) => pausa(x, now));
      if (sonido) tocarBocina(false, 'ncaa');
    }, falta);
    return () => window.clearTimeout(id);
  }, [corriendo, j.reloj.inicioMs, j.reloj.restanteMs, aplicar, sonido]);

  // Hitos de voz (3 min, 1 min, 30 s…), cuenta final y beeps: el mismo aviso
  // que la TV, pero en el aparato que tiene el organizador en la mano.
  const hito = useAvisosPartido(j, sonido);

  if (!cancha) {
    // En la ficha, quedarse sin partido es el final normal (se jugaron todos
    // los periodos), no un problema de equipos disponibles.
    const fin = esFicha(j) ? fichaDePartido(j) : null;
    return (
      <Panel titulo={fin ? 'Partido terminado' : 'Partido actual'} icono={fin ? '🏁' : '🏀'}>
        {fin ? (
          <div className="py-6 text-center">
            <p className="font-[family-name:var(--font-orbitron)] text-3xl font-black tabular-nums">
              {nombreDe(j, fin.aId)} {fin.puntosA} – {fin.puntosB} {nombreDe(j, fin.bId)}
            </p>
            <p className="mt-2 text-sm text-zinc-300">
              {fin.ganadorId
                ? `🏆 Ganó ${nombreDe(j, fin.ganadorId)} · ${fin.detalle}`
                : '🤝 Quedaron iguales: agrega un tiempo extra desde la ficha para desempatar.'}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Se jugaron los {fin.total} periodos. El acta queda en la ficha de abajo; para
              guardarla, cierra la jornada.
            </p>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-amber-200">
            No hay enfrentamiento armado. Revisa los avisos: suele faltar un equipo disponible.
          </p>
        )}
      </Panel>
    );
  }

  const fin = finPorRegla(j);
  const empezado = partidoEmpezado(j, ahora);
  const marcador = j.reglas.llevarMarcador;
  const local = nombreDe(j, cancha.localId);
  const visitante = nombreDe(j, cancha.visitanteId);
  const etiqueta = ETIQUETA_CODIGO[cancha.codigo];
  const ultimoMinuto = restante <= 60_000 && restante > 0;
  // Formato por cuartos: lo que importa no es este enfrentamiento sino el
  // cruce completo, así que el acumulado va a la vista mientras se juega.
  const vueltas = vueltasDe(j);
  const ficha = esFicha(j);
  const serie = !ficha && vueltas > 1 ? serieEnCancha(j) : null;
  // En la ficha el numero grande es el marcador DEL PARTIDO: los periodos
  // anteriores ya cerrados mas lo que va de este. Nadie mira un partido de
  // basquet para enterarse de como va el tercer cuarto por separado.
  const acum = ficha ? acumuladoFicha(j) : { local: 0, visitante: 0 };
  const periodo = periodoEnCancha(j);
  // Faltas de equipo del periodo en curso. Se cuentan por cuarto: el contador
  // vuelve a cero con el periodo siguiente, igual que el parcial.
  const conFaltas = j.reglas.llevarFaltas;

  function puntos(lado: Lado, n: number) {
    const siguiente = sumarPuntos(j, lado, n);
    const cierre = finPorRegla(siguiente);
    aplicar((x, now) => {
      const y = sumarPuntos(x, lado, n);
      return finPorRegla(y) ? pausa(y, now) : y;
    });
    if (cierre && sonido) tocarBocina(true, 'ncaa');
  }

  function falta(lado: Lado, n: number) {
    aplicar((x) => sumarFalta(x, lado, n));
  }

  function alternarReloj() {
    void desbloquearAudio();
    enlace.reloj.alternar();
  }

  function registrar(resultado: 'local' | 'visitante', monedaId?: string) {
    aplicar((x, now) => registrarResultado(x, { resultado, monedaId }, now));
    setEmpate(null);
  }

  function lanzarMoneda() {
    const c = j.cancha;
    if (!c) return;
    void desbloquearAudio();
    setEmpate({ ganadorId: null, girando: true });
    const elegido = Math.random() < 0.5 ? c.localId : c.visitanteId;
    window.setTimeout(() => {
      setEmpate({ ganadorId: elegido, girando: false });
      if (sonido) tocarBeep(0.25, 900);
    }, 800);
  }

  const tamReloj = modoTv
    ? 'text-[22vw] sm:text-[16vw] leading-none'
    : 'text-6xl sm:text-7xl leading-none';
  const tamPuntos = modoTv ? 'text-[16vw] sm:text-[11vw]' : 'text-5xl sm:text-6xl';
  const tamNombre = modoTv ? 'text-2xl sm:text-4xl' : 'text-lg sm:text-xl';

  return (
    <Panel
      titulo={periodo ? `${periodo.nombre} de ${periodo.total}` : `Partido ${j.historial.length + 1}`}
      icono="🏀"
      extra={
        <>
          {periodo ? (
            <Chip
              tono={periodo.extra ? 'violeta' : 'cielo'}
              titulo="Ficha de partido: el marcador grande es el total del partido"
            >
              📋 {periodo.corta} de {periodo.total}
            </Chip>
          ) : (
            <Chip tono={etiqueta.tono} titulo={cancha.motivo}>
              {etiqueta.texto}
            </Chip>
          )}
          {serie && (
            <Chip
              tono="cielo"
              titulo={`El formato pide ${vueltas} enfrentamientos entre estos dos equipos`}
            >
              🧩 {j.reglas.cruceSeguido ? 'Cuarto' : 'Enfrentamiento'} {serie.jugados + 1} de{' '}
              {vueltas}
            </Chip>
          )}
          {cancha.repeticiones >= vueltas && (
            <Chip tono="ambar" titulo="Ya completaron los enfrentamientos que pide el formato">
              {cancha.repeticiones + 1}ª vez
            </Chip>
          )}
          {cancha.topeAplicado && (
            <Chip tono="rojo" titulo="Regla 7: con 3 equipos nadie juega más de 2 seguidos">
              🛑 Tope de 2 seguidos
            </Chip>
          )}
          {cancha.sinDescanso && (
            <Chip tono="ambar" titulo="Alguien entra sin haber descansado">
              ⚠ Sin descanso
            </Chip>
          )}
          {enlace.estado === 'ok' && (
            <Chip tono="cielo" titulo="El partido se está proyectando en el marcador enlazado">
              📺 En el marcador
            </Chip>
          )}
          {enlace.estado === 'sin_conexion' && (
            <Chip tono="ambar" titulo="No se pudo leer el marcador enlazado: el reloj corre solo aquí">
              📺 Marcador sin conexión
            </Chip>
          )}
          {!empezado && !modoTv && !ficha && (
            <button
              onClick={() => setCambiando((c) => !c)}
              className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 ring-1 ring-white/15"
            >
              ✏️ Cambiar
            </button>
          )}
        </>
      }
    >
      {!ficha && <p className="mb-3 text-xs text-zinc-400">{cancha.motivo}</p>}

      {serie && serie.jugados > 0 && (
        <AcumuladoCruce j={j} serie={serie} localId={cancha.localId} visitanteId={cancha.visitanteId} />
      )}

      {cambiando && (
        <CambioManual
          j={j}
          onFijar={(a, b) => {
            aplicar((x, now) => fijarEnfrentamiento(x, a, b, now));
            setCambiando(false);
          }}
          onCerrar={() => setCambiando(false)}
        />
      )}

      <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
        {/* Reloj: primero en móvil, al centro en escritorio. */}
        <div className="order-first flex flex-col items-center sm:order-none sm:col-start-2 sm:row-start-1">
          {/* Cartel del hito recién anunciado. Alto fijo: que el reloj no
              salte cada vez que aparece y desaparece. */}
          <div className="flex h-5 items-center">
            {hito != null && (
              <span className="animate-glow-soft rounded-full bg-amber-400/20 px-2.5 py-0.5 font-[family-name:var(--font-orbitron)] text-[11px] font-bold tracking-wider text-amber-200 ring-1 ring-amber-300/50">
                ⏱ {etiquetaSeg(hito).toUpperCase()}
              </span>
            )}
          </div>
          <p
            className={`font-[family-name:var(--font-orbitron)] font-black tabular-nums ${tamReloj} ${
              restante === 0
                ? 'text-red-500'
                : ultimoMinuto
                  ? 'animate-glow-soft text-red-400'
                  : 'text-white'
            }`}
          >
            {formatearReloj(restante)}
          </p>
          {!modoTv && (
            <div className="mt-2 flex items-center gap-2">
              <BotonTactil
                tono={corriendo ? 'ambar' : 'solido-ambar'}
                onClick={alternarReloj}
                titulo={corriendo ? 'Pausar' : 'Iniciar'}
                className="h-12 w-14 px-0 py-0 text-xl"
              >
                {corriendo ? '⏸' : '▶'}
              </BotonTactil>
              <BotonTactil
                tono="zinc"
                onClick={() => enlace.reloj.ajustar(-30)}
                className="px-3 py-2 text-xs"
              >
                −30s
              </BotonTactil>
              <BotonTactil
                tono="zinc"
                onClick={() => enlace.reloj.ajustar(30)}
                className="px-3 py-2 text-xs"
              >
                +30s
              </BotonTactil>
              <BotonTactil
                tono="zinc"
                onClick={() => enlace.reloj.reiniciar()}
                titulo="Reiniciar el reloj del partido"
                className="px-3 py-2 text-xs"
              >
                ↺
              </BotonTactil>
              <BotonTactil
                tono={editandoTiempo ? 'solido-ambar' : 'zinc'}
                onClick={() => setEditandoTiempo((v) => !v)}
                titulo="Escribir el tiempo exacto"
                className="px-3 py-2 text-xs"
              >
                🕐
              </BotonTactil>
            </div>
          )}
          {editandoTiempo && !modoTv && (
            <FijarTiempo
              restanteMs={restante}
              onFijar={(ms) => {
                enlace.reloj.fijar(ms);
                setEditandoTiempo(false);
              }}
              onCerrar={() => setEditandoTiempo(false)}
            />
          )}
        </div>

        <LadoEquipo
          nombre={local}
          color={colorDe(j, cancha.localId)}
          tono="naranja"
          puntos={ficha ? acum.local + j.puntosLocal : j.puntosLocal}
          parcial={ficha && periodo ? { puntos: j.puntosLocal, etiqueta: periodo.corta } : null}
          conMarcador={marcador}
          ganando={Boolean(fin && fin.ganador === 'local')}
          onSumar={(n) => puntos('local', n)}
          faltas={conFaltas ? { valor: j.faltasLocal, onSumar: (n) => falta('local', n) } : null}
          modoTv={modoTv}
          tamPuntos={tamPuntos}
          tamNombre={tamNombre}
          className="sm:col-start-1 sm:row-start-1"
        />
        <LadoEquipo
          nombre={visitante}
          color={colorDe(j, cancha.visitanteId)}
          tono="cielo"
          puntos={ficha ? acum.visitante + j.puntosVisitante : j.puntosVisitante}
          parcial={
            ficha && periodo ? { puntos: j.puntosVisitante, etiqueta: periodo.corta } : null
          }
          conMarcador={marcador}
          ganando={Boolean(fin && fin.ganador === 'visitante')}
          onSumar={(n) => puntos('visitante', n)}
          faltas={
            conFaltas ? { valor: j.faltasVisitante, onSumar: (n) => falta('visitante', n) } : null
          }
          modoTv={modoTv}
          tamPuntos={tamPuntos}
          tamNombre={tamNombre}
          className="sm:col-start-3 sm:row-start-1"
        />
      </div>

      {fin && (
        <p className="mt-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-center text-sm text-emerald-100">
          🏁 Fin por {fin.motivo === 'puntos' ? `${j.reglas.puntosObjetivo} puntos` : `${j.reglas.diferenciaKo}-0`}:
          ganó <b>{fin.ganador === 'local' ? local : visitante}</b>
        </p>
      )}
      {restante === 0 && !fin && (
        <p className="mt-3 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-center text-sm text-red-100">
          {periodo
            ? `⏱ Se acabó el ${periodo.nombre.toLowerCase()}. Ciérralo para que el parcial entre en la ficha.`
            : '⏱ Se acabó el tiempo. Registra quién ganó, o empate si quedaron iguales.'}
        </p>
      )}

      {ficha && periodo ? (
        <CierrePeriodo
          j={j}
          periodo={periodo}
          conFaltas={conFaltas}
          local={local}
          visitante={visitante}
          conMarcador={marcador}
          onCerrar={(resultado) =>
            aplicar((x, now) => registrarResultado(x, { resultado }, now))
          }
          colorLocal={colorDe(j, cancha.localId)}
          colorVisitante={colorDe(j, cancha.visitanteId)}
        />
      ) : empate ? (
        <div className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4">
          <p className="text-sm text-amber-100">
            🪙 <b>Empate</b>: los dos equipos descansan (regla 6). La moneda decide quién tiene
            prioridad para volver a entrar.
          </p>
          {empate.girando ? (
            <p className="mt-3 animate-pulse text-center text-3xl">🪙</p>
          ) : empate.ganadorId ? (
            <div className="mt-3 text-center">
              <p className="text-lg font-semibold">
                Prioridad para <b className="text-amber-200">{nombreDe(j, empate.ganadorId)}</b>
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <BotonTactil
                  tono="solido-ambar"
                  onClick={() => {
                    aplicar((x, now) =>
                      registrarResultado(
                        x,
                        { resultado: 'empate', monedaId: empate.ganadorId },
                        now,
                      ),
                    );
                    setEmpate(null);
                  }}
                >
                  Registrar empate
                </BotonTactil>
                <BotonTactil tono="zinc" onClick={lanzarMoneda}>
                  Lanzar otra vez
                </BotonTactil>
                <BotonTactil tono="zinc" onClick={() => setEmpate(null)}>
                  Cancelar
                </BotonTactil>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <BotonTactil tono="solido-ambar" onClick={lanzarMoneda}>
                🪙 Lanzar la moneda
              </BotonTactil>
              <BotonTactil
                tono="naranja"
                onClick={() => setEmpate({ ganadorId: cancha.localId, girando: false })}
              >
                Prioridad: {local}
              </BotonTactil>
              <BotonTactil
                tono="cielo"
                onClick={() => setEmpate({ ganadorId: cancha.visitanteId, girando: false })}
              >
                Prioridad: {visitante}
              </BotonTactil>
              <BotonTactil tono="zinc" onClick={() => setEmpate(null)}>
                Cancelar
              </BotonTactil>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {/* El boton se pinta del color del chaleco: a la hora de anotar el
              resultado uno busca el color, no el lado de la pantalla. */}
          <BotonGanador
            nombre={local}
            color={colorDe(j, cancha.localId)}
            onClick={() => registrar('local')}
          />
          <BotonTactil tono="ambar" className="py-4" onClick={() => setEmpate({ ganadorId: null, girando: false })}>
            🪙 Empate
          </BotonTactil>
          <BotonGanador
            nombre={visitante}
            color={colorDe(j, cancha.visitanteId)}
            onClick={() => registrar('visitante')}
          />
        </div>
      )}

      {!modoTv && (
        <div className="mt-3">
          <Avisos conflictos={cancha.conflictos} reglas={cancha.reglas} />
        </div>
      )}
    </Panel>
  );
}

/**
 * Cierre de un periodo de la ficha. Con marcador el ganador NO se pregunta: lo
 * dicen los puntos del parcial, igual que en el acta. Un periodo empatado es
 * normal en un partido por cuartos (y no manda a nadie a descansar, porque en
 * la ficha no hay cola), asi que tampoco hay moneda que lanzar.
 */
function CierrePeriodo({
  j,
  periodo,
  local,
  visitante,
  conMarcador,
  conFaltas,
  colorLocal,
  colorVisitante,
  onCerrar,
}: {
  j: Jornada;
  periodo: { indice: number; corta: string; nombre: string; extra: boolean; total: number };
  local: string;
  visitante: string;
  conMarcador: boolean;
  conFaltas: boolean;
  colorLocal: string;
  colorVisitante: string;
  onCerrar: (resultado: 'local' | 'visitante' | 'empate') => void;
}) {
  const ultimo = periodo.indice + 1 >= periodo.total;
  if (!conMarcador) {
    return (
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <BotonGanador nombre={local} color={colorLocal} onClick={() => onCerrar('local')} />
        <BotonTactil tono="ambar" className="py-4" onClick={() => onCerrar('empate')}>
          🤝 Empate
        </BotonTactil>
        <BotonGanador
          nombre={visitante}
          color={colorVisitante}
          onClick={() => onCerrar('visitante')}
        />
      </div>
    );
  }
  const r = resultadoDePuntos(j.puntosLocal, j.puntosVisitante);
  return (
    <div className="mt-4">
      <BotonTactil
        tono="solido-ambar"
        className="w-full py-4 text-base"
        onClick={() => onCerrar(r)}
      >
        ✅ Cerrar {periodo.nombre} · {j.puntosLocal} – {j.puntosVisitante}
      </BotonTactil>
      <p className="mt-1.5 text-center text-[11px] text-zinc-400">
        {r === 'empate'
          ? `${periodo.corta} va empatado: se guarda así y los puntos suman igual al total.`
          : `${periodo.corta} para ${r === 'local' ? local : visitante}. El parcial se guarda en la ficha y suma al total.`}{' '}
        {ultimo
          ? 'Es el último periodo: después queda el resultado final del partido.'
          : `Después sigue ${periodo.indice + 2} de ${periodo.total}.`}
        {conFaltas &&
          (periodo.indice + 1 < periodo.total
            ? ` Las faltas de equipo (${j.faltasLocal}-${j.faltasVisitante}) quedan en la ficha y el contador vuelve a cero.`
            : ` Las faltas de equipo (${j.faltasLocal}-${j.faltasVisitante}) quedan en la ficha.`)}
      </p>
    </div>
  );
}

/**
 * Acumulado del cruce mientras se juega. En el formato por cuartos el
 * enfrentamiento suelto no decide nada: lo que el equipo necesita saber en la
 * cancha es cuanto va el partido completo y que le falta para darlo vuelta.
 */
function AcumuladoCruce({
  j,
  serie,
  localId,
  visitanteId,
}: {
  j: Jornada;
  serie: SerieCruce;
  localId: string;
  visitanteId: string;
}) {
  const izq = ladoDeSerie(serie, localId);
  const der = ladoDeSerie(serie, visitanteId);
  const cl = colorEquipo(colorDe(j, localId));
  const cv = colorEquipo(colorDe(j, visitanteId));
  const porPuntos = j.reglas.criterioCruce === 'puntos' && serie.conMarcador;
  const izqVa = porPuntos ? izq.favor : izq.ganados;
  const derVa = porPuntos ? der.favor : der.ganados;
  return (
    <div className="mb-3 rounded-xl border border-sky-400/20 bg-sky-500/5 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-sky-300/80">
        Acumulado del cruce · {serie.jugados} de {serie.objetivo}{' '}
        {j.reglas.cruceSeguido ? 'cuartos' : 'enfrentamientos'} jugados
      </p>
      <p className="mt-1 flex flex-wrap items-baseline gap-2 font-[family-name:var(--font-orbitron)] text-lg font-bold tabular-nums">
        <span style={{ color: cl.hex }}>{nombreDe(j, localId)}</span>
        <span className={izqVa > derVa ? 'text-emerald-300' : 'text-white'}>{izqVa}</span>
        <span className="text-zinc-500">–</span>
        <span className={derVa > izqVa ? 'text-emerald-300' : 'text-white'}>{derVa}</span>
        <span style={{ color: cv.hex }}>{nombreDe(j, visitanteId)}</span>
      </p>
      <p className="mt-0.5 text-[11px] text-zinc-400">
        {porPuntos
          ? `Gana el cruce quien sume más puntos. Enfrentamientos: ${izq.ganados}-${der.ganados}.`
          : `Gana el cruce quien se lleve más enfrentamientos.${
              serie.conMarcador ? ` Puntos: ${izq.favor}-${der.favor}.` : ''
            }`}
      </p>
    </div>
  );
}

function BotonGanador({
  nombre,
  color,
  onClick,
}: {
  nombre: string;
  color: string;
  onClick: () => void;
}) {
  const c = colorEquipo(color);
  // Texto oscuro sobre los chalecos claros (blanco, amarillo, verde neón): el
  // blanco sobre blanco no se lee ni con sol de frente. La marca la lleva la
  // paleta, así que agregar un color no se olvida de este botón.
  const claro = c.claro === true;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-4 text-sm font-semibold ring-1 transition active:scale-[0.97] ${
        claro ? 'text-black' : 'text-white'
      }`}
      style={{ backgroundColor: c.hex, borderColor: c.hex }}
    >
      Ganó {nombre}
    </button>
  );
}

function LadoEquipo({
  nombre,
  color,
  tono,
  puntos,
  parcial,
  conMarcador,
  ganando,
  onSumar,
  faltas,
  modoTv,
  tamPuntos,
  tamNombre,
  className = '',
}: {
  nombre: string;
  color: string;
  tono: 'naranja' | 'cielo';
  puntos: number;
  // Ficha de partido: arriba va el total del partido y aqui lo que lleva
  // anotado el periodo en curso. null en las demas modalidades.
  parcial?: { puntos: number; etiqueta: string } | null;
  conMarcador: boolean;
  ganando: boolean;
  onSumar: (n: number) => void;
  // Faltas de equipo del periodo. null = esta jornada no las lleva.
  faltas?: { valor: number; onSumar: (n: number) => void } | null;
  modoTv: boolean;
  tamPuntos: string;
  tamNombre: string;
  className?: string;
}) {
  // El color manda sobre el lado: en la cancha se grita "los rojos", no "el
  // local". Va en estilo en linea porque el hex sale de la paleta en runtime
  // y Tailwind no arma clases al vuelo.
  const c = colorEquipo(color);
  return (
    <div
      className={`rounded-2xl border p-3 text-center ${ganando ? 'ring-2 ring-emerald-400/60' : ''} ${className}`}
      style={{ borderColor: `${c.hex}66`, backgroundColor: `${c.hex}14` }}
    >
      <p
        className={`font-[family-name:var(--font-orbitron)] font-bold uppercase ${tamNombre}`}
        style={{ color: c.hex }}
      >
        {nombre}
      </p>
      {conMarcador && (
        <p
          className={`font-[family-name:var(--font-orbitron)] font-black tabular-nums text-white ${tamPuntos}`}
        >
          {puntos}
        </p>
      )}
      {conMarcador && parcial && (
        <p className="-mt-1 text-[11px] uppercase tracking-wide text-amber-300/90">
          {parcial.etiqueta}: <b className="tabular-nums">{parcial.puntos}</b>
        </p>
      )}
      {conMarcador && !modoTv && (
        <div className="mt-2 flex justify-center gap-2">
          <BotonTactil tono={tono} onClick={() => onSumar(1)} className="px-4 py-3 text-base">
            +1
          </BotonTactil>
          <BotonTactil tono={tono} onClick={() => onSumar(2)} className="px-4 py-3 text-base">
            +2
          </BotonTactil>
          <BotonTactil
            tono="zinc"
            onClick={() => onSumar(-1)}
            titulo="Corregir un punto"
            className="px-3 py-3 text-base"
          >
            −1
          </BotonTactil>
        </div>
      )}
      {faltas && <FaltasEquipo valor={faltas.valor} onSumar={faltas.onSumar} modoTv={modoTv} />}
    </div>
  );
}

/**
 * Faltas de equipo del periodo. El numero importa por una sola razon: a la
 * quinta del cuarto el rival tira libres, asi que el chip avisa cuando falta
 * una y se pone en rojo al entrar en bonus. Se reinicia con cada periodo.
 */
function FaltasEquipo({
  valor,
  onSumar,
  modoTv,
}: {
  valor: number;
  onSumar: (n: number) => void;
  modoTv: boolean;
}) {
  const bonus = enBonus(valor);
  const aviso = !bonus && valor === FALTAS_BONUS - 1;
  return (
    <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
      <span
        title={
          bonus
            ? `En bonus: desde la falta ${FALTAS_BONUS} del periodo, el rival tira libres`
            : aviso
              ? 'Con una falta más entra en bonus'
              : 'Faltas de equipo en este periodo'
        }
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] uppercase tracking-widest ring-1 ${
          bonus
            ? 'animate-glow-soft bg-red-500/20 text-red-100 ring-red-400/60'
            : aviso
              ? 'bg-amber-400/15 text-amber-100 ring-amber-300/40'
              : 'bg-white/5 text-zinc-300 ring-white/15'
        }`}
      >
        Faltas
        <b className="font-[family-name:var(--font-orbitron)] text-sm tabular-nums">{valor}</b>
        {bonus && (
          <span className="rounded bg-red-500 px-1 py-px text-[10px] font-extrabold text-white">
            BONUS
          </span>
        )}
      </span>
      {!modoTv && (
        <span className="flex items-center gap-1.5">
          <BotonTactil
            tono="zinc"
            onClick={() => onSumar(1)}
            titulo="Sumar una falta de equipo"
            className="px-3 py-2 text-xs"
          >
            +1 falta
          </BotonTactil>
          <BotonTactil
            tono="zinc"
            onClick={() => onSumar(-1)}
            titulo="Corregir una falta"
            className="px-2.5 py-2 text-xs"
          >
            −1
          </BotonTactil>
        </span>
      )}
    </div>
  );
}

function CambioManual({
  j,
  onFijar,
  onCerrar,
}: {
  j: Jornada;
  onFijar: (localId: string, visitanteId: string) => void;
  onCerrar: () => void;
}) {
  const [a, setA] = useState(j.cancha?.localId ?? '');
  const [b, setB] = useState(j.cancha?.visitanteId ?? '');
  return (
    <div className="mb-3 rounded-xl border border-white/15 bg-black/30 p-3">
      <p className="mb-2 text-xs text-zinc-400">
        Fijar el enfrentamiento a mano. El sistema deja de recomendar este partido y lo registra
        como decisión del organizador.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={a}
          onChange={(e) => setA(e.target.value)}
          className="rounded-lg border border-white/10 bg-black/40 px-2 py-2 text-sm"
        >
          {j.equipos.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nombre}
            </option>
          ))}
        </select>
        <span className="text-xs text-zinc-500">vs</span>
        <select
          value={b}
          onChange={(e) => setB(e.target.value)}
          className="rounded-lg border border-white/10 bg-black/40 px-2 py-2 text-sm"
        >
          {j.equipos.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nombre}
            </option>
          ))}
        </select>
        <BotonTactil
          tono="solido-naranja"
          disabled={a === b}
          onClick={() => onFijar(a, b)}
          className="px-3 py-2 text-xs"
        >
          Fijar
        </BotonTactil>
        <BotonTactil tono="zinc" onClick={onCerrar} className="px-3 py-2 text-xs">
          Cancelar
        </BotonTactil>
      </div>
    </div>
  );
}

/**
 * Tiempo exacto en minutos y segundos. El dock del marcador tiene su propio
 * <FormTotal/>, pero el organizador opera desde aquí: pedirle que abra otra
 * pantalla para corregir un reloj mal arrancado no tiene sentido.
 */
function FijarTiempo({
  restanteMs,
  onFijar,
  onCerrar,
}: {
  restanteMs: number;
  onFijar: (ms: number) => void;
  onCerrar: () => void;
}) {
  const totalSeg = Math.ceil(restanteMs / 1000);
  const [min, setMin] = useState(String(Math.floor(totalSeg / 60)));
  const [seg, setSeg] = useState(String(totalSeg % 60));

  function fijar() {
    const m = Math.max(0, Math.min(99, parseInt(min, 10) || 0));
    const s = Math.max(0, Math.min(59, parseInt(seg, 10) || 0));
    onFijar((m * 60 + s) * 1000);
  }

  return (
    <div className="mt-2 flex select-text items-center gap-1 rounded-xl bg-black/40 p-2 ring-1 ring-white/10">
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={99}
        value={min}
        onChange={(e) => setMin(e.target.value)}
        aria-label="Minutos"
        className="w-14 rounded-lg bg-white/5 px-2 py-1 text-center text-sm tabular-nums text-white ring-1 ring-white/15"
      />
      <span className="text-zinc-400">:</span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={59}
        value={seg}
        onChange={(e) => setSeg(e.target.value)}
        aria-label="Segundos"
        className="w-14 rounded-lg bg-white/5 px-2 py-1 text-center text-sm tabular-nums text-white ring-1 ring-white/15"
      />
      <BotonTactil tono="solido-ambar" onClick={fijar} className="px-3 py-1.5 text-xs">
        Fijar
      </BotonTactil>
      <button onClick={onCerrar} className="px-1 text-xs text-zinc-400" aria-label="Cerrar">
        ✕
      </button>
    </div>
  );
}
