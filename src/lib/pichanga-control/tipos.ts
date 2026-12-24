// src/lib/pichanga-control/tipos.ts
// Tipos y constantes del utilitario "Pichanga Control" (rotación de equipos en
// la cancha los domingos). Todo el estado es JSON puro: se persiste tal cual en
// localStorage hoy y se podrá mandar a Postgres sin tocar el motor.
//
// Reglas originales de la pichanga que modela este módulo:
//   1. Los equipos se conforman por orden de llegada.
//   2. Cada partido dura 5 min corridos, 11 puntos o 6-0, lo que ocurra primero.
//   3. El perdedor sale, el ganador se queda.
//   4. Dos victorias consecutivas EN CANCHA obligan a salir.
//   5. Ese equipo descansa un partido y vuelve contra el ganador del siguiente.
//   6. Empate por tiempo: los dos salen; la moneda decide prioridad de ingreso.
//   7. Con EXACTAMENTE 3 equipos: ningun equipo juega mas de 2 partidos
//      seguidos. No es lo mismo que la regla 4 (dos victorias): con tres
//      equipos un empate devuelve a la cancha a uno de los que empataron
//      (porque solo queda un equipo esperando), y asi podria jugar tres
//      partidos corridos aunque formalmente "salio". Con 4 o mas equipos la
//      cola es larga y el caso no existe, por eso el tope solo aplica con 3.

// Van arriba del catalogo porque MODALIDADES las usa al inicializarse.
export const MINIMO_EQUIPOS = 3; // con 2 no hay rotacion posible
export const MINIMO_FICHA = 2; // la ficha de partido es justamente de dos

export type Modalidad = 'tradicional' | 'todos_contra_todos' | 'inteligente' | 'partido';

export const MODALIDADES: {
  id: Modalidad;
  nombre: string;
  resumen: string;
  detalle: string;
  // null = la liguilla no aplica (la ficha de partido tiene un solo cruce, asi
  // que prometer o negar "todos contra todos" no dice nada).
  garantizaLiguilla: boolean | null;
  // Equipos que necesita para arrancar.
  minimo: number;
}[] = [
  {
    id: 'tradicional',
    nombre: 'Pichanga tradicional',
    resumen: 'El ganador se queda, entra el siguiente de la cola',
    detalle:
      'Reglas de siempre: gana y te quedas, pierdes y sales al final de la cola. ' +
      'Dos victorias seguidas obligan a descansar un partido. Los enfrentamientos ' +
      'repetidos están permitidos: NO busca completar la liguilla.',
    garantizaLiguilla: false,
    minimo: MINIMO_EQUIPOS,
  },
  {
    id: 'todos_contra_todos',
    nombre: 'Todos contra todos',
    resumen: 'Completa la liguilla antes de repetir cruces',
    detalle:
      'La cancha se vacía en cada partido y el sistema arma el cruce que falta ' +
      'con los equipos que menos han jugado y más han esperado. Completa todos ' +
      'los cruces únicos sin repetir ninguno. Es la única modalidad que admite ' +
      'varios enfrentamientos por pareja (el triangular de 4 × 8 min).',
    garantizaLiguilla: true,
    minimo: MINIMO_EQUIPOS,
  },
  {
    id: 'inteligente',
    nombre: 'Rotación inteligente',
    resumen: 'Reglas de siempre, pero priorizando cruces que faltan',
    detalle:
      'El ganador se queda mientras tenga rivales que no haya enfrentado. Si ya ' +
      'jugó contra todos los que esperan, sale para abrir un cruce pendiente. ' +
      'Respeta el descanso y el retorno obligatorio tras dos victorias.',
    garantizaLiguilla: false,
    minimo: MINIMO_EQUIPOS,
  },
  {
    id: 'partido',
    nombre: 'Ficha de partido',
    resumen: 'Un solo partido entre 2 equipos, dividido en periodos',
    detalle:
      'Dos equipos y nada de rotacion: no hay cola, ni descansos, ni cruces que ' +
      'completar. El partido se parte en los periodos que elijas (4 × 10 min, ' +
      '4 × 8, 2 × 20) y el marcador de cada uno se suma al total; la ficha ' +
      'guarda el parcial de cada periodo y decide el partido con la suma. Si ' +
      'terminan iguales se agrega tiempo extra.',
    garantizaLiguilla: null,
    minimo: MINIMO_FICHA,
  },
];

export const LIMITE_VICTORIAS = 2; // regla 4: dos seguidas y sales
export const DESCANSOS_OBLIGATORIOS = 1; // regla 5: descansa un partido
export const EQUIPOS_CON_TOPE_SEGUIDOS = 3; // la regla 7 aplica solo con 3
export const LIMITE_PARTIDOS_SEGUIDOS = 2; // regla 7: tope de partidos corridos

/** Equipos que necesita cada modalidad para iniciar. */
export function minimoEquipos(modalidad: Modalidad): number {
  return modalidad === 'partido' ? MINIMO_FICHA : MINIMO_EQUIPOS;
}

export type Equipo = {
  id: string;
  nombre: string;
  orden: number; // orden de llegada, 1-based; no cambia durante la jornada
  // Color del chaleco. En la cancha los equipos se reconocen por el color
  // antes que por el nombre ("los rojos ganan"), asi que viaja hasta el
  // marcador de la TV (`color_local`/`color_visitante`).
  color: ColorEquipoId;
};

// Paleta fija en vez de color libre: son los chalecos que hay en la bolsa, y
// un selector de 10 puntos se usa con una mano mientras llega gente. El `hex`
// es lo unico que entiende el marcador; las clases de Tailwind tienen que
// estar escritas completas porque el JIT no arma nombres de clase al vuelo.
export type ColorEquipoId =
  | 'naranja' | 'azul' | 'rojo' | 'verde' | 'verde_neon' | 'amarillo'
  | 'celeste' | 'morado' | 'rosado' | 'blanco' | 'negro';

export type ColorEquipo = {
  id: ColorEquipoId;
  nombre: string;
  hex: string; // lo que se manda al marcador
  punto: string; // circulito relleno
  texto: string; // nombre del equipo
  borde: string; // anillo del selector activo
  // Chaleco claro: el texto encima va en negro. Vive aqui y no en una lista
  // suelta del boton, que es donde se olvidaba al agregar un color.
  claro?: boolean;
};

export const COLORES_EQUIPO: ColorEquipo[] = [
  { id: 'naranja', nombre: 'Naranja', hex: '#f97316', punto: 'bg-orange-500', texto: 'text-orange-300', borde: 'ring-orange-400' },
  { id: 'azul', nombre: 'Azul', hex: '#3b82f6', punto: 'bg-blue-500', texto: 'text-blue-300', borde: 'ring-blue-400' },
  { id: 'rojo', nombre: 'Rojo', hex: '#ef4444', punto: 'bg-red-500', texto: 'text-red-300', borde: 'ring-red-400' },
  { id: 'verde', nombre: 'Verde', hex: '#22c55e', punto: 'bg-green-500', texto: 'text-green-300', borde: 'ring-green-400' },
  // El chaleco fosforescente: al lado del verde normal tiene que distinguirse
  // de un vistazo, por eso tira a limon y no a verde claro.
  { id: 'verde_neon', nombre: 'Verde fosforescente', hex: '#a3e635', punto: 'bg-lime-400', texto: 'text-lime-300', borde: 'ring-lime-400', claro: true },
  { id: 'amarillo', nombre: 'Amarillo', hex: '#eab308', punto: 'bg-yellow-400', texto: 'text-yellow-300', borde: 'ring-yellow-400', claro: true },
  { id: 'celeste', nombre: 'Celeste', hex: '#38bdf8', punto: 'bg-sky-400', texto: 'text-sky-300', borde: 'ring-sky-400' },
  { id: 'morado', nombre: 'Morado', hex: '#a855f7', punto: 'bg-purple-500', texto: 'text-purple-300', borde: 'ring-purple-400' },
  { id: 'rosado', nombre: 'Rosado', hex: '#ec4899', punto: 'bg-pink-500', texto: 'text-pink-300', borde: 'ring-pink-400' },
  { id: 'blanco', nombre: 'Blanco', hex: '#f1f5f9', punto: 'bg-slate-100', texto: 'text-slate-100', borde: 'ring-slate-200', claro: true },
  // El negro de verdad desaparece sobre el fondo del marcador: se proyecta
  // como gris para que el nombre se lea desde la tribuna.
  { id: 'negro', nombre: 'Negro', hex: '#71717a', punto: 'bg-zinc-600', texto: 'text-zinc-300', borde: 'ring-zinc-400' },
];

export const COLOR_POR_DEFECTO: ColorEquipoId = 'naranja';

export function colorEquipo(id: string | null | undefined): ColorEquipo {
  return COLORES_EQUIPO.find((c) => c.id === id) ?? COLORES_EQUIPO[0];
}

// Como se decide el cruce completo cuando una pareja se enfrenta varias veces.
// 'puntos': suma de todos los enfrentamientos (los 4 cuartos de un partido).
// 'enfrentamientos': cuantos gano cada uno, y la suma de puntos desempata.
export type CriterioCruce = 'puntos' | 'enfrentamientos';

export const CRITERIOS_CRUCE: { id: CriterioCruce; nombre: string; detalle: string }[] = [
  {
    id: 'puntos',
    nombre: 'Suma de puntos',
    detalle: 'Gana el cruce quien acumule mas puntos sumando todos los enfrentamientos.',
  },
  {
    id: 'enfrentamientos',
    nombre: 'Enfrentamientos ganados',
    detalle: 'Gana quien se lleve mas enfrentamientos; si empatan, decide la suma de puntos.',
  },
];

export const MAX_VUELTAS = 8;
// Tope del contador de faltas de equipo. No es una regla: es para que un
// dedo pegado al +1 no deje un numero absurdo en el acta.
export const MAX_FALTAS = 99;
export const MAX_PRORROGAS = 6; // tiempos extra que se pueden agregar a una ficha
export const PRORROGA_SEG = 300; // 5 min, el extra de siempre

export type Reglas = {
  duracionSeg: number; // 300 = 5 min corridos
  puntosObjetivo: number; // 11 puntos y se termina
  diferenciaKo: number; // 6 contra 0 y se termina
  pausaSeg: number; // cambio de equipos entre partidos (solo para estimaciones)
  // El marcador es OPCIONAL: en la cancha muchas veces solo se registra quien
  // gano. Con esto en false el tablero esconde los botones de puntos y el
  // partido se cierra por tiempo o a mano; los cierres por 11 puntos y por
  // 6-0 necesitan marcador, asi que tambien quedan fuera.
  llevarMarcador: boolean;
  // Cuantas veces se enfrenta cada pareja en "todos contra todos" (1 = una
  // vuelta, como siempre). 4 arma el triangular del club: cuatro
  // enfrentamientos de 8 min que sumados son un partido de cuatro cuartos.
  // Las otras modalidades la ignoran (ahi manda la cola, no la liguilla).
  vueltas: number;
  criterioCruce: CriterioCruce;
  // true = los enfrentamientos de una pareja van DE CORRIDO (cuartos de un
  // mismo partido, el tercer equipo espera); false = intercalados con los
  // otros cruces, que es como sale el triangular de toda la vida.
  cruceSeguido: boolean;
  // Apaga los cierres por puntos y por 6-0: se juega el tiempo completo. En un
  // partido por cuartos el cierre a los 11 cortaria el cuarto por la mitad.
  jugarAlTiempo: boolean;
  // Contar las FALTAS DE EQUIPO de cada periodo. Se reinician con cada cuarto
  // (asi se juega: la quinta falta del cuarto pone al rival en bonus) y se
  // guardan en el acta junto al parcial. Apagado en la pichanga de 5 min,
  // donde nadie lleva la cuenta; encendido en la ficha de partido.
  llevarFaltas: boolean;
  // Tiempos extra ya concedidos en la ficha de partido. Va aparte de `vueltas`
  // para que la ficha siga sabiendo cual era el formato: con 4 cuartos y una
  // prorroga, el quinto periodo se llama TE1 y no "cuarto 5".
  prorrogas: number;
};

export const REGLAS_POR_DEFECTO: Reglas = {
  duracionSeg: 300,
  puntosObjetivo: 11,
  diferenciaKo: 6,
  pausaSeg: 60,
  llevarMarcador: true,
  vueltas: 1,
  criterioCruce: 'puntos',
  cruceSeguido: false,
  jugarAlTiempo: false,
  llevarFaltas: false,
  prorrogas: 0,
};

// Atajo del formato que juega el club: triangular de 4 enfrentamientos de 8
// min por pareja, al tiempo (sin cierre por puntos) y con el ganador por suma.
export const REGLAS_TRIANGULAR: Reglas = {
  duracionSeg: 480,
  puntosObjetivo: 11,
  diferenciaKo: 6,
  pausaSeg: 60,
  llevarMarcador: true,
  vueltas: 4,
  criterioCruce: 'puntos',
  cruceSeguido: false,
  jugarAlTiempo: true,
  llevarFaltas: false,
  prorrogas: 0,
};

// Formatos de la ficha de partido. El marcador es obligatorio (una ficha sin
// puntos no es una ficha) y se juega al tiempo: cortar un cuarto a los 11
// puntos dejaria el partido decidido por un periodo suelto.
export type FormatoFicha = {
  id: string;
  nombre: string;
  detalle: string;
  cuartos: number;
  minutos: number;
};

export const FORMATOS_FICHA: FormatoFicha[] = [
  { id: 'fiba', nombre: '4 × 10 min', detalle: 'Partido FIBA completo', cuartos: 4, minutos: 10 },
  { id: 'club', nombre: '4 × 8 min', detalle: 'El que juega el club', cuartos: 4, minutos: 8 },
  { id: 'mitades', nombre: '2 × 20 min', detalle: 'Dos tiempos corridos', cuartos: 2, minutos: 20 },
  { id: 'corrido', nombre: '1 × 20 min', detalle: 'Un solo periodo', cuartos: 1, minutos: 20 },
];

export function reglasFicha(cuartos: number, minutos: number, base?: Reglas): Reglas {
  return {
    ...(base ?? REGLAS_POR_DEFECTO),
    duracionSeg: Math.round(minutos * 60),
    pausaSeg: 120, // descanso entre periodos, solo para la estimacion
    llevarMarcador: true,
    vueltas: Math.max(1, Math.min(MAX_VUELTAS, Math.round(cuartos))),
    criterioCruce: 'puntos',
    cruceSeguido: true,
    jugarAlTiempo: true,
    llevarFaltas: true,
    prorrogas: 0,
  };
}

export const REGLAS_FICHA: Reglas = reglasFicha(4, 10);

export type Resultado = 'local' | 'visitante' | 'empate';
export type Lado = 'local' | 'visitante';

// Por qué se cerró el partido. 'puntos' = llegó a 11; 'ko' = 6-0;
// 'tiempo' = se acabaron los 5 min; 'manual' = lo cortó el organizador.
export type MotivoFin = 'puntos' | 'ko' | 'tiempo' | 'manual';

// Qué criterio terminó decidiendo el enfrentamiento. Legible por máquina para
// que el tablero pinte el chip y el simulador cuente sin parsear textos.
export type CodigoDecision =
  | 'cola' // tradicional: entra el siguiente de la cola
  | 'cruce_nuevo' // el ganador se queda y enfrenta a alguien nuevo
  | 'rotacion_cruces' // el ganador sale para abrir un cruce pendiente
  | 'par_pendiente' // cancha vacía: se arma un cruce que falta
  | 'repeticion' // ya no quedan cruces nuevos: se repite el menos jugado
  | 'retorno' // retorno obligatorio tras dos victorias
  | 'cuarto' // siguiente enfrentamiento del mismo cruce (partido por cuartos)
  | 'manual'; // lo fijó el organizador

// Un enfrentamiento propuesto por el motor. `motivo`/`reglas`/`conflictos`
// existen porque el requisito es explicar la decisión, no solo tomarla.
export type Enfrentamiento = {
  localId: string;
  visitanteId: string;
  codigo: CodigoDecision;
  topeAplicado: boolean; // la regla 7 obligó a alguien a descansar
  // Alguien entra habiendo jugado el partido anterior sin ser el ganador que
  // se queda: pasa cuando no hay manera de armar el partido de otra forma.
  sinDescanso: boolean;
  obligatorio: boolean; // viene del retorno tras dos victorias (regla 5)
  nuevoCruce: boolean; // estas dos no se habían enfrentado nunca
  repeticiones: number; // veces que ya se enfrentaron antes de este partido
  motivo: string; // una línea para el tablero
  reglas: string[]; // criterios aplicados, en orden de prioridad
  conflictos: string[]; // reglas que NO se pudieron cumplir + alternativa tomada
};

export type Partido = Enfrentamiento & {
  numero: number;
  puntosLocal: number;
  puntosVisitante: number;
  // Faltas de equipo cometidas en ESTE periodo (0 si no se llevan). Se guardan
  // por partido porque es como se cuentan: cada cuarto arranca de nuevo.
  faltasLocal: number;
  faltasVisitante: number;
  conMarcador: boolean; // false = se anoto solo quien gano, sin puntos
  resultado: Resultado;
  motivoFin: MotivoFin;
  duracionSeg: number;
  monedaId: string | null; // en empate, quién ganó el lanzamiento de moneda
  finMs: number;
};

// Reloj sin drift: mientras corre, el restante se calcula con Date.now().
export type Reloj = {
  corriendo: boolean;
  inicioMs: number | null; // instante en que se pulsó play
  restanteMs: number; // restante congelado al pausar
};

export type Retorno = {
  equipoId: string;
  descansos: number; // partidos que ya descansó
};

export type Jornada = {
  id: string;
  // Enlace público: /pichanga/<slug>. Se genera al crear, aunque la jornada
  // todavía no se haya subido a la base.
  slug: string;
  nombre: string;
  creadaMs: number;

  // --- enlace con el módulo Marcadores (proyección en la TV) ---
  marcadorId: string | null;
  marcadorSlug: string | null;

  // --- sincronización con Supabase (ver almacen/remoto) ---
  actualizadaMs: number; // último cambio local
  subidaMs: number; // valor de actualizadaMs que se subió con éxito (0 = nunca)
  revRemota: number; // `rev` de la fila remota que conocemos
  inicioMs: number | null; // cuándo arrancó la jornada (base de las esperas)
  modalidad: Modalidad;
  reglas: Reglas;
  esDemo: boolean; // datos de demostración, nunca resultados reales
  iniciada: boolean;
  cerrada: boolean;
  equipos: Equipo[];
  historial: Partido[];

  // --- estado de la rotación ---
  cancha: Enfrentamiento | null; // partido en curso (o listo para empezar)
  puntosLocal: number;
  puntosVisitante: number;
  // Faltas de equipo del periodo en curso. Vuelven a cero con el partido
  // siguiente, igual que los puntos.
  faltasLocal: number;
  faltasVisitante: number;
  reloj: Reloj;
  cola: string[]; // esperando, en orden de prioridad de ingreso
  retorno: Retorno | null; // equipo descansando con retorno garantizado
  victoriasEnCancha: Record<string, number>; // se reinicia al salir de cancha
  rachaVictorias: Record<string, number>; // racha real: se reinicia al no ganar
  esperaDesdeMs: Record<string, number | null>; // null = está en cancha
  esperaAcumSeg: Record<string, number>;
  canchaAcumSeg: Record<string, number>;
  ingresos: Record<string, number>; // veces que entró a la cancha

  pila: Instantanea[]; // para deshacer el último resultado
};

export type Instantanea = Omit<Jornada, 'pila'>;

export const MAX_DESHACER = 12;

export type EstadisticaEquipo = {
  equipo: Equipo;
  jugados: number;
  ganados: number;
  perdidos: number;
  empatados: number;
  rachaVictorias: number;
  victoriasEnCancha: number;
  partidosSeguidos: number; // partidos corridos jugados hasta ahora
  topeSeguidos: boolean; // llego al tope de la regla 7 (solo con 3 equipos)
  tiempoCanchaSeg: number;
  tiempoEsperaSeg: number;
  puntosFavor: number; // solo de los partidos con marcador registrado
  puntosContra: number;
  faltas: number; // faltas de equipo sumadas de todos los periodos del acta
  ingresos: number;
  enCancha: boolean;
  descansando: boolean; // tiene retorno pendiente
  posicionCola: number | null; // 1-based
  rivalesPendientes: string[]; // ids con los que no se ha cruzado
};

export type Matriz = {
  equipos: Equipo[];
  veces: number[][]; // [i][j] = veces que i enfrentó a j (diagonal = -1)
};

export type Liguilla = {
  crucesTotales: number; // n*(n-1)/2
  crucesJugados: number; // pares distintos ya enfrentados
  crucesPendientes: number;
  repeticiones: number; // enfrentamientos de mas sobre los que pide el formato
  porcentaje: number; // 0..100
  completa: boolean;
  nota: string; // honestidad sobre si la modalidad puede completarla
  // Con varias vueltas el cruce no se cierra en un partido: estos campos
  // cuentan enfrentamientos (cuartos), no parejas.
  vueltas: number; // enfrentamientos que pide el formato por pareja
  enfrentamientosTotales: number; // crucesTotales * vueltas
  enfrentamientosJugados: number;
  crucesCompletos: number; // parejas que ya jugaron sus `vueltas`
};

// Un cruce completo (la "serie"): todos los enfrentamientos entre dos equipos.
// Con vueltas = 1 es el partido de siempre; con 4 son los cuartos de un
// partido cuyo resultado sale de sumar (o de contar) los enfrentamientos.
export type SerieCruce = {
  aId: string;
  bId: string;
  numeros: number[]; // numeros de partido del acta, en orden
  jugados: number;
  objetivo: number; // cuantos pide el formato
  puntosA: number;
  puntosB: number;
  ganadosA: number;
  ganadosB: number;
  empatados: number;
  conMarcador: boolean; // algun enfrentamiento se jugo con marcador
  completa: boolean;
  ganadorId: string | null; // null = empatado o todavia sin decidir
  criterio: CriterioCruce; // con cual se decidio (puede caer a enfrentamientos)
  detalle: string; // por que gana quien gana, para el chip del tablero
};


// ---- ficha de partido (modalidad `partido`) -------------------------------
//
// La ficha es el acta de UN partido entre dos equipos: cada periodo guarda su
// parcial y el partido se decide con la suma. Igual que las series, se DERIVA
// del historial, asi que corregir un periodo en el acta corrige el total.

export type TipoPeriodo = 'cuarto' | 'tiempo' | 'periodo';

export type PeriodoFicha = {
  indice: number; // 0-based sobre el total (cuartos + prorrogas)
  corta: string; // C1, T2, TE1 — para la cabecera de la tabla
  nombre: string; // Cuarto 1, Tiempo extra 2
  extra: boolean; // es tiempo extra
  numero: number | null; // numero del partido en el acta (null = sin jugar)
  jugado: boolean;
  enCurso: boolean; // es el periodo que esta en cancha ahora
  puntosA: number;
  puntosB: number;
  faltasA: number;
  faltasB: number;
  conMarcador: boolean;
  resultado: Resultado | null;
  duracionSeg: number;
};

export type Ficha = {
  aId: string; // local de la ficha (orden de llegada); los lados no rotan
  bId: string;
  tipo: TipoPeriodo;
  cuartos: number; // periodos del formato, sin contar prorrogas
  prorrogas: number;
  total: number; // cuartos + prorrogas
  periodos: PeriodoFicha[];
  jugados: number;
  puntosA: number;
  puntosB: number;
  ganadosA: number; // periodos ganados (el parcial de cada uno)
  ganadosB: number;
  empatados: number;
  conMarcador: boolean;
  // Faltas de equipo del partido completo. `conFaltas` dice si alguna vez se
  // contaron: con cero faltas en todo el partido la fila sobra.
  faltasA: number;
  faltasB: number;
  conFaltas: boolean;
  completo: boolean; // ya se jugaron todos los periodos
  ganadorId: string | null; // null = empatado o sin terminar
  empatado: boolean; // terminado y sin ganador: toca tiempo extra
  detalle: string;
  duracionSeg: number; // tiempo efectivamente jugado
};
