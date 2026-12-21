// Avisos del reloj EN EL TABLERO de Pichanga Control.
//
// Por qué existe: los avisos vivían solo en el visor (`/marcador/<slug>`), o
// sea en la TV. El organizador sigue la pichanga desde el celular, y ese
// aparato solo pitaba los últimos 5 segundos — de ahí el reporte "no se
// escuchan los avisos, solo los últimos beeps". El reloj del tablero es local
// y autónomo (tiene que funcionar sin señal), así que los avisos también.
//
// Suena en los DOS lados a propósito: el celular está al lado del organizador
// y la TV al fondo de la cancha. Si molesta, 🔇 apaga el del celular.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { restanteMs } from '@/lib/pichanga-control/motor';
import type { Jornada } from '@/lib/pichanga-control/tipos';
import {
  anunciarVoz,
  avisoDeRespaldo,
  reproducirClip,
  tocarBeep,
} from '@/lib/audio-marcador';
import { hitosQueCaben, numeroEnPalabras, textoAviso } from '@/lib/cronometro-avisos';
import { claveCuenta, claveHito } from '@/lib/voces';

// Cuantas veces se dice cada hito. UNA: repetirlo pisaba el juego (el aviso de
// 30 s todavia sonaba cuando quedaban 20) y en la cancha se oye como tartamudeo.
// Quien quiera dos lo pone en el panel de avisos del marcador.
const REPETIR = 1;
/** Cuenta hablada de los últimos N segundos (los packs traen c9…c1). */
const CUENTA_DESDE = 9;
/** Beep por segundo desde aquí hasta 1. */
const BEEP_DESDE = 10;
/** Cuánto se queda en pantalla el cartel del hito. */
const DESTELLO_MS = 2600;

/**
 * Anuncia un hito con la misma cascada que el visor: clip del pack → voz del
 * sistema → campanadas. `speechSynthesis.speak()` no falla cuando el equipo no
 * tiene motor de voz instalado, simplemente no suena, así que el último
 * escalón no es opcional.
 */
export function anunciarHito(seg: number, veces = REPETIR): void {
  if (reproducirClip(claveHito(seg), { veces })) return;
  if (anunciarVoz(textoAviso(seg), { veces })) return;
  avisoDeRespaldo(seg, veces);
}

/**
 * Dispara los avisos del partido en curso y devuelve el hito recién anunciado
 * para pintarlo en pantalla (el aviso que no se oye, al menos se ve).
 *
 * El tick va con requestAnimationFrame y no con el `ahora` del contenedor: un
 * hito perdido es un aviso que no suena, así que el cruce de segundo se mide
 * aquí mismo. Y se mide por CRUCE hacia abajo — si el reloj se reinicia o se
 * ajusta hacia arriba, no suena nada.
 */
export function useAvisosPartido(j: Jornada, sonido: boolean): number | null {
  const [hito, setHito] = useState<number | null>(null);
  const ultimoSeg = useRef<number | null>(null);
  const hitoRef = useRef<number | null>(null);
  const corriendo = j.reloj.corriendo;
  const duracionSeg = j.reglas.duracionSeg;

  const mostrar = useCallback((seg: number) => {
    hitoRef.current = seg;
    setHito(seg);
    window.setTimeout(() => {
      if (hitoRef.current === seg) setHito(null);
    }, DESTELLO_MS);
  }, []);

  useEffect(() => {
    if (!corriendo) {
      // Pausa: el próximo arranque no debe disparar el hito que ya pasó.
      ultimoSeg.current = null;
      return;
    }
    const avisos = hitosQueCaben(duracionSeg);
    let raf = 0;
    function tick() {
      const seg = Math.ceil(restanteMs(j, Date.now()) / 1000);
      const previo = ultimoSeg.current;
      ultimoSeg.current = seg;
      // Primer frame, reinicio o ajuste hacia arriba: solo se anota.
      if (previo != null && seg < previo && sonido) {
        // Hito cruzado entre `previo` y `seg`: si un frame se perdió un
        // segundo (pestaña en segundo plano), el aviso igual sale.
        const cruzado = avisos.find((h) => h < previo && h >= seg);
        if (cruzado != null) {
          anunciarHito(cruzado);
          mostrar(cruzado);
        } else if (seg >= 1 && seg <= CUENTA_DESDE) {
          if (!reproducirClip(claveCuenta(seg))) anunciarVoz(numeroEnPalabras(seg));
        }
        if (seg >= 1 && seg <= BEEP_DESDE) {
          tocarBeep(seg <= 5 ? 0.35 : 0.25, seg <= 5 ? 1500 : 1000);
        }
      }
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [j, corriendo, duracionSeg, sonido, mostrar]);

  return hito;
}
