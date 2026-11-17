// src/app/grabar/[slug]/page.tsx
// Página de la cámara: un segundo teléfono graba el partido con el marcador
// sobreimpreso. Es PÚBLICA y de solo lectura — no toca el marcador, solo lo
// mira (el control vive en el otro celular), así que no pide sesión ni clave
// de operador. El video nunca sale del teléfono que graba.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { nombreMarcador, type Marcador } from '@/lib/types';
import { GrabadorCamara } from './GrabadorCamara';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const supabase = await createClient();
  const { data } = await supabase
    .from('marcadores')
    .select('nombre_local, nombre_visitante, es_cronometro, titulo, duracion_periodo_seg')
    .eq('slug', slug)
    .maybeSingle();
  const nombre = data ? nombreMarcador(data) : 'Marcador';
  return {
    title: `🎥 Grabar · ${nombre}`,
    description: 'Cámara con el marcador sobreimpreso — CMT BasketBall Club.',
    robots: { index: false, follow: false },
  };
}

export default async function GrabarPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from('marcadores').select('*').eq('slug', slug).maybeSingle();
  if (!data) notFound();
  const m = data as Marcador;

  const ahora = Date.now();
  if (new Date(m.expira_en).getTime() < ahora) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-black text-white">
        <div className="space-y-3 text-center">
          <p className="text-6xl">⏱️</p>
          <p className="text-2xl">Este marcador expiró.</p>
          <p className="text-sm text-zinc-400">Pídele al admin uno nuevo.</p>
        </div>
      </div>
    );
  }

  return <GrabadorCamara inicial={m} />;
}
