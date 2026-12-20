import type { Metadata } from 'next';
import { PaginaSimulador } from './PaginaSimulador';

export const metadata: Metadata = {
  title: 'Simulador de jornadas 🧪 · Pichanga Control',
  description:
    'Corre jornadas completas sobre el mismo motor del tablero para comparar modalidades ' +
    'antes del domingo. No toca la jornada real.',
};

// El simulador vive en su propia ruta y no dentro del tablero: compartían
// pantalla con la jornada en curso y era cuestión de tiempo que un "abrir como
// demo" se llevara por delante la jornada de verdad.
export default function Page() {
  return <PaginaSimulador />;
}
