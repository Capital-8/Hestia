import { useMemo, useState, type ReactElement } from 'react';
import { useChat } from '../../chat/store.ts';
import { useT } from '../../editor/i18n.ts';
import { saveText } from '../../editor/saveText.ts';
import { ehPropostaFluxograma } from '../../actions/model/fluxoPropor.ts';
import { renderFluxogramaSvg } from '../../actions/model/fluxoSvg.ts';
import { Aviso, Botao, CampoTexto, LinhaCampo } from '../kit/index.ts';
import './fluxogramaChat.css';

/**
 * Mensagem do Arquiteto com o fluxograma proposto (`fluxo.propor`), o desenho em SVG e os botões
 * Aprovar e construir / Ajustar / Cancelar / Salvar fluxograma. Só usa componentes do kit e textos dos sete idiomas.
 */
export function FluxogramaChat(): ReactElement | null {
  const { t } = useT();
  const fluxograma = useChat((st) => st.fluxograma);
  const streaming = useChat((st) => st.streaming);
  const [ajustando, setAjustando] = useState(false);
  const [ajuste, setAjuste] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const bruto = fluxograma?.proposta;
  const proposta = ehPropostaFluxograma(bruto) ? bruto : null;
  const svg = useMemo(() => {
    if (!proposta) return '';
    return renderFluxogramaSvg(proposta, {
      rotulos: {
        titulo: t('flx_titulo'),
        entrada: t('flx_entrada'),
        terminal: t('flx_terminal'),
        conflito: t('flx_conflito'),
        setores: {
          social: t('flx_setor_social'),
          intimo: t('flx_setor_intimo'),
          servico: t('flx_setor_servico'),
        },
        pavimentos: {
          terreo: t('flx_pav_terreo'),
          superior: t('flx_pav_superior'),
        },
      },
    });
  }, [proposta, t]);

  if (!proposta) return null;
  const conflitos = proposta.conflitos;
  const alternativa = proposta.alternativa ?? null;

  const aprovar = (): void => {
    void useChat.getState().aprovarFluxograma(t('flx_mensagem_aprovado'));
  };
  const enviarAjuste = (): void => {
    const pedido = ajuste.trim();
    if (!pedido) return;
    void useChat.getState().ajustarFluxograma(t('flx_mensagem_ajuste', { pedido }));
  };
  const salvar = (): void => {
    void saveText('fluxograma.svg', svg).then((mensagem) => setAviso(mensagem));
  };

  return (
    <article className="chat-msg chat-msg-outro chat-fluxograma-msg" data-testid="chat-fluxograma" aria-label={t('flx_aria')}>
      <div className="chat-legenda">{t('flx_remetente')}</div>
      <div className="flx-cab">
        <strong className="flx-titulo">{t('flx_titulo')}</strong>
        <Botao variante="small" disabled={streaming} onClick={salvar}>
          {t('flx_salvar')}
        </Botao>
      </div>
      {conflitos.length > 0 ? (
        <Aviso nivel="aviso">
          <div>{t('flx_conflitos', { n: conflitos.length })}</div>
          <ul className="flx-conflitos">
            {conflitos.map((c, i) => (
              <li key={`${c.tipo}-${i}`}>{c.descricao}</li>
            ))}
          </ul>
          {alternativa ? <div className="flx-alternativa">{t('flx_alternativa')}</div> : null}
        </Aviso>
      ) : null}
      <div className="flx-svg" role="img" aria-label={t('flx_aria')} dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="chat-row">
        <Botao variante="primary" disabled={streaming} onClick={aprovar}>
          {t('flx_aprovar')}
        </Botao>
        <Botao variante="small" ligado={ajustando} disabled={streaming} onClick={() => setAjustando((v) => !v)}>
          {t('flx_ajustar')}
        </Botao>
        <Botao variante="small" disabled={streaming} onClick={() => useChat.getState().cancelarFluxograma()}>
          {t('flx_cancelar')}
        </Botao>
      </div>
      {ajustando ? (
        <div className="flx-ajuste">
          <LinhaCampo rotulo={t('flx_ajuste_rotulo')}>
            {(id) => (
              <CampoTexto
                id={id}
                value={ajuste}
                onChange={setAjuste}
                onCommit={setAjuste}
                placeholder={t('flx_ajuste_placeholder')}
                ariaLabel={t('flx_ajuste_rotulo')}
                disabled={streaming}
              />
            )}
          </LinhaCampo>
          <Botao variante="primary" disabled={streaming || !ajuste.trim()} onClick={enviarAjuste}>
            {t('flx_ajuste_enviar')}
          </Botao>
        </div>
      ) : null}
      {aviso ? (
        <div className="chat-legenda" role="status">
          {aviso}
        </div>
      ) : null}
    </article>
  );
}
