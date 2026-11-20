// Nivel de potencia del audio del marcador (compresión + saturación del bus
// de voz). Vive en el visor porque el refuerzo lo necesita el equipo que
// SUENA, y se guarda por dispositivo (localStorage): un parlante grande no
// pide lo mismo que el altavoz de un celular.
'use client';

import { useSyncExternalStore } from 'react';
import {
  POTENCIA_DEFAULT,
  nivelPotencia,
  probarAviso,
  setPotencia,
  suscribirPotencia,
  type NivelPotencia,
} from '@/lib/audio-marcador';

const ETIQUETAS: Record<NivelPotencia, { icono: string; texto: string; ayuda: string }> = {
  1: { icono: '🔈', texto: 'Normal', ayuda: 'Sin refuerzo' },
  2: { icono: '🔊', texto: 'Alto', ayuda: 'Refuerzo para cancha con música (+7 dB)' },
  3: { icono: '📢', texto: 'Máximo', ayuda: 'Refuerzo máximo, suena a megáfono (+9 dB)' },
};

const SIGUIENTE: Record<NivelPotencia, NivelPotencia> = { 1: 2, 2: 3, 3: 1 };

// En el servidor no hay localStorage: se asume el default y el cliente
// corrige en el primer render sin romper la hidratación.
const nivelServidor = () => POTENCIA_DEFAULT;

export function BotonPotencia({ compacto = false }: { compacto?: boolean }) {
  const nivel = useSyncExternalStore(suscribirPotencia, nivelPotencia, nivelServidor);

  function cambiar() {
    setPotencia(SIGUIENTE[nivel]);
    // Suena el aviso real (clip del pack si hay) para poder compararlo contra
    // la música que esté puesta en ese momento.
    probarAviso();
  }

  const e = ETIQUETAS[nivel];
  return (
    <button
      type="button"
      onClick={cambiar}
      title={`Volumen de los avisos: ${e.texto} — ${e.ayuda}. Toca para cambiar.`}
      aria-label={`Volumen de los avisos: ${e.texto}. Toca para cambiar`}
      className={`inline-flex items-center gap-1 rounded-full px-3 h-9 text-xs ring-1 transition ${
        nivel === 1
          ? 'bg-white/5 ring-white/15 text-zinc-300 hover:bg-white/10'
          : 'bg-orange-600/20 ring-orange-400/50 text-orange-100 hover:bg-orange-600/30'
      }`}
    >
      <span>{e.icono}</span>
      {!compacto && <span>{e.texto}</span>}
    </button>
  );
}
