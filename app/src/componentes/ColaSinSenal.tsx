// Franja que avisa cuando hay pedidos guardados esperando señal.
// Si un pedido pasó mucho tiempo sin señal, el mesero decide: mandarlo a cocina o "ya se hizo en papel" (no se manda).
import { useEffect, useState } from 'react';
import { descartar, mandarYa, MINUTOS_PARA_PREGUNTAR, reintentar, useCola } from '../lib/cola';
import { hora } from '../lib/formato';

export function ColaSinSenal() {
  const lista = useCola();
  const [enLinea, setEnLinea] = useState(navigator.onLine);
  const [ocupado, setOcupado] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const on = () => setEnLinea(true), off = () => setEnLinea(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  if (!lista.length && enLinea) return null;
  const esperando = lista.filter((e) => !e.error && !e.confirmar);
  const preguntar = lista.filter((e) => e.confirmar && !e.error);
  const rechazados = lista.filter((e) => e.error);
  async function enviar(op: string) {
    setError(''); setOcupado(op);
    try { await mandarYa(op); } catch (e) { setError((e as Error).message); } finally { setOcupado(''); }
  }
  return (
    <div className="cola-senal" role="status">
      {!enLinea && <div><b>📶 Sin internet.</b> Los pedidos se guardan en este celular y se mandan solos cuando vuelva la señal. <b>La cocina todavía no los ve:</b> si se demora, usen comanda de papel.</div>}
      {esperando.length > 0 && (
        <div><b>⏳ {esperando.length} {esperando.length === 1 ? 'pedido esperando' : 'pedidos esperando'} señal:</b> {esperando.map((e) => e.etiqueta).join(' · ')}
          {enLinea && ' · enviando…'}</div>
      )}
      {preguntar.map((e) => (
        <div key={e.op} className="cola-pregunta">
          <span><b>❓ {e.etiqueta}</b> se guardó a las {hora(e.creado)} y lleva más de {MINUTOS_PARA_PREGUNTAR} minutos sin llegar a cocina. ¿Ya lo hicieron con comanda de papel?</span>
          <span className="fila envolver" style={{ gap: 8 }}>
            <button className="btn btn-principal" disabled={ocupado === e.op} onClick={() => enviar(e.op)}>{ocupado === e.op ? 'Enviando…' : 'No, mandarlo a cocina'}</button>
            <button className="btn btn-suave" onClick={() => { if (confirm(`¿Seguro? ${e.etiqueta} NO se mandará a cocina. Caja lo pasa desde la comanda de papel.`)) descartar(e.op); }}>Sí, se hizo en papel</button>
          </span>
        </div>
      ))}
      {error && <div className="cola-rechazado"><span>{error}</span></div>}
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
