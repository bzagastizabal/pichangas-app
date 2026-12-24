# Proyecto: Plataforma de Gestión de Pichangas 🏀

Contexto para Claude Code. Este archivo resume las decisiones de arquitectura
y el estado del proyecto. Léelo antes de proponer o escribir código.

## Qué es
Plataforma web/móvil para organizar "pichangas" (partidos informales de
básquet) de un grupo cerrado, hoy coordinado por WhatsApp. Automatiza la
inscripción y la validación de pagos (Yape/Plin/banco) para eliminar la
gestión manual.

## Stack tecnológico (ya decidido — no cambiar sin justificación)
- **Frontend + Backend:** Next.js (App Router, TypeScript, Tailwind), un solo proyecto.
- **Base de datos + Auth + Storage:** Supabase (PostgreSQL).
- **Despliegue:** Vercel (plan Hobby gratuito).
- **Tareas programadas:** pg_cron / Edge Functions de Supabase (para expiración de cupos).
- Objetivo de costo: ~$0/mes en pruebas. Prioridades: 1) bajo costo, 2) lanzar rápido, 3) escalable.

## Decisiones de diseño clave (importantes)
- La tabla central se llama **`eventos`** (no `pichangas`) con campo `tipo_deporte`,
  para escalar a otros deportes. La UI muestra "pichanga".
- **`inscripciones` y `pagos` son tablas SEPARADAS.** Una inscripción es "reservé
  cupo"; un pago es "subí comprobante". Esto permite tener morosos (inscritos sin pago).
- **Validación de pagos: MANUAL.** El admin aprueba el comprobante con un clic.
- **Regla "el que paga primero gana el cupo":** el orden se decide por
  `pagos.fecha_subida` (cuándo el usuario subió la captura), NUNCA por
  `fecha_validacion` (cuándo el admin aprobó). El admin solo certifica que el
  comprobante es real; el sistema decide a quién le toca el cupo.
- **Retención de comprobantes:** la IMAGEN se borra a los ~60 días (cron), pero el
  REGISTRO del pago en la tabla `pagos` queda para siempre (historial financiero).
  Campos: `fecha_borrado_comprobante`, `comprobante_eliminado`, `url_comprobante` (NULL tras borrar).

## Modelo de datos (ya creado en Supabase)
Tablas: `perfiles` (1-a-1 con auth.users vía trigger on_auth_user_created),
`sedes`, `arbitros`, `eventos`, `inscripciones`, `pagos`.
- `perfiles.rol` ENUM: 'participante' | 'administrador'. Función `es_admin()` para RLS.
- `sedes` y `arbitros` tienen `precio_por_hora`. (arbitros conserva `tarifa_partido` opcional.)
- `eventos`: sede_id, arbitro_id, admin_id, fecha_hora_evento, fecha_hora_limite_pago,
  duracion_horas (pasos de media hora), cupos_totales, minimo_requerido, costo_sede,
  costo_arbitraje, porcentaje_ganancia, costo_por_participante (calculado),
  slug_inscripcion (UNIQUE, para enlace directo).
  Al crear, costo_sede/costo_arbitraje se importan como precio_por_hora*duracion_horas (editables).
- `inscripciones.estado` ENUM: 'pendiente' | 'confirmado' | 'lista_espera' | 'expirado' | 'liberado'.
- `pagos.estado` ENUM: 'en_revision' | 'aprobado' | 'rechazado'. metodo: 'yape'|'plin'|'banco'.
- **Row Level Security ACTIVO en todas las tablas.** Participante ve solo lo suyo;
  admin (es_admin()) ve y gestiona todo. Las políticas ya están creadas.

## Cálculo de costo por participante
costo_por_participante = (costo_sede + costo_arbitraje) * (1 + porcentaje_ganancia/100) / cupos_totales
(Se divide entre cupos TOTALES, asumiendo que el evento se llena. minimo_requerido
decide si la pichanga se realiza o se cancela.)

## Lógica de cupos (a implementar con transacciones FOR UPDATE)
- Inscribirse: contar (pendiente+confirmado); si hay espacio -> 'pendiente', si no -> 'lista_espera'.
- Aprobar pago: si no hay cupo confirmado, desplazar a un 'pendiente' cuyo comprobante
  sea más nuevo (o no tenga) que el que paga. Notificar al desplazado ('liberado').
- Cron de expiración (~cada 5 min): 'pendiente' vencidos -> 'expirado', y promover
  al primero de 'lista_espera' dándole nueva ventana de pago.
- TODA transición que afecte disponibilidad va en transacción con FOR UPDATE sobre el evento.

## Estado actual del proyecto
- [HECHO] Esquema SQL corrido en Supabase (tablas + trigger + RLS + índices).
- [HECHO] Proyecto Next.js creado con @supabase/supabase-js y @supabase/ssr.
- [HECHO] Conexión Supabase: src/lib/supabase/client.ts y server.ts.
- [HECHO] Registro (/registro), Login (/login), Dashboard protegido (/dashboard).
- [HECHO] src/proxy.ts refresca la sesión (antes middleware.ts; renombrado por la deprecación middleware->proxy de Next 16).
- [HECHO] Login verificado: el dashboard muestra nombre y rol del usuario.
- [HECHO] CRUD de sedes y arbitros: panel admin en /admin (layout protegido solo-admin,
  Server Actions con doble barrera requireAdmin()+RLS, soft-delete via `activo` + borrado).
  Helpers: src/lib/auth.ts (getSesion/requireAdmin) y src/lib/types.ts.
- [HECHO] Fase 2: CRUD de eventos en /admin/eventos (cálculo de costo en vivo, duración en
  pasos de media hora, costos importados de precio_por_hora*duración editables, slug autogenerado).
- [HECHO] Fase 2: precio_por_hora en sedes y árbitros. SQL: supabase/sql/03_precios_por_hora.sql.
- [HECHO] Fase 2: inscripción pública /inscribir/[slug] con RPC atómica public.inscribirse()
  (SELECT FOR UPDATE). SQL: supabase/sql/02_inscripcion_rpc.sql. Verificado sin sobreventa
  con 6 inscripciones concurrentes. login/registro respetan ?next=.
- [HECHO] Fase 2: subida de comprobante a Storage. Bucket privado `comprobantes` (creado),
  form en /inscribir/[slug] que sube el archivo bajo {uid}/ y registra el pago (en_revision).
  SQL de políticas: supabase/sql/04_storage_comprobantes.sql.
- [HECHO] Fase 2: panel de aprobación de pagos en /admin/pagos (ver comprobante por URL
  firmada, aprobar/rechazar). RPCs atómicas aprobar_pago()/rechazar_pago() con es_admin().
  SQL: supabase/sql/05_aprobacion_pagos.sql. Verificado: aprobar confirma la inscripción;
  rechazar deja pendiente; participante no puede aprobar.

## Roadmap (plan de fases)
- **Fase 1 (COMPLETA):** Auth + roles + RLS + CRUD de `sedes` y `arbitros` (panel /admin).
- **Fase 2 (COMPLETA):** Eventos (cálculo de costo + slug), página pública de inscripción con
  RPC atómica `inscribirse()` (SELECT FOR UPDATE), subida de comprobante a Storage (`comprobantes`)
  y panel de aprobación de pagos del admin. SQL: 02, 04, 05.
- **Fase 3 (COMPLETA):** Lógica de cupos atómica.
  - `aprobar_pago()` aplica "el que paga primero gana": un lista_espera que paga desplaza a un
    pendiente con comprobante más nuevo (o sin pagar) → 'liberado'.
  - `expirar_y_promover()` (pg_cron cada 5 min): expira pendientes vencidos sin pago y promueve
    lista_espera a pendiente con nueva ventana.
  - Notificaciones in-app (tabla `notificaciones`): promovido/liberado/expirado/confirmado.
  - La lista de espera puede pagar (compite por cupo). SQL: 06, 07.
  - **SQL 26 — modo_cupos por evento**: `inmediato` (clásico, default) o `tras_limite`. En
    `tras_limite` el `aprobar_pago` antes de la fecha límite aprueba el pago pero no desplaza;
    después del límite solo desplaza morosos (pendientes sin pago aprobado). El
    `expirar_y_promover` mejora para promover un lista_espera con pago aprobado directo a
    'confirmado'. Selector en `EventoForm` con radios + tooltip.
- **Fase 4 (COMPLETA):** Módulo financiero `/admin/finanzas`. Consolidado con filtro por rango
  de fechas (ingresos/egresos/ganancia/morosos) y detalle por evento `/admin/finanzas/[id]`
  con lista de inscritos y morosos. Ingresos = pagos aprobados; egresos base = costo_sede +
  costo_arbitraje; moroso = pendiente sin pago tras `eventoYaTermino`.
- **Fase 5 (COMPLETA):** Gestión avanzada de usuarios y branding.
  - Admin crea jugadores (`/admin/jugadores`) con email sintético `{dni}@jugador.cmt` cuando no
    tienen correo. Login por DNI (resuelve correo en server action `emailPorDni`). Reiniciar
    contraseña al DNI por defecto. Edición/baja de jugador con preservación de contraseña en
    update. Categorías (LIBRE/M40/Damas/etc.) asignables al evento y al perfil (`perfil_categorias`).
  - Cambiar contraseña en `/cuenta/clave`. Próximas pichangas en /dashboard con filtro por
    categoría. Notificaciones in-app.
  - **Branding CMT BasketBall Club — Clorinda Matto de Turner**: metadata con OG image
    `/og-image.jpg`, fuente Geist, AdminShell con sidebar (Operación / Finanzas / Configuración),
    `<MarcaClub/>` bajo cada logo, `<BannerMarchaBlanca/>`, tema oscuro permanente, BotonAyuda
    flotante con ContactosStaff. Tabla `staff` con `es_default` + contacto público vs logueado
    (`/api/staff` con RLS). `publicaciones` con bucket público (compresión cliente a WebP).
  - Links de pago expirables via JWT-style HMAC (`lib/token-pago.ts`) — no se persiste en BD.
  - Email transaccional con Resend (`lib/email.ts`, plantilla `correoHtml` + Google Calendar).
  - Recordatorios por hora con pg_cron + pg_net hitting `/api/recordatorios?horas=N`.
- **Fase 6 (COMPLETA):** Tarifa de árbitro por tramos + multi-árbitro + UX de eventos.
  - 1 h y 2 h con tarifa FIJA (`tarifa_1h`/`tarifa_2h`); 3 h o más se cobra POR HORA =
    `precio_por_hora × duración` (40 → 3 h=120, 4 h=160). `tarifa_3h`/`tarifa_mas` de SQL 18
    quedaron obsoletas y ya no se usan. `costoArbitroTramo()` en lib/types.
  - VARIOS árbitros por evento (tabla puente `evento_arbitros`); `costo_arbitraje` = suma de
    `costoArbitroTramo()` de los elegidos. SQL: 18.
  - `costo_por_participante` se redondea HACIA ARRIBA a soles enteros (Math.ceil); el excedente
    suma a la ganancia. El form muestra desglose egresos / recaudación / ganancia.
  - Un evento ya realizado (`eventoYaTermino`) NO se edita (barrera en server action + redirect
    en /editar + UI "Realizado solo lectura"); se COPIA con `/admin/eventos/nueva?desde=<id>`
    (clona config y árbitros, sin participantes ni fechas).
- **Fase 7 (COMPLETA):** Módulo de **movimientos** financieros (donaciones, premios, aportes,
  saldos, compras, gastos, pagos, reembolsos). Cada movimiento exige sustento (archivo en
  bucket privado `sustentos`) y aprobación de admin. Estados pendiente/aprobado/rechazado;
  solo los aprobados cuentan. RPCs `aprobar_movimiento()` / `rechazar_movimiento()`. SQL: 19.
  `evento_id` es opcional: INDEPENDIENTE (donación general, gasto de la org) o vinculado al
  evento. `/admin/finanzas/[id]` los suma al balance del evento (cuotas + extras vs sede +
  arbitraje + extras); en el global, los vinculados pertenecen a su evento y los SIN evento
  aparecen como "Movimientos independientes" (sin doble conteo).
- **Fase 8 (COMPLETA):** Recomendaciones del piloto. SQL 20: `fecha_nacimiento` + `nacionalidad`
  en perfiles, `edad_min`/`edad_max` en categorias, `foto_url` en staff (bucket público
  `staff_fotos`).
  - `/registro`, alta admin y edición admin capturan los nuevos campos. Lista de jugadores con
    contador, ordenamiento por columna (nombre/edad/dni/nacionalidad) y exportación CSV
    (`/admin/jugadores/exportar` con BOM UTF-8). Categorías sugeridas por rango de edad
    (`categoriaSugeridaPorEdad()`).
  - Staff con foto opcional (ContactosStaff la muestra como avatar).
  - `<CumpleanosDelMes/>` en /dashboard. `/login` con CTA "Regístrate" + link a /ayuda.
  - **OG image** global con insignia CMT 1200×630. `generateMetadata` en /inscribir.
  - **Carga masiva por CSV** (`/admin/jugadores/importar`): parser propio (`lib/csv.ts`), upsert
    por DNI (existe → UPDATE, no toca password; no existe → crea con password = DNI), plantilla
    descargable, dry-run, tabla de errores. Soporta `;` o `,`; fechas ISO o DD/MM/YYYY.
  - **NacionalidadInput** (`lib/nacionalidad.ts` + `components/NacionalidadInput.tsx`) reemplaza
    el input libre por select 🇵🇪 Perú / 🇻🇪 Venezuela / 🇨🇴 Colombia / 🌎 Otro (con campo libre).
    Normaliza datos viejos (`Peru` → `Peruana`). Usado en registro, alta y edición. El CSV
    import también normaliza al cargar.
- **Fase 10 (EN CURSO):** Módulo de **Torneos** — control de participación del club en
  torneos externos. SQL 23: `torneos`, `torneo_jugadores` (roster), `torneo_partidos`,
  `partido_jugadores` (asistencia jugó/no jugó). `movimientos` gana columnas `torneo_id` y
  `partido_id` para vincular gastos de inscripción, gastos por partido y aportes — el balance
  se calcula sumando movimientos aprobados vinculados al torneo o a sus partidos.
  - **Categoría por edad — nueva regla**: `categoriaDelJugador()` (en lib/types) elige la
    categoría de RANGO MÁS CHICO entre las que cubren la edad (ej. edad 41 con {17-55} y
    {38-55} → gana 38-55). Reemplaza la "sugerencia" anterior. `categoriaSugeridaPorEdad`
    queda como alias retro-compatible.
  - `/admin/torneos`: lista con estado + posición final + categoría.
  - `/admin/torneos/[id]`: hub con info, roster (chips), tabla de partidos con récord W-L
    calculado, balance financiero del torneo y asistencia acumulada por jugador.
  - `/admin/torneos/[id]/roster`: picker con dos secciones — "Coinciden con la categoría
    del torneo" (destacada en naranja) y "Otros".
  - `/admin/torneos/[id]/partidos/[pid]`: detalle del partido con asistencia (checkbox por
    jugador del roster), edición, eliminación, y atajo para registrar gastos como movimiento
    pre-vinculado (`?partido=<pid>&torneo=<tid>`).
  - MovimientoForm acepta `torneoInicial`/`partidoInicial`; la página /admin/movimientos/nuevo
    lee `?torneo` y `?partido` y trae solo los partidos del torneo seleccionado.
- **Fase 11 (COMPLETA):** Utilitario **Pichanga Control** (`/pichanga-control`) — vista aparte
  para organizar la pichanga del domingo: registra equipos por orden de llegada y el sistema
  decide quién juega, quién espera, quién descansa y qué cruces faltan.
  - **100% cliente**: el estado vive en `localStorage` (`pichanga-control.v1`), sin BD ni sesión.
    Funciona en la cancha sin señal. `lib/pichanga-control/almacen.ts` esconde la persistencia
    tras la interfaz `Repositorio`: cambiar a Supabase no toca el motor ni los componentes.
  - **Lógica separada de la UI**: `lib/pichanga-control/` (tipos, motor, simulador, almacen) son
    funciones PURAS que reciben `nowMs` — nada de `Date.now()` adentro. Por eso el simulador
    corre una jornada entera en milisegundos y las pruebas son deterministas.
  - **Reglas modeladas**: 1) orden de llegada; 2) 5 min, 11 puntos o 6-0; 3) gana y te quedas;
    4) dos victorias EN CANCHA y sales; 5) descansas un partido y vuelves contra el ganador;
    6) empate = los dos salen y la moneda da prioridad de ingreso; **7) con EXACTAMENTE 3
    equipos nadie juega más de 2 partidos seguidos**. La 7 no es la 4 con otro nombre: con 3
    equipos un empate devuelve a la cancha a uno de los que empataron (solo queda uno esperando),
    así que podría jugar tres corridos aunque formalmente "salió". Con 4+ la cola lo evita sola.
  - **Mínimo 3 equipos** para iniciar (`MINIMO_EQUIPOS`; la ficha de partido pide 2,
    `minimoEquipos(modalidad)`), y se pueden **agregar equipos con la jornada en curso** (llegan tarde todos los domingos): entran al final de la cola y, por tener
    menos partidos jugados, el motor los hace entrar enseguida.
  - **Marcador OPCIONAL**: `reglas.llevarMarcador` apaga los botones de puntos, y cada partido
    guarda `conMarcador` para que el historial distinga "11–7" de "sin marcador" en vez de
    mentir un 0-0. Sin marcador no existen los cierres por 11 puntos ni por 6-0.
  - **Cuatro modalidades**: `tradicional` (cola pura, repetidos permitidos), `todos_contra_todos`
    (la cancha se vacía cada partido; completa la liguilla en exactamente n(n-1)/2 partidos sin
    repetir), `inteligente` (el ganador se queda MIENTRAS le queden cruces nuevos; si ya jugó
    contra todos los que esperan, sale para abrir un cruce pendiente) y `partido` (la ficha: dos
    equipos, un partido por cuartos, sin rotación).
  - **Prioridad de selección**: retorno obligatorio → no repetir cruces mientras haya pendientes
    → el que no acaba de jugar → menos partidos jugados → más tiempo esperando → orden de
    llegada. Cada propuesta viaja con `codigo`, `motivo`, `reglas[]` y `conflictos[]`: cuando dos
    reglas chocan, el tablero dice cuál se pisó y qué alternativa se tomó, en vez de decidir en
    silencio. `topeAplicado` y `sinDescanso` marcan los dos casos legibles por máquina.
  - **`previsiones()`** calcula el siguiente enfrentamiento para CADA resultado posible (gana A,
    gana B, empate con cada cara de la moneda) corriendo el motor sobre copias, así el tablero
    avisa a los equipos antes de que termine el partido.
  - **Deshacer** con pila de instantáneas (`MAX_DESHACER`), que NO se persiste: al recargar, el
    historial queda cerrado (guardarla multiplicaría el tamaño del localStorage).
  - Detalle fino: el retorno se consume al ARMAR la propuesta, no al registrarla, para que el que
    vuelve no aparezca "descansando" mientras juega; `retornoTras()` se lo devuelve si un ajuste
    manual o un cambio de modalidad lo saca de la cancha antes de jugar.
  - **Pruebas**: `npm run probar:rotacion` (`scripts/probar-rotacion.ts` + `tsconfig.pruebas.json`)
    corre ~121.000 comprobaciones sobre jornadas aleatorias con 3, 4, 5, 6 y 7 equipos y las tres
    modalidades, verificando después de CADA partido la partición cancha/cola/descanso, el tope
    de rachas, el descanso y retorno exactos, la regla 7 y que no se repita un cruce habiendo
    pendientes. Encontró dos bugs reales: un equipo contado dos veces al consumir el retorno, y
    que tras un empate uno de los dos podía reentrar de inmediato (de ahí el criterio
    `jugoElUltimo`, que además bajó la jornada tipo de 29 a 25 partidos y la brecha de 5 a 2).
  - Medido con 25 corridas por modalidad: liguilla cubierta **92% tradicional · 100% inteligente ·
    100% todos contra todos**; brecha de partidos por equipo **5.8 / 2.7 / 0**. La tradicional NO
    garantiza liguilla completa y la UI lo dice en vez de prometerlo.
  - **SQL 42 — la jornada en base, con enlace público**: tabla `pichanga_jornadas`. Sigue siendo
    LOCAL PRIMERO (en la cancha se cae la señal): localStorage es el almacén de trabajo y Supabase
    el respaldo, el historial y el enlace. `estado jsonb` guarda la jornada entera tal como la
    serializa el motor — nadie consulta los partidos por SQL, se leen completos para pintar el
    tablero, así que un modelo relacional solo agregaría una capa de mapeo. Fuera del JSON se
    promueven las columnas que hacen falta para listar y para RLS (`slug`, `nombre`, `iniciada`,
    `cerrada`, `es_demo`, `creada_ms`, `actualizada_ms`). `id` es **text y lo pone el cliente**:
    la jornada nace en el navegador, así el id local y el remoto son el mismo y sincronizar no
    remapea nada. RLS: lectura pública (el enlace del grupo), escritura solo admin; trigger de
    `rev` + tabla en `supabase_realtime`.
    - Mezcla sin ambigüedad (`mezclar()` en lib/pichanga-control/remoto.ts): local con cambios sin
      subir gana y se sube; local limpia y remota más nueva, se adopta la remota. `actualizadaMs`
      vs `subidaMs` por jornada dicen si está sucia. Las demos no se suben.
    - El chip de la cabecera dice en qué estado está (☁️ guardado / ⏳ por guardar / ⚠ falta la
      migración / 📱 solo este equipo). Si SQL 42 no corrió, la vista funciona igual en local.
  - **Vista pública `/pichanga/<slug>`**: solo lectura, sin sesión, con Realtime sobre la fila.
    Muestra el partido en vivo, el siguiente para cada resultado, la cola con tiempos, la liguilla,
    las estadísticas, la matriz y el historial — reutiliza los mismos paneles (a `PanelHistorial`
    se le hizo `aplicar` opcional para apagar el deshacer). El reloj se deriva del `inicioMs` del
    organizador y se acota al rango del partido: el tiempo exacto al segundo vive en el marcador.
  - **Cronómetro enlazado al módulo Marcadores**: `📺 Proyectar en la TV` crea un `marcadores`
    (reloj de periodo sí, shot clock y cuartos no, `titulo` = nombre de la jornada) y lo guarda en
    `marcadorId`/`marcadorSlug`. Reparto para que no haya dos verdades:
    - **nombres y puntos** van en un sentido, pichanga → marcador, con un efecto espejo que
      empuja cuando cambian (y emite el evento fast para que el proyector no espere a la DB);
    - **el reloj es compartido**: cada acción se aplica en local (el tablero tiene que funcionar
      sin señal) y se manda a la RPC atómica `marcador_reloj`; y al revés, si alguien toca el
      tiempo desde el dock del marcador o desde el link de operador, `useEnlaceMarcador` lo
      **adopta** (tolerancia 1.5 s, con ventana de gracia de 1.5 s tras una acción local para que
      la fila vieja que todavía viaja no pise al operador).
    - Partido nuevo → `reset` del reloj del marcador (firma `historial.length|local|visitante`).
    - `🕐` en el tablero escribe el tiempo exacto en mm:ss (`fijarRestante` + `ajuste` expresado
      como delta, que es lo único que acepta la RPC). `ajustarReloj` ya no pausa: corregir el
      tiempo a media pichanga no debe detener el partido, y así coincide con el marcador.
  - **Cierre de jornada visible** (`🏁 Cerrar jornada` en la barra, antes enterrado en la pestaña
    Jornadas) con `<ResumenJornada/>`: partidos, cruces distintos, duración y podio. Ordena por
    victorias y de ahí por porcentaje, y si la brecha de partidos jugados es > 1 lo dice: en una
    pichanga donde el ganador se queda, jugar más es consecuencia de ganar, no una clasificación.
  - **SQL 43 — los avisos de voz dejan de ser exclusivos del cronómetro**: el visor disparaba los
    hitos dentro de un `if (m.es_cronometro)`, así que el marcador de PARTIDO que crea Pichanga
    Control llegaba a cero mudo. Columna `marcadores.tiene_avisos` (default false, backfill a
    true para los cronómetros existentes) y el gate pasa a `m.tiene_avisos ?? m.es_cronometro`
    —el `??` conserva el comportamiento viejo si la migración no corrió—. NO se abrió el `if`
    para todos: los marcadores de partido que ya existen traen `avisos_seg` con el default y
    empezarían a hablar en mitad de un partido sin que nadie lo pidiera.
    - El marcador de la pichanga nace con `tiene_avisos`, `avisos_repetir: 2`,
      `beep_desde_seg: 15`, `voz_cuenta_desde: 9` (los packs traen c9…c1) y los hitos
      `[300,180,120,60,30,10]` **filtrados a los que caben en el partido**: un aviso de 5 min en
      un partido de 5 min nunca sonaría, porque el aviso se dispara al CRUZAR el segundo hacia
      abajo y el reloj arranca justo en 300.
    - **Expira a las 72 h** (antes 24): la pichanga se arma el viernes y se juega el domingo.
    - `<AvisoAudio/>` ("Toca la pantalla para habilitar el audio") es `absolute top-0` y caía
      justo encima del `titulo` del marcador: en la proyección se leían los dos textos
      superpuestos. Con título baja `clamp(2.2rem, 5vmin, 4.5rem)`.
    - Selector de **pack de voz** en la barra (`usePaquetesVoz`), antes de proyectar y también
      en caliente una vez enlazado (`cambiarVoz` → `voz_paquete_id`); el visor recarga el pack
      por Realtime. `<AvisosCronometro/>` aparece ahora en `/admin/marcadores/[id]/control`
      también para un marcador de partido con `tiene_avisos`, que es donde se afinan los hitos.
  - Detalle de operación: al entrar un admin, Pichanga Control **baja sus jornadas de la nube y
    abre la más reciente** si no hay ninguna activa en el dispositivo. Es lo que permite seguir
    el domingo desde otro celular, pero sorprende si uno espera la pantalla de bienvenida: para
    empezar de cero hay que crear una jornada nueva desde la pestaña Jornadas.
  - **Color de chaleco por equipo** (`Equipo.color` + `COLORES_EQUIPO`, 11 colores): en la cancha
    los equipos se nombran por el color ("ganan los rojos"), así que el color acompaña al nombre
    en todas las vistas y **viaja hasta la TV** (`marcadores.color_local`/`color_visitante`, que
    ya existían: sin migración). Paleta FIJA en vez de selector libre — son los chalecos que hay
    en la bolsa, y diez puntos se tocan con una mano mientras llega gente. Se reparte solo
    (`colorLibre` toma el primero sin usar) y se cambia en dos toques. Detalles:
    - El hex va en estilo EN LÍNEA (nombre del equipo, borde del lado, botón "Ganó X"): Tailwind
      no arma clases en runtime. Las clases de la paleta (`bg-pink-500`…) están escritas
      completas en `tipos.ts` para que el JIT las encuentre; verificado en el CSS compilado.
    - El negro se proyecta como gris `#71717a`: el negro de verdad desaparece sobre el fondo del
      marcador. El **verde fosforescente** (`#a3e635`, limón; id `verde_neon`) va aparte del
      verde normal porque es otro chaleco y de lejos se confunden; tira a limón justo para que no
      pase. Se llama como en la cancha ("fosforescente", no "neón"): el nombre del chaleco es
      fijo y no se edita desde la pantalla, así que tiene que ser el que usa la gente.
    - Los chalecos claros (blanco, amarillo, verde fosforescente) llevan texto negro encima. La marca
      `claro` vive en la paleta y no en una lista suelta del botón "Ganó X", que es donde se
      olvidaba al agregar un color.
    - Las jornadas guardadas antes de esto reciben la paleta por orden de llegada en
      `normalizarJornada`, no todas el mismo color.
  - **Los puntos pasaron a ser COMPARTIDOS** (antes solo pichanga → marcador). Si el que anota
    está en el panel del marcador o en el link de operador, el tablero adopta esa cuenta. Sin
    esto el partido se registraba 0-0 y el historial decía "sin marcador": pasó un 12-12 que se
    perdió. Las dos direcciones van por "qué cambió", no por "qué difiere", y cada una lleva su
    ref: `puntosVistos` (último valor visto en la fila) dispara la adopción, `puntosLocales`
    (último valor visto en el tablero) dispara el empujón. Con la regla ingenua —empujar cuando
    difiere— el 12-12 aparecía y se borraba solo un segundo después: en el render en el que se
    adopta, el efecto espejo todavía tiene los puntos viejos del tablero y los devolvía al
    marcador. Se vio en pantalla antes de entenderlo.
  - **Los avisos ya no dependen de que el equipo tenga voz instalada**. Cascada:
    `reproducirClip` (pack) → `anunciarVoz` (voz del sistema) → `avisoDeRespaldo` (campanadas).
    `anunciarVoz` ahora devuelve boolean y `hayVozDelSistema()` detecta el catálogo vacío:
    `speechSynthesis.speak()` NO falla sin motor de voz, simplemente no suena, y eso pasa en
    Chrome sobre Linux sin speech-dispatcher y en navegadores de TV — justo donde se proyecta.
    Medido en un Chrome recién instalado: **0 voces**. El respaldo es una campanada por minuto
    restante (3 min = tres notas, se cuentan de oído) y un doble agudo para los hitos de
    segundos, en onda triangular para que no se confunda con el beep cuadrado del final.
    - `<DestelloHito/>`: el hito recién anunciado se pinta en grande ("3 MIN") unos 2,5 s. En una
      cancha con eco el aviso que no se oye al menos se ve.
    - **Prueba de sonido a distancia**: `🔈 Probar el aviso` en la barra emite `{t:'probar'}` por
      el canal fast y el visor **contesta** `{t:'audio', ok}` con el estado de su audio. El botón
      distingue tres cosas que antes se veían igual desde el celular: suena, la TV tiene el audio
      bloqueado (falta tocar su pantalla) o nadie tiene abierto el marcador. Es el fallo de campo
      más probable: el navegador no deja sonar nada hasta el primer gesto, y a la TV nadie la toca.
  - **Los avisos suenan también EN EL TABLERO** (`useAvisosPartido`). El arreglo anterior fue
    incompleto: los hitos vivían SOLO en el visor (`/marcador/<slug>`), o sea en la TV, y el
    reloj del tablero únicamente tenía bocina al cero y beep en los últimos 5 s. El organizador
    sigue la pichanga desde el celular, así que ahí no se oía ningún aviso — el reporte literal
    fue "no se escuchan los avisos, solo los últimos beeps". Ahora el tablero anuncia con la
    misma cascada (clip del pack → voz del sistema → campanadas de respaldo), cuenta los últimos
    9 segundos, pita desde 10 y pinta el hito en un cartel sobre el reloj. Detalles:
    - El tick va por `requestAnimationFrame` DENTRO del hook, no por el `ahora` del contenedor:
      un hito perdido es un aviso que no suena. Y busca el hito CRUZADO entre el segundo previo
      y el actual, así un frame saltado (pestaña en segundo plano) no se lleva el aviso.
      Reiniciar o ajustar el reloj hacia arriba no dispara nada.
    - Suena en los dos lados a propósito: el celular está al lado del organizador y la TV al
      fondo de la cancha. 🔇 apaga el del celular.
    - `usePackVoz` (compartido con el visor) baja los clips al aparato del organizador: si eligió
      COLOMBIANA, su celular anuncia con esa voz aunque no haya TV enlazada.
    - `🔈 Probar el aviso` ahora suena SIEMPRE aquí y además le pregunta a la TV si la hay; antes
      solo existía con marcador enlazado. `hitosQueCaben(duracionSeg)` vive en cronometro-avisos
      y lo comparten el tablero y el insert del marcador.
    - **SQL 44 — cada aviso se dice UNA vez.** `avisos_repetir` nacía en 2 (por el eco y el
      griterío de la cancha) y en uso real estorba: el aviso de 30 s todavía suena cuando quedan
      20, y con clip de pack la segunda pasada se monta sobre el juego. El default pasa a 1 en la
      columna, en el insert de la pichanga, en el form de alta y en `REPETIR_DEFAULT`; el panel de
      avisos del marcador sigue aceptando 1-3 para el que quiera dos.
  - **Formato por cuartos: varios enfrentamientos por pareja** (solo en "todos contra todos").
    El club juega triangulares donde cada pareja se cruza 4 veces de 8 min y esos 4
    enfrentamientos son los CUARTOS de un partido: el puntaje se suma y gana quien más sumó.
    Antes la modalidad jugaba exactamente un enfrentamiento por pareja y no había forma de
    pedir más. Tres reglas nuevas, todas configurables (`REGLAS_TRIANGULAR` las deja en el
    formato del club con un botón: 4 × 8 min, al tiempo, ganador por suma):
    - `vueltas` (1-8, default 1): enfrentamientos por pareja. Lo usa SOLO todos contra todos —
      en las otras manda la cola y repetir un cruce no es un objetivo sino un efecto, así que
      `vueltasDe()` devuelve 1 ahí. "Pendiente" pasa a ser `vecesEntre < vueltas`, y eso es lo
      único que hubo que tocar en la selección: `mejorPar` recibe el objetivo.
    - `criterioCruce`: `puntos` (suma de todos los enfrentamientos) o `enfrentamientos`
      (cuántos se llevó cada uno, desempata la suma). No es cosmético: con 8-9, 8-9, 8-9 y
      30-10 gana uno por suma (54-37) y el otro por enfrentamientos (3-1). Sin marcador el
      criterio por puntos CAE a enfrentamientos, porque no hay suma que contar.
    - `cruceSeguido`: de corrido (los 4 cuartos de A-B y recién después otro cruce, el tercer
      equipo espera) o intercalado (A-B, A-C, B-C y otra vuelta), que es el triangular de
      siempre y el que respeta el tope de dos seguidos.
    - `jugarAlTiempo` (independiente del formato, vale para las tres modalidades): apaga los
      cierres por 11 puntos y por 6-0. En un partido por cuartos cortar a los 11 deja la suma
      coja, porque los otros cuartos se jugaron completos.
    - **La regla 7 se mide en la unidad del formato** (`seguidosParaTope`): con "de corrido" un
      partido es la SERIE entera, así que contar cuartos haría saltar el tope de dos en el
      segundo cuarto y partiría el partido al medio. Con intercalado sigue contando
      enfrentamientos, que es justo lo que el club quiere ("juega dos seguidos como máximo").
    - El resultado del cruce se DERIVA del historial (`seriesDeCruce`), igual que todo lo
      demás: no se guarda nada aparte, así que corregir el acta corrige el cruce y cambiar el
      criterio recalcula los 3 cruces. `serieEnCancha` alimenta el cartel de "Acumulado del
      cruce · 2 de 4" que el tablero muestra MIENTRAS se juega — en la cancha lo que se
      pregunta no es cómo va el cuarto sino cuánto falta para dar vuelta el partido.
    - Dónde se ve: chip `🧩 Cuarto 2 de 4` + acumulado en el tablero, pestaña **🧩 Cruces**
      (aparece solo con `vueltas > 1`, también en el enlace público), la matriz pinta `✓2` como
      "va a medias" en vez de "repetido", la liguilla mide enfrentamientos
      (`12/12`) y no parejas tocadas, y el podio del cierre ordena por **cruces ganados** con
      G/P/E como lo que son: cuartos.
    - Probado en `npm run probar:rotacion` (bloque 7): 3×4 cierra en 12 enfrentamientos exactos
      con 4 por pareja y tope de seguidos 2; de corrido sale en 3 bloques de 4 sin reabrir
      cruces; los dos criterios deciden distinto el 54-37; una vuelta se comporta como antes.
  - **Ficha de partido: dos equipos, un partido** (modalidad `partido`, `MINIMO_FICHA = 2`). Las
    tres modalidades anteriores reparten CANCHA entre varios equipos; cuando solo hay dos no hay
    nada que repartir y lo que se necesita es el acta: cuántos puntos hizo cada uno en cada
    cuarto. Por eso es una modalidad y no una pantalla aparte — reusa el reloj, los avisos, la
    proyección a la TV, el enlace público y la corrección del acta.
    - **El partido se parte en PERIODOS** (`reglas.vueltas`, atajos 4×10 FIBA, 4×8 del club,
      2×20 y 1×20). Cada periodo es un `Partido` del historial con su parcial; el resultado del
      partido es la suma. `nombrePeriodo()` los llama C1…C4 con cuatro, T1/T2 con dos y P1…Pn con
      cualquier otro número, porque "cuarto 3 de 2" no existe.
    - **El marcador grande es el TOTAL del partido**, no el parcial del cuarto: `acumuladoFicha`
      suma los periodos cerrados y el tablero muestra `acumulado + lo que va del periodo`, con el
      parcial en chico debajo (`C2: 4`). Eso **también viaja a la TV**: `marcadorFicha` es lo que
      el espejo empuja al marcador, y lo que llega de vuelta (alguien anotó desde el panel o
      desde el link de operador) se le RESTA el acumulado para dejar el parcial. Sin esto la
      pantalla grande mostraría "5-4" en el tercer cuarto de un 32-28, que es el número que nadie
      quiere ver. Fuera de la ficha `acumuladoFicha` devuelve cero y todo queda como estaba.
    - **El ganador del periodo lo dicen los puntos**: con marcador hay UN botón, "Cerrar el
      cuarto 2 · 12 – 9", en vez de preguntar quién ganó. Un periodo empatado se anota y ya: en
      la ficha no hay cola a la que volver, así que **no se lanza la moneda** (la regla 6 decide
      prioridad de ingreso, y aquí no hay ingreso que ordenar).
    - **Tiempo extra** (`reglas.prorrogas`, `agregarProrroga`): si terminan iguales, la ficha
      ofrece un periodo de 5 min. Va en un campo APARTE de `vueltas` para que la ficha siga
      sabiendo cuál era el formato — con 4 cuartos y una prórroga, el quinto periodo se llama TE1
      y no "cuarto 5". Cambiar la duración para el extra no toca los periodos ya jugados: cada
      `Partido` guarda la suya.
    - La ficha se DERIVA del historial (`fichaDePartido`), igual que las series: corregir un
      cuarto desde ✏️ recalcula el total, el ganador y el podio. Los lados no rotan (local es
      siempre el primero de la lista) y, como la cancha se vacía entre periodos, la regla 4 no
      llega a pedir un descanso que con dos equipos no tiene con quién cumplirse.
    - Dónde se ve: `<PanelFicha/>` (tabla C1…C4 + total, con la columna del periodo en curso en
      vivo) en el tablero y en el enlace público, `<ResumenFicha/>` al cerrar en vez del podio, y
      el historial etiqueta cada partido con su periodo en lugar de "3ª vez". Se esconden cola,
      liguilla, siguiente enfrentamiento y matriz: con dos equipos no dicen nada. El simulador
      tampoco la ofrece (no hay rotación que medir).
    - Probado en `npm run probar:rotacion` (bloque 8): 4 cuartos exactos y después no se arma
      otro, el empate 50-50 abre el TE1 de 5 min sin tocar lo jugado, los dos criterios deciden
      distinto el 54-37, corregir el acta recalcula el total y la cuenta de la TV cuadra en los
      dos sentidos. En navegador real: crear la ficha desde la bienvenida, cerrar los cuatro
      cuartos, ver el acumulado y conceder el tiempo extra.
  - **Faltas de equipo por cuarto** (`reglas.llevarFaltas`, encendido en la ficha). Un contador
    por equipo junto al marcador. Se cuentan POR PERIODO —cada cuarto arranca en cero— porque es
    como se juega: a la quinta falta del cuarto el rival tira libres. El chip avisa en ámbar con
    una falta pendiente y pasa a rojo con **BONUS** al entrar en penalización.
    - `FALTAS_BONUS = 5` vive en `lib/types` y lo comparten el visor, el panel del operador y el
      tablero. El visor y el control encendían el BONUS a las 4 sin razón escrita; con el tablero
      contando faltas eso serían dos verdades en la misma cancha (la TV diría BONUS mientras el
      tablero dice que falta una), así que los tres pasan por `enBonus()`.
    - Las faltas viajan a la TV como los puntos, pero **sin acumular**: el casillero de faltas del
      marcador cuenta el periodo igual que el del tablero, así que se comparan de frente (los
      puntos sí llevan el total del partido y hay que descontar). Y se ADOPTAN de vuelta si las
      carga el operador desde el dock o desde `/marcador/<slug>?op=…`, con el mismo par de
      testigos que los puntos (`faltasVistas` dispara la adopción, `faltasLocales` el empujón).
    - Cada `Partido` del acta guarda las suyas (`faltasLocal`/`faltasVisitante`) y la ficha las
      reparte periodo por periodo con su total, igual que los parciales: corregir el acta desde
      ✏️ recalcula las faltas y el total. Las estadísticas ganan columna **Faltas**; la de cruces
      pendientes pasó de llamarse "Faltan" a "Cruces", que al lado de las faltas de equipo eran
      dos cosas distintas con el mismo nombre.
    - Se encienden en cualquier modalidad desde el panel de reglas (el triangular por cuartos
      también las quiere); apagadas, el acta guarda cero y la fila no aparece. Jornadas guardadas
      antes de esto: la ficha pasa a contarlas y la pichanga de 5 min no (`normalizarJornada`).
    - Probado en `npm run probar:rotacion` (bloque 9) y en navegador real: contar y corregir, el
      bonus a la quinta, el reinicio en cada periodo, la fila de la ficha, el chip del historial
      y la corrección desde el acta.
  - **Corregir el acta** (`editarPartido` / `quitarPartido` + ✏️ en el historial): se puede
    reescribir el marcador de un partido ya jugado, cambiar el ganador de uno registrado sin
    marcador y quitar del acta el doble toque en "Ganó X". Dos reglas:
    - **Corrige el acta, no la rotación.** Estadísticas, matriz, liguilla y podio se derivan de
      `historial`, así que arreglar un resultado los arregla todos; la cancha, la cola, las
      rachas y el retorno NO se recalculan, porque los equipos ya entraron y salieron de verdad.
      Para el partido que ACABA de registrarse mal está Deshacer, que sí devuelve la rotación.
    - **El ganador lo dicen los puntos** mientras haya marcador (`resultadoDePuntos`): un acta que
      diga "12-7, ganó el visitante" no se la cree nadie. Sin marcador hay que elegirlo a mano.
      El motivo pasa a `manual` y la moneda se borra si deja de ser empate. Quitar un partido
      renumera el resto. El panel es de solo lectura sin `aplicar`, así que la vista pública del
      grupo no ofrece corregir nada.
  - **El simulador se mudó a `/pichanga-control/simulador`**: compartía pantalla con la jornada en
    curso (pestaña + panel antes de iniciar) y era cuestión de tiempo que un "abrir como demo" se
    llevara por delante la jornada de verdad. La ruta nueva usa `usePichanga(null)` —nunca sube
    nada— y solo lee la jornada activa para ofrecer "usar mis equipos".

- **Fase 9 (EN CURSO):** Utilitario **Marcador** de baloncesto independiente (no se asocia a
  eventos).
  - SQL 21: tabla `marcadores` con tiempo (`reloj_inicio` + `reloj_restante_ms` = SSOT que evita
    drift) y shot clock; RLS público de lectura por slug, admin escribe; tabla en la publicación
    `supabase_realtime`.
  - SQL 22: flags opcionales `tiene_reloj_periodo` y `tiene_shot_clock` (modo "solo contar
    puntos"). Form de alta con checkboxes; el visor y el control adaptan layout (grid 1, 2 o 3
    columnas) y ocultan controles que no aplican. Fallback `?? true` para marcadores legacy.
  - `/admin/marcadores`: lista con expiración + prórroga + eliminación + copiar links.
  - `/admin/marcadores/[id]/control`: panel premium del operador (botones touch, fuente
    Orbitron, identidad CMT, play/pause circular).
  - `/marcador/[slug]`: visor broadcast a pantalla completa (Orbitron, insignia watermark
    1500×1500, gradiente, glow naranja/sky por equipo, flash al cambiar puntaje, último minuto
    rojo pulsante, shot < 5 s alerta, BONUS pulsante, double-click → fullscreen). Reloj se
    calcula con `Date.now() - reloj_inicio` (sin drift).
  - **OG image DINÁMICO** por marcador (`opengraph-image.tsx` con `next/og` + `ImageResponse`):
    WhatsApp ve `🏀 LOCAL 47 – 52 VISITANTE · Marcador en vivo · Q3` con la card "MARCADOR EN
    VIVO" en rojo, no la card genérica del club.
  - BotonAyuda se oculta en `/marcador/*` para no contaminar la proyección.
  - **Marca de agua**: `<MarcaAgua/>` (insignia CMT, `mix-blend-screen` + `grayscale(1)` al 14%)
    de fondo en el marcador y en el cronómetro — en gris no compite con los dígitos ni baja el
    contraste en proyectores de pocos lúmenes. En el cronómetro va más grande (72vmin) porque
    el reloj gigante tapa el centro.
  - **SQL 36 — avisos configurables del cronómetro**: `avisos_seg int[]` (hitos de voz,
    default {180,120,60,30,10}), `avisos_repetir` (default 2 — cada aviso se dice dos veces),
    `beep_desde_seg` (default 15 — beep por segundo hasta 1, los últimos 5 más agudos) y
    `voz_cuenta_desde` (cuenta hablada de los últimos N seg, default 0 = off; era el viejo
    10→1 hardcodeado). Lógica en `lib/cronometro-avisos.ts` (`configAvisos`, `textoAviso`)
    + `<AvisosCronometro/>`; el visor dispara por CRUCE DE SEGUNDO hacia abajo, así un +30 s
    o un reset no disparan avisos falsos. `anunciarVoz(texto, { veces })` encola N utterances.
  - **Control en la misma vista**: `/marcador/[slug]` detecta admin (`getSesion()` en la page)
    y renderiza `DockCronometro` sobre el reloj — play/pausa, ±10/±30 s, reset, bocina, avisos
    y tiempo total, pensado para operar desde el móvil sin abrir el panel aparte. El dock emite
    por el canal fast (`EventoFast.ajuste` nuevo) para que el proyector vea el cambio en ~50 ms.
    El panel `/admin/marcadores/[id]/control` sigue existiendo (desktop) y linkea al visor.
  - **Wake Lock (pantalla siempre encendida)**: `lib/wake-lock.ts` (`useMantenerPantalla`) +
    `<BotonPantalla/>` (💡 activo / 🌙 apagado / 🌙 rojo pulsante = falta gesto del usuario).
    Encendido por defecto en el visor y en el panel de control; re-pide el lock en cada
    `visibilitychange` (el navegador lo suelta al cambiar de pestaña). El soporte se detecta con
    `useSyncExternalStore` (getServerSnapshot=false) para no romper la hidratación.
  - **SQL 37 — packs de voz** (`voces_paquetes` + `voces_clips` + bucket público `voces`,
    `marcadores.voz_paquete_id`): el admin sube sus propios audios en `/admin/voces` y elige el
    pack por marcador. Catálogo de ranuras en `lib/voces.ts` (`h<seg>` hitos, `c<n>` cuenta
    10→1, `inicio`, `fin`) con guion sugerido y nombre de archivo para la subida masiva
    (`claveDesdeNombre` acepta `h180.mp3`, `180.mp3`, `3min.mp3`…). El visor precarga los clips
    en AudioBuffers (`cargarPaqueteVoz`/`reproducirClip`) para que suenen con la misma latencia
    que el beep y compartan el desbloqueo del AudioContext; si falta un clip, ese aviso cae a
    la voz sintetizada. El clip `fin` reemplaza a la bocina cuando existe.
  - **SQL 38 — reloj atómico + `rev`**: RPC `marcador_reloj(p_id, p_accion, p_delta)` con
    `SELECT ... FOR UPDATE` resuelve play/reset/ajuste en una transacción y devuelve la fila.
    Antes cada acción hacía SELECT y luego UPDATE desde el Server Action: dos toques seguidos
    leían la fila vieja (reset + play terminaba pausado en el tiempo anterior). Además un
    trigger sube `rev` en cada UPDATE y los clientes descartan payloads de Realtime con `rev`
    menor (`masNuevo()` en lib/marcador-acciones), así un UPDATE lento ya no pisa el estado
    nuevo. Los botones del reloj (visor y control) llaman la RPC DIRECTO desde el navegador
    (una llamada a Supabase, sin salto a Next ni refresh del RSC); los Server Actions quedan
    de respaldo y ambos caen al camino viejo si la migración no corrió.
  - **SQL 39 — link público de operador**: `marcador_claves` (tabla APARTE porque `marcadores`
    tiene SELECT público: una columna con la clave la regalaría a los espectadores) + trigger
    que le da clave a cada marcador nuevo. `/marcador/<slug>?op=<clave>` muestra el dock
    recortado (play/pausa, ±10/±30 s, reset, bocina) sin sesión; la página valida con
    `marcador_clave_valida()` y los botones llaman `marcador_reloj_op(slug, clave, accion,
    delta)`, que solo acepta esas acciones y acota el ajuste a ±60 s. El cuerpo del reloj se
    extrajo a `marcador_reloj_aplicar()`, compartido con el RPC de admin. `<LinkOperador/>` en
    el panel de control copia el link y lo regenera (`marcador_clave_regenerar`) si se filtró.
  - **SQL 40 — panel de efectos (soundboard)**: `efectos_sonido` (biblioteca global, lectura
    pública / escritura admin) + bucket público `efectos` + `marcadores.efecto_pulsos` y
    `efecto_actual`. Se gestionan en `/admin/sonidos` (subida múltiple, nombre, emoji, orden,
    activar, borrar) y se disparan desde el panel 🔊 Sonidos del dock — también desde el link
    de operador, que SOLO los usa. El disparo va por RPC (`marcador_efecto` admin /
    `marcador_efecto_op` por clave), igual que la bocina: incrementa un contador y cada visor
    con sonido activado reproduce el clip, así suena en el equipo que proyecta y no solo en el
    móvil del que lo toca. `reproducirEfecto()` cachea el AudioBuffer por URL y
    `precargarEfectos()` los baja al activar el sonido.
  - **SQL 41 — fix: no se podían crear marcadores**. El trigger de SQL 39 llamaba
    `gen_random_bytes` (pgcrypto, que Supabase instala en el esquema `extensions`)
    desde una función con `set search_path = public`; en el editor SQL resolvía, en
    runtime no, y al ser AFTER INSERT abortaba TODO insert en `marcadores`
    (`42883: function gen_random_bytes(integer) does not exist`). La clave ahora se
    genera con `md5(gen_random_uuid())` — ambas en pg_catalog, sin depender de
    extensiones ni del search_path. Regla: cualquier función con `set search_path`
    debe usar solo funciones del core o esquema-calificar las de extensiones.
  - **Tiempo total editable en el panel de control**: `<FormTotal/>` (minutos +
    segundos → `fijarTotalCronometro`) junto al ajuste rápido. Antes el total solo
    se cambiaba desde el dock del visor. Y en el dock, el panel de avisos/total
    lleva `select-text`: el visor usa `select-none` para que proyectar no
    seleccione el reloj, pero en móvil eso hereda a los `<input>` y el navegador
    no deja escribir dentro de un campo con `user-select:none`.
  - **La cuenta hablada se configura al CREAR**: `crearMarcador` insertaba
    `voz_cuenta_desde: 0` fijo y el form no ofrecía ni la cuenta ni el pack de voz,
    así que un cronómetro nuevo llegaba a cero sin contar aunque el pack tuviera
    c9…c1 grabados (pasó con `ecb8e0b932b9`). El form de alta ahora trae los dos
    selectores (cuenta por defecto en 9 y pack opcional) y `<AvisosCronometro/>`
    muestra qué cubre el pack elegido (`coberturaPack`/`textoCobertura` en
    lib/voces) y avisa en ámbar si el pack tiene la cuenta grabada pero está en
    "No". `usePaquetesVoz()` comparte la carga de packs + claves entre ambos forms.
  - **Sonido ENCENDIDO por defecto en el visor**: antes `sonidoOn` arrancaba en
    false y había que acordarse de tocar 🔇 → 🔊 en el equipo que proyecta, así que
    el cronómetro se quedaba mudo sin que nadie entendiera por qué. Ahora `sonidoOn`
    es la INTENCIÓN (true por defecto) y `audioListo` dice si el navegador ya
    permitió reproducir: se intenta desbloquear al montar y, si la política de
    autoplay lo impide, al PRIMER toque o tecla en cualquier parte de la pantalla
    (no hay que acertarle al botón). Mientras falte ese gesto sale el cartel
    `<AvisoAudio/>` ("Toca la pantalla para habilitar el audio"), el botón pasa a
    🔊 ámbar pulsante y los controles flotantes van a opacidad 100. `calentarVoz()`
    gasta una utterance muda dentro del gesto porque iOS Safari ignora el primer
    speak() que no nace de uno. Los tres layouts comparten `<BotonSonido/>`.
  - **🔇 ahora silencia de verdad**: todo el audio pasa por un gain maestro
    (`salida()` en audio-marcador) y `silenciarTodo()` lo baja en 80 ms, cancela la
    voz sintetizada en curso y corta el último efecto. Antes apagar el sonido solo
    bajaba el flag y el aviso del personaje (2-3 s) seguía hablando.
    `desbloquearAudio()` devuelve el gain a 1, así que un "🔈 Probar" después de
    silenciar vuelve a oírse.
  - **Un cronómetro se identifica por su `titulo`, no por los equipos**: el insert
    del modo cronómetro pone `nombre_local='LOCAL'`/`nombre_visitante='VISITANTE'`
    fijos, y `/admin/marcadores` los mostraba así a TODOS: dos cronómetros con
    nombre guardado se veían idénticos en la lista. `nombreMarcador(m)` (lib/types,
    con `minutosSegundos`) devuelve el titulo en modo cronómetro y "LOCAL vs
    VISITANTE" en modo partido; la lista agrega chip de tipo (🕐/🏀), total y fecha
    de creación, y lo usan también el mensaje de WhatsApp y el confirm de borrar.
    Lo mismo en el preview del link: `generateMetadata` y el OG dinámico de
    `/marcador/[slug]` traen una variante de cronómetro (título + tiempo total +
    badge "CRONÓMETRO EN VIVO") en vez de "LOCAL 0 – 0 VISITANTE".
  - **Grabación local con el marcador sobreimpreso** (`/grabar/<slug>`): un
    SEGUNDO celular en trípode graba el partido mientras el primero opera el
    marcador. La cámara va a un `<video>` oculto, cada frame se copia a un
    `<canvas>` y encima se dibuja el marcador (`lib/overlay-grabacion.ts`,
    lower third con insignia + título + reloj + puntajes); lo que se graba es
    el canvas (`captureStream` → MediaRecorder), así que el archivo sale con el
    marcador quemado. El estado llega por `useMarcadorEnVivo()`, suscripción
    SOLO-LECTURA (postgres_changes + canal fast) extraída aparte para no tocar
    el visor. La página es pública y no muta nada, por eso no pide sesión ni
    clave de operador; el link se copia desde el panel de control.
    Detalles que importan: los trozos se escriben a OPFS cada 2 s (no se
    acumula media hora de video en RAM, y un corte no se lleva lo grabado),
    hay botón "guardar parte" para no terminar con un archivo gigante, el
    nombre del archivo lleva `nombreMarcador()` + fecha, y la familia de
    Orbitron se lee de la variable CSS porque next/font la renombra con hash.
    Límite del navegador: la pantalla no se puede apagar ni salir de la app —
    el sistema le corta la cámara (de ahí el wake lock y el aviso).
  - **Avisos que se oyen con música de fondo** (`<BotonPotencia/>` + cadena de
    audio): los clips de los packs vienen con picos a 0 dBFS y promedio -17
    dBFS, así que subir la ganancia a secas satura sin ganar volumen. El bus de
    VOZ ahora es paso-alto 140 Hz → realce 2.6 kHz (la banda donde la música no
    tapa a la voz) → pre-ganancia → compresor → saturador tanh → post, y el
    nivel se elige con un botón en el visor: 1 Normal (cadena transparente,
    idéntico a antes), 2 Alto (default) y 3 Máximo. Medido con OfflineAudio-
    Context sobre los 16 clips de COLOMBIANA: **+7.4 dB** y **+9.3 dB** de
    volumen percibido con el pico peor en -1 dBFS. El `drive` del saturador es
    lo que manda; la pre-ganancia casi no mueve la aguja porque el compresor ya
    nivela. Beep/bocina/efectos NO pasan por el compresor (un sonido sostenido
    saldría aplastado y más bajo que antes): se les escala la ganancia acotada
    a 0.95, así un efecto grabado a tope no distorsiona. El nivel se guarda en
    localStorage POR DISPOSITIVO, porque el refuerzo lo necesita el equipo que
    suena, no el celular del operador. Límite conocido: la voz SINTETIZADA
    (Web Speech) no pasa por Web Audio y no se puede reforzar — solo los clips
    de un pack; por eso el aviso que no tenga clip sonará más bajo.
  - Pendiente: integraciones de proyección al TV (QR del visor en el control, modo overlay
    transparente para OBS, manifest PWA para Android TV). Para repetición
    instantánea de 30 s evaluamos WebRTC entre celulares (~3 días) vs OBS en
    una laptop (replay buffer nativo + overlay como browser source, ~1 día):
    quedó pendiente de decidir si hay laptop en la cancha.

## Convenciones
- Código y UI en español. Variables/tablas en español (ya establecido en el esquema).
- Usar Tailwind. Color de acento: naranja (orange-600), tema básquet.
- Para mutaciones del lado servidor preferir Server Actions o Route Handlers.
- Nunca exponer SUPABASE_SERVICE_ROLE_KEY al navegador.