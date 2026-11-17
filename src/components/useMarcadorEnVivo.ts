// src/components/useMarcadorEnVivo.ts
// Suscripción SOLO-LECTURA al estado de un marcador: `postgres_changes` como
// fuente de verdad + el canal broadcast "fast" para ver el cambio ~200 ms
// antes de que llegue por la DB.
//
// Es el mismo par de canales que arma el visor, pero sin la mitad emisora
// (el visor guarda el canal fast en un ref para publicar los toques del dock).
// Lo consume la página de grabación, que mira el marcador y nunca lo toca.
'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { aplicarEventoFast, canalFast, type EventoFast } from '@/lib/marcador-broadcast';
import { masNuevo } from '@/lib/marcador-acciones';
import type { Marcador } from '@/lib/types';

export function useMarcadorEnVivo(inicial: Marcador): Marcador {
  const [m, setM] = useState<Marcador>(inicial);

  useEffect(() => {
    const supabase = createClient();
    const chDb = supabase
      .channel(`grabar:${inicial.id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'marcadores', filter: `id=eq.${inicial.id}` },
        // `rev` sube en cada UPDATE (SQL 38): descarta payloads atrasados.
        (payload) =>
          setM((prev) => {
            const nuevo = payload.new as Marcador;
            return masNuevo(prev, nuevo) ? nuevo : prev;
          }),
      )
      .subscribe();

    const chFast = supabase
      .channel(canalFast(inicial.id))
      .on('broadcast', { event: 'ev' }, ({ payload }) => {
        setM((prev) => aplicarEventoFast(prev, payload as EventoFast));
      })
      .subscribe();

    return () => {
      supabase.removeChannel(chDb);
      supabase.removeChannel(chFast);
    };
  }, [inicial.id]);

  return m;
}
