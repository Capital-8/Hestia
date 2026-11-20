import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { PluginView } from '@hestia/plugin-api';
import { fmtNum, useT } from '../../editor/i18n.ts';
import { useRenderExterno } from '../../editor/preferenciasRenderExterno.ts';
import { lerToken } from '../../plugins/pluginTokens.ts';
import { pedirQuadro, type MotivoQuadro } from '../../plugins/quadroRenderer.ts';

const CHAVE_ERRO: Record<MotivoQuadro, 'rx_err_sem_token' | 'rx_err_sem_cripto' | 'rx_err_rede' | 'rx_err_auth' | 'rx_err_cena' | 'rx_err_tempo' | 'rx_err_outro'> = {
  sem_token: 'rx_err_sem_token', sem_cripto: 'rx_err_sem_cripto', rede: 'rx_err_rede', auth: 'rx_err_auth', cena: 'rx_err_cena', tempo: 'rx_err_tempo', outro: 'rx_err_outro',
};

/**
 * Botão "Gerar quadro" do renderizador externo (experimental). Só aparece com a preferência ligada e para um plugin do tipo
 * renderizador; não toca no 3D do editor. O quadro vem de `GET /render.png` (ver `plugins/quadroRenderer.ts`).
 */
export function QuadroRenderExterno({ p }: { p: PluginView }): ReactElement | null {
  const ativo = useRenderExterno((s) => s.ativo);
  const { t, lang } = useT();
  const [largura, setLargura] = useState(960);
  const [altura, setAltura] = useState(540);
  const [azimute, setAzimute] = useState(135);
  const [elevacao, setElevacao] = useState(50);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ erro: boolean; texto: string } | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const atual = useRef<string | null>(null);
  useEffect(() => () => { if (atual.current) URL.revokeObjectURL(atual.current); }, []);
  if (!ativo || (p.manifest?.kind ?? 'renderer') !== 'renderer') return null;

  const gerar = async (): Promise<void> => {
    setBusy(true);
    setMsg(null);
    const r = await pedirQuadro({ host: p.endpoint.host, port: p.endpoint.port, token: lerToken(p.key), largura, altura, azimute, elevacao });
    setBusy(false);
    if (!r.ok) { setMsg({ erro: true, texto: t(CHAVE_ERRO[r.motivo], { detalhe: r.detalhe ?? '' }) }); return; }
    if (atual.current) URL.revokeObjectURL(atual.current);
    atual.current = URL.createObjectURL(r.imagem);
    setUrl(atual.current);
    // units-ok: milissegundos de medição de desempenho, unidade fixa de diagnóstico
    setMsg({ erro: false, texto: t('rx_pronto', { tris: fmtNum(r.triangulos, 0, lang), tempo: `${fmtNum(r.ms, 0, lang)} ms` }) });
  };
  const num = (set: (n: number) => void, lo: number, hi: number) => (e: { target: { value: string } }): void => {
    const v = Number(e.target.value);
    if (Number.isFinite(v)) set(Math.min(hi, Math.max(lo, v)));
  };
  return (
    <fieldset style={{ border: 0, padding: 0, margin: '8px 0' }} data-testid="quadro-render-externo">
      <legend><b>{t('rx_titulo')}</b></legend>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <label>{t('rx_largura')} <input type="number" value={largura} min={64} max={2560} step={32} onChange={num(setLargura, 64, 2560)} style={{ width: 80 }} /></label>
        <label>{t('rx_altura')} <input type="number" value={altura} min={64} max={1600} step={32} onChange={num(setAltura, 64, 1600)} style={{ width: 80 }} /></label>
        <label>{t('rx_sol_az')} <input type="number" value={azimute} min={-360} max={360} step={5} onChange={num(setAzimute, -360, 360)} style={{ width: 70 }} /></label>
        <label>{t('rx_sol_el')} <input type="number" value={elevacao} min={1} max={90} step={5} onChange={num(setElevacao, 1, 90)} style={{ width: 70 }} /></label>
        <button className="btn primary" disabled={busy || p.state !== 'connected'} onClick={() => void gerar()}>{busy ? t('rx_gerando') : t('rx_gerar')}</button>
      </div>
      {msg ? <div role={msg.erro ? 'alert' : 'status'} style={{ color: msg.erro ? '#c62828' : undefined, margin: '4px 0' }}>{msg.texto}</div> : null}
      {url ? <img src={url} alt={t('rx_alt')} style={{ maxWidth: '100%', border: '1px solid var(--line, #ccc)', marginTop: 4 }} /> : null}
      <div className="hint">{t('rx_nota')}</div>
    </fieldset>
  );
}
