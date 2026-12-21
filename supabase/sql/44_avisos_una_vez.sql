-- SQL 44 — Cada aviso se dice UNA vez, no dos.
--
-- `avisos_repetir` nacio en 2 (SQL 36) porque en la cancha hay eco y griterio.
-- En uso real molesta: el aviso de 30 s todavia esta sonando cuando quedan 20,
-- y los clips de los packs duran lo suyo, asi que la segunda pasada se monta
-- sobre el juego y suena a tartamudeo. El default pasa a 1 y el que quiera dos
-- lo sube desde el panel de avisos del marcador (sigue aceptando 1-3).

alter table public.marcadores
  alter column avisos_repetir set default 1;

-- Los marcadores que ya existen (incluida la pichanga del domingo) quedan en 1.
update public.marcadores
   set avisos_repetir = 1
 where avisos_repetir <> 1;
