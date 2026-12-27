import { useState, type ReactElement } from 'react';
import { validarUrlExternaSegura } from '@hestia/action-api';
import { arquivoParaChatImage } from '../../chat/anexoImagem.ts';
import { useChat } from '../../chat/store.ts';
import type { ChatImage, ChatReferenceBadge, ChatReferenceItem } from '../../chat/types.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import './chatMovel.css';

function rotuloSelo(selo: ChatReferenceBadge, t: ReturnType<typeof useT>['t']): string {
  if (selo === 'fabricante') return t('ia_ref_selo_fabricante');
  if (selo === 'outra_fonte') return t('ia_ref_selo_outra_fonte');
  return t('ia_ref_selo_estimado');
}

function parseMedidas(texto: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const parte of texto.split(/[,;\n]+/)) {
    const [k, v] = parte.split('=').map((s) => s.trim());
    if (!k || !v) continue;
    const n = Number(v.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) out[k.slice(0, 40)] = n;
  }
  return out;
}

/** Cartão de referências: miniatura, título, link seguro, selo de origem, medidas em mm e editar lista. */
export function CartaoReferencias(): ReactElement | null {
  const { t } = useT();
  const card = useChat((st) => st.referencias);
  const [adicionando, setAdicionando] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [url, setUrl] = useState('');
  const [medidaTxt, setMedidaTxt] = useState('');
  const [thumb, setThumb] = useState<ChatImage | undefined>(undefined);
  const [erro, setErro] = useState<string | null>(null);

  if (!card) return null;

  const abrirEdicao = (item: ChatReferenceItem): void => {
    setEditandoId(item.id);
    setTitulo(item.title);
    setUrl(item.url ?? '');
    setMedidaTxt(
      item.medidasMm
        ? Object.entries(item.medidasMm).map(([k, v]) => `${k}=${v}`).join(', ')
        : '',
    );
    setThumb(undefined);
    setErro(null);
    setAdicionando(true);
  };

  const incluir = (): void => {
    const nome = titulo.trim();
    if (!nome) return;
    let urlSegura: string | undefined;
    if (url.trim()) {
      const val = validarUrlExternaSegura(url.trim());
      if (!val.ok) {
        setErro(val.motivo);
        return;
      }
      urlSegura = val.url;
    }
    const medidasMm = parseMedidas(medidaTxt);
    if (editandoId) {
      useChat.getState().editarReferencia(editandoId, {
        title: nome.slice(0, 120),
        ...(urlSegura ? { url: urlSegura } : { url: undefined }),
        medidasMm,
      });
    } else {
      const novo: ChatReferenceItem = {
        id: `user_ref_${Date.now()}`,
        title: nome.slice(0, 120),
        ...(urlSegura ? { url: urlSegura } : {}),
        selo: urlSegura ? 'outra_fonte' : 'estimado',
        ...(thumb ? { thumbnail: thumb } : { semImagem: true }),
        ...(Object.keys(medidasMm).length > 0 ? { medidasMm } : {}),
        origem: 'usuario',
      };
      useChat.getState().adicionarReferencia(novo);
    }
    setEditandoId(null);
    setTitulo('');
    setUrl('');
    setMedidaTxt('');
    setThumb(undefined);
    setErro(null);
    setAdicionando(false);
  };

  const aoArquivo = (arquivo: File | undefined): void => {
    if (!arquivo) return;
    setErro(null);
    void arquivoParaChatImage(arquivo, titulo || arquivo.name).then((res) => {
      if (res.ok) setThumb(res.image);
      else setErro(res.motivo);
    });
  };

  const medidas = Object.entries(card.medidasUsadas);

  return (
    <section className="chat-movel-card" data-testid="cartao-referencias" aria-label={t('ia_ref_titulo')}>
      <header className="chat-movel-cab">
        <strong className="chat-movel-tit">{t('ia_ref_titulo')} — {card.titulo}</strong>
        <Botao variante="small" onClick={() => setAdicionando((v) => !v)}>
          {t('ia_ref_adicionar')}
        </Botao>
      </header>

      {card.semBusca ? (
        <div className="chat-movel-aviso">
          {t('ia_ref_sem_busca')} {card.motivoSemBusca ?? ''}
        </div>
      ) : null}

      {card.itens.length > 0 ? (
        <ul className="chat-ref-lista">
          {card.itens.map((item) => {
            const urlOk = item.url && validarUrlExternaSegura(item.url).ok ? item.url : undefined;
            return (
              <li key={item.id} className="chat-ref-item">
                {item.thumbnail ? (
                  <img
                    className="chat-ref-thumb"
                    src={`data:${item.thumbnail.mime};base64,${item.thumbnail.base64}`}
                    alt={item.title}
                  />
                ) : (
                  <div className="chat-ref-sem-img">{t('ia_ref_sem_imagem')}</div>
                )}
                <div className="chat-ref-corpo">
                  <div className="chat-ref-linha">
                    <strong className="chat-ref-nome">{item.title}</strong>
                    <span className={`chat-ref-selo selo-${item.selo}`}>{rotuloSelo(item.selo, t)}</span>
                  </div>
                  {(item.fabricante || item.modelo || item.ano) ? (
                    <div className="chat-legenda">
                      {[item.fabricante, item.modelo, item.ano].filter(Boolean).join(' · ')}
                    </div>
                  ) : null}
                  {urlOk ? (
                    <a className="chat-ref-link" href={urlOk} target="_blank" rel="noopener noreferrer">
                      {urlOk}
                    </a>
                  ) : null}
                </div>
                <div className="chat-row">
                  <Botao
                    variante="small"
                    aria-label={t('ia_ref_editar')}
                    onClick={() => abrirEdicao(item)}
                  >
                    ✎
                  </Botao>
                  <Botao
                    variante="small"
                    aria-label={t('ia_ref_remover')}
                    onClick={() => useChat.getState().removerReferencia(item.id)}
                  >
                    ×
                  </Botao>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {medidas.length > 0 ? (
        <div className="chat-ref-medidas">
          <div className="chat-legenda">{t('ia_ref_medidas')}</div>
          <div className="chat-ref-medidas-grade">
            {medidas.map(([k, v]) => (
              <span key={k} className="chat-ref-medida-pill">{k}: {v} mm</span>
            ))}
          </div>
        </div>
      ) : null}

      {adicionando ? (
        <div className="chat-ref-form">
          <input
            className="chat-input"
            placeholder={t('ia_ref_adicionar_titulo')}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
          />
          <input
            className="chat-input"
            placeholder={t('ia_ref_adicionar_url')}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <input
            className="chat-input"
            placeholder={t('ia_ref_adicionar_medida')}
            value={medidaTxt}
            onChange={(e) => setMedidaTxt(e.target.value)}
          />
          <label className="chat-ref-file-label">
            <span>{t('ia_anexo_botao')}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => aoArquivo(e.target.files?.[0])}
            />
          </label>
          <div className="chat-legenda">{t('ia_anexo_aviso_envio')}</div>
          {erro ? <div className="chat-falha-inline">{erro}</div> : null}
          <div className="chat-row">
            <Botao variante="primary" disabled={!titulo.trim()} onClick={incluir}>
              {t('ia_ref_adicionar_salvar')}
            </Botao>
          </div>
        </div>
      ) : null}
    </section>
  );
}
