// Piezas visuales compartidas por la vista de Pichanga Control. Paleta: azul
// marino de fondo, naranja para el local, celeste para el visitante, blanco
// para los datos. Tipografía Orbitron (ya cargada en el layout) para números.
'use client';

import {
  COLORES_EQUIPO,
  colorEquipo,
  type ColorEquipoId,
} from '@/lib/pichanga-control/tipos';

export type Tono = 'naranja' | 'cielo' | 'ambar' | 'rojo' | 'verde' | 'zinc' | 'violeta';

const TONOS: Record<Tono, string> = {
  naranja: 'bg-orange-600/20 ring-orange-400/50 text-orange-100',
  cielo: 'bg-sky-500/20 ring-sky-400/50 text-sky-100',
  ambar: 'bg-amber-400/15 ring-amber-300/50 text-amber-100',
  rojo: 'bg-red-500/20 ring-red-400/50 text-red-100',
  verde: 'bg-emerald-500/20 ring-emerald-400/50 text-emerald-100',
  violeta: 'bg-violet-500/20 ring-violet-400/50 text-violet-100',
  zinc: 'bg-white/5 ring-white/15 text-zinc-300',
};

/** "1 partido" / "2 partidos": el plural a mano se nota en una vista pública. */
export function plural(n: number, singular: string, plural_?: string): string {
  return `${n} ${n === 1 ? singular : (plural_ ?? singular + 's')}`;
}

/**
 * Punto del color del chaleco. En la cancha los equipos se reconocen por el
 * color antes que por el nombre, asi que acompana al nombre en toda la vista.
 */
export function PuntoColor({
  color,
  tam = 'normal',
}: {
  color: string | null | undefined;
  tam?: 'chico' | 'normal' | 'grande';
}) {
  const c = colorEquipo(color);
  const medida =
    tam === 'grande' ? 'h-4 w-4' : tam === 'chico' ? 'h-2 w-2' : 'h-2.5 w-2.5';
  return (
    <span
      title={c.nombre}
      aria-label={`Color ${c.nombre}`}
      className={`inline-block shrink-0 rounded-full ring-1 ring-black/40 ${medida} ${c.punto}`}
    />
  );
}

/** Selector de los 10 colores de la bolsa de chalecos. */
export function SelectorColor({
  valor,
  onElegir,
  usados,
  // Prefijo de la etiqueta accesible. Sin esto los dos selectores de la
  // pantalla (el del proximo equipo y el de uno ya anotado) se llaman igual.
  para = 'Chaleco',
}: {
  valor: string;
  onElegir: (c: ColorEquipoId) => void;
  usados?: Set<string>;
  para?: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {COLORES_EQUIPO.map((c) => {
        const activo = c.id === valor;
        const ocupado = !activo && usados?.has(c.id);
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => onElegir(c.id)}
            title={ocupado ? `${c.nombre} (ya lo usa otro equipo)` : c.nombre}
            aria-label={`${para}: ${c.nombre}`}
            aria-pressed={activo}
            className={`h-7 w-7 rounded-full ring-2 transition ${c.punto} ${
              activo ? `${c.borde} scale-110` : 'ring-black/40 hover:scale-105'
            } ${ocupado ? 'opacity-35' : ''}`}
          />
        );
      })}
    </div>
  );
}

export function Chip({
  tono = 'zinc',
  children,
  titulo,
}: {
  tono?: Tono;
  children: React.ReactNode;
  titulo?: string;
}) {
  return (
    <span
      title={titulo}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-5 ring-1 ${TONOS[tono]}`}
    >
      {children}
    </span>
  );
}

export function Panel({
  titulo,
  icono,
  extra,
  children,
  className = '',
}: {
  titulo?: string;
  icono?: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-white/10 bg-[#0d1a33]/70 p-4 shadow-lg shadow-black/30 ${className}`}
    >
      {(titulo || extra) && (
        <header className="mb-3 flex items-center gap-2">
          {titulo && (
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-200/70">
              {icono && <span className="mr-1">{icono}</span>}
              {titulo}
            </h2>
          )}
          <div className="ml-auto flex items-center gap-2">{extra}</div>
        </header>
      )}
      {children}
    </section>
  );
}

/** Botón táctil grande: los domingos se opera con el pulgar y sol en la cara. */
export function BotonTactil({
  children,
  onClick,
  tono = 'zinc',
  disabled,
  titulo,
  className = '',
  tipo = 'button',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  tono?: Tono | 'solido-naranja' | 'solido-cielo' | 'solido-ambar';
  disabled?: boolean;
  titulo?: string;
  className?: string;
  tipo?: 'button' | 'submit';
}) {
  const estilos: Record<string, string> = {
    ...TONOS,
    'solido-naranja': 'bg-orange-600 text-white ring-orange-400/60 hover:bg-orange-500',
    'solido-cielo': 'bg-sky-600 text-white ring-sky-400/60 hover:bg-sky-500',
    'solido-ambar': 'bg-amber-500 text-black ring-amber-300/60 hover:bg-amber-400',
  };
  return (
    <button
      type={tipo}
      onClick={onClick}
      disabled={disabled}
      title={titulo}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold ring-1 transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 ${estilos[tono]} ${className}`}
    >
      {children}
    </button>
  );
}

/** Aviso de conflicto entre reglas: el requisito 13 pide explicarlo, no ocultarlo. */
export function Avisos({ conflictos, reglas }: { conflictos: string[]; reglas?: string[] }) {
  if (conflictos.length === 0 && !reglas?.length) return null;
  return (
    <div className="space-y-2">
      {conflictos.map((c, i) => (
        <p
          key={`c${i}`}
          className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-100"
        >
          ⚠️ {c}
        </p>
      ))}
      {reglas && reglas.length > 0 && (
        <ul className="space-y-1 text-[11px] text-zinc-400">
          {reglas.map((r, i) => (
            <li key={`r${i}`}>· {r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Vacio({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-center text-sm text-zinc-500">{children}</p>;
}
