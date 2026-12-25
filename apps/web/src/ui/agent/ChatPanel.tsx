import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { FerramentasStatus } from '../../chat/FerramentasStatus.tsx';
import { formatarData } from '../../chat/exportar.ts';
import { useChatI18n, type ChatStrings } from '../../chat/i18n.ts';
import { emAppDesktop } from '../../chat/nativo/portaTauri.ts';
import { bindChatAgent, useChat } from '../../chat/store.ts';
import type { ChatMessage, ChatRole } from '../../chat/types.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { disconnectAgent, useAgentUi } from '../../session/store.ts';
import { Botao, Janela, vars } from '../kit/index.ts';
import { ChatCritico } from './ChatCritico.tsx';
import { FluxogramaChat } from './FluxogramaChat.tsx';
import { CartaoProposta, ControlesDeGravacao } from './ChatGravacao.tsx';
import { fixarIdentidade } from './ChatRuntime.tsx';
import { useLinhasDoPedido } from './textoPedido.ts';
import { usePassos } from '../../chat/passos.ts';
import { definirVaga, useVagaPedido } from './vagaPedido.ts';
import { useAssistenteLocal } from '../../session/assistenteLocal.ts';
import { ChatSessoes } from './ChatSessoes.tsx';
import { abrirOpcoesIA } from './OpcoesIA.tsx';
import './chatPanel.css';

function rotuloRole(role: ChatRole, s: ChatStrings): string {
  if (role === 'system') return s.roleSystem;
  if (role === 'user') return s.roleUser;
  return s.roleAssistant;
}

function Mensagem({
  mensagem,
  ativo,
  s,
}: {
  readonly mensagem: ChatMessage;
  readonly ativo: boolean;
  readonly s: ChatStrings;
}): ReactElement {
  const { t } = useT();
  const [ampliada, setAmpliada] = useState<number | null>(null);
  const minha = mensagem.role === 'user';
  const papel = rotuloRole(mensagem.role, s);
  const imagens = mensagem.images ?? [];
  const imagemAmpliada = ampliada === null ? undefined : imagens[ampliada];
  return (
    <article
      aria-label={s.messageAt(papel, formatarData(mensagem.at))}
      className={`chat-msg ${minha ? 'chat-msg-user' : 'chat-msg-outro'}`}
    >
      <div className="chat-legenda">
        {papel} · {formatarData(mensagem.at)}
      </div>
      <div className="chat-msg-texto">{mensagem.text || (mensagem.role === 'assistant' && ativo ? '…' : ' ')}</div>
      {imagens.length > 0 ? (
        <div className="chat-msg-imagens">
          {imagens.map((imagem, indice) => (
            <Botao
              key={indice}
              variante="small"
              aria-label={t('ia_conferencia_abrir', { n: indice + 1 })}
              onClick={() => setAmpliada(indice)}
            >
              <img
                className="chat-msg-mini"
                src={`data:${imagem.mime};base64,${imagem.base64}`}
                alt={t('ia_conferencia_miniatura', { n: indice + 1 })}
                loading="lazy"
                decoding="async"
              />
            </Botao>
          ))}
        </div>
      ) : null}
      {imagemAmpliada ? (
        <Janela titulo={t('ia_conferencia_ampliada')} onFechar={() => setAmpliada(null)} tamanho="M">
          <img
            className="chat-msg-ampliada-img"
            src={`data:${imagemAmpliada.mime};base64,${imagemAmpliada.base64}`}
            alt={t('ia_conferencia_ampliada')}
            decoding="async"
          />
        </Janela>
      ) : null}
    </article>
  );
}

/** Painel único do assistente, docado na lateral direita da área de trabalho. */
export function ChatPanel(): ReactElement {
  const s = useChatI18n();
  const { t } = useT();
  const thread = useChat((st) => st.thread);
  const streaming = useChat((st) => st.streaming);
  const ferramentas = useChat((st) => st.tools);
  const erro = useChat((st) => st.error);
  const info = useChat((st) => st.info);
  const infoError = useChat((st) => st.infoError);
  const infoLoading = useChat((st) => st.infoLoading);
  const modoNativo = useChat((st) => st.modoNativo);
  const largura = useChat((st) => st.larguraPainel);
  const client = useAgentUi((st) => st.client);
  const atividade = useChat((st) => st.atividadeExterna);
  const linhas = useLinhasDoPedido();
  const desfeitos = usePassos((st) => st.desfeitos);
  const assistenteLigado = useAssistenteLocal((st) => st.ativo);
  const temPedidoExterno = useChat((st) => st.propostaExterna !== null || st.avisoVencido !== null);
  const alturaCartao = useVagaPedido((st) => st.altura);
  const [texto, setTexto] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const listaRef = useRef<HTMLDivElement | null>(null);
  const entradaRef = useRef<HTMLTextAreaElement | null>(null);

  const menuAberto = useUi((u) => u.fileMenu);
  const desktop = emAppDesktop();
  const conectado = desktop ? modoNativo : client.status === 'ready';

  useEffect(() => {
    if (conectado) entradaRef.current?.focus();
  }, [conectado]);

  useEffect(() => {
    const lista = listaRef.current;
    if (lista) lista.scrollTop = lista.scrollHeight;
  }, [thread, streaming]);

  const enviar = (): void => {
    if (!thread || streaming || !conectado || !texto.trim()) return;
    const mensagem = texto;
    setTexto('');
    const id = fixarIdentidade();
    if (id !== useChat.getState().projectId) useChat.getState().renomearProjeto(id);
    void useChat.getState().send(mensagem);
  };

  const redimensionar = (e: ReactPointerEvent): void => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const w0 = largura;
    const onMove = (m: PointerEvent): void => useChat.getState().definirLarguraPainel(w0 - (m.clientX - x0), false);
    const onUp = (m: PointerEvent): void => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      useChat.getState().definirLarguraPainel(w0 - (m.clientX - x0), true);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };

  return (
    <aside
      id="chat-panel"
      role="complementary"
      aria-label={s.title}
      data-testid="chat-panel"
      className="chat-panel"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        if (confirmando) setConfirmando(false);
        else useChat.getState().fecharPainel();
      }}
    >
      <div
        className="dock-split v right"
        role="separator"
        aria-orientation="vertical"
        aria-label={s.resizePanelAria}
        tabIndex={0}
        onPointerDown={redimensionar}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowLeft' ? 16 : e.key === 'ArrowRight' ? -16 : 0;
          if (d) useChat.getState().definirLarguraPainel(largura + d);
        }}
      />
      <header className="chat-head">
        <strong className="chat-head-title">{s.title}</strong>
        <span
          className="chat-legenda chat-head-status"
          title={conectado ? (info?.model || s.notConfiguredStatus) : client.message}
        >
          {conectado
            ? info?.configured
              ? s.configuredStatus(info.model || s.modelSelectLabel)
              : assistenteLigado
                ? t('ia_assistente_ativo_curto')
                : s.notConfiguredStatus
            : s.bridgeDisconnected}
        </span>
        {conectado ? (
          <Botao
            variante="small"
            aria-label={s.configureProvider}
            // O menu abre por cima do botão: sem título enquanto aberto, a dica não fica presa sobre ele.
            title={menuAberto ? undefined : s.configureProviderTitle}
            onClick={() => abrirOpcoesIA()}
          >
            ⚙
          </Botao>
        ) : null}
        <Botao variante="small" onClick={() => useChat.getState().fecharPainel()} aria-label={s.closeAssistant}>
          ×
        </Botao>
      </header>

      {!conectado && (
        <div className="chat-ia-aviso" role="status">
          <span className="chat-legenda">{t('ia_opcoes_chat_desconectado')}</span>
          <Botao variante="small" onClick={() => abrirOpcoesIA()}>
            {t('ia_opcoes_abrir')}
          </Botao>
        </div>
      )}

      {conectado && (!desktop || infoLoading || info?.host) && (
        <div className="chat-sub">
          <span className="chat-legenda chat-grow">
            {infoLoading
              ? desktop
                ? s.consultingKeyring
                : s.consultingBridge
              : info?.host
                ? s.providerHost(info.host)
                : ''}
          </span>
          {!desktop ? (
            <Botao
              variante="small"
              onClick={() => {
                disconnectAgent();
                bindChatAgent(null);
              }}
            >
              {s.disconnectBridge}
            </Botao>
          ) : null}
        </div>
      )}

      {conectado && info && !info.configured && (
        <div role="status" className={assistenteLigado ? 'chat-aviso chat-aviso-info' : 'chat-aviso'}>
          {assistenteLigado ? t('ia_assistente_sem_chave') : desktop ? s.notConfiguredBannerNative : s.notConfiguredBannerBridge}
        </div>
      )}

      {conectado && <ChatSessoes conectado={conectado} />}

      {infoError ? (
        <div role="alert" className="chat-falha">
          {infoError}
        </div>
      ) : null}
      {erro ? (
        <div role="alert" className="chat-falha">
          {erro}
        </div>
      ) : null}

      <div ref={listaRef} role="log" aria-live="polite" aria-label={s.title} className="chat-log">
        {thread && thread.messages.length > 0 ? (
          thread.messages.map((m, i) => (
            <Mensagem key={m.id} mensagem={m} ativo={streaming && i === thread.messages.length - 1} s={s} />
          ))
        ) : atividade.length === 0 ? (
          <div className="chat-legenda">{s.emptyThread}</div>
        ) : null}
        {atividade.map((item) => (
          <article key={`${item.proposalId}-${item.at}`} className="chat-msg chat-msg-outro">
            <div className="chat-legenda">
              {t('ia_assistente_titulo')} · {formatarData(item.at)}
            </div>
            <div className="chat-msg-texto">
              <strong>{t(`ia_pedido_${item.passo && desfeitos.has(item.passo) ? 'desfeito' : item.resultado}`)}</strong>
              {linhas(item).map((linha) => (
                <div key={linha}>{linha}</div>
              ))}
            </div>
          </article>
        ))}
        <FluxogramaChat />
        <FerramentasStatus ferramentas={ferramentas} />
        {streaming && ferramentas.length === 0 ? <div className="chat-legenda-italico">{s.assistantTyping}</div> : null}
      </div>

      <ChatCritico />

      <CartaoProposta />

      {temPedidoExterno ? <div ref={definirVaga} className="chat-vaga" style={vars({ '--altura-vaga': `${alturaCartao}px` })} /> : null}

      <footer className="chat-foot">
        <div className="chat-legenda">{s.undoNotice}</div>
        <ControlesDeGravacao conectado={conectado} />
        <textarea
          ref={entradaRef}
          aria-label={s.inputLabel}
          rows={2}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            enviar();
          }}
          placeholder={s.inputPlaceholder}
          className="chat-input chat-textarea"
          disabled={!conectado}
        />
        <div className="chat-row">
          {streaming ? (
            <Botao variante="small" onClick={() => void useChat.getState().stop()}>
              {s.stop}
            </Botao>
          ) : (
            <Botao variante="primary" onClick={enviar} disabled={!conectado || !thread || !texto.trim()}>
              {s.send}
            </Botao>
          )}
          {confirmando ? (
            <>
              <span className="chat-legenda">{s.deleteSessionConfirm}</span>
              <Botao
                variante="danger"
                onClick={() => {
                  setConfirmando(false);
                  setTexto('');
                  void useChat.getState().clear();
                }}
              >
                {s.yesDelete}
              </Botao>
              <Botao variante="small" onClick={() => setConfirmando(false)}>
                {s.no}
              </Botao>
            </>
          ) : (
            <Botao
              variante="small"
              disabled={!thread || (thread.messages.length === 0 && !streaming)}
              onClick={() => setConfirmando(true)}
            >
              {s.deleteSession}
            </Botao>
          )}
          <div className="chat-push-right">
            <Botao variante="small" disabled={!thread || thread.messages.length === 0} onClick={() => useChat.getState().exportar()}>
              {s.exportMd}
            </Botao>
          </div>
        </div>
      </footer>
    </aside>
  );
}
