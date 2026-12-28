/**
 * Opções ▸ Inteligência artificial: conexão e configuração do provedor do chat.
 *
 * Reusa os mesmos formulários (`ChatConnect` e `ChatConfigForm`) e os mesmos stores do chat; aqui mora só o
 * invólucro da seção (estado da conexão, testar, desconectar e a chave "Confirmar antes de aplicar").
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { lerParametrosConexaoDaUrl } from '../../chat/autoConnect.ts';
import { emAppDesktop } from '../../chat/nativo/portaTauri.ts';
import { bindChatAgent, useChat } from '../../chat/store.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { agentClient, connectAgent, disconnectAgent, useAgentUi } from '../../session/store.ts';
import { AGENT_DEFAULT_PORT, AGENT_MIN_TOKEN } from '../../session/wsClient.ts';
import { Alternar, Aviso, Botao, Dica } from '../kit/index.ts';
import { ChatConfigForm } from './ChatConfigForm.tsx';
import { ChatConnect } from './ChatConnect.tsx';
import { ConectarAssistente } from './ConectarAssistente.tsx';
import './chatPanel.css';
import './chatMovel.css';
import './opcoesIA.css';

export { ConectarAssistente } from './ConectarAssistente.tsx';

/** Abre Arquivo ▸ Opções direto na subseção Inteligência artificial. */
export function abrirOpcoesIA(): void {
  useUi.setState({ fileMenu: true, fileMenuIA: true });
}

function conexoesIniciaisDaUrl(): { readonly port: string; readonly token: string } {
  if (typeof window === 'undefined') return { port: String(AGENT_DEFAULT_PORT), token: '' };
  const p = lerParametrosConexaoDaUrl(window.location.search, window.location.hostname);
  return {
    port: String(p.port ?? AGENT_DEFAULT_PORT),
    token: p.token ?? '',
  };
}

/** Testa a conexão atual consultando `chat.info` e, se configurado, atualiza a lista pelo `chat.models`. */
export async function testarConexaoIA(): Promise<void> {
  await useChat.getState().refreshInfo();
  if (useChat.getState().info?.configured) await useChat.getState().buscarModelos({});
}

export function OpcoesIA(): ReactElement {
  const { t } = useT();
  const desktop = emAppDesktop();
  const client = useAgentUi((st) => st.client);
  const modoNativo = useChat((st) => st.modoNativo);
  const info = useChat((st) => st.info);
  const infoError = useChat((st) => st.infoError);
  const infoLoading = useChat((st) => st.infoLoading);
  const buscando = useChat((st) => st.buscandoModelos);
  const confirmarAntes = useChat((st) => st.confirmarAntes);
  const conferirVisual = useChat((st) => st.conferirVisual);
  const movelPrefs = useChat((st) => st.movelPrefs);
  const [iniciais] = useState(conexoesIniciaisDaUrl);
  const [porta, setPorta] = useState(iniciais.port);
  const [token, setToken] = useState(iniciais.token);
  const [erroConexao, setErroConexao] = useState<string | null>(null);
  const portaRef = useRef<HTMLInputElement | null>(null);

  const conectado = desktop ? modoNativo : client.status === 'ready';
  const ocupado = client.status === 'connecting' || client.status === 'pairing';
  const testando = infoLoading || buscando;
  // No programa instalado o chat é nativo mesmo sem chave: sem ela, não dizer "Conectado".
  const semChave = desktop && conectado && info !== null && !info.configured;
  const erroDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

  useEffect(() => {
    if (!conectado) portaRef.current?.focus();
  }, [conectado]);

  const conectar = (): void => {
    setErroConexao(null);
    const numero = Number(porta);
    if (!Number.isInteger(numero) || numero < 1024 || numero > 65535) {
      setErroConexao(t('ia_opcoes_erro_porta'));
      return;
    }
    if (token.trim().length < AGENT_MIN_TOKEN) {
      setErroConexao(t('ia_opcoes_erro_token', { n: AGENT_MIN_TOKEN }));
      return;
    }
    void connectAgent(numero, token)
      .then(() => bindChatAgent(agentClient()))
      .catch((e: unknown) => setErroConexao(erroDe(e)));
  };

  const desconectar = (): void => {
    disconnectAgent();
    bindChatAgent(null);
  };

  const testar = (): void => {
    void testarConexaoIA();
  };

  const portaNumero = Number(porta);
  const portaAssistente =
    Number.isInteger(portaNumero) && portaNumero >= 1024 && portaNumero <= 65535 ? portaNumero : AGENT_DEFAULT_PORT;
  const provedorAtual = info?.provider ?? info?.host ?? '—';
  const modeloAtual = info?.model || '—';

  return (
    <section className="ia-opcoes" aria-label={t('ia_opcoes_titulo')}>
      <h4 className="ia-opcoes-titulo">{t('ia_opcoes_titulo')}</h4>
      <div className="ia-opcoes-cab">
        <span className={`ia-opcoes-badge${conectado && !semChave ? ' on' : ''}`}>{t('ia_opcoes_estado')}</span>
        <span className="ia-opcoes-estado-texto">
          {semChave ? t('ia_opcoes_sem_chave') : conectado ? t('ia_opcoes_conectado') : t('ia_opcoes_desconectado')}
        </span>
        <div className="ia-opcoes-acoes">
          <Botao variante="small" disabled={!conectado || testando} onClick={testar}>
            {testando ? t('ia_opcoes_testando') : t('ia_opcoes_testar')}
          </Botao>
          {conectado && !desktop ? (
            <Botao variante="small" onClick={desconectar}>
              {t('ia_opcoes_desconectar')}
            </Botao>
          ) : null}
        </div>
      </div>
      <dl className="ia-opcoes-estado">
        <div>
          <dt>{t('ia_opcoes_provedor')}</dt>
          <dd>{provedorAtual}</dd>
        </div>
        <div>
          <dt>{t('ia_opcoes_modelo')}</dt>
          <dd>{modeloAtual}</dd>
        </div>
      </dl>

      {infoError ? <Aviso nivel="erro">{infoError}</Aviso> : null}

      <ConectarAssistente porta={portaAssistente} />

      {!desktop && !conectado ? (
        <ChatConnect
          porta={porta}
          token={token}
          ocupado={ocupado}
          mensagem={client.message}
          erro={erroConexao}
          portaRef={portaRef}
          onPorta={setPorta}
          onToken={setToken}
          onConectar={conectar}
          onLimparErro={() => setErroConexao(null)}
        />
      ) : null}

      {conectado ? <ChatConfigForm /> : null}

      <div className="ia-opcoes-confirmar">
        <Alternar checked={confirmarAntes} onChange={(v) => useChat.getState().definirConfirmar(v)}>
          {t('ia_opcoes_confirmar')}
        </Alternar>
        <Dica>{t('ia_opcoes_confirmar_dica')}</Dica>
      </div>
      {conectado ? (
        <>
          <div className="ia-opcoes-confirmar">
            <Alternar checked={conferirVisual} onChange={(v) => useChat.getState().definirConferirVisual(v)}>
              {t('ia_opcoes_conferir_visual')}
            </Alternar>
            <Dica>{t('ia_opcoes_conferir_visual_dica')}</Dica>
          </div>
          <div className="ia-opcoes-confirmar">
            <Alternar
              checked={movelPrefs.confirmStages}
              onChange={(v) => useChat.getState().definirMovelPrefs({ confirmStages: v })}
            >
              {t('ia_opcoes_confirmar_etapas')}
            </Alternar>
            <Dica>{t('ia_opcoes_confirmar_etapas_dica')}</Dica>
          </div>
          <div className="ia-opcoes-confirmar">
            <Alternar
              checked={movelPrefs.webSearchEnabled}
              onChange={(v) => useChat.getState().definirMovelPrefs({ webSearchEnabled: v })}
            >
              {t('ia_opcoes_busca_web')}
            </Alternar>
            <Dica>
              {t('ia_opcoes_busca_web_dica')}{' '}
              {info?.webSearchSupported ? t('ia_opcoes_busca_suporte_sim') : t('ia_opcoes_busca_suporte_nao')}
            </Dica>
          </div>
          <div className="ia-opcoes-confirmar">
            <Alternar
              checked={movelPrefs.separateReviewEnabled}
              onChange={(v) => useChat.getState().definirMovelPrefs({ separateReviewEnabled: v })}
            >
              {t('ia_opcoes_revisao_separada')}
            </Alternar>
            <Dica>{t('ia_opcoes_revisao_separada_dica')}</Dica>
          </div>
          <div className="ia-opcoes-movel-limites">
            <label className="chat-legenda">
              {t('ia_opcoes_limite_rodadas')}
              <input
                className="chat-input chat-input-porta"
                type="number"
                min={1}
                max={8}
                value={movelPrefs.maxRounds}
                onChange={(e) => {
                  const n = Math.max(1, Math.min(8, Math.floor(Number(e.target.value) || 3)));
                  useChat.getState().definirMovelPrefs({ maxRounds: n });
                }}
              />
            </label>
            <label className="chat-legenda">
              {t('ia_opcoes_limite_custo')}
              <input
                className="chat-input chat-input-porta"
                type="number"
                min={0.05}
                step={0.05}
                value={movelPrefs.maxCostUsd}
                onChange={(e) => {
                  const n = Math.max(0.05, Number(e.target.value) || 1.0);
                  useChat.getState().definirMovelPrefs({ maxCostUsd: Math.round(n * 100) / 100 });
                }}
              />
            </label>
          </div>
        </>
      ) : null}
    </section>
  );
}
