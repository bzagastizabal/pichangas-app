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

export type Modalidad = 'tradicional' | 'todos_contra_todos' | 'inteligente';

export const MODALIDADES: {
  id: Modalidad;
  nombre: string;
  resumen: string;
  detalle: string;
  garantizaLiguilla: boolean;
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
  },
  {
    id: 'todos_contra_todos',
    nombre: 'Todos contra todos',
    resumen: 'Completa la liguilla antes de repetir cruces',
    detalle:
      'La cancha se vacía en cada partido y el sistema arma el cruce que falta ' +
      'con los equipos que menos han jugado y más han esperado. Completa todos ' +
      'los cruces únicos sin repetir ninguno.',
    garantizaLiguilla: true,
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
  },
];

export const LIMITE_VICTORIAS = 2; // regla 4: dos seguidas y sales
export const DESCANSOS_OBLIGATORIOS = 1; // regla 5: descansa un partido
export const MINIMO_EQUIPOS = 3; // con 2 no hay rotacion posible
export const EQUIPOS_CON_TOPE_SEGUIDOS = 3; // la regla 7 aplica solo con 3
export const LIMITE_PARTIDOS_SEGUIDOS = 2; // regla 7: tope de partidos corridos

export type Equipo = {
  id: string;
  nombre: string;
  orden: number; // orden de llegada, 1-based; no cambia durante la jornada
};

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
};

export const REGLAS_POR_DEFECTO: Reglas = {
  duracionSeg: 300,
  puntosObjetivo: 11,
  diferenciaKo: 6,
  pausaSeg: 60,
  llevarMarcador: true,
};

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
  repeticiones: number; // partidos que repitieron un cruce ya jugado
  porcentaje: number; // 0..100
  completa: boolean;
  nota: string; // honestidad sobre si la modalidad puede completarla
};
