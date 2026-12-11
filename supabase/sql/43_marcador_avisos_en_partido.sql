-- SQL 43 — Los avisos de voz dejan de ser exclusivos del modo cronometro.
--
-- El visor disparaba los hitos ("faltan tres minutos", "treinta segundos",
-- la cuenta final) dentro de un `if (m.es_cronometro)`, asi que un marcador
-- de PARTIDO -- nombres, puntos y reloj, que es lo que usa Pichanga Control
-- para proyectar -- llegaba a cero en silencio. Los avisos son justo lo que
-- la gente escucha en la cancha, asi que ahora son una propiedad aparte.
--
-- Por que una columna nueva y no abrir el `if` para todos: los marcadores de
-- partido que ya existen traen `avisos_seg` con el default, y abrirlo de
-- golpe los haria hablar en mitad de un partido sin que nadie lo pidiera.
-- `tiene_avisos` lo hace explicito y deja el comportamiento actual intacto.

alter table public.marcadores
  add column if not exists tiene_avisos boolean not null default false;

comment on column public.marcadores.tiene_avisos is
  'Dispara los avisos de voz (hitos, cuenta regresiva, beeps). Todos los cronometros lo tienen; un marcador de partido solo si se pide.';

-- Los cronometros existentes conservan lo que ya hacian.
update public.marcadores
   set tiene_avisos = true
 where es_cronometro and not tiene_avisos;
