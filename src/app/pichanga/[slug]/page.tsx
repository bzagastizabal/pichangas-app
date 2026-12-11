// Vista PÚBLICA de una jornada: el enlace que se manda al grupo. Solo lectura,
// sin sesión, y se actualiza sola (Realtime) mientras el organizador registra
// resultados desde /pichanga-control.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { normalizarJornada } from '@/lib/pichanga-control/almacen';
import type { Jornada } from '@/lib/pichanga-control/tipos';
import { VistaPublica } from './VistaPublica';

type Fila = {
  id: string;
  slug: string;
  nombre: string;
  estado: unknown;
  actualizada_ms: number;
  rev: number;
  marcador_id: string | null;
};

async function traer(slug: string): Promise<Jornada | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('pichanga_jornadas')
    .select('id, slug, nombre, estado, actualizada_ms, rev, marcador_id')
    .eq('slug', slug)
    .maybeSingle();
  if (error || !data) return null;
  const fila = data as Fila;
  const base = normalizarJornada(fila.estado);
  if (!base) return null;
  return {
    ...base,
    id: fila.id,
    slug: fila.slug,
    nombre: fila.nombre,
    marcadorId: fila.marcador_id ?? base.marcadorId,
    actualizadaMs: fila.actualizada_ms,
    subidaMs: fila.actualizada_ms,
    revRemota: fila.rev,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const j = await traer(slug);
  if (!j) return { title: 'Pichanga no encontrada · CMT BasketBall Club' };
  const enCancha = j.cancha
    ? `${j.equipos.find((e) => e.id === j.cancha?.localId)?.nombre ?? ''} vs ${
        j.equipos.find((e) => e.id === j.cancha?.visitanteId)?.nombre ?? ''
      }`
    : 'Por empezar';
  return {
    title: `🏀 ${j.nombre} · Pichanga en vivo`,
    description: `${enCancha} · Partido ${j.historial.length + 1} · ${j.equipos.length} equipos. Mira quién juega, quién sigue y la cola de espera.`,
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const jornada = await traer(slug);
  if (!jornada) notFound();
  return <VistaPublica inicial={jornada} />;
}
