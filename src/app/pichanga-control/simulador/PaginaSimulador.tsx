// Laboratorio aparte: aquí se prueban modalidades, número de equipos y
// probabilidad de empate sin tocar nada de la jornada real. Lo único que
// escribe es una jornada marcada como DEMO, y solo si se pide a propósito.
'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PanelSimulador } from '../PanelSimulador';
import { usePichanga } from '../usePichanga';

export function PaginaSimulador() {
  const router = useRouter();
  // perfilId null: el simulador nunca sube nada a la nube. Lee la jornada
  // activa solo para ofrecer "usar mis equipos".
  const { jornada, importar } = usePichanga(null);

  return (
    <div className="min-h-screen bg-[#060d1c] bg-[radial-gradient(ellipse_at_top,#132a52_0%,#070e1e_55%,#04080f_100%)] text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#070e1e]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
          <Link href="/pichanga-control" className="flex shrink-0 items-center gap-2" title="Volver al tablero">
            <Image src="/cmt_insignia.png" alt="CMT" width={1500} height={1500} className="h-8 w-8" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-[family-name:var(--font-orbitron)] text-sm font-black uppercase tracking-wider text-orange-400">
              Simulador 🧪
            </h1>
            <p className="truncate text-[11px] text-zinc-400">
              Jornadas de mentira para decidir las de verdad
            </p>
          </div>
          <Link
            href="/pichanga-control"
            className="shrink-0 rounded-xl bg-white/5 px-3 py-2 text-xs font-semibold ring-1 ring-white/15"
          >
            ← Al tablero
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4">
        <p className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-400">
          Nada de lo que pase aquí afecta a la jornada en curso. Si abres una simulación como
          demostración, entra marcada <b className="text-amber-300">DEMO</b>, no se sube a la nube
          y no aparece en el enlace del grupo.
        </p>
        <PanelSimulador
          j={jornada}
          onCargar={(demo) => {
            importar(demo);
            router.push('/pichanga-control');
          }}
        />
      </main>
    </div>
  );
}
