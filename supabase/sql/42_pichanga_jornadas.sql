-- SQL 42 — Jornadas de Pichanga Control en base.
--
-- Hasta ahora la jornada vivia solo en el localStorage del dispositivo que la
-- operaba: si se perdia el navegador, se perdia el domingo, y nadie mas podia
-- verla. Esta tabla le da respaldo, historico y un enlace publico.
--
-- Por que `estado jsonb` y no un modelo relacional de equipos/partidos:
--   * El motor (src/lib/pichanga-control/motor.ts) ya trabaja con un estado
--     JSON puro y lo valida al leer (almacen.ts `normalizar`). Guardarlo tal
--     cual evita una capa de mapeo que no compra nada: nadie consulta los
--     partidos por SQL, se leen siempre completos para pintar el tablero.
--   * Las columnas que SI se promueven fuera del JSON son las que hacen falta
--     para listar, filtrar y aplicar RLS (slug, nombre, iniciada, cerrada...).
--
-- RLS: lectura publica (el enlace que se comparte a los jugadores), escritura
-- solo administradores. Mismo criterio que `marcadores`.

create table if not exists public.pichanga_jornadas (
  -- El id lo pone el cliente (la jornada nace en el navegador y puede operarse
  -- sin red): por eso es text y no un uuid con default del servidor. Asi el id
  -- local y el remoto son el mismo y sincronizar no necesita remapear nada.
  id text primary key check (length(id) between 4 and 64),
  slug text unique not null,

  nombre text not null default 'Jornada',
  modalidad text not null default 'inteligente',
  iniciada boolean not null default false,
  cerrada boolean not null default false,
  es_demo boolean not null default false,

  -- Estado completo tal como lo serializa el motor (equipos, historial,
  -- cancha, cola, retorno, esperas...). Ver type `Jornada` en tipos.ts.
  estado jsonb not null,

  -- Marcador enlazado para proyectar en la TV (nombres, puntos y reloj).
  -- on delete set null: si el marcador expira y se borra, la jornada sigue.
  marcador_id uuid references public.marcadores(id) on delete set null,

  -- Reloj de pared del cliente: el motor razona en epoch ms y la sincronia
  -- compara contra lo ultimo que se subio.
  creada_ms bigint not null,
  actualizada_ms bigint not null,

  -- Sube en cada UPDATE (mismo truco que marcadores, SQL 38): el cliente
  -- descarta payloads de Realtime mas viejos que el que ya tiene.
  rev bigint not null default 0,

  creado_por uuid not null references public.perfiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pichanga_jornadas_creado_por_idx
  on public.pichanga_jornadas (creado_por, creada_ms desc);

create or replace function public.pichanga_jornadas_bump_rev() returns trigger
language plpgsql as $$
begin
  new.rev := coalesce(old.rev, 0) + 1;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_pichanga_jornadas_rev on public.pichanga_jornadas;
create trigger trg_pichanga_jornadas_rev
  before update on public.pichanga_jornadas
  for each row execute function public.pichanga_jornadas_bump_rev();

alter table public.pichanga_jornadas enable row level security;

drop policy if exists "pichanga_jornadas_read" on public.pichanga_jornadas;
create policy "pichanga_jornadas_read" on public.pichanga_jornadas
  for select to anon, authenticated using (true);

drop policy if exists "pichanga_jornadas_admin" on public.pichanga_jornadas;
create policy "pichanga_jornadas_admin" on public.pichanga_jornadas
  for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

grant select on public.pichanga_jornadas to anon, authenticated;
grant insert, update, delete on public.pichanga_jornadas to authenticated;

-- Realtime: la vista publica /pichanga/<slug> se actualiza sola mientras el
-- organizador registra resultados.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'pichanga_jornadas'
    ) then
      alter publication supabase_realtime add table public.pichanga_jornadas;
    end if;
  end if;
end $$;
