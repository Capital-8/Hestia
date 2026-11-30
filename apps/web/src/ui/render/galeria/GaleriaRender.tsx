/**
 * Galeria completa do modo Render (W10c/W35b): grade de miniaturas da pasta de capturas do
 * projeto (`<projeto>/Renders`), filtro por vista salva, metadados, comparação lado a lado,
 * "Salvar como…", abertura da pasta, exclusão e "Refazer este render".
 *
 * O disco é do host (`galeria/host.ts`): no navegador não há pasta nativa e a galeria diz isso em
 * vez de fingir uma grade vazia. `Esc` sai da ampliada → da comparação → da galeria, nunca da view
 * Render (`UI §6.4`). A prévia fica pausada enquanto a galeria está aberta (`renderView.ts`).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { capturarRender, fecharGaleriaRender, refazerRender } from '../../../editor/renderView.ts';
import {
  extensaoDaCaptura,
  formatarData,
  formatarResolucao,
  formatarTamanho,
  medidaDaCaptura,
  ordenarCapturas,
  previsualizavel,
  type Captura,
  type OrdemCapturas,
} from './capturas.ts';
import { alvoDoEsc, alternarSelecao } from './estado.ts';
import { GaleriaCabecalho, type FiltroVista } from './GaleriaCabecalho.tsx';
import { GaleriaGrade } from './GaleriaGrade.tsx';
import { hostDaGaleria, type GaleriaHost, type PreferenciasSaida } from './host.ts';
import { ComparadorLadoALado } from './ComparadorLadoALado.tsx';
import { filtrarPorVista, vistasDisponiveis } from '../../../render/captura/metadados.ts';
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
  /**
   * W35c: visualizador externo. Recebe a lista visível e o índice do duplo clique. Sem ele, a
   * galeria usa o `VisualizadorCaptura` interno (implementação mínima já existente).
   */
  onAbrirVisualizador?: (lista: readonly Captura[], indice: number) => void;
  /** "Refazer este render"; sem ele, chama a sessão de render (`refazerRender`). */
  onRefazer?: (captura: Captura) => void;
}

type EstadoGaleria = 'carregando' | 'pronto' | 'erro';
const PREFERENCIAS_PADRAO: PreferenciasSaida = { salvarSemPerguntar: false };

/** Diálogo nativo de confirmação; sem `confirm` (SSR/teste) confirma direto para nunca travar. */
function confirmarNativo(mensagem: string): boolean {
  return typeof globalThis.confirm === 'function' ? globalThis.confirm(mensagem) : true;
}

/** Detalhe da captura selecionada: metadados, resolução do IHDR e ações `UI §8.2`/W35b. */
export function DetalheCaptura({
  captura,
  host: _host,
  erroExclusao,
  onAbrir,
  onExcluir,
  onSalvarComo,
  onRefazer,
  salvarSemPerguntar,
  onSalvarSemPerguntar,
  aviso,
  erroAcao,
  onTelaCheia,
}: {
  captura: Captura;
  host: GaleriaHost;
  erroExclusao: string | null;
  onAbrir: () => void;
  onExcluir: () => void;
  onSalvarComo?: () => void;
  onRefazer?: () => void;
  salvarSemPerguntar?: boolean;
  onSalvarSemPerguntar?: (valor: boolean) => void;
  aviso?: string | null;
  erroAcao?: string | null;
  onTelaCheia?: () => void;
}): ReactElement {
  const { t, lang } = useT();
  const exr = extensaoDaCaptura(captura.nome) === 'exr';
  const medida = medidaDaCaptura(captura);
  const meta = captura.metadados ?? null;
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
          <dd>{formatarResolucao(medida)}</dd>
        </div>
        {meta ? (
          <div>
            <dt>{t('rv_gallery_meta_view')}</dt>
            <dd>{meta.vista ? t('rv_gallery_filter_saved', { n: meta.vista.slot }) : '—'}</dd>
          </div>
        ) : null}
        {meta ? (
          <div>
            <dt>{t('rv_gallery_meta_samples')}</dt>
            <dd>{meta.qualidade.samples}</dd>
          </div>
        ) : null}
      </dl>
      {exr ? <p className="rv-gal-nota">{t('rv_gallery_exr_note')}</p> : null}
      {erroExclusao ? (
        <p className="rv-gal-erro" role="alert">
          {erroExclusao}
        </p>
      ) : null}
      {erroAcao ? (
        <p className="rv-gal-erro" role="alert">
          {erroAcao}
        </p>
      ) : null}
      {aviso ? <p className="rv-gal-aviso" role="status">{aviso}</p> : null}
      <div className="rv-gal-acoes">
        <button type="button" className="rv-btn rv-btn-primary" disabled={exr} onClick={onAbrir}>
          {t('rv_gallery_view')}
        </button>
        {onSalvarComo ? (
          <button type="button" className="rv-btn" onClick={onSalvarComo}>
            {t('rv_gallery_save_as')}
          </button>
        ) : null}
        {onRefazer ? (
          <button
            type="button"
            className="rv-btn"
            disabled={!meta}
            title={meta ? t('rv_gallery_refazer') : t('rv_gallery_refazer_hint')}
            onClick={onRefazer}
          >
            {t('rv_gallery_refazer')}
          </button>
        ) : null}
        {onTelaCheia && !exr ? (
          <button type="button" className="rv-btn" onClick={onTelaCheia}>
            {t('rv_viewer_open')}
          </button>
        ) : null}
        <button type="button" className="rv-btn secondary" onClick={onExcluir}>
          {t('rv_gallery_delete')}
        </button>
      </div>
      {onSalvarSemPerguntar ? (
        <label className="rv-gal-auto">
          <input type="checkbox" checked={salvarSemPerguntar === true} onChange={(e) => onSalvarSemPerguntar(e.currentTarget.checked)} />
          {t('rv_gallery_auto_save')}
        </label>
      ) : null}
    </section>
  );
}

export function GaleriaRender({
  host: hostProp,
  confirmar: confirmarProp,
  capturasIniciais,
  onAbrirVisualizador,
  onRefazer,
}: GaleriaRenderProps): ReactElement {
  const { t } = useT();
  const host = useMemo(() => hostProp ?? hostDaGaleria(), [hostProp]);
  const confirmar = confirmarProp ?? confirmarNativo;
  const [noDesktop] = useState(() => host.disponivel());
  const [capturas, setCapturas] = useState<Captura[]>(() => (capturasIniciais ? [...capturasIniciais] : []));
  const [estado, setEstado] = useState<EstadoGaleria>(() => (capturasIniciais ? 'pronto' : 'carregando'));
  const [ordem, setOrdem] = useState<OrdemCapturas>('recentes');
  const [filtro, setFiltro] = useState<FiltroVista>('todas');
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);
  const [comparando, setComparando] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [pasta, setPasta] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<PreferenciasSaida>(PREFERENCIAS_PADRAO);
  const [naPastaPadrao, setNaPastaPadrao] = useState<Captura[]>([]);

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

  const backfillDisparado = useRef(false);
  useEffect(() => {
    if (backfillDisparado.current || !host.disponivel() || !host.gerarMiniaturasFaltantes) return;
    const temAntigas = capturas.some((c) => previsualizavel(c.nome) && c.temMiniatura === false);
    if (!temAntigas) return;
    backfillDisparado.current = true;
    const timer = setTimeout(() => {
      void host.gerarMiniaturasFaltantes?.(24).catch(() => undefined);
    }, 0);
    return () => clearTimeout(timer);
  }, [capturas, host]);

  // W35b: caminho, preferências e capturas antigas em Documentos (oferta de mover ao projeto).
  useEffect(() => {
    if (!host.disponivel()) return;
    let vivo = true;
    void (async () => {
      try {
        const [pastaAtual, preferencias, padrao] = await Promise.all([
          host.pastaAtual?.() ?? Promise.resolve(null),
          host.preferencias?.() ?? Promise.resolve(PREFERENCIAS_PADRAO),
          host.listarPadrao?.() ?? Promise.resolve([]),
        ]);
        if (!vivo) return;
        setPasta(pastaAtual);
        setPrefs(preferencias);
        setNaPastaPadrao(padrao as Captura[]);
      } catch {
        // Sem essas informações a galeria funciona só com a grade; nada de erro na tela.
      }
    })();
    return () => {
      vivo = false;
    };
  }, [host]);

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
  const vistas = useMemo(() => vistasDisponiveis(capturas), [capturas]);
  const visiveis = useMemo(() => filtrarPorVista(ordenadas, filtro), [ordenadas, filtro]);
  const selecionadasCapturas = useMemo(
    () => selecionadas.flatMap((nome) => visiveis.filter((captura) => captura.nome === nome)),
    [selecionadas, visiveis],
  );
  const selecionada = selecionadasCapturas[selecionadasCapturas.length - 1] ?? null;
  const capturaAberta = aberta ? (capturas.find((captura) => captura.nome === aberta) ?? null) : null;
  const podeComparar = selecionadasCapturas.length === 2 && selecionadasCapturas.every((c) => previsualizavel(c.nome));

  /** W35c: a galeria entrega as imagens visíveis e o índice da selecionada ao visualizador. */
  const abrirTelaCheia = (captura: Captura): void => {
    const imagens = visiveis.filter((item) => previsualizavel(item.nome)).map((item) => itemDeCaptura(item));
    const indice = imagens.findIndex((item) => item.nome === captura.nome);
    if (indice >= 0) abrirVisualizador(imagens, indice, { host, confirmar });
  };
  /** W35b: duplo clique na grade abre a captura no visualizador de tela cheia (W35c). */
  const abrirNaGaleria = (lista: readonly Captura[], indice: number): void => {
    if (onAbrirVisualizador) {
      onAbrirVisualizador(lista, indice);
      return;
    }
    const captura = lista[indice];
    if (captura && previsualizavel(captura.nome)) abrirTelaCheia(captura);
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

  const salvarComo = async (captura: Captura): Promise<void> => {
    if (!host.salvarComo) return;
    setErroAcao(null);
    setAviso(null);
    try {
      const destino = await host.salvarComo(captura.nome);
      if (destino) {
        setAviso(t('rv_gallery_save_as_done', { caminho: destino }));
        if (host.preferencias) setPrefs(await host.preferencias());
      }
    } catch {
      setErroAcao(t('rv_gallery_save_as_error'));
    }
  };

  const abrirPasta = async (): Promise<void> => {
    if (!host.abrirPasta) return;
    setErroAcao(null);
    try {
      await host.abrirPasta();
    } catch {
      setErroAcao(t('rv_gallery_folder_error'));
    }
  };

  const definirAutoSalvar = async (valor: boolean): Promise<void> => {
    setPrefs((atual) => ({ ...atual, salvarSemPerguntar: valor }));
    try {
      await host.definirSalvarSemPerguntar?.(valor);
    } catch {
      setPrefs((atual) => ({ ...atual, salvarSemPerguntar: !valor }));
      setErroAcao(t('rv_gallery_save_as_error'));
    }
  };

  const moverAntigas = async (): Promise<void> => {
    if (!host.moverDoPadrao) return;
    setErroAcao(null);
    try {
      const n = await host.moverDoPadrao();
      setNaPastaPadrao([]);
      setAviso(t('rv_gallery_move_done', { n }));
      await carregar();
    } catch {
      setErroAcao(t('rv_gallery_move_error'));
    }
  };

  const refazer = (captura: Captura): void => {
    if (onRefazer) onRefazer(captura);
    else refazerRender(captura.metadados);
  };

  return (
    <section className="rv-root rv-gallery" aria-label={t('rv_aria_gallery')} role="region">
      <GaleriaCabecalho
        ordem={ordem}
        onOrdem={setOrdem}
        filtro={filtro}
        onFiltro={setFiltro}
        vistas={vistas}
        pasta={pasta}
        onAbrirPasta={host.abrirPasta ? () => void abrirPasta() : null}
        podeComparar={podeComparar}
        selecionadas={selecionadasCapturas.length}
        onComparar={() => setComparando(true)}
        onVoltar={() => fecharGaleriaRender()}
      />

      {naPastaPadrao.length > 0 && host.moverDoPadrao ? (
        <div className="rv-gal-mover" role="status">
          <p>{t('rv_gallery_move_body', { n: naPastaPadrao.length })}</p>
          <button type="button" className="rv-btn" onClick={() => void moverAntigas()}>
            {t('rv_gallery_move_action')}
          </button>
        </div>
      ) : null}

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
        ) : visiveis.length === 0 ? (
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
              {t('rv_gallery_count', { n: visiveis.length })}
              {selecionadasCapturas.length > 0 ? ` · ${t('rv_gallery_selected', { n: selecionadasCapturas.length })}` : ''}
            </p>
            <GaleriaGrade
              capturas={visiveis}
              selecionadas={selecionadas}
              host={host}
              onSelecionar={(nome) => setSelecionadas((atual) => alternarSelecao(atual, nome))}
              onAbrir={(nome) => {
                const indice = visiveis.findIndex((captura) => captura.nome === nome);
                if (indice >= 0) abrirNaGaleria(visiveis, indice);
              }}
            />
            {selecionada ? (
              <DetalheCaptura
                captura={selecionada}
                host={host}
                erroExclusao={erroExclusao}
                onAbrir={() => {
                  const indice = visiveis.findIndex((captura) => captura.nome === selecionada.nome);
                  if (indice >= 0) abrirNaGaleria(visiveis, indice);
                }}
                onExcluir={() => void excluir(selecionada)}
                onSalvarComo={host.salvarComo ? () => void salvarComo(selecionada) : undefined}
                onRefazer={() => refazer(selecionada)}
                salvarSemPerguntar={prefs.salvarSemPerguntar}
                onSalvarSemPerguntar={host.definirSalvarSemPerguntar ? (valor) => void definirAutoSalvar(valor) : undefined}
                aviso={aviso}
                erroAcao={erroAcao}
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
