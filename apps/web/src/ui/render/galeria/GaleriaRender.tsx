/**
 * Galeria completa do modo Render (W10c): grade de miniaturas da pasta de saída, metadados,
 * ordenação, captura ampliada, exclusão com confirmação e comparação lado a lado.
 *
 * O disco é do host (`galeria/host.ts`): no navegador não há pasta nativa e a galeria diz isso em
 * vez de fingir uma grade vazia. `Esc` sai da ampliada → da comparação → da galeria, nunca da view
 * Render (`UI §6.4`). A prévia fica pausada enquanto a galeria está aberta (`renderView.ts`).
 */

import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { capturarRender, fecharGaleriaRender } from '../../../editor/renderView.ts';
import {
  extensaoDaCaptura,
  formatarData,
  formatarResolucao,
  formatarTamanho,
  ordenarCapturas,
  previsualizavel,
  type Captura,
  type OrdemCapturas,
} from './capturas.ts';
import { alvoDoEsc, alternarSelecao } from './estado.ts';
import { GaleriaGrade } from './GaleriaGrade.tsx';
import { hostDaGaleria, type GaleriaHost } from './host.ts';
import { useImagemCaptura } from './imagens.ts';
import { ComparadorLadoALado } from './ComparadorLadoALado.tsx';
import { VisualizadorCaptura } from './VisualizadorCaptura.tsx';
import { abrirVisualizador, itemDeCaptura } from './visualizador/index.ts';
import './galeria.css';

export interface GaleriaRenderProps {
  /** Porta do host; em produção é `hostDaGaleria()` (comandos Tauri), nos testes um dublê. */
  host?: GaleriaHost;
  /** Confirmação destrutiva; o padrão é o `confirm` da webview. */
  confirmar?: (mensagem: string) => boolean;
  /** Lista inicial (teste/SSR); sem ela, a galeria lista o disco ao montar. */
  capturasIniciais?: readonly Captura[];
}

type EstadoGaleria = 'carregando' | 'pronto' | 'erro';

/** Diálogo nativo de confirmação; sem `confirm` (SSR/teste) confirma direto para nunca travar. */
function confirmarNativo(mensagem: string): boolean {
  return typeof globalThis.confirm === 'function' ? globalThis.confirm(mensagem) : true;
}

/** Detalhe da captura selecionada: metadados, resolução do IHDR e ações `UI §8.2`. */
export function DetalheCaptura({
  captura,
  host,
  erroExclusao,
  onAbrir,
  onExcluir,
  onTelaCheia,
}: {
  captura: Captura;
  host: GaleriaHost;
  erroExclusao: string | null;
  onAbrir: () => void;
  onExcluir: () => void;
  onTelaCheia?: () => void;
}): ReactElement {
  const { t, lang } = useT();
  const exr = extensaoDaCaptura(captura.nome) === 'exr';
  const imagem = useImagemCaptura(host, captura.nome, !exr);
  return (
    <section className="rv-gal-detalhe" aria-label={t('rv_gallery_detail_aria')}>
      <dl className="rv-gal-detalhe-lista">
        <div>
          <dt>{t('rv_gallery_meta_name')}</dt>
          <dd>{captura.nome}</dd>
        </div>
        <div>
          <dt>{t('rv_gallery_meta_date')}</dt>
          <dd>{formatarData(captura.modificadoEpochMs, lang)}</dd>
        </div>
        <div>
          <dt>{t('rv_gallery_meta_size')}</dt>
          <dd>{formatarTamanho(captura.tamanhoBytes, lang)}</dd>
        </div>
        <div>
          <dt>{t('rv_gallery_meta_resolution')}</dt>
          <dd>{formatarResolucao(imagem.medida)}</dd>
        </div>
      </dl>
      {exr ? <p className="rv-gal-nota">{t('rv_gallery_exr_note')}</p> : null}
      {erroExclusao ? (
        <p className="rv-gal-erro" role="alert">
          {erroExclusao}
        </p>
      ) : null}
      <div className="rv-gal-acoes">
        <button type="button" className="rv-btn rv-btn-primary" disabled={exr} onClick={onAbrir}>
          {t('rv_gallery_view')}
        </button>
        {onTelaCheia && !exr ? (
          <button type="button" className="rv-btn" onClick={onTelaCheia}>
            {t('rv_viewer_open')}
          </button>
        ) : null}
        <button type="button" className="rv-btn secondary" onClick={onExcluir}>
          {t('rv_gallery_delete')}
        </button>
      </div>
    </section>
  );
}

export function GaleriaRender({ host: hostProp, confirmar: confirmarProp, capturasIniciais }: GaleriaRenderProps): ReactElement {
  const { t } = useT();
  const host = useMemo(() => hostProp ?? hostDaGaleria(), [hostProp]);
  const confirmar = confirmarProp ?? confirmarNativo;
  const [noDesktop] = useState(() => host.disponivel());
  const [capturas, setCapturas] = useState<Captura[]>(() => (capturasIniciais ? [...capturasIniciais] : []));
  const [estado, setEstado] = useState<EstadoGaleria>(() => (capturasIniciais ? 'pronto' : 'carregando'));
  const [ordem, setOrdem] = useState<OrdemCapturas>('recentes');
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);
  const [comparando, setComparando] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!host.disponivel()) {
      setCapturas([]);
      setEstado('pronto');
      return;
    }
    setEstado('carregando');
    try {
      setCapturas(await host.listar());
      setEstado('pronto');
    } catch {
      setEstado('erro');
    }
  }, [host]);

  useEffect(() => {
    if (capturasIniciais) return;
    void carregar();
  }, [carregar, capturasIniciais]);

  // Esc: ampliada → comparação → galeria; a view Render continua aberta (`UI §6.3`/`§6.4`).
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      const alvo = alvoDoEsc({ visualizando: aberta !== null, comparando });
      if (alvo === 'visualizador') setAberta(null);
      else if (alvo === 'comparador') setComparando(false);
      else fecharGaleriaRender();
    };
    globalThis.addEventListener('keydown', aoTeclar);
    return () => globalThis.removeEventListener('keydown', aoTeclar);
  }, [aberta, comparando]);

  const ordenadas = useMemo(() => ordenarCapturas(capturas, ordem), [capturas, ordem]);
  const selecionadasCapturas = useMemo(
    () => selecionadas.flatMap((nome) => ordenadas.filter((captura) => captura.nome === nome)),
    [selecionadas, ordenadas],
  );
  const selecionada = selecionadasCapturas[selecionadasCapturas.length - 1] ?? null;
  const capturaAberta = aberta ? (capturas.find((captura) => captura.nome === aberta) ?? null) : null;
  const podeComparar = selecionadasCapturas.length === 2 && selecionadasCapturas.every((c) => previsualizavel(c.nome));

  /** W35c: a galeria entrega as imagens visíveis e o índice da selecionada ao visualizador. */
  const abrirTelaCheia = (captura: Captura): void => {
    const imagens = ordenadas.filter((item) => previsualizavel(item.nome)).map((item) => itemDeCaptura(item));
    const indice = imagens.findIndex((item) => item.nome === captura.nome);
    if (indice >= 0) abrirVisualizador(imagens, indice, { host, confirmar });
  };

  const excluir = async (captura: Captura): Promise<void> => {
    if (!confirmar(t('rv_gallery_delete_confirm', { nome: captura.nome }))) return;
    try {
      await host.excluir(captura.nome);
      setCapturas((atual) => atual.filter((item) => item.nome !== captura.nome));
      setSelecionadas((atual) => atual.filter((nome) => nome !== captura.nome));
      if (aberta === captura.nome) setAberta(null);
      setErroExclusao(null);
    } catch {
      setErroExclusao(t('rv_gallery_delete_error'));
    }
  };

  return (
    <section className="rv-root rv-gallery" aria-label={t('rv_aria_gallery')} role="region">
      <header className="rv-gallery-head">
        <h2 className="rv-gallery-title">{t('rv_gallery_title')}</h2>
        <div className="rv-gal-cabeca-acoes">
          <label className="rv-gal-ordenar">
            {t('rv_gallery_sort_label')}
            <select value={ordem} onChange={(e) => setOrdem(e.currentTarget.value as OrdemCapturas)}>
              <option value="recentes">{t('rv_gallery_sort_recent')}</option>
              <option value="antigas">{t('rv_gallery_sort_oldest')}</option>
              <option value="nome">{t('rv_gallery_sort_name')}</option>
            </select>
          </label>
          <button
            type="button"
            className="rv-btn"
            disabled={!podeComparar}
            title={podeComparar ? t('rv_gallery_compare_aria') : selecionadasCapturas.length < 2 ? t('rv_gallery_compare_hint') : t('rv_gallery_exr_note')}
            onClick={() => setComparando(true)}
          >
            {t('rv_gallery_compare')}
          </button>
          <button type="button" className="rv-btn secondary" onClick={() => fecharGaleriaRender()}>
            {t('rv_gallery_back')}
          </button>
        </div>
      </header>

      <div className="rv-gal-rolagem">
        {estado === 'carregando' ? (
          <div className="rv-gallery-empty" role="status">
            <p className="rv-gallery-empty-body">{t('rv_gallery_loading')}</p>
          </div>
        ) : estado === 'erro' ? (
          <div className="rv-gallery-empty" role="alert">
            <p className="rv-gallery-empty-title">{t('rv_gallery_error')}</p>
            <button type="button" className="rv-btn" onClick={() => void carregar()}>
              {t('rv_gallery_retry')}
            </button>
          </div>
        ) : ordenadas.length === 0 ? (
          <div className="rv-gallery-empty">
            <p className="rv-gallery-empty-title">{t('rv_gallery_empty_title')}</p>
            <p className="rv-gallery-empty-body">{noDesktop ? t('rv_gallery_empty_body') : t('rv_gallery_web_note')}</p>
            <button
              type="button"
              className="rv-btn rv-btn-primary"
              onClick={() => {
                fecharGaleriaRender();
                capturarRender();
              }}
            >
              {t('rv_gallery_cta')}
            </button>
          </div>
        ) : (
          <>
            <p className="rv-gal-resumo">
              {t('rv_gallery_count', { n: ordenadas.length })}
              {selecionadasCapturas.length > 0 ? ` · ${t('rv_gallery_selected', { n: selecionadasCapturas.length })}` : ''}
            </p>
            <GaleriaGrade
              capturas={ordenadas}
              selecionadas={selecionadas}
              host={host}
              onSelecionar={(nome) => setSelecionadas((atual) => alternarSelecao(atual, nome))}
              onAbrir={(nome) => {
                if (previsualizavel(nome)) setAberta(nome);
              }}
            />
            {selecionada ? (
              <DetalheCaptura
                captura={selecionada}
                host={host}
                erroExclusao={erroExclusao}
                onAbrir={() => {
                  if (previsualizavel(selecionada.nome)) setAberta(selecionada.nome);
                }}
                onExcluir={() => void excluir(selecionada)}
                onTelaCheia={() => abrirTelaCheia(selecionada)}
              />
            ) : (
              <p className="rv-gal-dica">{t('rv_gallery_select_hint')}</p>
            )}
          </>
        )}
      </div>

      {capturaAberta ? <VisualizadorCaptura captura={capturaAberta} host={host} onFechar={() => setAberta(null)} /> : null}
      {comparando && selecionadasCapturas.length === 2 ? (
        <ComparadorLadoALado
          a={selecionadasCapturas[0]!}
          b={selecionadasCapturas[1]!}
          host={host}
          onFechar={() => setComparando(false)}
        />
      ) : null}
    </section>
  );
}
