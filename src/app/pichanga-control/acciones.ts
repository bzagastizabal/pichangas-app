// src/app/pichanga-control/acciones.ts
// Enlace de una jornada con el módulo Marcadores: crea el marcador que se
// proyecta en la TV. Va por Server Action porque el insert necesita el perfil
// del admin (`creado_por`) y es una operación puntual (una vez por jornada);
// los cambios de nombres/puntos/reloj sí van directo desde el navegador, igual
// que en el panel del marcador, para que no haya salto a Next en cada toque.
'use server';

import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/auth';

export type MarcadorEnlazado = { id: string; slug: string };

function nuevoSlug(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
}

export async function crearMarcadorDeJornada(datos: {
  titulo: string;
  nombreLocal: string;
  nombreVisitante: string;
  duracionSeg: number;
  horasExpiracion?: number;
}): Promise<{ marcador?: MarcadorEnlazado; error?: string }> {
  const perfil = await requireAdmin();
  const slug = nuevoSlug();
  const totalSeg = Math.max(30, Math.round(datos.duracionSeg));
  const horas = Math.max(1, Math.min(168, datos.horasExpiracion ?? 24));

  const fila: Record<string, unknown> = {
    slug,
    nombre_local: datos.nombreLocal.slice(0, 40) || 'LOCAL',
    nombre_visitante: datos.nombreVisitante.slice(0, 40) || 'VISITANTE',
    duracion_periodo_seg: totalSeg,
    reloj_restante_ms: totalSeg * 1000,
    shot_duracion_ms: 24000,
    shot_restante_ms: 24000,
    tiene_reloj_periodo: true,
    tiene_shot_clock: false, // la pichanga no usa posesión
    tiene_periodo: false, // ni cuartos: cada partido es uno
    es_cronometro: false,
    titulo: datos.titulo.slice(0, 60) || null,
    expira_en: new Date(Date.now() + horas * 3600 * 1000).toISOString(),
    creado_por: perfil.id,
  };

  const supabase = await createClient();
  let { data, error } = await supabase.from('marcadores').insert(fila).select('id').single();

  // Mismos respaldos que /admin/marcadores: si una migración opcional no corrió,
  // reintenta soltando ese grupo de columnas en vez de fallar.
  const OPCIONALES = /tiene_(reloj_periodo|shot_clock|periodo)|es_cronometro|titulo/;
  const GRUPOS = [['es_cronometro', 'titulo'], ['tiene_reloj_periodo', 'tiene_shot_clock', 'tiene_periodo']];
  const intento = { ...fila };
  for (const grupo of GRUPOS) {
    if (!error || !OPCIONALES.test(error.message)) break;
    for (const k of grupo) delete intento[k];
    const r = await supabase.from('marcadores').insert(intento).select('id').single();
    data = r.data;
    error = r.error;
  }

  if (error || !data) {
    const msg = error?.message ?? '';
    const pista = /gen_random_bytes/.test(msg)
      ? ' — falta correr supabase/sql/41_fix_clave_operador.sql'
      : '';
    return { error: 'No se pudo crear el marcador: ' + msg + pista };
  }
  return { marcador: { id: (data as { id: string }).id, slug } };
}
