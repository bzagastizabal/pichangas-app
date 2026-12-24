// scripts/probar-rotacion.ts
// Pruebas del motor de rotación de Pichanga Control (requisito 13/14: la
// prioridad es la PRECISIÓN del algoritmo, probado con 3, 4, 5, 6 y 7 equipos,
// con dos victorias consecutivas, empates, equipos con distinta cantidad de
// partidos y cruces pendientes).
//
//   npm run probar:rotacion
//
// No es un framework: corre jornadas completas contra el motor real y verifica
// invariantes después de CADA partido. Sale con código 1 si algo falla.

import {
  acumuladoFicha,
  agregarEquipo,
  agregarProrroga,
  contarCruces,
  crearJornada,
  crucePendiente,
  cuartosDe,
  deshacer,
  editarPartido,
  esFicha,
  estadisticas,
  fichaDePartido,
  fijarFaltas,
  fijarPuntos,
  finPorRegla,
  iniciarJornada,
  liguilla,
  marcadorFicha,
  nombrePeriodo,
  partidosSeguidos,
  periodoEnCancha,
  quitarPartido,
  registrarResultado,
  resultadoDePuntos,
  seriesDeCruce,
  seriesGanadas,
  sumarFalta,
  sumarPuntos,
  topePartidosSeguidos,
  vecesEntre,
  vueltasDe,
} from '../src/lib/pichanga-control/motor';
import {
  compararModalidades,
  rngSembrado,
  simular,
} from '../src/lib/pichanga-control/simulador';
import { normalizarJornada } from '../src/lib/pichanga-control/almacen';
import {
  FALTAS_BONUS,
  enBonus,
} from '../src/lib/types';
import {
  LIMITE_VICTORIAS,
  MAX_FALTAS,
  MINIMO_FICHA,
  MODALIDADES,
  minimoEquipos,
  REGLAS_FICHA,
  REGLAS_TRIANGULAR,
  reglasFicha,
  type Jornada,
  type Modalidad,
  type Reglas,
  type Resultado,
} from '../src/lib/pichanga-control/tipos';

let fallos = 0;
let comprobaciones = 0;

function comprobar(ok: boolean, mensaje: string): void {
  comprobaciones++;
  if (!ok) {
    fallos++;
    console.log(`   ✗ ${mensaje}`);
  }
}

function titulo(t: string): void {
  console.log(`\n${t}\n${'─'.repeat(t.length)}`);
}

const MODALIDADES_IDS: Modalidad[] = ['tradicional', 'todos_contra_todos', 'inteligente'];

function nombres(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `E${i + 1}`);
}

function nuevaJornada(n: number, modalidad: Modalidad): Jornada {
  let j = crearJornada({ modalidad, creadaMs: 0, reglas: { llevarMarcador: false } });
  for (const nombre of nombres(n)) j = agregarEquipo(j, nombre, 0);
  return iniciarJornada(j, 0);
}

/** Quién se quedó en cancha tras el último resultado. */
function permaneceEn(j: Jornada): string | null {
  const u = j.historial[j.historial.length - 1];
  if (!u || !j.cancha) return null;
  const g = u.resultado === 'local' ? u.localId : u.resultado === 'visitante' ? u.visitanteId : null;
  if (!g) return null;
  return g === j.cancha.localId || g === j.cancha.visitanteId ? g : null;
}

function parPendienteEntre(j: Jornada, ids: string[]): [string, string] | null {
  const cruces = contarCruces(j.historial);
  for (let i = 0; i < ids.length; i++) {
    for (let k = i + 1; k < ids.length; k++) {
      if (vecesEntre(cruces, ids[i], ids[k]) === 0) return [ids[i], ids[k]];
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 1. Invariantes sobre jornadas aleatorias
// ---------------------------------------------------------------------------

type Conteo = { partidos: number; empates: number; retornos: number; topes: number };

function correrJornada(
  n: number,
  modalidad: Modalidad,
  semilla: number,
  partidos: number,
  probEmpate: number,
): Conteo {
  const rnd = rngSembrado(semilla);
  let j = nuevaJornada(n, modalidad);
  const conteo: Conteo = { partidos: 0, empates: 0, retornos: 0, topes: 0 };
  const etiqueta = `${n} equipos / ${modalidad} / semilla ${semilla}`;
  const tope = topePartidosSeguidos(n);
  // El motor limpia `retorno` en cuanto convoca al equipo, así que la regla 5
  // se vigila desde fuera: a quién le toca volver y en qué partido salió.
  let porVolver: { id: string; salioEn: number } | null = null;

  for (let i = 0; i < partidos; i++) {
    // --- invariantes del estado ANTES de jugar ---
    comprobar(j.cancha != null, `${etiqueta}: se quedó sin enfrentamiento en el partido ${i + 1}`);
    const prop = j.cancha;
    if (!prop) break;

    comprobar(
      prop.localId !== prop.visitanteId,
      `${etiqueta}: un equipo se enfrentaría a sí mismo`,
    );

    // Partición: cada equipo está EN CANCHA, en la COLA o DESCANSANDO. Nunca
    // en dos sitios, nunca en ninguno.
    const ubicaciones = new Map<string, number>();
    for (const e of j.equipos) ubicaciones.set(e.id, 0);
    for (const id of [prop.localId, prop.visitanteId]) {
      ubicaciones.set(id, (ubicaciones.get(id) ?? 0) + 1);
    }
    for (const id of j.cola) ubicaciones.set(id, (ubicaciones.get(id) ?? 0) + 1);
    if (j.retorno) {
      ubicaciones.set(j.retorno.equipoId, (ubicaciones.get(j.retorno.equipoId) ?? 0) + 1);
    }
    const malUbicados = [...ubicaciones.entries()].filter(([, v]) => v !== 1);
    comprobar(
      malUbicados.length === 0,
      `${etiqueta}: equipos mal ubicados (cancha/cola/descanso): ${JSON.stringify(malUbicados)}`,
    );

    // Regla 4: nadie acumula más de dos victorias en cancha.
    const excedidos = Object.entries(j.victoriasEnCancha).filter(
      ([, v]) => v > LIMITE_VICTORIAS,
    );
    comprobar(excedidos.length === 0, `${etiqueta}: racha en cancha > ${LIMITE_VICTORIAS}`);

    // Regla 5: el que gana dos seguidas descansa UN partido exacto y vuelve
    // contra el ganador de ese partido.
    if (porVolver) {
      const descansados = j.historial.length - porVolver.salioEn;
      const juega = prop.localId === porVolver.id || prop.visitanteId === porVolver.id;
      if (descansados === 0) {
        comprobar(
          !juega,
          `${etiqueta}: ${porVolver.id} debía descansar un partido y fue convocado enseguida`,
        );
      } else if (descansados === 1) {
        comprobar(juega, `${etiqueta}: ${porVolver.id} ya descansó y no fue convocado`);
        comprobar(
          prop.obligatorio,
          `${etiqueta}: el retorno de ${porVolver.id} no quedó marcado como obligatorio`,
        );
        const descanso = j.historial[j.historial.length - 1];
        const ganador =
          descanso.resultado === 'local'
            ? descanso.localId
            : descanso.resultado === 'visitante'
              ? descanso.visitanteId
              : null;
        const rival = prop.localId === porVolver.id ? prop.visitanteId : prop.localId;
        if (ganador && rival !== ganador) {
          // Única excusa aceptable: con 3 equipos, ese ganador llegó al tope de
          // partidos seguidos (regla 7) y la propuesta lo dice.
          comprobar(
            tope != null && partidosSeguidos(j.historial, ganador) >= tope && prop.topeAplicado,
            `${etiqueta}: ${porVolver.id} debía volver contra el ganador ${ganador} y le toca ` +
              `${rival} sin que la regla 7 lo justifique`,
          );
        }
        porVolver = null;
      }
    }

    // Regla 7 (solo 3 equipos): nadie juega más de dos partidos seguidos.
    if (tope != null) {
      for (const e of j.equipos) {
        const seguidos =
          partidosSeguidos(j.historial, e.id) +
          (prop.localId === e.id || prop.visitanteId === e.id ? 1 : 0);
        comprobar(
          seguidos <= tope,
          `${etiqueta}: ${e.nombre} jugaría ${seguidos} partidos seguidos (tope ${tope})`,
        );
      }
    }

    // Requisito 4.A: no repetir cruces mientras existan pendientes (salvo
    // retorno obligatorio, que manda, y salvo la modalidad tradicional, donde
    // los repetidos están permitidos a propósito).
    if (modalidad !== 'tradicional' && !prop.obligatorio && prop.repeticiones > 0) {
      const perm = permaneceEn(j);
      let disponibles = [...j.cola, ...(perm ? [perm] : [])];
      if (prop.topeAplicado && tope != null) {
        disponibles = disponibles.filter((id) => partidosSeguidos(j.historial, id) < tope);
      }
      const pendiente = parPendienteEntre(j, disponibles);
      comprobar(
        pendiente == null,
        `${etiqueta}: repitió ${prop.localId} vs ${prop.visitanteId} teniendo pendiente ` +
          `${pendiente?.[0]} vs ${pendiente?.[1]}`,
      );
    }
    if (prop.topeAplicado) conteo.topes++;

    // --- se juega ---
    const x = rnd();
    const resultado: Resultado =
      x < probEmpate ? 'empate' : x < probEmpate + (1 - probEmpate) / 2 ? 'local' : 'visitante';
    const monedaId = rnd() < 0.5 ? prop.localId : prop.visitanteId;
    const retornoAntes = j.retorno?.equipoId ?? null;
    const t = (i + 1) * 360_000;
    const antes = j;
    j = registrarResultado(j, { resultado, monedaId, motivoFin: 'tiempo' }, t);
    comprobar(j !== antes, `${etiqueta}: registrarResultado no hizo nada`);
    comprobar(
      j.historial.length === antes.historial.length + 1,
      `${etiqueta}: el historial no creció`,
    );
    conteo.partidos++;
    if (resultado === 'empate') {
      conteo.empates++;
      // Regla 6: los dos salen de la cancha.
      const siguen =
        j.cancha != null &&
        (j.cancha.localId === prop.localId ||
          j.cancha.localId === prop.visitanteId ||
          j.cancha.visitanteId === prop.localId ||
          j.cancha.visitanteId === prop.visitanteId);
      if (n > 3) {
        comprobar(
          !siguen || (j.cancha?.sinDescanso ?? false),
          `${etiqueta}: tras empatar, uno de los dos siguió en cancha habiendo ${n} equipos ` +
            'y sin quedar marcado como "sin descanso"',
        );
      }
    }
    if (j.retorno && j.retorno.equipoId !== retornoAntes) {
      conteo.retornos++;
      porVolver = { id: j.retorno.equipoId, salioEn: j.historial.length };
    }
  }
  return conteo;
}

titulo('1. Invariantes en jornadas aleatorias (reglas 1 a 7)');
for (const n of [3, 4, 5, 6, 7]) {
  for (const modalidad of MODALIDADES_IDS) {
    let total = 0;
    let empates = 0;
    let retornos = 0;
    let topes = 0;
    const antesFallos = fallos;
    for (let s = 0; s < 40; s++) {
      // Tres niveles de empate: sin empates, realista y exagerado.
      const prob = s % 3 === 0 ? 0 : s % 3 === 1 ? 0.15 : 0.4;
      const c = correrJornada(n, modalidad, 1000 + s * 131, n * (n - 1) + 6, prob);
      total += c.partidos;
      empates += c.empates;
      retornos += c.retornos;
      topes += c.topes;
    }
    const estado = fallos === antesFallos ? 'OK' : `${fallos - antesFallos} FALLOS`;
    console.log(
      `   ${String(n).padStart(2)} equipos · ${modalidad.padEnd(19)} ` +
        `${String(total).padStart(4)} partidos · ${String(empates).padStart(3)} empates · ` +
        `${String(retornos).padStart(3)} retornos · ${String(topes).padStart(3)} topes · ${estado}`,
    );
  }
}

// ---------------------------------------------------------------------------
// 2. Reglas duras, caso por caso
// ---------------------------------------------------------------------------

titulo('2. Casos dirigidos');

// 2.a No se puede iniciar con menos de 3 equipos.
{
  let j = crearJornada({ creadaMs: 0 });
  j = agregarEquipo(j, 'Uno', 0);
  j = agregarEquipo(j, 'Dos', 0);
  const dos = iniciarJornada(j, 0);
  comprobar(!dos.iniciada, 'con 2 equipos la jornada no debería iniciar');
  const tres = iniciarJornada(agregarEquipo(j, 'Tres', 0), 0);
  comprobar(tres.iniciada, 'con 3 equipos la jornada debería iniciar');
  comprobar(tres.cancha != null, 'al iniciar debería haber un enfrentamiento armado');
  console.log('   ✓ mínimo de 3 equipos para iniciar');
}

// 2.b Sin dos equipos asignados no se registra resultado (requisito 7).
{
  let j = crearJornada({ creadaMs: 0 });
  j = agregarEquipo(j, 'Uno', 0);
  const igual = registrarResultado(j, { resultado: 'local' }, 0);
  comprobar(igual === j, 'registrar sin partido asignado debería ser una no-operación');
  console.log('   ✓ no se registra un resultado sin partido en cancha');
}

// 2.c Dos victorias consecutivas: sale, descansa uno y vuelve contra el ganador.
{
  let j = nuevaJornada(5, 'tradicional');
  const a = j.cancha!.localId;
  j = registrarResultado(j, { resultado: 'local' }, 1000); // gana A
  comprobar(
    j.cancha!.localId === a || j.cancha!.visitanteId === a,
    'el ganador debería quedarse en cancha tras una victoria',
  );
  const ganaA = j.cancha!.localId === a ? 'local' : 'visitante';
  j = registrarResultado(j, { resultado: ganaA as Resultado }, 2000); // segunda de A
  comprobar(j.retorno?.equipoId === a, 'tras dos victorias debería quedar en retorno pendiente');
  comprobar(
    j.cancha!.localId !== a && j.cancha!.visitanteId !== a,
    'el equipo con dos victorias debe descansar el siguiente partido',
  );
  const descanso = j.cancha!;
  j = registrarResultado(j, { resultado: 'local' }, 3000);
  const vuelve = j.cancha!;
  comprobar(vuelve.obligatorio, 'el retorno debería venir marcado como obligatorio');
  comprobar(
    vuelve.localId === descanso.localId && vuelve.visitanteId === a,
    'debe volver contra el ganador del partido que se jugó durante su descanso',
  );
  console.log('   ✓ regla 4 + 5: sale, descansa un partido y vuelve contra el ganador');
}

// 2.d Empate: los dos descansan y la moneda da la prioridad de ingreso.
{
  let j = nuevaJornada(5, 'tradicional');
  const { localId, visitanteId } = j.cancha!;
  j = registrarResultado(j, { resultado: 'empate', monedaId: visitanteId }, 1000);
  const enCancha = [j.cancha!.localId, j.cancha!.visitanteId];
  comprobar(
    !enCancha.includes(localId) && !enCancha.includes(visitanteId),
    'tras un empate los dos equipos deben salir de la cancha',
  );
  comprobar(
    j.cola.indexOf(visitanteId) < j.cola.indexOf(localId),
    'el ganador de la moneda debe tener prioridad de ingreso sobre el otro',
  );
  console.log('   ✓ regla 6: empate saca a los dos y la moneda ordena el reingreso');
}

// 2.e Con 3 equipos un empate NO puede producir tres partidos seguidos.
{
  let j = nuevaJornada(3, 'tradicional');
  const a = j.cancha!.localId;
  const b = j.cancha!.visitanteId;
  // Empatan A y B: la moneda la gana A, así que A vuelve a entrar enseguida.
  j = registrarResultado(j, { resultado: 'empate', monedaId: a }, 1000);
  comprobar(
    j.cancha!.localId === a || j.cancha!.visitanteId === a,
    'con 3 equipos, tras el empate debe entrar el ganador de la moneda',
  );
  // A gana su segundo partido: por la regla 3 se quedaría, pero ya jugó dos
  // seguidos, así que la regla 7 lo manda a descansar.
  const ladoA: Resultado = j.cancha!.localId === a ? 'local' : 'visitante';
  j = registrarResultado(j, { resultado: ladoA }, 2000);
  const tercero = j.cancha!;
  comprobar(
    tercero.localId !== a && tercero.visitanteId !== a,
    'con 3 equipos nadie juega 3 partidos seguidos, aunque gane (regla 7)',
  );
  comprobar(
    tercero.topeAplicado,
    'el enfrentamiento debería venir marcado con el tope de partidos seguidos',
  );
  comprobar(
    tercero.conflictos.some((c) => c.includes('regla 7')),
    'el tablero debería explicar que la regla 7 pisó la regla 3',
  );
  comprobar(
    [tercero.localId, tercero.visitanteId].includes(b),
    'deberían entrar los otros dos equipos',
  );
  console.log('   ✓ regla 7: con 3 equipos el ganador sale si ya jugó dos seguidos');
}

// 2.f Deshacer restaura el estado completo.
{
  let j = nuevaJornada(6, 'inteligente');
  for (let i = 0; i < 5; i++) {
    j = registrarResultado(j, { resultado: i % 2 ? 'local' : 'visitante' }, i * 1000);
  }
  const antes = JSON.stringify(j);
  const despues = registrarResultado(j, { resultado: 'local' }, 9000);
  comprobar(JSON.stringify(despues) !== antes, 'registrar debería cambiar el estado');
  const vuelta = deshacer(despues);
  comprobar(JSON.stringify(vuelta) === antes, 'deshacer debería restaurar el estado exacto');
  comprobar(
    JSON.stringify(deshacer(deshacer(despues))) === JSON.stringify(deshacer(deshacer(despues))),
    'deshacer debería ser estable',
  );
  console.log('   ✓ deshacer restaura el estado anterior byte a byte');
}

// 2.g Equipo que llega tarde: entra enseguida por tener menos partidos.
{
  let j = nuevaJornada(5, 'inteligente');
  for (let i = 0; i < 4; i++) {
    j = registrarResultado(j, { resultado: 'local' }, (i + 1) * 360_000);
  }
  const tarde = agregarEquipo(j, 'Tarde', 5 * 360_000);
  const nuevo = tarde.equipos[tarde.equipos.length - 1].id;
  comprobar(tarde.equipos.length === 6, 'debería poder agregarse un equipo con la jornada en curso');
  comprobar(tarde.cola.includes(nuevo), 'el equipo nuevo debería entrar a la cola');
  const siguiente = registrarResultado(tarde, { resultado: 'local' }, 6 * 360_000);
  const entraYa =
    siguiente.cancha!.localId === nuevo || siguiente.cancha!.visitanteId === nuevo;
  // Lo único que puede pasarle delante es un retorno obligatorio (regla 5),
  // que tiene prioridad máxima por requisito 4.E.1.
  comprobar(
    entraYa || siguiente.cancha!.obligatorio,
    'el que llegó tarde debería entrar ya, salvo que haya un retorno obligatorio',
  );
  if (!entraYa) {
    const dosDespues = registrarResultado(siguiente, { resultado: 'local' }, 7 * 360_000);
    comprobar(
      dosDespues.cancha!.localId === nuevo || dosDespues.cancha!.visitanteId === nuevo,
      'tras cumplirse el retorno obligatorio, el que llegó tarde debería entrar',
    );
  }
  console.log(
    `   ✓ un equipo que llega tarde entra ${entraYa ? 'en el próximo partido' : 'tras el retorno obligatorio'}`,
  );
}

// 2.h El marcador es opcional.
{
  let j = nuevaJornada(4, 'inteligente');
  j = registrarResultado(j, { resultado: 'local' }, 1000);
  comprobar(
    j.historial[0].conMarcador === false,
    'sin puntos anotados el partido debería quedar sin marcador',
  );
  let k = crearJornada({ creadaMs: 0 });
  for (const nombre of nombres(4)) k = agregarEquipo(k, nombre, 0);
  k = iniciarJornada(k, 0);
  k = { ...k, puntosLocal: 11, puntosVisitante: 7 };
  k = registrarResultado(k, { resultado: 'local' }, 1000);
  comprobar(k.historial[0].conMarcador === true, 'con puntos debería quedar marcado 11-7');
  comprobar(k.historial[0].puntosLocal === 11, 'el marcador debería guardarse tal cual');
  console.log('   ✓ el marcador queda registrado solo si se anotó');
}

// ---------------------------------------------------------------------------
// 3. "Todos contra todos" completa la liguilla sin repetir
// ---------------------------------------------------------------------------

titulo('3. Liguilla completa en "todos contra todos"');
for (const n of [3, 4, 5, 6, 7]) {
  const total = (n * (n - 1)) / 2;
  let peor = '';
  let ok = true;
  for (let s = 0; s < 25; s++) {
    const r = simular({
      nombres: nombres(n),
      modalidad: 'todos_contra_todos',
      maxPartidos: total,
      probEmpate: s % 2 === 0 ? 0 : 0.3,
      semilla: 777 + s * 31,
    });
    if (!r.completa || r.repeticiones !== 0 || r.brecha !== 0) {
      ok = false;
      peor = `${r.crucesJugados}/${total} cruces, ${r.repeticiones} repetidos, brecha ${r.brecha}`;
    }
  }
  comprobar(ok, `${n} equipos: no completó la liguilla limpia (${peor})`);
  console.log(
    `   ${ok ? '✓' : '✗'} ${n} equipos: ${total}/${total} cruces en ${total} partidos, ` +
      `0 repetidos, todos con ${n - 1} partidos`,
  );
}

// ---------------------------------------------------------------------------
// 4. Comparación honesta de modalidades
// ---------------------------------------------------------------------------

titulo('4. Comparación de modalidades (25 corridas, 15% de empates)');
console.log(
  '   eq  modalidad            %liguilla  completan  partidos→100%  repetidos  brecha(máx)',
);
const resumen: Record<string, number[]> = {};
const brechas: Record<string, number[]> = {};
for (const n of [3, 4, 5, 6, 7]) {
  const comp = compararModalidades({
    nombres: nombres(n),
    corridas: 25,
    probEmpate: 0.15,
    semilla: 4242,
  });
  for (const c of comp) {
    (resumen[c.modalidad] ??= []).push(c.porcentajePromedio);
    (brechas[c.modalidad] ??= []).push(c.brechaPromedio);
    console.log(
      `   ${String(n).padStart(2)}  ${c.modalidad.padEnd(19)} ` +
        `${String(c.porcentajePromedio + '%').padStart(8)}  ` +
        `${String(`${c.completaron}/${c.corridas}`).padStart(9)}  ` +
        `${String(c.partidosHastaCompletar ?? '—').padStart(13)}  ` +
        `${String(c.repeticionesPromedio).padStart(9)}  ` +
        `${String(c.brechaPromedio).padStart(6)} (${c.brechaMax})`,
    );
  }
}
const promedio = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
comprobar(
  promedio(resumen['inteligente']) > promedio(resumen['tradicional']),
  'la rotación inteligente debería completar más liguilla que la tradicional',
);
comprobar(
  promedio(brechas['inteligente']) < promedio(brechas['tradicional']),
  'la rotación inteligente debería repartir los partidos mejor que la tradicional',
);
comprobar(
  promedio(brechas['todos_contra_todos']) === 0,
  '"todos contra todos" debería repartir exactamente los mismos partidos a todos',
);
console.log(
  `\n   Promedio de liguilla cubierta: tradicional ${promedio(resumen['tradicional']).toFixed(0)}% · ` +
    `inteligente ${promedio(resumen['inteligente']).toFixed(0)}% · ` +
    `todos contra todos ${promedio(resumen['todos_contra_todos']).toFixed(0)}%`,
);

// ---------------------------------------------------------------------------
// 5. Equidad y tiempos en una jornada realista
// ---------------------------------------------------------------------------

titulo('5. Jornada realista de 7 equipos (rotación inteligente, 21 cruces)');
{
  const r = simular({
    nombres: nombres(7),
    modalidad: 'inteligente',
    maxPartidos: 42,
    probEmpate: 0.15,
    semilla: 20260311,
    pararAlCompletar: true,
  });
  const stats = estadisticas(r.jornada, 42 * 360_000);
  console.log(
    `   ${r.partidos} partidos · liguilla ${r.porcentaje}% (${r.crucesJugados}/${r.crucesTotales}) · ` +
      `repetidos ${r.repeticiones} · partidos por equipo ${r.minPartidos}-${r.maxPartidos}`,
  );
  console.log(
    `   ${r.minutosHastaCompletar ?? '—'} min estimados para completar la liguilla ` +
      `(5 min de partido + 1 min de cambio)`,
  );
  // La brecha no puede ser 0 aquí: "el ganador se queda" hace que un equipo en
  // racha juegue el doble que uno que pierde siempre. Eso es la regla 3, no un
  // defecto; quien quiera reparto parejo usa "todos contra todos" (brecha 0).
  comprobar(
    r.minPartidos >= 3,
    `ningún equipo debería quedarse con menos de 3 partidos y el mínimo fue ${r.minPartidos}`,
  );
  comprobar(
    stats.every((s) => s.jugados > 0),
    'todos los equipos deberían haber jugado al menos una vez',
  );
  const lig = liguilla(r.jornada);
  console.log(`   Nota de la modalidad: ${lig.nota.slice(0, 96)}…`);
}


// ---------------------------------------------------------------------------
// 6. Corregir el acta (editarPartido / quitarPartido)
// ---------------------------------------------------------------------------

titulo('6. Corregir el acta de un partido ya registrado');
{
  const r = simular({
    nombres: nombres(4),
    modalidad: 'inteligente',
    maxPartidos: 8,
    probEmpate: 0.2,
    semilla: 7,
  });
  const base = r.jornada;
  const p2 = base.historial[1];
  comprobar(base.historial.length >= 4, 'la jornada de prueba debería tener partidos que corregir');

  // a) El caso del 12-12 perdido: partido anotado SIN marcador al que se le
  //    escribe el resultado después.
  const sinMarcador = editarPartido(base, p2.numero, {
    conMarcador: false,
    resultado: 'local',
  });
  const conPuntos = editarPartido(sinMarcador, p2.numero, {
    conMarcador: true,
    puntosLocal: 12,
    puntosVisitante: 12,
  });
  const corregido = conPuntos.historial.find((x) => x.numero === p2.numero)!;
  comprobar(corregido.conMarcador, 'el partido corregido debería quedar con marcador');
  comprobar(
    corregido.puntosLocal === 12 && corregido.puntosVisitante === 12,
    `los puntos deberían quedar 12-12 y quedaron ${corregido.puntosLocal}-${corregido.puntosVisitante}`,
  );
  comprobar(
    corregido.resultado === 'empate',
    'con 12-12 el acta debería decir empate aunque antes dijera "ganó el local"',
  );
  comprobar(
    corregido.monedaId === null,
    'un empate escrito a mano no debería inventar un ganador de moneda',
  );

  // b) Las estadísticas siguen al acta: los puntos entran en favor/contra.
  const antes = estadisticas(base, 0).find((e) => e.equipo.id === p2.localId)!;
  const despues = estadisticas(conPuntos, 0).find((e) => e.equipo.id === p2.localId)!;
  comprobar(
    despues.puntosFavor - antes.puntosFavor === 12 - (p2.conMarcador ? p2.puntosLocal : 0),
    'los puntos corregidos deberían reflejarse en las estadísticas',
  );
  comprobar(
    despues.jugados === antes.jugados,
    'corregir el acta no debería cambiar cuántos partidos jugó nadie',
  );

  // c) El ganador lo dicen los puntos.
  comprobar(resultadoDePuntos(11, 7) === 'local', '11-7 debería dar ganador local');
  comprobar(resultadoDePuntos(7, 11) === 'visitante', '7-11 debería dar ganador visitante');
  comprobar(resultadoDePuntos(9, 9) === 'empate', '9-9 debería dar empate');
  const volteado = editarPartido(base, p2.numero, {
    conMarcador: true,
    puntosLocal: 7,
    puntosVisitante: 11,
  });
  comprobar(
    volteado.historial.find((x) => x.numero === p2.numero)!.resultado === 'visitante',
    'escribir 7-11 debería dejar ganador al visitante sin pedirlo aparte',
  );

  // d) La rotación NO se recalcula: la tarde ya pasó en la cancha.
  comprobar(
    conPuntos.cancha === base.cancha &&
      conPuntos.cola.join() === base.cola.join() &&
      JSON.stringify(conPuntos.victoriasEnCancha) === JSON.stringify(base.victoriasEnCancha),
    'corregir el acta no debería tocar la cancha, la cola ni las rachas',
  );

  // e) Quitar el doble toque: se va del acta y la numeración queda corrida.
  const quitado = quitarPartido(base, p2.numero);
  comprobar(
    quitado.historial.length === base.historial.length - 1,
    'quitar un partido debería dejar uno menos en el historial',
  );
  comprobar(
    quitado.historial.every((x, i) => x.numero === i + 1),
    'tras quitar un partido la numeración debería quedar corrida sin huecos',
  );
  comprobar(
    !quitado.historial.some((x) => x.finMs === p2.finMs && x.localId === p2.localId && x.puntosLocal === p2.puntosLocal && x.puntosVisitante === p2.puntosVisitante && x.resultado === p2.resultado),
    'el partido quitado no debería seguir en el acta',
  );
  const cruces = contarCruces(quitado.historial);
  comprobar(
    vecesEntre(cruces, p2.localId, p2.visitanteId) ===
      vecesEntre(contarCruces(base.historial), p2.localId, p2.visitanteId) - 1,
    'quitar un partido debería descontar ese cruce de la matriz',
  );

  // f) Números imposibles y partidos que no existen.
  const raro = editarPartido(base, p2.numero, {
    conMarcador: true,
    puntosLocal: -5,
    puntosVisitante: 7.6,
  });
  const rp = raro.historial.find((x) => x.numero === p2.numero)!;
  comprobar(
    rp.puntosLocal === 0 && rp.puntosVisitante === 8,
    `los puntos deberían acotarse y redondearse y quedaron ${rp.puntosLocal}-${rp.puntosVisitante}`,
  );
  // Sin marcador no hay puntos que mostrar: el historial decía "11-7 · sin
  // marcador" y eso no lo entiende nadie.
  const borrado = editarPartido(base, p2.numero, { conMarcador: false });
  const bp = borrado.historial.find((x) => x.numero === p2.numero)!;
  comprobar(
    bp.puntosLocal === 0 && bp.puntosVisitante === 0,
    'quitar el marcador debería dejar el partido sin puntos',
  );
  comprobar(editarPartido(base, 999, { puntosLocal: 5 }) === base, 'corregir un partido inexistente debería ser una no-operación');
  comprobar(quitarPartido(base, 999) === base, 'quitar un partido inexistente debería ser una no-operación');
}

// ---------------------------------------------------------------------------
// 7. Formato por cuartos: varias vueltas en "todos contra todos"
// ---------------------------------------------------------------------------
//
// El triangular del club: 3 equipos, 4 enfrentamientos de 8 min por pareja y
// el partido se decide sumando. Lo que hay que sostener es que el formato se
// CIERRA exacto (ni un enfrentamiento de mas ni de menos), que intercalado
// respeta el tope de dos seguidos y que de corrido no lo parte al medio.

titulo('7. Formato por cuartos (varios enfrentamientos por pareja)');
{
  function jornadaFormato(n: number, reglas: Partial<Reglas>, modalidad: Modalidad = 'todos_contra_todos'): Jornada {
    let j = crearJornada({ modalidad, creadaMs: 0, reglas });
    for (const nombre of nombres(n)) j = agregarEquipo(j, nombre, 0);
    return iniciarJornada(j, 0);
  }
  /** Juega el partido en cancha con ese marcador. */
  function jugar(j: Jornada, pl: number, pv: number, t: number): Jornada {
    const con = fijarPuntos(j, pl, pv);
    const resultado: Resultado = pl > pv ? 'local' : pv > pl ? 'visitante' : 'empate';
    return registrarResultado(
      con,
      { resultado, motivoFin: 'tiempo', monedaId: con.cancha?.localId },
      t,
    );
  }

  // a) Intercalado: 3 equipos × 4 vueltas = 12 enfrentamientos exactos.
  {
    let j = jornadaFormato(3, { vueltas: 4, llevarMarcador: true, jugarAlTiempo: true });
    comprobar(vueltasDe(j) === 4, 'el formato debería pedir 4 enfrentamientos por pareja');
    let t = 0;
    const seguidosMax: Record<string, number> = {};
    for (let i = 0; i < 12 && j.cancha; i++) {
      t += 480_000;
      j = jugar(j, 10 + (i % 3), 8 + (i % 5), t);
      for (const e of j.equipos) {
        seguidosMax[e.id] = Math.max(seguidosMax[e.id] ?? 0, partidosSeguidos(j.historial, e.id));
      }
    }
    comprobar(j.historial.length === 12, `deberían salir 12 enfrentamientos y salieron ${j.historial.length}`);
    const cr = contarCruces(j.historial);
    const ids = j.equipos.map((e) => e.id);
    let exactos = true;
    for (let i = 0; i < ids.length; i++) {
      for (let k = i + 1; k < ids.length; k++) {
        if (vecesEntre(cr, ids[i], ids[k]) !== 4) exactos = false;
      }
    }
    comprobar(exactos, 'cada pareja debería jugar exactamente 4 veces');
    const lig = liguilla(j);
    comprobar(lig.completa, 'el formato debería quedar completo a los 12 enfrentamientos');
    comprobar(lig.repeticiones === 0, `no debería sobrar ningún enfrentamiento y sobraron ${lig.repeticiones}`);
    comprobar(
      lig.enfrentamientosJugados === 12 && lig.enfrentamientosTotales === 12,
      'la liguilla debería contar 12 de 12 enfrentamientos',
    );
    const peor = Math.max(...Object.values(seguidosMax));
    comprobar(peor <= 2, `intercalado, nadie debería jugar más de 2 seguidos y alguien jugó ${peor}`);
    console.log(
      `   ✓ intercalado 3×4: ${j.historial.length} enfrentamientos, cada pareja 4, tope de seguidos ${peor}`,
    );
  }

  // b) De corrido: los cuartos de una pareja salen en bloque y el tope de la
  //    regla 7 no los parte (un partido por cuartos es UN partido).
  {
    let j = jornadaFormato(3, {
      vueltas: 4,
      llevarMarcador: true,
      jugarAlTiempo: true,
      cruceSeguido: true,
    });
    let t = 0;
    for (let i = 0; i < 12 && j.cancha; i++) {
      t += 480_000;
      j = jugar(j, 9 + (i % 4), 7 + (i % 3), t);
    }
    comprobar(j.historial.length === 12, 'de corrido también deberían salir 12 enfrentamientos');
    const clave = (p: { localId: string; visitanteId: string }) =>
      [p.localId, p.visitanteId].sort().join('|');
    const bloques: string[] = [];
    for (const p of j.historial) {
      if (bloques[bloques.length - 1] !== clave(p)) bloques.push(clave(p));
    }
    comprobar(
      bloques.length === 3,
      `de corrido deberían salir 3 bloques de 4 cuartos y salieron ${bloques.length}`,
    );
    comprobar(new Set(bloques).size === 3, 'ningún cruce debería volver a abrirse después de cerrarse');
    const series = seriesDeCruce(j);
    comprobar(series.length === 3 && series.every((x) => x.jugados === 4), 'las 3 series deberían tener 4 enfrentamientos');
    comprobar(series.every((x) => x.completa), 'las 3 series deberían quedar completas');
    console.log(`   ✓ de corrido 3×4: ${bloques.length} bloques de 4 cuartos, sin reabrir cruces`);
  }

  // c) El cruce se decide SUMANDO: tres cuartos ajustados y una paliza.
  {
    let j = jornadaFormato(3, { vueltas: 4, llevarMarcador: true, jugarAlTiempo: true, cruceSeguido: true });
    const a = j.cancha!.localId;
    const b = j.cancha!.visitanteId;
    let t = 0;
    // El local pierde tres cuartos por 1 y gana el cuarto por 20.
    for (const [pl, pv] of [[8, 9], [8, 9], [8, 9], [30, 10]]) {
      t += 480_000;
      j = jugar(j, pl, pv, t);
    }
    const s = seriesDeCruce(j).find((x) => [x.aId, x.bId].includes(a))!;
    const puntosA = s.aId === a ? s.puntosA : s.puntosB;
    const puntosB = s.aId === a ? s.puntosB : s.puntosA;
    comprobar(puntosA === 54 && puntosB === 37, `la suma debería ser 54-37 y fue ${puntosA}-${puntosB}`);
    comprobar(s.ganadorId === a, 'por suma de puntos debería ganar el que metió 54');
    comprobar(s.criterio === 'puntos', 'el criterio aplicado debería ser la suma de puntos');
    comprobar(s.completa, 'la serie debería estar completa');

    // Con el otro criterio gana el que se llevó 3 de los 4 enfrentamientos.
    const porEnfrentamientos: Jornada = {
      ...j,
      reglas: { ...j.reglas, criterioCruce: 'enfrentamientos' },
    };
    const s2 = seriesDeCruce(porEnfrentamientos).find((x) => [x.aId, x.bId].includes(a))!;
    comprobar(s2.ganadorId === b, 'por enfrentamientos ganados debería ganar el que se llevó 3 de 4');
    comprobar(s2.criterio === 'enfrentamientos', 'el criterio aplicado debería ser enfrentamientos');
    comprobar(
      (seriesGanadas(j)[a] ?? 0) === 1 && (seriesGanadas(porEnfrentamientos)[b] ?? 0) === 1,
      'el conteo de cruces ganados debería seguir al criterio elegido',
    );
    console.log('   ✓ 54-37 perdiendo 3 cuartos: gana por suma, pierde por enfrentamientos');
  }

  // d) Cruce empatado: ni suma ni enfrentamientos lo deciden.
  {
    let j = jornadaFormato(3, { vueltas: 2, llevarMarcador: true, jugarAlTiempo: true, cruceSeguido: true });
    let t = 0;
    for (const [pl, pv] of [[10, 8], [8, 10]]) {
      t += 480_000;
      j = jugar(j, pl, pv, t);
    }
    const s = seriesDeCruce(j)[0];
    comprobar(s.puntosA === 18 && s.puntosB === 18, 'la suma debería quedar 18-18');
    comprobar(s.ganadorId === null, 'un cruce con la suma igualada no debería tener ganador');
    comprobar(s.completa, 'la serie de 2 enfrentamientos debería estar completa');
  }

  // e) "Jugar al tiempo" apaga los cierres por puntos y por 6-0.
  {
    const j = jornadaFormato(3, { vueltas: 4, llevarMarcador: true, jugarAlTiempo: true });
    comprobar(finPorRegla(sumarPuntos(j, 'local', 11)) === null, '11 puntos no debería cerrar el cuarto al tiempo');
    comprobar(finPorRegla(sumarPuntos(j, 'local', 6)) === null, 'el 6-0 no debería cerrar el cuarto al tiempo');
    const normal = jornadaFormato(3, { vueltas: 1, llevarMarcador: true });
    comprobar(finPorRegla(sumarPuntos(normal, 'local', 11)) !== null, 'sin "al tiempo" los 11 puntos deberían cerrar el partido');
  }

  // f) Regresión: con una vuelta nada cambia, y las otras modalidades ignoran
  //    las vueltas (ahí manda la cola, no la liguilla).
  {
    const una = jornadaFormato(4, { vueltas: 1, llevarMarcador: false });
    comprobar(vueltasDe(una) === 1, 'una vuelta debería seguir siendo una vuelta');
    comprobar(liguilla(una).enfrentamientosTotales === 6, 'con 4 equipos y una vuelta deberían ser 6 enfrentamientos');
    for (const m of ['tradicional', 'inteligente'] as Modalidad[]) {
      const otra = jornadaFormato(4, { vueltas: 4 }, m);
      comprobar(vueltasDe(otra) === 1, `${m} debería ignorar las vueltas del formato`);
    }
    comprobar(
      crucePendiente(una, una.equipos[0].id, una.equipos[1].id),
      'un cruce sin jugar debería figurar como pendiente',
    );
  }

  // g) El atajo del triangular deja el formato que juega el club.
  {
    const r = REGLAS_TRIANGULAR;
    comprobar(r.vueltas === 4, 'el triangular debería pedir 4 enfrentamientos');
    comprobar(r.duracionSeg === 480, 'el triangular debería durar 8 min por enfrentamiento');
    comprobar(r.jugarAlTiempo, 'el triangular debería jugarse al tiempo');
    comprobar(r.criterioCruce === 'puntos', 'el triangular debería decidirse por suma de puntos');
    console.log('   ✓ atajo triangular 4×8 al tiempo, ganador por suma');
  }
}


// ---------------------------------------------------------------------------
//
// La ficha de partido: dos equipos, un partido, N periodos. Lo que hay que
// sostener es que el partido CIERRA exacto (no se arma un quinto cuarto solo),
// que los lados no rotan, que el total es la suma de los parciales y que el
// tiempo extra se agrega sin tocar lo ya jugado.

titulo('8. Ficha de partido (2 equipos)');
{
  function fichaNueva(cuartos: number, minutos: number, n = 2, extra?: Partial<Reglas>): Jornada {
    let j = crearJornada({
      modalidad: 'partido',
      creadaMs: 0,
      reglas: { ...reglasFicha(cuartos, minutos), ...extra },
    });
    for (const nombre of nombres(n)) j = agregarEquipo(j, nombre, 0);
    return iniciarJornada(j, 0);
  }
  /** Cierra el periodo con ese marcador y el reloj gastado (se jugó entero). */
  function cerrar(j: Jornada, pl: number, pv: number, t: number): Jornada {
    const gastado: Jornada = { ...j, reloj: { corriendo: false, inicioMs: null, restanteMs: 0 } };
    return registrarResultado(
      fijarPuntos(gastado, pl, pv),
      { resultado: resultadoDePuntos(pl, pv), motivoFin: 'tiempo' },
      t,
    );
  }

  // a) Dos equipos alcanzan: el mínimo de la ficha es 2 y el de las otras, 3.
  {
    comprobar(minimoEquipos('partido') === MINIMO_FICHA, 'la ficha debería arrancar con 2 equipos');
    comprobar(minimoEquipos('inteligente') === 3, 'las otras modalidades siguen pidiendo 3');
    const j = fichaNueva(4, 10);
    comprobar(j.iniciada, 'la ficha debería iniciar con dos equipos');
    comprobar(esFicha(j), 'la jornada debería reconocerse como ficha');
    let corta = crearJornada({ modalidad: 'inteligente', creadaMs: 0 });
    for (const nombre of nombres(2)) corta = agregarEquipo(corta, nombre, 0);
    comprobar(
      !iniciarJornada(corta, 0).iniciada,
      'la rotación inteligente NO debería iniciar con dos equipos',
    );
  }

  // b) Cuatro cuartos exactos: ni uno más, y después no hay partido.
  {
    let j = fichaNueva(4, 10);
    comprobar(vueltasDe(j) === 4 && cuartosDe(j) === 4, 'el formato debería pedir 4 periodos');
    const a = j.equipos[0].id;
    const b = j.equipos[1].id;
    let t = 0;
    const parciales: [number, number][] = [
      [18, 15],
      [12, 20],
      [9, 9],
      [11, 14],
    ];
    for (const [pl, pv] of parciales) {
      comprobar(j.cancha != null, 'debería haber periodo armado');
      comprobar(
        j.cancha?.localId === a && j.cancha?.visitanteId === b,
        'los lados de la ficha no deberían rotar entre periodos',
      );
      comprobar(j.retorno === null, 'la ficha nunca debería generar retorno obligatorio');
      comprobar(j.cola.length === 0, 'con dos equipos en cancha la cola debería estar vacía');
      comprobar(
        j.equipos.every((e) => j.esperaDesdeMs[e.id] === null),
        'los dos equipos deberían figurar en cancha, no esperando',
      );
      t += 600_000;
      j = cerrar(j, pl, pv, t);
    }
    comprobar(j.historial.length === 4, `deberían salir 4 periodos y salieron ${j.historial.length}`);
    comprobar(j.cancha === null, 'con los 4 periodos jugados no debería armarse otro');
    const f = fichaDePartido(j);
    comprobar(f != null, 'debería existir la ficha');
    comprobar(f!.puntosA === 50 && f!.puntosB === 58, `la suma debería ser 50-58 y fue ${f!.puntosA}-${f!.puntosB}`);
    comprobar(f!.ganadorId === b, 'debería ganar el que más sumó');
    comprobar(f!.completo && !f!.empatado, 'el partido debería estar completo y con ganador');
    comprobar(f!.ganadosA === 1 && f!.ganadosB === 2 && f!.empatados === 1, 'periodos 1-2 con uno empatado');
    comprobar(f!.periodos.length === 4, 'la ficha debería tener 4 filas de periodo');
    comprobar(
      f!.periodos.map((x) => x.corta).join(',') === 'C1,C2,C3,C4',
      'con 4 periodos las etiquetas deberían ser C1…C4',
    );
    comprobar(
      f!.periodos.every((x) => x.jugado && x.numero != null),
      'los 4 periodos deberían figurar jugados',
    );
    console.log(`   ✓ 4 cuartos exactos: ${f!.puntosA}-${f!.puntosB}, ganó por suma, cancha vacía al final`);
  }

  // c) El total en vivo = parciales cerrados + lo que va del periodo.
  {
    let j = fichaNueva(4, 10);
    j = cerrar(j, 20, 11, 600_000);
    const acum = acumuladoFicha(j);
    comprobar(acum.local === 20 && acum.visitante === 11, 'el acumulado debería traer el primer cuarto');
    const vivo = fijarPuntos(j, 5, 3);
    const tv = marcadorFicha(vivo);
    comprobar(tv.local === 25 && tv.visitante === 14, `la TV debería ver 25-14 y vio ${tv.local}-${tv.visitante}`);
    const p = periodoEnCancha(vivo);
    comprobar(p?.corta === 'C2' && p?.total === 4, 'debería estar jugándose el C2 de 4');
    const f = fichaDePartido(vivo);
    comprobar(f!.periodos[1].enCurso, 'el segundo periodo debería figurar en curso');
    comprobar(f!.puntosA === 20, 'la ficha no debería sumar el periodo abierto a los cerrados');
  }

  // d) Tiempo extra: empate en la suma, se agrega un periodo y decide.
  {
    let j = fichaNueva(2, 20);
    comprobar(
      nombrePeriodo(0, 2).corta === 'T1' && nombrePeriodo(1, 2).nombre === 'Tiempo 2',
      'con 2 periodos deberían llamarse tiempos',
    );
    j = cerrar(j, 30, 28, 1_200_000);
    j = cerrar(j, 20, 22, 2_400_000);
    let f = fichaDePartido(j)!;
    comprobar(f.completo && f.empatado, `50-50 debería quedar empatado y quedó ${f.puntosA}-${f.puntosB}`);
    comprobar(j.cancha === null, 'el partido empatado no debería armar otro periodo solo');
    j = agregarProrroga(j, 2_500_000);
    comprobar(j.reglas.prorrogas === 1, 'debería quedar una prórroga concedida');
    comprobar(j.reglas.duracionSeg === 300, 'el tiempo extra debería durar 5 min');
    comprobar(j.cancha != null, 'la prórroga debería armar el periodo extra');
    const pe = periodoEnCancha(j);
    comprobar(pe?.corta === 'TE1' && pe?.extra === true, `el periodo debería ser TE1 y fue ${pe?.corta}`);
    comprobar(vueltasDe(j) === 3 && cuartosDe(j) === 2, 'el formato sigue siendo de 2 periodos + 1 extra');
    j = cerrar(j, 8, 5, 2_800_000);
    f = fichaDePartido(j)!;
    comprobar(f.ganadorId === j.equipos[0].id, 'el tiempo extra debería decidir el partido');
    comprobar(f.puntosA === 58 && f.puntosB === 55, `debería quedar 58-55 y quedó ${f.puntosA}-${f.puntosB}`);
    comprobar(f.periodos[2].corta === 'TE1' && f.periodos[2].duracionSeg === 300, 'el extra duró 5 min');
    comprobar(f.periodos[0].duracionSeg === 1200, 'los periodos ya jugados conservan su duración');
    console.log('   ✓ empate 50-50 → tiempo extra de 5 min → 58-55, sin tocar lo ya jugado');
  }

  // e) El criterio por periodos ganados decide distinto que la suma.
  {
    let j = fichaNueva(4, 10, 2, { criterioCruce: 'enfrentamientos' });
    let t = 0;
    for (const [pl, pv] of [[8, 9], [8, 9], [8, 9], [30, 10]] as [number, number][]) {
      t += 600_000;
      j = cerrar(j, pl, pv, t);
    }
    const porPeriodos = fichaDePartido(j)!;
    comprobar(porPeriodos.puntosA === 54 && porPeriodos.puntosB === 37, 'la suma debería ser 54-37');
    comprobar(
      porPeriodos.ganadorId === j.equipos[1].id,
      'por periodos ganados debería ganar el que se llevó 3 cuartos',
    );
    const porSuma = fichaDePartido({ ...j, reglas: { ...j.reglas, criterioCruce: 'puntos' } })!;
    comprobar(porSuma.ganadorId === j.equipos[0].id, 'por suma debería ganar el del 54-37');
    console.log('   ✓ 54-37 con 3 cuartos perdidos: cada criterio da un ganador distinto');
  }

  // f) Sin marcador la ficha cae a periodos ganados (no hay suma que contar).
  {
    let j = fichaNueva(4, 10, 2, { llevarMarcador: false });
    let t = 0;
    for (const r of ['local', 'visitante', 'local', 'empate'] as Resultado[]) {
      t += 600_000;
      j = registrarResultado(j, { resultado: r, motivoFin: 'tiempo' }, t);
    }
    const f = fichaDePartido(j)!;
    comprobar(!f.conMarcador, 'la ficha debería saber que no hubo marcador');
    comprobar(f.ganadorId === j.equipos[0].id, 'sin puntos debería ganar quien se llevó más periodos');
    comprobar(f.puntosA === 0 && f.puntosB === 0, 'sin marcador no debería inventar puntos');
  }

  // g) Con más de dos anotados juegan los dos primeros y se avisa.
  {
    const j = fichaNueva(4, 10, 4);
    comprobar(
      j.cancha?.localId === j.equipos[0].id && j.cancha?.visitanteId === j.equipos[1].id,
      'con 4 anotados la ficha debería armar a los dos primeros',
    );
    comprobar(
      j.cancha!.conflictos.some((c) => c.includes('dos equipos')),
      'debería avisar que los demás no juegan',
    );
  }

  // h) Las etiquetas de los periodos según el formato.
  {
    comprobar(nombrePeriodo(0, 4).corta === 'C1', '4 periodos → cuartos');
    comprobar(nombrePeriodo(2, 3).corta === 'P3', '3 periodos → periodos');
    comprobar(nombrePeriodo(4, 4).corta === 'TE1', 'el quinto de un 4×N es tiempo extra');
    comprobar(nombrePeriodo(5, 4).nombre === 'Tiempo extra 2', 'el sexto es el segundo extra');
    comprobar(REGLAS_FICHA.vueltas === 4 && REGLAS_FICHA.duracionSeg === 600, 'el preset es 4 × 10 min');
    comprobar(REGLAS_FICHA.jugarAlTiempo && REGLAS_FICHA.llevarMarcador, 'el preset juega al tiempo con marcador');
  }

  // i) Corregir el acta corrige la ficha: el total se deriva, no se guarda.
  {
    let j = fichaNueva(2, 20);
    j = cerrar(j, 10, 20, 1_200_000);
    j = cerrar(j, 10, 5, 2_400_000);
    comprobar(fichaDePartido(j)!.ganadorId === j.equipos[1].id, 'con 20-25 debería ganar el segundo');
    comprobar(
      j.historial.every((x) => x.monedaId === null),
      'en la ficha un periodo empatado no debería lanzar moneda',
    );
    const corregida = editarPartido(j, 1, { puntosLocal: 30, puntosVisitante: 20 });
    const f = fichaDePartido(corregida)!;
    comprobar(f.puntosA === 40 && f.puntosB === 25, `corregir el acta debería dar 40-25 y dio ${f.puntosA}-${f.puntosB}`);
    comprobar(f.ganadorId === corregida.equipos[0].id, 'corregir el acta debería cambiar el ganador');
    console.log('   ✓ corregir un periodo en el acta recalcula el total y el ganador');
  }

  // j) El reparto con el marcador de la TV: se empuja el TOTAL y lo que llega
  //    de vuelta se descuenta para dejar el parcial del periodo.
  {
    let j = fichaNueva(4, 10);
    j = cerrar(j, 20, 11, 600_000);
    j = fijarPuntos(j, 7, 3);
    const tv = marcadorFicha(j);
    comprobar(tv.local === 27 && tv.visitante === 14, 'la TV debería ver el total 27-14');
    // Alguien anota desde el panel del marcador: la fila pasa a 29-14.
    const base = acumuladoFicha(j);
    const adoptada = fijarPuntos(j, 29 - base.local, 14 - base.visitante);
    comprobar(
      adoptada.puntosLocal === 9 && adoptada.puntosVisitante === 3,
      `adoptar 29-14 debería dejar el parcial en 9-3 y dejó ${adoptada.puntosLocal}-${adoptada.puntosVisitante}`,
    );
    comprobar(marcadorFicha(adoptada).local === 29, 'y el total vuelve a coincidir con la TV');
    // Si alguien pone el marcador por DEBAJO del acumulado, el parcial no se
    // va a negativo (el reset de puntos del marcador es un botón real).
    const abajo = fijarPuntos(j, 5 - base.local, 2 - base.visitante);
    comprobar(abajo.puntosLocal === 0 && abajo.puntosVisitante === 0, 'el parcial nunca debería ser negativo');
    console.log('   ✓ la TV ve el total del partido y lo que llega de vuelta se descuenta');
  }

  // k) Las otras modalidades no se enteran de las prórrogas.
  {
    let otra = crearJornada({ modalidad: 'todos_contra_todos', creadaMs: 0, reglas: { vueltas: 4, prorrogas: 3 } });
    for (const nombre of nombres(3)) otra = agregarEquipo(otra, nombre, 0);
    otra = iniciarJornada(otra, 0);
    comprobar(vueltasDe(otra) === 4, 'fuera de la ficha las prórrogas no suman periodos');
    comprobar(agregarProrroga(otra, 0) === otra, 'no se debería poder prorrogar una pichanga');
    const ac = acumuladoFicha(otra);
    comprobar(ac.local === 0 && ac.visitante === 0, 'fuera de la ficha no hay acumulado');
  }
}

// ---------------------------------------------------------------------------
//
// Faltas de equipo POR CUARTO. Dos cosas que sostener: el contador vive en el
// periodo (se reinicia con cada uno, no se arrastra) y el acta guarda las de
// cada periodo, asi que la ficha las puede repartir y sumar como los puntos.

titulo('9. Faltas de equipo por periodo');
{
  function fichaConFaltas(cuartos: number, minutos: number, llevarFaltas = true): Jornada {
    let j = crearJornada({
      modalidad: 'partido',
      creadaMs: 0,
      reglas: { ...reglasFicha(cuartos, minutos), llevarFaltas },
    });
    for (const nombre of nombres(2)) j = agregarEquipo(j, nombre, 0);
    return iniciarJornada(j, 0);
  }
  /** Cierra el periodo con marcador y faltas, con el reloj gastado. */
  function cerrarF(j: Jornada, pl: number, pv: number, fl: number, fv: number, t: number): Jornada {
    let x: Jornada = { ...j, reloj: { corriendo: false, inicioMs: null, restanteMs: 0 } };
    x = fijarPuntos(x, pl, pv);
    for (let i = 0; i < fl; i++) x = sumarFalta(x, 'local', 1);
    for (let i = 0; i < fv; i++) x = sumarFalta(x, 'visitante', 1);
    return registrarResultado(x, { resultado: resultadoDePuntos(pl, pv), motivoFin: 'tiempo' }, t);
  }

  // a) El contador obedece la regla y no se sale de rango.
  {
    const j = fichaConFaltas(4, 10);
    comprobar(j.reglas.llevarFaltas, 'la ficha debería nacer contando faltas');
    comprobar(j.faltasLocal === 0 && j.faltasVisitante === 0, 'el contador debería arrancar en cero');
    const una = sumarFalta(j, 'local', 1);
    comprobar(una.faltasLocal === 1 && una.faltasVisitante === 0, 'la falta debería ir al equipo que se indica');
    comprobar(sumarFalta(una, 'local', -1).faltasLocal === 0, 'se debería poder corregir una falta');
    comprobar(sumarFalta(j, 'local', -1).faltasLocal === 0, 'el contador nunca debería ser negativo');
    let tope = j;
    for (let i = 0; i < MAX_FALTAS + 10; i++) tope = sumarFalta(tope, 'visitante', 1);
    comprobar(tope.faltasVisitante === MAX_FALTAS, `el contador debería topar en ${MAX_FALTAS}`);
    // Apagado, el contador no se mueve: el tablero ni siquiera lo muestra.
    const sin = fichaConFaltas(4, 10, false);
    comprobar(sumarFalta(sin, 'local', 1) === sin, 'con la regla apagada no se deberían contar faltas');
    // Y lo que llegue del marcador de la TV se escribe tal cual (adopcion).
    const adoptada = fijarFaltas(j, 3, 5);
    comprobar(adoptada.faltasLocal === 3 && adoptada.faltasVisitante === 5, 'fijarFaltas debería escribir lo que llega');
    comprobar(fijarFaltas(j, -2, 500).faltasLocal === 0 && fijarFaltas(j, -2, 500).faltasVisitante === MAX_FALTAS, 'fijarFaltas debería acotar');
  }

  // b) Cada periodo guarda las suyas y el contador vuelve a cero.
  {
    let j = fichaConFaltas(4, 10);
    const a = j.equipos[0].id;
    const b = j.equipos[1].id;
    j = cerrarF(j, 18, 15, 3, 5, 600_000);
    comprobar(j.historial[0].faltasLocal === 3 && j.historial[0].faltasVisitante === 5, 'el acta debería guardar las faltas del periodo');
    comprobar(
      j.faltasLocal === 0 && j.faltasVisitante === 0,
      'el contador debería volver a cero en el periodo siguiente',
    );
    j = cerrarF(j, 12, 20, 6, 2, 1_200_000);
    j = cerrarF(j, 9, 9, 4, 4, 1_800_000);
    j = cerrarF(j, 11, 14, 5, 1, 2_400_000);
    const f = fichaDePartido(j)!;
    comprobar(f.conFaltas, 'la ficha debería declarar que se contaron faltas');
    comprobar(
      f.periodos.map((p) => `${p.faltasA}-${p.faltasB}`).join(' ') === '3-5 6-2 4-4 5-1',
      'la ficha debería repartir las faltas periodo por periodo',
    );
    comprobar(f.faltasA === 18 && f.faltasB === 12, `el total debería ser 18-12 y fue ${f.faltasA}-${f.faltasB}`);
    // El bonus se mira por periodo, no sobre el total: 18 faltas en el partido
    // no ponen a nadie en bonus en el primer cuarto.
    comprobar(!enBonus(f.periodos[0].faltasA) && enBonus(f.periodos[0].faltasB), 'con 3 y 5 faltas, solo el segundo está en bonus');
    comprobar(enBonus(FALTAS_BONUS) && !enBonus(FALTAS_BONUS - 1), `el bonus debería entrar a la ${FALTAS_BONUS}ª falta`);
    // Las estadisticas suman las del equipo, no las del lado.
    const st = estadisticas(j, 2_400_000);
    const sa = st.find((x) => x.equipo.id === a)!;
    const sb = st.find((x) => x.equipo.id === b)!;
    comprobar(sa.faltas === 18 && sb.faltas === 12, 'las estadísticas deberían sumar las faltas de cada equipo');
    console.log(`   ✓ 4 cuartos con faltas 3-5 / 6-2 / 4-4 / 5-1 → total ${f.faltasA}-${f.faltasB}, contador en cero entre periodos`);
  }

  // c) Los lados invertidos no mezclan las faltas de los equipos. En la ficha
  //    los lados no rotan, asi que se arma a mano el caso con la tradicional.
  {
    let j = crearJornada({ modalidad: 'tradicional', creadaMs: 0, reglas: { llevarFaltas: true, llevarMarcador: true } });
    for (const nombre of nombres(3)) j = agregarEquipo(j, nombre, 0);
    j = iniciarJornada(j, 0);
    const l1 = j.cancha!.localId;
    const v1 = j.cancha!.visitanteId;
    let x = sumarFalta(j, 'local', 2);
    x = sumarFalta(x, 'visitante', 4);
    x = fijarPuntos(x, 11, 7);
    x = registrarResultado(x, { resultado: 'local' }, 300_000);
    const st = estadisticas(x, 300_000);
    comprobar(st.find((s) => s.equipo.id === l1)!.faltas === 2, 'el local debería llevar 2 faltas');
    comprobar(st.find((s) => s.equipo.id === v1)!.faltas === 4, 'el visitante debería llevar 4');
    // El perdedor sale: el que entra lo hace con el contador limpio.
    comprobar(x.faltasLocal === 0 && x.faltasVisitante === 0, 'el partido nuevo debería arrancar sin faltas');
  }

  // d) Corregir el acta corrige las faltas, y quitar un periodo las descuenta.
  {
    let j = fichaConFaltas(2, 20);
    j = cerrarF(j, 30, 28, 5, 3, 1_200_000);
    j = cerrarF(j, 20, 25, 2, 6, 2_400_000);
    const antes = fichaDePartido(j)!;
    comprobar(antes.faltasA === 7 && antes.faltasB === 9, 'el total de faltas debería ser 7-9');
    // "Esa quinta falta era del otro": se corrige el primer tiempo.
    j = editarPartido(j, 1, { faltasLocal: 4, faltasVisitante: 4 });
    const corregida = fichaDePartido(j)!;
    comprobar(
      corregida.periodos[0].faltasA === 4 && corregida.periodos[0].faltasB === 4,
      'el acta corregida debería mostrar 4-4 en el primer tiempo',
    );
    comprobar(corregida.faltasA === 6 && corregida.faltasB === 10, 'y el total debería recalcularse a 6-10');
    comprobar(
      corregida.puntosA === antes.puntosA && corregida.puntosB === antes.puntosB,
      'corregir solo las faltas no debería tocar el marcador',
    );
    // Editar el marcador sin mencionar las faltas las deja como estaban.
    j = editarPartido(j, 1, { puntosLocal: 31, puntosVisitante: 28 });
    comprobar(fichaDePartido(j)!.periodos[0].faltasA === 4, 'editar los puntos no debería borrar las faltas');
    j = quitarPartido(j, 1);
    const sinUno = fichaDePartido(j)!;
    comprobar(sinUno.faltasA === 2 && sinUno.faltasB === 6, 'quitar el periodo del acta debería quitar sus faltas');
  }

  // e) Jornadas guardadas antes de las faltas: cero y sin fila de faltas.
  {
    let j = fichaConFaltas(2, 20, false);
    j = cerrarF(j, 30, 28, 0, 0, 1_200_000);
    // Lo que habría en localStorage de una version anterior: sin los campos.
    const bruto = JSON.parse(JSON.stringify(j)) as Record<string, unknown>;
    delete bruto.faltasLocal;
    delete bruto.faltasVisitante;
    const reglas = bruto.reglas as Record<string, unknown>;
    delete reglas.llevarFaltas;
    for (const p of bruto.historial as Record<string, unknown>[]) {
      delete p.faltasLocal;
      delete p.faltasVisitante;
    }
    const vieja = normalizarJornada(bruto)!;
    comprobar(vieja != null, 'la jornada vieja debería cargarse igual');
    comprobar(vieja.faltasLocal === 0 && vieja.faltasVisitante === 0, 'el contador debería rellenarse en cero');
    comprobar(vieja.historial[0].faltasLocal === 0, 'los periodos viejos deberían quedar en cero faltas');
    comprobar(vieja.reglas.llevarFaltas, 'una ficha vieja debería pasar a contar faltas');
    const f = fichaDePartido(vieja)!;
    comprobar(f.faltasA === 0 && f.faltasB === 0, 'sin faltas guardadas el total debería ser cero');
    // Y una pichanga vieja NO empieza a contar faltas sola.
    let p = crearJornada({ modalidad: 'tradicional', creadaMs: 0 });
    for (const nombre of nombres(3)) p = agregarEquipo(p, nombre, 0);
    const brutoP = JSON.parse(JSON.stringify(iniciarJornada(p, 0))) as Record<string, unknown>;
    delete (brutoP.reglas as Record<string, unknown>).llevarFaltas;
    comprobar(
      normalizarJornada(brutoP)!.reglas.llevarFaltas === false,
      'una pichanga vieja no debería empezar a contar faltas sola',
    );
  }

  // f) Con la regla apagada el acta no inventa faltas.
  {
    let j = fichaConFaltas(1, 20, false);
    const x = fijarFaltas(j, 4, 4); // alguien las escribió desde el marcador
    j = registrarResultado(
      fijarPuntos({ ...x, reloj: { corriendo: false, inicioMs: null, restanteMs: 0 } }, 40, 38),
      { resultado: 'local', motivoFin: 'tiempo' },
      1_200_000,
    );
    comprobar(
      j.historial[0].faltasLocal === 0 && j.historial[0].faltasVisitante === 0,
      'sin la regla encendida el acta debería guardar cero faltas',
    );
    comprobar(fichaDePartido(j)!.conFaltas === false, 'y la ficha no debería mostrar la fila de faltas');
  }
}

// ---------------------------------------------------------------------------

titulo('Resultado');
console.log(`   ${comprobaciones} comprobaciones · ${fallos} fallos`);
console.log(`   Modalidades probadas: ${MODALIDADES.map((m) => m.nombre).join(' · ')}`);
if (fallos > 0) {
  console.log('\n   ✗ HAY FALLOS\n');
  process.exit(1);
}
console.log('\n   ✓ todo en verde\n');
