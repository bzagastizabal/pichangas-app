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

// Hitos candidatos, los mismos que usan los cronometros del club. Se quedan
// solo los que caben en el partido: un aviso de "5 minutos" en un partido de
// 5 minutos nunca sonaria (el reloj arranca EN 300 y el aviso se dispara al
// CRUZAR el segundo hacia abajo).
const HITOS = [300, 180, 120, 60, 30, 10];

export async function crearMarcadorDeJornada(datos: {
  titulo: string;
  nombreLocal: string;
  nombreVisitante: string;
  duracionSeg: number;
  horasExpiracion?: number;
  vozPaqueteId?: string | null;
  colorLocal?: string;
  colorVisitante?: string;
}): Promise<{ marcador?: MarcadorEnlazado; error?: string }> {
  const perfil = await requireAdmin();
  const slug = nuevoSlug();
  const totalSeg = Math.max(30, Math.round(datos.duracionSeg));
  // 72 h: la pichanga se arma el viernes y se juega el domingo.
  const horas = Math.max(1, Math.min(168, datos.horasExpiracion ?? 72));
  const paquete = datos.vozPaqueteId?.trim();
  const voz_paquete_id =
    paquete && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paquete)
      ? paquete
      : null;

  // El color del chaleco pinta el nombre en la pantalla grande. Se valida
  // aqui tambien: la fila la escribe el servidor, no se confia en el cliente.
  const hex = /^#[0-9a-f]{6}$/i;
  const color = (c: string | undefined) => (c && hex.test(c) ? c : '#ffffff');

  const fila: Record<string, unknown> = {
    slug,
    nombre_local: datos.nombreLocal.slice(0, 40) || 'LOCAL',
    nombre_visitante: datos.nombreVisitante.slice(0, 40) || 'VISITANTE',
    color_local: color(datos.colorLocal),
    color_visitante: color(datos.colorVisitante),
    duracion_periodo_seg: totalSeg,
    reloj_restante_ms: totalSeg * 1000,
    shot_duracion_ms: 24000,
    shot_restante_ms: 24000,
    tiene_reloj_periodo: true,
    tiene_shot_clock: false, // la pichanga no usa posesión
    tiene_periodo: false, // ni cuartos: cada partido es uno
    es_cronometro: false,
    titulo: datos.titulo.slice(0, 60) || null,
    // SQL 43: avisos de voz en un marcador de PARTIDO. Es lo que la gente
    // escucha en la cancha ("faltan tres minutos", "treinta segundos", la
    // cuenta final), y hasta ahora solo existia en el modo cronometro.
    tiene_avisos: true,
    avisos_seg: HITOS.filter((s) => s < totalSeg),
    avisos_repetir: 2,
    beep_desde_seg: 15,
    voz_cuenta_desde: 9, // los packs traen c9...c1
    voz_paquete_id,
    expira_en: new Date(Date.now() + horas * 3600 * 1000).toISOString(),
    creado_por: perfil.id,
  };

  const supabase = await createClient();
  let { data, error } = await supabase.from('marcadores').insert(fila).select('id').single();

  // Mismos respaldos que /admin/marcadores: si una migración opcional no corrió,
  // reintenta soltando ese grupo de columnas en vez de fallar.
  const OPCIONALES =
    /tiene_(reloj_periodo|shot_clock|periodo|avisos)|es_cronometro|titulo|avisos_(seg|repetir)|beep_desde_seg|voz_cuenta_desde|voz_paquete_id/;
  const GRUPOS = [
    ['tiene_avisos'], // SQL 43
    ['voz_paquete_id'], // SQL 37
    ['avisos_seg', 'avisos_repetir', 'beep_desde_seg', 'voz_cuenta_desde'], // SQL 36
    ['es_cronometro', 'titulo'], // SQL 35 / 32
    ['tiene_reloj_periodo', 'tiene_shot_clock', 'tiene_periodo'], // SQL 22
  ];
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
