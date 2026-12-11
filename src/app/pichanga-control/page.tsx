import type { Metadata } from 'next';
import { PichangaControl } from './PichangaControl';

export const metadata: Metadata = {
  title: 'Pichanga Control 🏀 · CMT BasketBall Club',
  description:
    'Organiza la pichanga del domingo: equipos por orden de llegada, rotación automática, ' +
    'matriz de enfrentamientos y simulador de jornadas.',
};

// La vista es íntegramente de cliente: el estado vive en el navegador para que
// funcione en la cancha sin cuenta y sin señal.
export default function Page() {
  return <PichangaControl />;
}
