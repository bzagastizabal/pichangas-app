import type { Metadata } from 'next';
import { getSesion } from '@/lib/auth';
import { PichangaControl } from './PichangaControl';

export const metadata: Metadata = {
  title: 'Pichanga Control 🏀 · CMT BasketBall Club',
  description:
    'Organiza la pichanga del domingo: equipos por orden de llegada, rotación automática, ' +
    'matriz de enfrentamientos y simulador de jornadas.',
};

// El tablero es íntegramente de cliente (el estado vive en el navegador para
// que funcione en la cancha sin señal). Aquí solo se lee la sesión: si es un
// admin, la jornada se respalda en Supabase y puede proyectarse y compartirse;
// si no, la vista funciona igual pero solo en este dispositivo.
export default async function Page() {
  const { perfil } = await getSesion();
  return (
    <PichangaControl perfilId={perfil?.id ?? null} esAdmin={perfil?.rol === 'administrador'} />
  );
}
