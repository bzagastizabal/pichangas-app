// src/app/admin/marcadores/[id]/control/page.tsx
// Panel de control del marcador. Protegido por requireAdmin (vía layout admin).
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { baseUrl } from '@/lib/url';
import { nombreMarcador, type Marcador } from '@/lib/types';
import { ControlMarcador } from './ControlMarcador';
import { LinkOperador } from './LinkOperador';
import { CompartirEnlace } from '@/app/admin/CompartirEnlace';

export default async function ControlPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from('marcadores').select('*').eq('id', id).maybeSingle();
  if (!data) notFound();
  const inicial = data as Marcador;
  const base = await baseUrl();

  // Clave del link de operador (SQL 39). Tabla aparte con RLS solo-admin: el
  // visor público nunca la ve. Si la migración no corrió, no hay fila y el
  // bloque simplemente no se muestra.
  const { data: claveRow } = await supabase
    .from('marcador_claves')
    .select('clave')
    .eq('marcador_id', id)
    .maybeSingle();
  const claveOperador = (claveRow as { clave: string } | null)?.clave ?? null;

  return (
    <div className="space-y-4">
      <div>
        <Link href="/admin/marcadores" className="text-sm text-tenue hover:underline">
          ← Marcadores
        </Link>
        <h1 className="text-2xl font-bold">Control: {nombreMarcador(inicial)}</h1>
        <p className="text-xs text-tenue">
          Pantalla pública:{' '}
          <a
            href={`${base}/marcador/${inicial.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-orange-400 hover:underline"
          >
            {base}/marcador/{inicial.slug}
          </a>
        </p>
      </div>
      {inicial.es_cronometro && claveOperador && (
        <LinkOperador
          id={inicial.id}
          url={`${base}/marcador/${inicial.slug}?op=${claveOperador}`}
        />
      )}

      {/* Segundo celular: graba el partido con el marcador sobreimpreso.
          Es solo-lectura, por eso va sin clave de operador. */}
      <div className="rounded-lg border border-borde p-3 space-y-2">
        <p className="text-xs uppercase tracking-widest text-tenue">🎥 Cámara (otro celular)</p>
        <p className="text-xs text-tenue">
          Abre este enlace en el teléfono que va al trípode: graba el partido con
          este marcador encima. El video se queda en ese teléfono.
        </p>
        <CompartirEnlace
          url={`${base}/grabar/${inicial.slug}`}
          etiqueta="Grabar"
          waMensaje={`🎥 Abre este link para grabar: ${base}/grabar/${inicial.slug}`}
        />
      </div>

      <ControlMarcador inicial={inicial} />
    </div>
  );
}
