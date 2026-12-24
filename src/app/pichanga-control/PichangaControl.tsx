// Vista única de Pichanga Control. Lo importante (partido, siguiente, cola,
// liguilla y estadísticas) está siempre a la vista; las pestañas de abajo son
// para lo que se consulta de vez en cuando.
'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BotonPantalla } from '@/components/BotonPantalla';
import { usePaquetesVoz } from '@/components/usePaquetesVoz';
import { usePackVoz } from '@/components/usePackVoz';
import { desbloquearAudio } from '@/lib/audio-marcador';
import { anunciarHito } from './useAvisosPartido';
import { useMantenerPantalla } from '@/lib/wake-lock';
import {
  cerrarJornada,
  esFicha,
  reabrirJornada,
  reiniciarJornada,
  renombrarJornada,
  vueltasDe,
} from '@/lib/pichanga-control/motor';
import { jornadaDemo } from '@/lib/pichanga-control/simulador';
import { MODALIDADES, REGLAS_FICHA, type Jornada } from '@/lib/pichanga-control/tipos';
import {
  PanelCruces,
  PanelEstadisticas,
  PanelHistorial,
  PanelMatriz,
  ResumenJornada,
} from './PanelesDatos';
import { PanelCola, PanelLiguilla, PanelSiguiente } from './PanelesRotacion';
import { PanelFicha } from './FichaPartido';
import { RegistroEquipos } from './RegistroEquipos';
import { Tablero } from './Tablero';
import { BotonTactil, Chip, Panel, plural, type Tono } from './piezas';
import { useEnlaceMarcador, type Enlace } from './useEnlaceMarcador';
import { useAhora, usePichanga, type Sync } from './usePichanga';

type Pestana = 'cruces' | 'matriz' | 'historial' | 'equipos' | 'jornadas';

const PESTANAS: { id: Pestana; texto: string; icono: string }[] = [
  // "Cruces" solo aparece con varios enfrentamientos por pareja: con uno, el
  // cruce ES el partido y la pestaña repetiria el historial.
  { id: 'cruces', texto: 'Cruces', icono: '🧩' },
  { id: 'matriz', texto: 'Matriz', icono: '🔢' },
  { id: 'historial', texto: 'Historial', icono: '📜' },
  { id: 'equipos', texto: 'Equipos y reglas', icono: '👥' },
  { id: 'jornadas', texto: 'Jornadas', icono: '🗂' },
];

export function PichangaControl({
  perfilId,
  esAdmin,
}: {
  // Sin sesión de admin la vista funciona igual, solo que sin respaldo en la
  // base ni enlace público: todo se queda en este navegador.
  perfilId: string | null;
  esAdmin: boolean;
}) {
  const { listo, sync, jornadas, jornada, aplicar, crear, importar, elegir, eliminar, sincronizar } =
    usePichanga(esAdmin ? perfilId : null);
  const enlace = useEnlaceMarcador({ j: jornada, aplicar });
  const [pestana, setPestana] = useState<Pestana>('matriz');
  const [sonido, setSonido] = useState(true);
  const [pantalla, setPantalla] = useState(true);
  const [modoTv, setModoTv] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const wake = useMantenerPantalla(pantalla);

  // La ficha esconde Matriz y Cruces: si la pestaña guardada era una de esas
  // (la de arranque es Matriz), la vista se quedaría en blanco.
  const pestanaActiva: Pestana =
    jornada && esFicha(jornada) && (pestana === 'matriz' || pestana === 'cruces')
      ? 'historial'
      : pestana;
  const corriendo = jornada?.reloj.corriendo ?? false;
  const ahora = useAhora(corriendo ? 250 : 1000);

  /** Jornada nueva ya configurada como ficha: dos equipos y 4 × 10 min. */
  function crearFicha() {
    crear({ modalidad: 'partido', reglas: { ...REGLAS_FICHA } });
  }

  function pantallaCompleta() {
    const el = raiz.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      setModoTv(false);
    } else {
      void el.requestFullscreen?.();
      setModoTv(true);
    }
  }

  return (
    <div
      ref={raiz}
      className="min-h-screen bg-[#060d1c] bg-[radial-gradient(ellipse_at_top,#132a52_0%,#070e1e_55%,#04080f_100%)] text-zinc-100"
    >
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#070e1e]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
          <Link href="/dashboard" className="flex shrink-0 items-center gap-2" title="Volver">
            <Image src="/cmt_insignia.png" alt="CMT" width={1500} height={1500} className="h-8 w-8" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-[family-name:var(--font-orbitron)] text-sm font-black uppercase tracking-wider text-orange-400">
              Pichanga Control
            </h1>
            {jornada && (
              <p className="truncate text-[11px] text-zinc-400">
                {jornada.nombre} ·{' '}
                {MODALIDADES.find((m) => m.id === jornada.modalidad)?.nombre}
                {jornada.esDemo && ' · demostración'}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {jornada?.esDemo && <Chip tono="ambar">DEMO</Chip>}
            {!modoTv && <ChipSync sync={sync} onReintentar={sincronizar} />}
            <button
              onClick={() => setSonido((s) => !s)}
              title={sonido ? 'Silenciar la bocina y los beeps' : 'Activar sonido'}
              aria-label="Sonido"
              className="h-9 w-9 rounded-full bg-white/5 ring-1 ring-white/15"
            >
              {sonido ? '🔊' : '🔇'}
            </button>
            <BotonPantalla
              estado={wake.estado}
              activo={pantalla}
              onToggle={() => setPantalla((p) => !p)}
              onReintentar={wake.reintentar}
            />
            <button
              onClick={pantallaCompleta}
              title="Pantalla completa (modo TV)"
              aria-label="Pantalla completa"
              className="h-9 w-9 rounded-full bg-white/5 ring-1 ring-white/15"
            >
              ⛶
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4">
        {!listo ? (
          <p className="py-20 text-center text-sm text-zinc-500">Cargando…</p>
        ) : !jornada ? (
          <Bienvenida
            jornadas={jornadas}
            onNueva={() => crear()}
            onNuevaFicha={crearFicha}
            onDemo={() => importar(jornadaDemo())}
            onAbrir={elegir}
          />
        ) : !jornada.iniciada ? (
          <>
            <RegistroEquipos j={jornada} aplicar={aplicar} />
            <PanelJornadas
              jornadas={jornadas}
              activa={jornada}
              onNueva={() => crear()}
              onNuevaFicha={crearFicha}
              onDemo={() => importar(jornadaDemo())}
              onAbrir={elegir}
              onEliminar={eliminar}
              aplicar={aplicar}
            />
          </>
        ) : (
          <>
            {jornada.cerrada && (
              <p className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-center text-sm">
                Jornada cerrada (solo lectura).{' '}
                <button
                  onClick={() => aplicar((x) => reabrirJornada(x))}
                  className="text-orange-400 underline"
                >
                  Reabrir
                </button>
              </p>
            )}

            {!modoTv && (
              <BarraEnlaces
                j={jornada}
                enlace={enlace}
                sync={sync}
                puedeNube={esAdmin}
                onCerrar={() => {
                  if (window.confirm('¿Cerrar la jornada? Se queda en solo lectura con el resumen final.')) {
                    aplicar((x, now) => cerrarJornada(x, now));
                  }
                }}
              />
            )}

            {jornada.cerrada && !modoTv && <ResumenJornada j={jornada} ahora={ahora} />}

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="lg:col-span-3">
                <Tablero
                  j={jornada}
                  aplicar={aplicar}
                  ahora={ahora}
                  sonido={sonido}
                  modoTv={modoTv}
                  enlace={enlace}
                />
              </div>
              {/* La ficha reemplaza a la rotación: con dos equipos no hay
                  siguiente que anticipar, ni cola, ni liguilla. */}
              {esFicha(jornada) ? (
                !modoTv && (
                  <div className="lg:col-span-3">
                    <PanelFicha j={jornada} aplicar={aplicar} />
                  </div>
                )
              ) : (
                <>
                  <PanelSiguiente j={jornada} ahora={ahora} />
                  <PanelCola j={jornada} ahora={ahora} />
                  {!modoTv && <PanelLiguilla j={jornada} />}
                </>
              )}
            </div>

            {!modoTv && (
              <>
                <PanelEstadisticas j={jornada} ahora={ahora} />

                <nav className="flex gap-1.5 overflow-x-auto pb-1">
                  {PESTANAS.filter((p) =>
                    esFicha(jornada)
                      ? p.id !== 'cruces' && p.id !== 'matriz'
                      : p.id !== 'cruces' || vueltasDe(jornada) > 1,
                  ).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setPestana(p.id)}
                      className={`shrink-0 rounded-full px-3 py-2 text-xs font-semibold ring-1 transition ${
                        pestanaActiva === p.id
                          ? 'bg-orange-600 text-white ring-orange-400/60'
                          : 'bg-white/5 text-zinc-300 ring-white/15 hover:bg-white/10'
                      }`}
                    >
                      <span className="mr-1">{p.icono}</span>
                      {p.texto}
                    </button>
                  ))}
                </nav>

                {pestanaActiva === 'cruces' && <PanelCruces j={jornada} />}
                {pestanaActiva === 'matriz' && <PanelMatriz j={jornada} />}
                {pestanaActiva === 'historial' && <PanelHistorial j={jornada} aplicar={aplicar} />}
                {pestanaActiva === 'equipos' && <RegistroEquipos j={jornada} aplicar={aplicar} />}
                {pestanaActiva === 'jornadas' && (
                  <PanelJornadas
                    jornadas={jornadas}
                    activa={jornada}
                    onNueva={() => crear()}
                    onNuevaFicha={crearFicha}
                    onDemo={() => importar(jornadaDemo())}
                    onAbrir={elegir}
                    onEliminar={eliminar}
                    aplicar={aplicar}
                  />
                )}
              </>
            )}
          </>
        )}
      </main>

      {!modoTv && (
        <footer className="mx-auto max-w-6xl px-4 pb-10 text-center text-[11px] text-zinc-600">
          {['guardado', 'pendiente', 'sincronizando'].includes(sync.estado)
            ? 'Se opera en este dispositivo y se respalda en la nube. Funciona sin señal.'
            : 'Todo se guarda en este dispositivo (sin cuenta y sin internet).'}{' '}
          CMT BasketBall Club.
        </footer>
      )}
    </div>
  );
}

function Bienvenida({
  jornadas,
  onNueva,
  onNuevaFicha,
  onDemo,
  onAbrir,
}: {
  jornadas: Jornada[];
  onNueva: () => void;
  onNuevaFicha: () => void;
  onDemo: () => void;
  onAbrir: (id: string) => void;
}) {
  return (
    <div className="space-y-4">
      <Panel>
        <h2 className="font-[family-name:var(--font-orbitron)] text-xl font-bold">
          Pichanga de los domingos 🏀
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-zinc-300">
          Registra los equipos conforme van llegando y después solo marca quién ganó cada partido.
          El sistema decide quién juega, quién espera, quién descansa, quién vuelve y qué cruces
          faltan para que todos se enfrenten entre sí.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <BotonTactil tono="solido-naranja" onClick={onNueva} className="py-4">
            + Nueva jornada
          </BotonTactil>
          <BotonTactil tono="cielo" onClick={onNuevaFicha} className="py-4">
            📋 Ficha de partido
          </BotonTactil>
          <BotonTactil tono="zinc" onClick={onDemo} className="py-4">
            Ver una demostración
          </BotonTactil>
          <Link
            href="/pichanga-control/simulador"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/5 px-4 py-4 text-sm font-semibold ring-1 ring-white/15 hover:bg-white/10"
          >
            🧪 Simulador
          </Link>
        </div>
        <p className="mt-2 text-[11px] text-zinc-500">
          ¿Solo dos equipos? La <b>ficha de partido</b> lleva un partido único dividido en cuartos,
          con el parcial de cada uno y el total. El simulador corre jornadas de prueba en una
          pantalla aparte: sirve para elegir la modalidad y no se mezcla con la jornada real.
        </p>
      </Panel>
      {jornadas.length > 0 && (
        <Panel titulo="Jornadas guardadas" icono="🗂">
          <ul className="space-y-2">
            {jornadas.map((j) => (
              <li key={j.id}>
                <button
                  onClick={() => onAbrir(j.id)}
                  className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-left hover:border-white/25"
                >
                  <span className="text-sm font-semibold">{j.nombre}</span>
                  <span className="ml-2 text-[11px] text-zinc-400">
                    {plural(j.equipos.length, 'equipo')} · {plural(j.historial.length, 'partido')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function PanelJornadas({
  jornadas,
  activa,
  onNueva,
  onNuevaFicha,
  onDemo,
  onAbrir,
  onEliminar,
  aplicar,
}: {
  jornadas: Jornada[];
  activa: Jornada;
  onNueva: () => void;
  onNuevaFicha: () => void;
  onDemo: () => void;
  onAbrir: (id: string) => void;
  onEliminar: (id: string) => void;
  aplicar: (f: (j: Jornada, nowMs: number) => Jornada) => void;
}) {
  const [nombre, setNombre] = useState(activa.nombre);
  return (
    <Panel titulo="Jornadas" icono="🗂">
      <div className="flex flex-wrap gap-2">
        <BotonTactil tono="solido-naranja" onClick={onNueva} className="px-3 py-2 text-xs">
          + Nueva pichanga
        </BotonTactil>
        <BotonTactil tono="cielo" onClick={onNuevaFicha} className="px-3 py-2 text-xs">
          📋 Ficha de partido
        </BotonTactil>
        <BotonTactil tono="zinc" onClick={onDemo} className="px-3 py-2 text-xs">
          Cargar demostración
        </BotonTactil>
        <Link
          href="/pichanga-control/simulador"
          className="inline-flex items-center justify-center rounded-xl bg-white/5 px-3 py-2 text-xs font-semibold ring-1 ring-white/15 hover:bg-white/10"
        >
          🧪 Simulador
        </Link>
        {activa.iniciada && !activa.cerrada && (
          <BotonTactil
            tono="ambar"
            className="px-3 py-2 text-xs"
            onClick={() => aplicar((x, now) => cerrarJornada(x, now))}
          >
            Cerrar jornada
          </BotonTactil>
        )}
        {activa.iniciada && (
          <BotonTactil
            tono="rojo"
            className="px-3 py-2 text-xs"
            onClick={() => {
              if (
                window.confirm(
                  '¿Borrar todos los resultados y empezar de nuevo con los mismos equipos?',
                )
              ) {
                aplicar((x, now) => reiniciarJornada(x, now));
              }
            }}
          >
            Reiniciar resultados
          </BotonTactil>
        )}
      </div>

      <div className="mt-4 flex gap-2">
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          onBlur={() => aplicar((x) => renombrarJornada(x, nombre))}
          maxLength={40}
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-orange-500/60"
          placeholder="Nombre de la jornada"
        />
        <BotonTactil
          tono="zinc"
          className="px-3 py-2 text-xs"
          onClick={() => aplicar((x) => renombrarJornada(x, nombre))}
        >
          Renombrar
        </BotonTactil>
      </div>

      <ul className="mt-4 space-y-2">
        {jornadas.map((j) => {
          const esta = j.id === activa.id;
          return (
            <li
              key={j.id}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
                esta ? 'border-orange-500/60 bg-orange-600/10' : 'border-white/10 bg-black/20'
              }`}
            >
              <button onClick={() => onAbrir(j.id)} className="min-w-0 flex-1 text-left">
                <p className="truncate text-sm font-semibold">{j.nombre}</p>
                <p className="text-[11px] text-zinc-400">
                  {new Date(j.creadaMs).toLocaleDateString('es-PE', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}{' '}
                  · {plural(j.equipos.length, 'equipo')} ·{' '}
                  {plural(j.historial.length, 'partido')}
                </p>
              </button>
              {j.esDemo && <Chip tono="ambar">demo</Chip>}
              {!j.iniciada && <Chip tono="zinc">sin iniciar</Chip>}
              {j.cerrada && <Chip tono="verde">cerrada</Chip>}
              <button
                onClick={() => {
                  if (window.confirm(`¿Eliminar "${j.nombre}"? No se puede recuperar.`)) {
                    onEliminar(j.id);
                  }
                }}
                aria-label={`Eliminar ${j.nombre}`}
                className="rounded-lg bg-white/5 px-2 py-1 text-xs"
              >
                🗑️
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

const TEXTO_SYNC: Record<Sync['estado'], { texto: string; tono: Tono; titulo: string }> = {
  apagado: { texto: '📱 Solo este equipo', tono: 'zinc', titulo: 'Sin sesión de administrador: la jornada se guarda solo en este navegador.' },
  sincronizando: { texto: '⏳ Guardando…', tono: 'cielo', titulo: 'Subiendo la jornada a la nube.' },
  guardado: { texto: '☁️ Guardado', tono: 'verde', titulo: 'La jornada está respaldada en la nube.' },
  pendiente: { texto: '⏳ Por guardar', tono: 'cielo', titulo: 'Hay cambios por subir.' },
  sin_tabla: { texto: '⚠ Falta la migración', tono: 'ambar', titulo: 'Falta correr supabase/sql/42_pichanga_jornadas.sql. Mientras tanto todo se guarda en este navegador.' },
  sin_permiso: { texto: '⚠ Sin permiso', tono: 'ambar', titulo: 'Solo un administrador puede guardar jornadas en la nube.' },
  error: { texto: '⚠ Sin conexión', tono: 'rojo', titulo: 'No se pudo guardar en la nube. Se reintenta al tocar.' },
};

function ChipSync({ sync, onReintentar }: { sync: Sync; onReintentar: () => void }) {
  const t = TEXTO_SYNC[sync.estado];
  const reintentable = sync.estado === 'error';
  return (
    <button
      onClick={reintentable ? onReintentar : undefined}
      title={sync.detalle ? `${t.titulo}\n${sync.detalle}` : t.titulo}
      className={reintentable ? 'cursor-pointer' : 'cursor-default'}
    >
      <Chip tono={t.tono}>{t.texto}</Chip>
    </button>
  );
}

/**
 * Compartir con el grupo (enlace público de solo lectura), proyectar en la TV
 * (marcador enlazado) y cerrar la jornada. Antes el cierre estaba enterrado en
 * la pestaña de jornadas, que es el último sitio donde uno lo busca.
 */
// Resultado de la prueba de sonido remota, en el idioma del domingo.
const TEXTO_PRUEBA: Record<string, string> = {
  nada: '🔈 Probar el aviso',
  esperando: '🔈 Probando…',
  sonando: '✓ Está sonando en la TV',
  bloqueado: '⚠ Toca la pantalla de la TV',
  sin_respuesta: '⚠ Nadie tiene abierto el marcador',
};

function BarraEnlaces({
  j,
  enlace,
  sync,
  puedeNube,
  onCerrar,
}: {
  j: Jornada;
  enlace: Enlace;
  sync: Sync;
  puedeNube: boolean;
  onCerrar: () => void;
}) {
  const [copiado, setCopiado] = useState<'publico' | 'marcador' | null>(null);
  // Packs de voz (SQL 37): el marcador de la pichanga anuncia los hitos igual
  // que un cronómetro, y la voz es media gracia del asunto.
  const { paquetes } = usePaquetesVoz();
  const [vozElegida, setVozElegida] = useState('');
  const [probadoAqui, setProbadoAqui] = useState(false);
  // El pack se baja también a ESTE aparato: el reloj del tablero anuncia los
  // hitos con la misma voz que la TV, y sin depender de que haya TV.
  usePackVoz(enlace.vozPaqueteId ?? vozElegida);
  const enLaNube = sync.estado === 'guardado' || sync.estado === 'pendiente' || sync.estado === 'sincronizando';
  const enlazado = enlace.estado !== 'sin_enlace';

  // Probar el aviso: suena SIEMPRE en este aparato (es el que tiene el
  // organizador) y además le pregunta a la TV si lo oyó, que es el fallo de
  // campo más probable: el navegador no deja sonar nada hasta el primer gesto.
  async function probar() {
    await desbloquearAudio();
    anunciarHito(30, 1);
    setProbadoAqui(true);
    window.setTimeout(() => setProbadoAqui(false), 2500);
    if (enlazado) enlace.probarAvisos();
  }

  function copiar(url: string, cual: 'publico' | 'marcador') {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiado(cual);
      window.setTimeout(() => setCopiado(null), 2000);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-3 py-2">
      {puedeNube && !j.esDemo && (
        <BotonTactil
          tono="zinc"
          className="px-3 py-2 text-xs"
          // Sin la jornada en la base el enlace daría 404: mejor que el botón
          // no se pueda tocar y diga por qué, a que copie algo roto.
          disabled={!enLaNube}
          titulo={
            enLaNube
              ? 'Copia el enlace de solo lectura para el grupo de WhatsApp'
              : 'El enlace necesita la jornada guardada en la nube (falta correr supabase/sql/42_pichanga_jornadas.sql)'
          }
          onClick={() => copiar(`${window.location.origin}/pichanga/${j.slug}`, 'publico')}
        >
          {copiado === 'publico' ? '✓ Enlace copiado' : '🔗 Compartir con el grupo'}
        </BotonTactil>
      )}

      {paquetes.length > 0 && (
        <label
          className="flex items-center gap-1 rounded-xl bg-white/5 px-2 py-1.5 text-xs text-zinc-300 ring-1 ring-white/15"
          title="Voz de los avisos del marcador (3 min, 1 min, 30 s, cuenta final)"
        >
          <span aria-hidden>🎙</span>
          <select
            value={enlazado ? (enlace.vozPaqueteId ?? '') : vozElegida}
            onChange={(e) => {
              const v = e.target.value;
              setVozElegida(v);
              if (enlazado) enlace.cambiarVoz(v || null);
            }}
            className="max-w-[9rem] bg-transparent text-xs text-zinc-200 outline-none [&>option]:bg-zinc-900"
          >
            <option value="">Voz del sistema</option>
            {paquetes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
      )}

      <BotonTactil
        tono={enlace.pruebaTv === 'bloqueado' || enlace.pruebaTv === 'sin_respuesta' ? 'ambar' : 'zinc'}
        className="px-3 py-2 text-xs"
        titulo="Suena el aviso de 30 s aquí (y en la TV si está enlazada), para comprobar el volumen antes de empezar"
        onClick={() => void probar()}
      >
        {enlazado
          ? TEXTO_PRUEBA[enlace.pruebaTv ?? 'nada']
          : probadoAqui
            ? '✓ Sonó aquí'
            : '🔈 Probar el aviso'}
      </BotonTactil>

      {enlace.estado === 'sin_enlace' ? (
        <BotonTactil
          tono="zinc"
          className="px-3 py-2 text-xs"
          titulo="Crea un marcador para proyectar el partido en la TV, con los avisos de voz del cronómetro"
          onClick={() => enlace.enlazar(vozElegida || null)}
        >
          {enlace.trabajando ? '⏳ Creando…' : '📺 Proyectar en la TV'}
        </BotonTactil>
      ) : (
        <>
          <Link
            href={`/marcador/${enlace.slug}`}
            target="_blank"
            className="rounded-xl bg-sky-600/20 px-3 py-2 text-xs font-semibold text-sky-200 ring-1 ring-sky-400/40"
          >
            📺 Abrir el marcador
          </Link>
          <BotonTactil
            tono="zinc"
            className="px-3 py-2 text-xs"
            onClick={() => copiar(`${window.location.origin}/marcador/${enlace.slug}`, 'marcador')}
          >
            {copiado === 'marcador' ? '✓ Copiado' : 'Copiar enlace'}
          </BotonTactil>
          <button
            onClick={enlace.desenlazar}
            title="Dejar de proyectar (el marcador queda en /admin/marcadores)"
            className="text-xs text-zinc-500 underline"
          >
            quitar
          </button>
        </>
      )}

      {!j.cerrada && (
        <BotonTactil tono="ambar" className="ml-auto px-3 py-2 text-xs" onClick={onCerrar}>
          🏁 Cerrar jornada
        </BotonTactil>
      )}

      {enlace.error && <p className="w-full text-[11px] text-red-300">{enlace.error}</p>}
      {enlace.estado === 'sin_conexion' && (
        <p className="w-full text-[11px] text-amber-200/90">
          El marcador enlazado no responde (puede haber expirado en /admin/marcadores). El reloj
          sigue funcionando aquí.
        </p>
      )}
    </div>
  );
}
