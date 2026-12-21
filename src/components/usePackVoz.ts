// Baja y decodifica los clips de un pack de voz (SQL 37) en el dispositivo que
// va a sonar. La caché de clips vive en audio-marcador (módulo), así que basta
// con que UN componente de la pantalla monte este hook: el resto reproduce con
// `reproducirClip`. Lo usan el visor del marcador y Pichanga Control, que
// anuncia los hitos en el celular del organizador aunque no haya TV enlazada.
'use client';

import { useEffect } from 'react';
import { cargarPaqueteVoz } from '@/lib/audio-marcador';
import { createClient } from '@/lib/supabase/client';
import { urlPublica } from '@/lib/storage';
import { BUCKET_VOCES } from '@/lib/voces';

export function usePackVoz(paqueteId: string | null | undefined): void {
  useEffect(() => {
    const id = paqueteId || null;
    if (!id) {
      // Sin pack: limpia la caché para volver a la voz sintetizada.
      void cargarPaqueteVoz(null, {});
      return;
    }
    let cancelado = false;
    createClient()
      .from('voces_clips')
      .select('clave, path')
      .eq('paquete_id', id)
      .then(({ data }) => {
        if (cancelado || !data) return;
        const urls: Record<string, string> = {};
        for (const c of data as Array<{ clave: string; path: string }>) {
          urls[c.clave] = urlPublica(BUCKET_VOCES, c.path);
        }
        void cargarPaqueteVoz(id, urls);
      });
    return () => {
      cancelado = true;
    };
  }, [paqueteId]);
}
