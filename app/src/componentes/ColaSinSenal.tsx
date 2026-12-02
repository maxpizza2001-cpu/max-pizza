// Franja que avisa cuando hay pedidos guardados esperando señal (y deja reintentar o descartar los rechazados).
import { useEffect, useState } from 'react';
import { descartar, reintentar, useCola } from '../lib/cola';

export function ColaSinSenal() {
  const lista = useCola();
  const [enLinea, setEnLinea] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setEnLinea(true), off = () => setEnLinea(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  if (!lista.length && enLinea) return null;
  const esperando = lista.filter((e) => !e.error);
  const rechazados = lista.filter((e) => e.error);
  return (
    <div className="cola-senal" role="status">
      {!enLinea && <div><b>📶 Sin internet.</b> Puedes seguir tomando pedidos: se guardan en este celular y se mandan solos cuando vuelva la señal.</div>}
      {esperando.length > 0 && (
        <div><b>⏳ {esperando.length} {esperando.length === 1 ? 'pedido esperando' : 'pedidos esperando'} señal:</b> {esperando.map((e) => e.etiqueta).join(' · ')}
          {enLinea && ' · enviando…'}</div>
      )}
      {rechazados.map((e) => (
        <div key={e.op} className="cola-rechazado">
          <span><b>✕ No se pudo enviar {e.etiqueta}:</b> {e.error}</span>
          <span className="fila" style={{ gap: 8 }}>
            <button className="enlace" onClick={() => reintentar(e.op)}>Reintentar</button>
            <button className="enlace" onClick={() => { if (confirm(`¿Descartar el pedido de ${e.etiqueta}? No se enviará a cocina.`)) descartar(e.op); }}>Descartar</button>
          </span>
        </div>
      ))}
    </div>
  );
}
