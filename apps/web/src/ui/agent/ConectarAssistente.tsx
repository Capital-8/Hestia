/**
 * "Conectar assistente": gera o código de pareamento no app (só loopback), mostra a configuração pronta para copiar,
 * o estado da conexão e o botão de desligar. Funciona também no programa instalado.
 */

import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import {
  comandoAssistente,
  comandoDesenvolvimentoAssistente,
  configuracaoAssistente,
  copiarConfiguracaoAssistente,
  desligarAssistenteLocal,
  emAppInstaladoAssistente,
  enderecoLocalAssistente,
  iniciarAssistenteLocal,
  restaurarAssistenteLocal,
  useAssistenteLocal,
  type ComandoAssistente,
} from '../../session/assistenteLocal.ts';
import { AGENT_DEFAULT_PORT } from '../../session/wsClient.ts';
import { useAgentUi } from '../../session/store.ts';
import { useHistoricoAssistente } from '../../session/historicoAssistente.ts';
import { formatarData } from '../../chat/exportar.ts';
import { Aviso, Botao, Dica } from '../kit/index.ts';

export interface ConectarAssistenteProps {
  /** Porta local da ponte; padrão 8791. */
  readonly porta?: number;
}

export function ConectarAssistente({ porta = AGENT_DEFAULT_PORT }: ConectarAssistenteProps): ReactElement {
  const { t } = useT();
  const ativo = useAssistenteLocal((st) => st.ativo);
  const conexao = useAssistenteLocal((st) => st.conexao);
  const copiado = useAssistenteLocal((st) => st.copiado);
  const client = useAgentUi((st) => st.client);
  const [erro, setErro] = useState<string | null>(null);
  // Sem área de transferência o código precisa aparecer, senão não há como configurar o assistente.
  const [falhaCopia, setFalhaCopia] = useState(false);
  const instalado = emAppInstaladoAssistente();
  const [comando, setComando] = useState<ComandoAssistente | null>(() =>
    instalado ? null : comandoDesenvolvimentoAssistente(),
  );
  const [erroExecutavel, setErroExecutavel] = useState(false);
  const localPermitido = enderecoLocalAssistente();
  const conectado = ativo && client.status === 'ready';
  const { conectou, ultimoPedido } = useHistoricoAssistente();
  const textoEstado = (): string => {
    if (conectado) return t('ia_assistente_conectado');
    if (!conectou) return t('ia_assistente_aguardando');
    if (ultimoPedido === null) return t('ia_assistente_caiu');
    return t('ia_assistente_caiu_desde', { quando: formatarData(ultimoPedido) });
  };

  useEffect(() => {
    if (localPermitido) restaurarAssistenteLocal();
  }, [localPermitido]);

  useEffect(() => {
    if (!instalado) {
      setComando(comandoDesenvolvimentoAssistente());
      setErroExecutavel(false);
      return;
    }
    let vivo = true;
    setErroExecutavel(false);
    void comandoAssistente()
      .then((resolvido) => {
        if (!vivo) return;
        setComando(resolvido);
      })
      .catch(() => {
        if (!vivo) return;
        setComando(null);
        setErroExecutavel(true);
      });
    return () => {
      vivo = false;
    };
  }, [instalado]);

  const conectar = (): void => {
    setErro(null);
    if (!localPermitido) {
      setErro(t('ia_assistente_erro_local'));
      return;
    }
    try {
      iniciarAssistenteLocal(porta);
    } catch {
      setErro(t('ia_assistente_erro_gerar'));
    }
  };

  const config = ativo && conexao && comando ? configuracaoAssistente(conexao, comando) : '';

  return (
    <div className="ia-assistente">
      <div className="ia-assistente-cab">
        <strong>{t('ia_assistente_titulo')}</strong>
        {!ativo ? (
          <Botao variante="primary" onClick={conectar} disabled={!localPermitido}>
            {t('ia_assistente_conectar')}
          </Botao>
        ) : (
          <div className="ia-opcoes-acoes">
            <Botao variante="small" onClick={() => void copiarConfiguracaoAssistente().then((ok) => setFalhaCopia(!ok))}>
              {copiado ? t('ia_assistente_copiado') : t('ia_assistente_copiar')}
            </Botao>
            <Botao variante="danger" onClick={() => desligarAssistenteLocal()}>
              {t('ia_assistente_desligar')}
            </Botao>
          </div>
        )}
      </div>
      <Dica>{t('ia_assistente_dica')}</Dica>
      <ol className="ia-assistente-passos">
        <li>{t(ativo ? 'ia_assistente_passo1' : 'ia_assistente_passo0')}</li>
        <li>{t('ia_assistente_passo2')}</li>
        <li>{t('ia_assistente_passo3')}</li>
      </ol>
      {!localPermitido ? <Aviso nivel="erro">{t('ia_assistente_erro_local')}</Aviso> : null}
      {erroExecutavel ? <Aviso nivel="erro">{t('ia_assistente_erro_executavel')}</Aviso> : null}
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {ativo ? (
        <>
          <div className="ia-assistente-estado" role="status" data-testid="ia-assistente-estado">
            <span className={`ia-opcoes-badge${conectado ? ' on' : ''}`}>{t('ia_assistente_estado')}</span>
            <span className="ia-opcoes-estado-texto">
              {textoEstado()}
            </span>
          </div>
          <Dica>{t(falhaCopia ? 'ia_assistente_copia_falhou' : 'ia_assistente_codigo_oculto')}</Dica>
          <pre className="ia-assistente-config" aria-label={t('ia_assistente_config_aria')}>
            <code>{conexao && !falhaCopia ? config.replace(conexao.token, '••••••••') : config}</code>
          </pre>
        </>
      ) : null}
    </div>
  );
}
