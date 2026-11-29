// Botón "← Atrás" en la barra de arriba. Sale solo cuando hay a dónde volver.
import { irAtras, useHayAtras } from '../lib/atras';

export function BotonAtras() {
  const hay = useHayAtras();
  if (!hay) return null;
  return (
    <button className="boton-atras" onClick={irAtras} aria-label="Atrás">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>Atrás</span>
    </button>
  );
}
