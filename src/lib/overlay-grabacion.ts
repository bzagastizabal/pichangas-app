// src/lib/overlay-grabacion.ts
// Dibuja el marcador sobre el canvas que se graba (lower third estilo TV).
//
// Por qué en canvas y no reusando el visor: lo que entra al archivo es lo que
// se pinta en el canvas, y un canvas no puede renderizar DOM. Así que el
// overlay se redibuja acá, a propósito más simple que el visor: tiene que
// leerse en un celular y sobrevivir la compresión de video.
//
// Todas las medidas salen de la altura del canvas (`k`), para que el mismo
// código sirva a 720p horizontal y a un video vertical.
'use client';

import { formatearReloj, msRestantes, nombreMarcador, type Marcador } from './types';

export type RecursosOverlay = {
  insignia: HTMLImageElement | null;
  // Familia tipográfica real de Orbitron (next/font genera un nombre con
  // hash, así que se lee de la variable CSS en vez de escribirla a mano).
  fuente: string;
};

const NARANJA = '#ea580c';
const NARANJA_CLARO = '#fdba74';

export async function cargarRecursosOverlay(): Promise<RecursosOverlay> {
  const fuente = familiaOrbitron();
  const [insignia] = await Promise.all([
    cargarImagen('/cmt_insignia.png'),
    // Sin esto los primeros segundos del video salen con la fuente de
    // reemplazo: el canvas dibuja con lo que haya cargado en ese instante.
    document.fonts?.ready ?? Promise.resolve(),
  ]);
  return { insignia, fuente };
}

function familiaOrbitron(): string {
  if (typeof window === 'undefined') return 'sans-serif';
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue('--font-orbitron')
    .trim();
  return v ? `${v}, sans-serif` : 'sans-serif';
}

function cargarImagen(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function dibujarOverlay(
  ctx: CanvasRenderingContext2D,
  m: Marcador,
  rec: RecursosOverlay,
  ahoraMs: number,
): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const k = H / 720;
  const banda = 112 * k;
  const y0 = H - banda;
  const medio = y0 + banda / 2;
  const fuente = (peso: number, px: number) => `${peso} ${Math.round(px * k)}px ${rec.fuente}`;

  ctx.save();
  ctx.textBaseline = 'middle';

  // Banda + filo naranja.
  ctx.fillStyle = 'rgba(9,9,11,0.78)';
  ctx.fillRect(0, y0, W, banda);
  ctx.fillStyle = NARANJA;
  ctx.fillRect(0, y0, W, Math.max(2, 3 * k));

  // Insignia del club.
  const lado = 68 * k;
  if (rec.insignia) {
    ctx.drawImage(rec.insignia, 20 * k, medio - lado / 2, lado, lado);
  }
  const xTrasInsignia = 20 * k + lado + 18 * k;

  const titulo = (m.titulo ?? '').trim();
  if (m.es_cronometro) {
    dibujarCronometro(ctx, m, ahoraMs, { W, k, medio, xTrasInsignia, fuente, titulo });
  } else {
    dibujarPartido(ctx, m, ahoraMs, { W, k, y0, medio, xTrasInsignia, fuente, titulo });
  }

  ctx.restore();
}

type Ctx = {
  W: number;
  k: number;
  y0?: number;
  medio: number;
  xTrasInsignia: number;
  fuente: (peso: number, px: number) => string;
  titulo: string;
};

// Cronómetro: título a la izquierda, reloj gigante a la derecha.
function dibujarCronometro(
  ctx: CanvasRenderingContext2D,
  m: Marcador,
  ahoraMs: number,
  { W, k, medio, xTrasInsignia, fuente }: Ctx,
): void {
  const restante = msRestantes(m.reloj_restante_ms, m.reloj_corriendo, m.reloj_inicio, ahoraMs);
  const reloj = formatearReloj(restante);

  ctx.font = fuente(900, 72);
  const anchoReloj = ctx.measureText(reloj).width;
  const xReloj = W - 24 * k;

  // Nombre del cronómetro: lo que lo identifica en el video.
  ctx.font = fuente(700, 30);
  ctx.fillStyle = NARANJA_CLARO;
  ctx.textAlign = 'left';
  const maxNombre = xReloj - anchoReloj - 40 * k - xTrasInsignia;
  ctx.fillText(recortar(ctx, nombreMarcador(m).toUpperCase(), maxNombre), xTrasInsignia, medio - 16 * k);

  ctx.font = fuente(500, 17);
  ctx.fillStyle = '#a1a1aa';
  ctx.fillText('CMT BASKETBALL CLUB', xTrasInsignia, medio + 22 * k);

  ctx.font = fuente(900, 72);
  ctx.fillStyle = restante <= 10_000 ? '#fca5a5' : '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText(reloj, xReloj, medio);
}

// Partido: nombres en los extremos, puntajes flanqueando el reloj.
function dibujarPartido(
  ctx: CanvasRenderingContext2D,
  m: Marcador,
  ahoraMs: number,
  { W, k, y0, medio, xTrasInsignia, fuente, titulo }: Ctx,
): void {
  const centro = W / 2;
  const conReloj = m.tiene_reloj_periodo ?? true;
  const conPeriodo = m.tiene_periodo ?? true;
  const restante = msRestantes(m.reloj_restante_ms, m.reloj_corriendo, m.reloj_inicio, ahoraMs);

  // Centro: periodo arriba, reloj abajo.
  const textoReloj = formatearReloj(restante);
  ctx.textAlign = 'center';
  ctx.font = fuente(900, 56);
  // El hueco sale del ancho REAL del reloj: con uno fijo, "02:08" se montaba
  // sobre los puntajes (y "8.5" del último minuto dejaba un hueco enorme).
  const anchoReloj = conReloj ? ctx.measureText(textoReloj).width : 0;
  if (conPeriodo) {
    ctx.font = fuente(700, 22);
    ctx.fillStyle = '#a1a1aa';
    const q = m.periodo <= 4 ? `Q${m.periodo}` : `OT${m.periodo - 4}`;
    ctx.fillText(q, centro, conReloj ? medio - 28 * k : medio);
  }
  if (conReloj) {
    ctx.font = fuente(900, 56);
    ctx.fillStyle = restante <= 60_000 ? '#fca5a5' : '#ffffff';
    ctx.fillText(textoReloj, centro, conPeriodo ? medio + 18 * k : medio);
  }

  // Puntajes flanqueando el centro.
  const hueco = Math.max(conReloj || conPeriodo ? 70 * k : 40 * k, anchoReloj / 2 + 34 * k);
  ctx.font = fuente(900, 60);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText(String(m.puntos_local), centro - hueco, medio);
  ctx.textAlign = 'left';
  ctx.fillText(String(m.puntos_visitante), centro + hueco, medio);

  // Nombres en los extremos, con el color que el admin eligió por equipo.
  const anchoLocal = ctx.measureText(String(m.puntos_local)).width;
  const maxNombre = centro - hueco - anchoLocal - xTrasInsignia - 24 * k;
  ctx.font = fuente(700, 28);
  ctx.textAlign = 'left';
  ctx.fillStyle = m.color_local || '#ffffff';
  ctx.fillText(recortar(ctx, m.nombre_local.toUpperCase(), maxNombre), xTrasInsignia, medio);
  ctx.textAlign = 'right';
  ctx.fillStyle = m.color_visitante || '#ffffff';
  ctx.fillText(recortar(ctx, m.nombre_visitante.toUpperCase(), maxNombre), W - 24 * k, medio);

  // Título del partido (torneo/evento): chip encima de la banda.
  if (titulo && y0 !== undefined) {
    ctx.font = fuente(700, 20);
    const ancho = ctx.measureText(titulo).width + 28 * k;
    const alto = 34 * k;
    ctx.fillStyle = 'rgba(234,88,12,0.9)';
    ctx.fillRect(0, y0 - alto - 8 * k, ancho, alto);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(titulo, 14 * k, y0 - alto / 2 - 8 * k);
  }
}

// Corta con elipsis para que un nombre largo no se monte sobre el puntaje.
function recortar(ctx: CanvasRenderingContext2D, texto: string, maxPx: number): string {
  if (maxPx <= 0 || ctx.measureText(texto).width <= maxPx) return texto;
  let t = texto;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxPx) t = t.slice(0, -1);
  return `${t}…`;
}
