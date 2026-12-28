import { useState, type ReactElement } from 'react';
import { formatarData } from '../../chat/exportar.ts';
import type { ChatStrings } from '../../chat/i18n.ts';
import type { ChatMessage, ChatRole } from '../../chat/types.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao, Janela } from '../kit/index.ts';

function rotuloRole(role: ChatRole, s: ChatStrings): string {
  if (role === 'system') return s.roleSystem;
  if (role === 'user') return s.roleUser;
  return s.roleAssistant;
}

export function Mensagem({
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
            <figure key={indice} className="chat-msg-figura">
              <Botao
                variante="small"
                aria-label={t('ia_conferencia_abrir', { n: indice + 1 })}
                onClick={() => setAmpliada(indice)}
              >
                <img
                  className="chat-msg-mini"
                  src={`data:${imagem.mime};base64,${imagem.base64}`}
                  alt={imagem.caption ?? t('ia_conferencia_miniatura', { n: indice + 1 })}
                  loading="lazy"
                  decoding="async"
                />
              </Botao>
              {imagem.caption ? <figcaption className="chat-msg-figcap">{imagem.caption}</figcaption> : null}
            </figure>
          ))}
        </div>
      ) : null}
      {imagemAmpliada ? (
        <Janela titulo={imagemAmpliada.caption ?? t('ia_conferencia_ampliada')} onFechar={() => setAmpliada(null)} tamanho="M">
          <img
            className="chat-msg-ampliada-img"
            src={`data:${imagemAmpliada.mime};base64,${imagemAmpliada.base64}`}
            alt={imagemAmpliada.caption ?? t('ia_conferencia_ampliada')}
            decoding="async"
          />
        </Janela>
      ) : null}
    </article>
  );
}
