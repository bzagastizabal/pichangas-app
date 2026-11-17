// src/app/grabar/[slug]/GrabadorCamara.tsx
// Graba el partido CON el marcador sobreimpreso, en el propio teléfono.
//
// Cómo funciona: la cámara va a un <video> oculto, cada frame se copia a un
// <canvas> y encima se dibuja el marcador (que llega en vivo por Realtime
// desde el celular que controla). Lo que se graba es el canvas, así que el
// archivo sale con el marcador quemado — no hay edición posterior.
//
// El archivo se escribe mientras grabas, no al final: si el navegador corta
// la grabación (llamada entrante, batería), lo grabado hasta ahí se salva.
'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useMarcadorEnVivo } from '@/components/useMarcadorEnVivo';
import { useMantenerPantalla } from '@/lib/wake-lock';
import {
  cargarRecursosOverlay,
  dibujarOverlay,
  type RecursosOverlay,
} from '@/lib/overlay-grabacion';
import { nombreMarcador, type Marcador } from '@/lib/types';

type Fase = 'inicio' | 'camara' | 'grabando' | 'guardado';

type Calidad = '480p' | '720p' | '1080p';

const CALIDADES: Record<Calidad, { alto: number; ancho: number; bits: number }> = {
  '480p': { ancho: 854, alto: 480, bits: 1_200_000 },
  '720p': { ancho: 1280, alto: 720, bits: 2_500_000 },
  '1080p': { ancho: 1920, alto: 1080, bits: 4_500_000 },
};

// El primero que el navegador soporte. Chrome/Android dan webm; Safari, mp4.
const FORMATOS = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
];

// El video sale horizontal solo si el teléfono está horizontal: en vertical
// el encuadre de una cancha no entra. useSyncExternalStore con snapshot de
// servidor false para no romper la hidratación (igual que el wake lock).
function suscribirOrientacion(cb: () => void): () => void {
  const mq = window.matchMedia('(orientation: portrait)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
const esVertical = () => window.matchMedia('(orientation: portrait)').matches;

type Destino = {
  escribir: (b: Blob) => void;
  cerrar: () => Promise<Blob>;
};

export function GrabadorCamara({ inicial }: { inicial: Marcador }) {
  const m = useMarcadorEnVivo(inicial);
  const [fase, setFase] = useState<Fase>('inicio');
  const [error, setError] = useState<string | null>(null);
  const [conAudio, setConAudio] = useState(true);
  const [conOverlay, setConOverlay] = useState(true);
  const [calidad, setCalidad] = useState<Calidad>('720p');
  const [frontal, setFrontal] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [bytes, setBytes] = useState(0);
  const [parte, setParte] = useState(1);
  const [archivo, setArchivo] = useState<{ url: string; nombre: string; blob: Blob } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const destinoRef = useRef<Destino | null>(null);
  const recursosRef = useRef<RecursosOverlay | null>(null);
  const rafRef = useRef<number | null>(null);
  // El bucle de dibujo lee el marcador y los toggles por ref para no
  // reiniciarse en cada tick del reloj.
  const mRef = useRef<Marcador>(m);
  const overlayRef = useRef(conOverlay);

  useEffect(() => { mRef.current = m; }, [m]);
  useEffect(() => { overlayRef.current = conOverlay; }, [conOverlay]);

  // La pantalla no se puede apagar: el sistema le corta la cámara al
  // navegador y la grabación se detiene.
  const { estado: estadoPantalla, reintentar } = useMantenerPantalla(fase !== 'inicio');
  const vertical = useSyncExternalStore(suscribirOrientacion, esVertical, () => false);

  const dibujar = useCallback(() => {
    const v = videoRef.current;
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (v && c && ctx && v.videoWidth) {
      if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
        c.width = v.videoWidth;
        c.height = v.videoHeight;
      }
      const escala = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
      const w = v.videoWidth * escala;
      const h = v.videoHeight * escala;
      ctx.drawImage(v, (c.width - w) / 2, (c.height - h) / 2, w, h);
      if (overlayRef.current && recursosRef.current) {
        dibujarOverlay(ctx, mRef.current, recursosRef.current, Date.now());
      }
    }
    rafRef.current = requestAnimationFrame(dibujar);
  }, []);

  const apagar = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => apagar, [apagar]);

  // Contador de duración mientras graba.
  useEffect(() => {
    if (fase !== 'grabando') return;
    const t = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [fase]);

  async function encender() {
    setError(null);
    try {
      const cfg = CALIDADES[calidad];
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: frontal ? 'user' : { ideal: 'environment' },
          width: { ideal: cfg.ancho },
          height: { ideal: cfg.alto },
          frameRate: { ideal: 30 },
        },
        audio: conAudio,
      });
      streamRef.current = stream;
      const v = videoRef.current;
      if (v) {
        v.srcObject = stream;
        await v.play().catch(() => {});
      }
      // Si el sistema corta la cámara (llamada entrante, otra app la toma),
      // cerramos la parte en curso para no perderla.
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setError('La cámara se cerró. Lo grabado hasta ahora quedó guardado.');
        void detener();
      });
      recursosRef.current = await cargarRecursosOverlay();
      if (rafRef.current === null) rafRef.current = requestAnimationFrame(dibujar);
      setFase('camara');
    } catch (e) {
      setError(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? 'No diste permiso de cámara. Habilítalo en el candado de la barra de direcciones.'
          : 'No se pudo abrir la cámara en este teléfono.',
      );
    }
  }

  async function empezar() {
    const c = canvasRef.current;
    if (!c) return;
    setError(null);
    try {
      const formato = FORMATOS.find((f) => MediaRecorder.isTypeSupported?.(f));
      const extension = formato?.includes('mp4') ? 'mp4' : 'webm';
      const nombre = nombreArchivo(m, parte, extension);
      const mezcla = new MediaStream([
        ...c.captureStream(30).getVideoTracks(),
        ...(streamRef.current?.getAudioTracks() ?? []),
      ]);
      const destino = await crearDestino(nombre, formato ?? 'video/webm');
      const rec = new MediaRecorder(mezcla, {
        ...(formato ? { mimeType: formato } : {}),
        videoBitsPerSecond: CALIDADES[calidad].bits,
      });
      rec.ondataavailable = (ev) => {
        if (!ev.data.size) return;
        setBytes((b) => b + ev.data.size);
        destino.escribir(ev.data);
      };
      rec.onstop = async () => {
        const blob = await destino.cerrar();
        setArchivo((previo) => {
          if (previo) URL.revokeObjectURL(previo.url);
          return { url: URL.createObjectURL(blob), nombre, blob };
        });
      };
      destinoRef.current = destino;
      recRef.current = rec;
      setSegundos(0);
      setBytes(0);
      // Trozos de 2 s: lo que ya se escribió sobrevive a un corte.
      rec.start(2000);
      setFase('grabando');
    } catch {
      setError('Este navegador no pudo iniciar la grabación.');
    }
  }

  async function detener() {
    const rec = recRef.current;
    recRef.current = null;
    destinoRef.current = null;
    if (!rec || rec.state === 'inactive') return;
    rec.stop();
    setFase('guardado');
  }

  // Cierra el archivo actual y arranca otro: para no quedarse con un solo
  // archivo gigante al final del partido.
  async function nuevaParte() {
    await detener();
    setParte((p) => p + 1);
    // Espera a que onstop cierre el destino antes de abrir el siguiente.
    setTimeout(() => void empezar(), 400);
  }

  async function compartir() {
    if (!archivo) return;
    const f = new File([archivo.blob], archivo.nombre, { type: archivo.blob.type });
    try {
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
    } catch {
      /* el usuario canceló */
    }
  }

  const nombre = nombreMarcador(m);
  const grabando = fase === 'grabando';
  const mb = tamano(bytes);

  return (
    <div className="min-h-dvh bg-black text-white flex flex-col">
      <header className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[0.65rem] uppercase tracking-widest text-zinc-500">Grabando</p>
          <p className="truncate font-semibold">{nombre}</p>
        </div>
        {grabando ? (
          <span className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-red-600/20 px-3 py-1 text-xs font-bold text-red-300 ring-1 ring-red-500/50">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
            REC {reloj(segundos)} · {mb}
          </span>
        ) : (
          <Link href={`/marcador/${m.slug}`} className="text-xs text-orange-400">
            Ver marcador ↗
          </Link>
        )}
      </header>

      {/* Lo que se ve acá es exactamente lo que entra al archivo. */}
      <div className="relative flex-1 min-h-0 bg-zinc-950">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full object-contain" />
        <video ref={videoRef} playsInline muted className="hidden" />
        {vertical && fase !== 'inicio' && (
          <p className="pointer-events-none absolute bottom-3 inset-x-0 text-center text-xs text-zinc-500">
            📱 Gira el teléfono: la cancha entra mejor en horizontal
          </p>
        )}
        {fase === 'inicio' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-sm text-zinc-400">
              Este teléfono graba el partido con el marcador sobreimpreso. El
              marcador se maneja desde el otro celular; acá solo apunta y graba.
            </p>
            <button
              type="button"
              onClick={encender}
              className="rounded-xl bg-orange-600 px-6 py-3 font-bold active:scale-95"
            >
              Encender cámara
            </button>
          </div>
        )}
      </div>

      {error && <p className="px-4 py-2 text-center text-xs text-amber-300">{error}</p>}

      {estadoPantalla === 'bloqueado' && fase !== 'inicio' && (
        <button type="button" onClick={reintentar} className="px-4 py-1 text-xs text-amber-300">
          🌙 Toca para que la pantalla no se apague
        </button>
      )}

      <footer className="space-y-3 border-t border-white/10 p-4">
        {fase === 'inicio' && (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={conAudio}
                onChange={(e) => setConAudio(e.target.checked)}
              />
              Grabar sonido
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={conOverlay}
                onChange={(e) => setConOverlay(e.target.checked)}
              />
              Marcador encima
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={frontal}
                onChange={(e) => setFrontal(e.target.checked)}
              />
              Cámara frontal
            </label>
            <label className="flex items-center gap-2">
              Calidad
              <select
                value={calidad}
                onChange={(e) => setCalidad(e.target.value as Calidad)}
                className="rounded bg-zinc-900 px-2 py-1 ring-1 ring-white/15"
              >
                {(Object.keys(CALIDADES) as Calidad[]).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <p className="col-span-2 text-[0.7rem] text-zinc-500">
              {calidad} ocupa ~{Math.round((CALIDADES[calidad].bits / 8) * 60 / 1_000_000)} MB
              por minuto. Mantén el teléfono enchufado y no salgas de esta
              pantalla: el sistema corta la cámara si lo haces.
            </p>
          </div>
        )}

        {fase === 'camara' && (
          <button
            type="button"
            onClick={empezar}
            className="w-full rounded-xl bg-red-600 py-4 text-lg font-bold active:scale-95"
          >
            ● Empezar a grabar
          </button>
        )}

        {grabando && (
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={nuevaParte}
              className="rounded-xl bg-white/10 py-4 font-bold ring-1 ring-white/20 active:scale-95"
            >
              Guardar parte {parte}
            </button>
            <button
              type="button"
              onClick={detener}
              className="rounded-xl bg-red-600 py-4 font-bold active:scale-95"
            >
              ■ Detener
            </button>
          </div>
        )}

        {fase === 'guardado' && archivo && (
          <div className="space-y-2">
            <p className="text-center text-xs text-zinc-400">
              {archivo.nombre} · {mb} · {reloj(segundos)}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <a
                href={archivo.url}
                download={archivo.nombre}
                className="rounded-xl bg-orange-600 py-4 text-center font-bold active:scale-95"
              >
                Guardar video
              </a>
              <button
                type="button"
                onClick={compartir}
                className="rounded-xl bg-white/10 py-4 font-bold ring-1 ring-white/20 active:scale-95"
              >
                Compartir
              </button>
            </div>
            <button
              type="button"
              onClick={empezar}
              className="w-full rounded-xl bg-red-600/80 py-3 font-bold active:scale-95"
            >
              ● Grabar otra parte
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}

// 0,8 MB / 243 MB: con 0 decimales los primeros segundos mostraban "0 MB".
function tamano(bytes: number): string {
  const mb = bytes / 1_000_000;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

function reloj(seg: number): string {
  const m = Math.floor(seg / 60);
  const s = seg % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// CMT_SUPER-PICHANGA-PREMIUM_2026-11-17_1930_p1.webm
function nombreArchivo(m: Marcador, parte: number, extension: string): string {
  const base = nombreMarcador(m)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toUpperCase()
    .slice(0, 40);
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const fecha = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const hora = `${p(d.getHours())}${p(d.getMinutes())}`;
  return `CMT_${base}_${fecha}_${hora}_p${parte}.${extension}`;
}

// Escribe los trozos al disco del navegador (OPFS) mientras se graba, para no
// acumular media hora de video en RAM. Si el navegador no lo soporta, cae a
// juntar los trozos en memoria.
async function crearDestino(nombre: string, tipo: string): Promise<Destino> {
  try {
    const raiz = await navigator.storage.getDirectory();
    await limpiarViejos(raiz);
    const fh = await raiz.getFileHandle(nombre, { create: true });
    const w = await fh.createWritable();
    // Las escrituras se encolan: write() es asíncrono y los trozos llegan
    // cada 2 s, así que sin cola se pisarían.
    let cola: Promise<unknown> = Promise.resolve();
    return {
      escribir(b) {
        cola = cola.then(() => w.write(b)).catch(() => {});
      },
      async cerrar() {
        await cola;
        await w.close();
        return fh.getFile();
      },
    };
  } catch {
    const partes: Blob[] = [];
    return {
      escribir(b) {
        partes.push(b);
      },
      async cerrar() {
        return new Blob(partes, { type: tipo });
      },
    };
  }
}

// Borra grabaciones de más de un día: el espacio del navegador no es infinito
// y nadie va a volver por el video del domingo pasado desde acá.
async function limpiarViejos(raiz: FileSystemDirectoryHandle): Promise<void> {
  const limite = Date.now() - 24 * 3600 * 1000;
  try {
    for await (const [nombre, handle] of (
      raiz as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }
    ).entries()) {
      if (handle.kind !== 'file' || !nombre.startsWith('CMT_')) continue;
      const f = await (handle as FileSystemFileHandle).getFile();
      if (f.lastModified < limite) await raiz.removeEntry(nombre);
    }
  } catch {
    /* sin permiso de listar: no pasa nada */
  }
}
