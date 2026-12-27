import { useState, type ReactElement } from 'react';
import { useChat } from '../../chat/store.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import './chatMovel.css';

/** Cartão de etapa do móvel (a..d) com tabela de diferenças em mm e confirmação em (a) e (b). */
export function CartaoEtapaMovel(): ReactElement | null {
  const { t } = useT();
  const etapa = useChat((st) => st.etapaAtual);
  const consentimento = useChat((st) => st.consentimentoBusca);
  const [corrigindo, setCorrigindo] = useState(false);
  const [correcao, setCorrecao] = useState('');

  if (!etapa && !consentimento) return null;

  return (
    <>
      {consentimento ? (
        <section className="chat-movel-card chat-movel-warn" data-testid="aviso-busca-custo" role="alertdialog" aria-label={t('ia_busca_aviso_titulo')}>
          <strong className="chat-movel-tit">{t('ia_busca_aviso_titulo')}</strong>
          <div className="chat-movel-texto">
            {t('ia_busca_aviso_texto', { provedor: consentimento.provider, consulta: consentimento.query })}
          </div>
          <div className="chat-row">
            <Botao
              variante="primary"
              onClick={() => void useChat.getState().decidirConsentimentoBusca(consentimento.consentId, true)}
            >
              {t('ia_busca_autorizar')}
            </Botao>
            <Botao
              variante="small"
              onClick={() => void useChat.getState().decidirConsentimentoBusca(consentimento.consentId, false)}
            >
              {t('ia_busca_recusar')}
            </Botao>
          </div>
        </section>
      ) : null}

      {etapa ? (
        <section className="chat-movel-card" data-testid="cartao-etapa-movel" aria-label={t(`ia_etapa_${etapa.stage}`)}>
          <header className="chat-movel-cab">
            <strong className="chat-movel-tit">{t(`ia_etapa_${etapa.stage}`)}</strong>
          </header>
          <div className="chat-movel-texto">{etapa.title}</div>
          {etapa.summary ? <div className="chat-legenda">{etapa.summary}</div> : null}
          {etapa.image ? (
            <figure className="chat-etapa-figura">
              <img
                className="chat-etapa-img"
                src={`data:${etapa.image.mime};base64,${etapa.image.base64}`}
                alt={etapa.image.caption ?? etapa.title}
              />
              {etapa.image.caption ? <figcaption className="chat-msg-figcap">{etapa.image.caption}</figcaption> : null}
            </figure>
          ) : null}
          {etapa.diffsMm && etapa.diffsMm.length > 0 ? (
            <table className="chat-diffs-tab">
              <tbody>
                {etapa.diffsMm.map((d) => (
                  <tr key={d.nome}>
                    <td>{d.nome}</td>
                    <td>{d.modeloMm} mm</td>
                    <td className={Math.abs(d.diferencaPct) <= 1 ? 'chat-diff-ok' : 'chat-diff-fora'}>
                      {d.diferencaMm >= 0 ? '+' : ''}{d.diferencaMm} mm ({d.diferencaPct >= 0 ? '+' : ''}{d.diferencaPct.toFixed(1)}%) {/* units-ok: percentual relativo */}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {etapa.awaitingConfirm ? (
            <div className="chat-col">
              <div className="chat-row">
                <Botao
                  variante="primary"
                  onClick={() => {
                    setCorrigindo(false);
                    setCorrecao('');
                    void useChat.getState().decidirEtapa(etapa.stageId, { confirmado: true });
                  }}
                >
                  {t('ia_etapa_confirmar')}
                </Botao>
                <Botao variante="small" onClick={() => setCorrigindo((v) => !v)}>
                  {t('ia_etapa_corrigir')}
                </Botao>
              </div>
              {corrigindo ? (
                <div className="chat-row">
                  <input
                    className="chat-input chat-grow"
                    placeholder={t('ia_etapa_correcao_placeholder')}
                    value={correcao}
                    onChange={(e) => setCorrecao(e.target.value)}
                  />
                  <Botao
                    variante="small"
                    disabled={!correcao.trim()}
                    onClick={() => {
                      const texto = correcao.trim();
                      setCorrigindo(false);
                      setCorrecao('');
                      void useChat.getState().decidirEtapa(etapa.stageId, { confirmado: false, correcao: texto });
                    }}
                  >
                    {t('ia_etapa_enviar_correcao')}
                  </Botao>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
