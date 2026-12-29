import type { ReactElement } from 'react';
import { CHAT_REVIEW_GROUPS } from '@hestia/action-api';
import { useChat } from '../../chat/store.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import './chatMovel.css';

function formatarDuracao(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

/** Cartão de acompanhamento do refino autônomo: rodadas, tempo, notas 0–10, defeitos, custo e controles. */
export function CartaoRefino(): ReactElement | null {
  const { t } = useT();
  const rodadas = useChat((st) => st.rodadasRefino);
  const streaming = useChat((st) => st.streaming);

  if (rodadas.length === 0) return null;
  const atual = rodadas[rodadas.length - 1]!;
  const custo = atual.custoAcumuladoUsd ?? 0;
  const forma = atual.formaMedida;
  const cabSelo = atual.naoConferido
    ? { cls: 'selo-estimado', txt: t('ia_refino_nao_conferido') }
    : forma?.status === 'nao_conferida'
      ? { cls: 'selo-estimado', txt: t('ia_refino_forma_nao_conferida') }
      : forma?.status === 'reprovada'
        ? { cls: 'selo-reprovado', txt: t('ia_refino_forma_reprovada') }
        : atual.aprovado
          ? { cls: 'selo-fabricante', txt: t('ia_refino_aprovado') }
          : !atual.motivoParada
            ? { cls: 'selo-estimado', txt: t('ia_refino_em_andamento') }
            : null;

  return (
    <section className="chat-movel-card" data-testid="cartao-refino" aria-label={t('ia_refino_titulo')}>
      <header className="chat-movel-cab">
        <strong className="chat-movel-tit">{t('ia_refino_titulo')}</strong>
        <span className="chat-ref-selo">
          {t('ia_refino_rodada', { n: atual.rodada, max: atual.maxRodadas })}
        </span>
        {atual.decorridoMs !== undefined ? (
          <span className="chat-ref-selo">
            {t('ia_refino_tempo', { tempo: formatarDuracao(atual.decorridoMs) })}
          </span>
        ) : null}
        {cabSelo ? <span className={`chat-ref-selo ${cabSelo.cls}`}>{cabSelo.txt}</span> : null}
      </header>

      {atual.naoConferido && atual.motivoNaoConferido ? (
        <div className="chat-movel-aviso">{t('ia_refino_nao_conferido')}: {atual.motivoNaoConferido}</div>
      ) : null}

      {atual.erroReversao ? (
        <div className="chat-movel-aviso">{t('ia_refino_erro_reversao')}: {atual.erroReversao}</div>
      ) : null}

      {atual.priorizarSilhueta ? (
        <div className="chat-movel-aviso">{t('ia_refino_priorizar_silhueta')}</div>
      ) : null}

      {atual.revertidoPara ? (
        <div className="chat-movel-aviso">{t('ia_refino_revertido', { n: atual.revertidoPara })}</div>
      ) : null}

      {forma ? (
        <div className="chat-refino-bloco" data-testid="refino-medida">
          <div className="chat-refino-bloco-cab">
            <strong>{t('ia_refino_sec_medida')}</strong>
            <span
              className={`chat-ref-selo ${
                forma.status === 'aprovada'
                  ? 'selo-fabricante'
                  : forma.status === 'reprovada'
                    ? 'selo-reprovado'
                    : 'selo-estimado'
              }`}
            >
              {forma.status === 'aprovada'
                ? t('ia_refino_forma_aprovada')
                : forma.status === 'reprovada'
                  ? t('ia_refino_forma_reprovada')
                  : t('ia_refino_forma_nao_conferida')}
            </span>
          </div>
          {forma.motivo ? <div className="chat-movel-aviso">{forma.motivo}</div> : null}
          {forma.errosFotos.some((ef) => ef.medioMm !== null && ef.maxMm !== null) ? (
            <ul className="chat-critico-lista">
              {forma.errosFotos
                .filter((ef) => ef.medioMm !== null && ef.maxMm !== null)
                .map((ef) => (
                  <li key={ef.foto} className="chat-critico-item">
                    <div className="chat-critico-msg">
                      {t('ia_refino_contorno_resumo', {
                        foto: ef.foto,
                        medio: ef.medioMm ?? 0,
                        medioPct: ef.medioPct ?? 0,
                        max: ef.maxMm ?? 0,
                        maxPct: ef.maxPct ?? 0,
                      })}
                    </div>
                  </li>
                ))}
            </ul>
          ) : null}
          {forma.errosFotos.length > 0 ? (
            <div className="chat-legenda">
              {t('ia_refino_contorno_limite', {
                limMedio: forma.limiteMedioPct,
                limMax: forma.limiteMaxPct,
              })}
            </div>
          ) : null}
          {forma.defeitosMedidos.length > 0 ? (
            <ul className="chat-critico-lista">
              {forma.defeitosMedidos.slice(0, 5).map((d, i) => (
                <li key={`${d.tipo}-${d.corpo ?? i}-${i}`} className="chat-critico-item">
                  <div className="chat-critico-msg">
                    {t('ia_refino_defeito_medido', {
                      peca: d.corpo ?? 'móvel inteiro',
                      onde: d.onde,
                      medida: d.medida,
                    })}
                  </div>
                  {d.sugestao ? (
                    <div className="chat-legenda">{t('ia_refino_sugestao', { texto: d.sugestao })}</div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {atual.notas || atual.defeitos.length > 0 ? (
        <div className="chat-refino-bloco" data-testid="refino-nota-ia">
          <div className="chat-refino-bloco-cab">
            <strong>{t('ia_refino_sec_ia')}</strong>
          </div>
          {atual.notas ? (
            <div className="chat-refino-notas">
              {CHAT_REVIEW_GROUPS.map((g) => {
                const nota = atual.notas![g];
                return (
                  <span key={g} className={`chat-ref-medida-pill ${nota >= 8 ? 'chat-diff-ok' : 'chat-diff-fora'}`}>
                    {t(`ia_refino_g_${g}`)}: {nota}/10
                  </span>
                );
              })}
            </div>
          ) : null}
          {atual.defeitos.length > 0 ? (
            <ul className="chat-critico-lista">
              {atual.defeitos.slice(0, 6).map((d, i) => (
                <li key={`${d.grupo}-${i}`} className="chat-critico-item">
                  <div className="chat-critico-item-cab">
                    <span className={`chat-critico-pill chat-critico-${d.gravidade === 'grave' ? 'grave' : d.gravidade === 'importante' ? 'imp' : 'obs'}`}>
                      {t(`ia_refino_sev_${d.gravidade}`)}
                    </span>
                    <span className="chat-legenda">{t(`ia_refino_g_${d.grupo}`)}</span>
                  </div>
                  <div className="chat-critico-msg">{d.descricao}</div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="chat-movel-rodape">
        <span className="chat-legenda">
          {t('ia_refino_custo', { valor: custo.toFixed(4) })} {atual.custoEstimado ? t('ia_refino_estimado') : ''} {/* units-ok: custo em USD */}
        </span>
        {atual.motivoParada ? <span className="chat-legenda">{atual.motivoParada}</span> : null}
      </div>

      {!atual.aprovado && !atual.motivoParada ? (
        <div className="chat-row">
          <Botao variante="primary" onClick={() => void useChat.getState().decidirRefino('aceitar')}>
            {t('ia_refino_aceitar')}
          </Botao>
          {streaming ? (
            <Botao variante="small" onClick={() => void useChat.getState().decidirRefino('parar')}>
              {t('ia_refino_parar')}
            </Botao>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
