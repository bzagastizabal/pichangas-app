// Packs de voz + las claves que cada uno tiene subidas (SQL 37). Lo usan el
// form de alta y <AvisosCronometro/>, que corren en el panel admin y también
// en el dock del visor; la lectura es pública por RLS, así que funciona en
// las dos.
'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export type PaqueteMin = { id: string; nombre: string };

export function usePaquetesVoz(): {
  paquetes: PaqueteMin[];
  clavesDe: (paqueteId: string) => string[];
} {
  const [paquetes, setPaquetes] = useState<PaqueteMin[]>([]);
  const [claves, setClaves] = useState<Record<string, string[]>>({});

  useEffect(() => {
    const supabase = createClient();
    let vivo = true;
    void (async () => {
      const [ps, cs] = await Promise.all([
        supabase.from('voces_paquetes').select('id, nombre').order('nombre'),
        supabase.from('voces_clips').select('paquete_id, clave'),
      ]);
      if (!vivo) return;
      setPaquetes((ps.data as PaqueteMin[] | null) ?? []);
      const mapa: Record<string, string[]> = {};
      for (const c of (cs.data as Array<{ paquete_id: string; clave: string }> | null) ?? []) {
        (mapa[c.paquete_id] ??= []).push(c.clave);
      }
      setClaves(mapa);
    })();
    return () => {
      vivo = false;
    };
  }, []);

  return { paquetes, clavesDe: (id: string) => claves[id] ?? [] };
}
