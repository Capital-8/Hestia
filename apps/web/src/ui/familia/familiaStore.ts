import {
  CATALOGO_PADRAO,
  FAMILIA_ARMARIO,
  HistoricoFamilia,
  encontrarVao,
  familiaDaBiblioteca,
  type Catalogo,
  type EstiloPorta,
  type Familia,
  type MontagemFrente,
  type SobreposicaoFrente,
  type Valor,
} from '@hestia/model';
import { resolverFamilia, type ResolucaoFamilia } from '@hestia/engine';
import type { AlvoSelecao3D, HoverVao3D, ModoInteracao3DFamilia } from '@hestia/render';
import { editor } from '../../editor/controller.ts';
import { create } from 'zustand';
import {
  alvoPadraoDaCamada,
  camadaDoModo,
  CAMADA_INICIAL,
  guardarNivel,
  lerNivelGuardado,
  modoAoTrocarDeCamada,
  modoVisivelNoNivel,
  type CamadaFamilia,
  type NivelFamilia,
} from './camadas.ts';
import { marcarOuDesmarcar } from './frenteMarcas.ts';
import { armazenamentoDoNavegador } from './meusModelos.ts';

/**
 * Estado do editor de famílias. Fica FORA do projeto: abrir ou ocultar a aba não mexe no projeto aberto, e a família em
 * edição sobrevive a voltar ao projeto (como a aba de família do Revit). Nada é gravado.
 */
export type VistaFamilia = '3d' | 'frente' | 'lateral' | 'planta';
export type DetalheFamilia = 'grosso' | 'medio' | 'fino';
export type DialogoFamilia = null | 'parametros' | 'tipos' | 'pecas' | 'novo' | 'catalogo' | 'catalogoMep' | 'arquivo' | 'encaixe' | 'aninhado' | 'luz';
export type EixoCorte = 'x' | 'y' | 'z';

export interface Corte {
  ativo: boolean;
  eixo: EixoCorte;
  posicao: number;
}

export interface FamiliaState {
  /** Aba da família à frente do projeto. */
  aberta: boolean;
  historico: HistoricoFamilia<Familia>;
  /** Sobe a cada mudança do histórico (inclusive desfazer, refazer e nova família). */
  versao: number;
  tipoId: string | null;
  /** Valores do Flexionar: fora do histórico, um por parâmetro. */
  valores: Record<string, Valor>;
  sel: string | null;
  /** Ids dos módulos aninhados selecionados (vários com Shift/Ctrl); a seleção de aninhado não usa `sel`. */
  aninhadosSel: string[];
  vista: VistaFamilia;
  /** 3D e Frontal lado a lado (vale com a vista 3D ou a Frontal; a seleção e o desfazer são os mesmos). */
  frontalLado: boolean;
  /** 0..1. */
  explodir: number;
  portas: boolean;
  detalhe: DetalheFamilia;
  /** Planos de referência visíveis nas vistas do editor (F4). */
  mostrarPlanos: boolean;
  opacidade: number;
  corte: Corte;
  dialogo: DialogoFamilia;
  /** Id do módulo aninhado aberto no diálogo; `null` = criação de um novo. */
  aninhadoEmEdicao: string | null;
  /** Catálogo de marcenaria (chapas, fitas, ferragens) da sessão do editor; fora do histórico da família. */
  catalogo: Catalogo;
  /** Inclui a furação automática de cavilhas na lista de peças e no DXF. */
  cavilhas: boolean;
  /** Última ação de ferramenta clicada na faixa (a faixa ainda não executa nada). */
  ferramenta: string | null;
  modo3d: ModoInteracao3DFamilia;
  /** Camada da faixa à frente (Caixa, Interior, Fachada, Acabamento, Montagem): decide as ferramentas e o painel do móvel. */
  camadaAtiva: CamadaFamilia;
  /** Básico (só o essencial) ou Avançado (números, fórmulas, ids): guardado no navegador, fora da família. */
  nivel: NivelFamilia;
  /** Troca de camada: ferramenta de outra camada volta a Selecionar e o Selecionar passa ao alvo da camada. */
  selecionarCamada: (camada: CamadaFamilia) => void;
  /** Troca Básico/Avançado; ao voltar ao Básico, um modo que só existe no Avançado volta a Selecionar. */
  definirNivel: (nivel: NivelFamilia) => void;
  /** Vãos marcados no modo Frente, na ordem da marcação; Enter cria a frente que os cobre, Escape limpa. */
  vaosMarcados: string[];
  /** Marca ou desmarca um vão do modo Frente (acumula). */
  marcarVao: (id: string) => void;
  /** Esvazia a marcação do modo Frente. */
  limparMarcados: () => void;
  vaoSel: string | null;
  hoverVao: HoverVao3D | null;
  /** Ferramenta Selecionar: o que o clique seleciona (Peça, Espaço ou Fachada; Tab alterna). */
  alvoSelecao: AlvoSelecao3D;
  /** Parte da fachada selecionada (id da frente ou da célula aberta). */
  parteSel: string | null;
  /** Conferência automática aberta na barra lateral (a faixa mostra a contagem). */
  conferenciaAberta: boolean;
  /** Espaço sob o último clique do Selecionar: para onde a peça selecionada sobe com Esc. */
  vaoDoUltimoClique: string | null;
  /** Desenhar porta: folhas (1 a 12), lado da dobradiça (1 folha), sobreposição e folga; `null` = padrão do móvel. */
  folhasDesenho: number;
  ladoDesenho: 'esquerda' | 'direita';
  sobreposicaoDesenho: SobreposicaoFrente | null;
  folgaDesenho: number | null;
  /** Desenhar gaveta(s): quantas gavetas de alturas iguais o retângulo recebe (1 a 12); depois se ajusta arrastando os cortes. */
  gavetasDesenho: number;
  /** Gaveta interna (sem frente): recuo (mm) da frente do espaço e frente interna baixa em vez de alta. */
  recuoGavetaInterna: number;
  frenteInternaBaixa: boolean;
  /** Dividir frente: linha do corte (`z` horizontal, `x` vertical). */
  eixoCorte: 'x' | 'z';
  estiloPorta: EstiloPorta;
  /** Folhas da porta que o botão Porta põe na frente (família com frentes): 1 a 12 no giro, 2 a 4 no correr. */
  folhasPorta: number;
  /** Quantas portas de giro lado a lado o estilo "N folhas" põe (2 a 12). */
  nPortas: number;
  /** Porta de correr na frente (família com frentes). */
  correrPorta: boolean;
  alvoPorta: 'inteiro' | 'vao';
  montagemFrente: MontagemFrente;
  qtdGavetas: number;
  partesDivisao: number;
  recuoFrentePadrao: number;
  /** Material ativo selecionado para pintura / conta-gotas no 3D (E9). */
  materialAtivo: string;
  /** Aplicar o material só na face clicada (0.2.9; desligado = peça inteira). */
  materialNaFace: boolean;
  /** Ferramenta de material: pincel (aplica) ou conta-gotas (captura). */
  ferramentaMaterial: 'pincel' | 'conta_gotas';
  /** Fita de borda ativa para aplicação por clique no 3D (E9). */
  fitaAtiva: string;
  abrir: () => void;
  ocultar: () => void;
  familia: () => Familia;
  executar: (rotulo: string, receita: (rascunho: Familia) => string | null) => string | null;
  agrupar: (rotulo: string, fn: () => void) => void;
  desfazer: () => boolean;
  refazer: () => boolean;
  setValor: (id: string, v: Valor) => void;
  limparValor: (id: string) => void;
  escolherTipo: (id: string) => void;
  selecionarPeca: (id: string | null) => void;
  selecionarAninhado: (id: string | null, somar?: boolean) => void;
  novaFamilia: (f: Familia) => void;
  setCatalogo: (c: Catalogo) => void;
  set: (patch: Partial<FamiliaState>) => void;
}

/** Exceção interna: a receita recusou a edição e devolveu o motivo. */
class Recusa extends Error {
  readonly motivo: string;

  constructor(motivo: string) {
    super(motivo);
    this.motivo = motivo;
  }
}

const estadoInicial = (f: Familia): { tipoId: string | null; valores: Record<string, Valor> } => ({
  tipoId: f.tipoPadrao ?? f.tipos[0]?.id ?? null,
  valores: {},
});

const vaoValidoNaFamilia = (f: Familia, vaoId: string | null): string | null => {
  if (vaoId === null || !f.caixaria?.raiz) return null;
  return encontrarVao(f.caixaria.raiz, vaoId) !== null ? vaoId : null;
};

/** Mantém só os vãos marcados que ainda existem na família (devolve a mesma lista quando nada sai). */
const marcadosValidos = (f: Familia, ids: string[]): string[] => {
  if (ids.length === 0) return ids;
  const validos = ids.filter((id) => vaoValidoNaFamilia(f, id) !== null);
  return validos.length === ids.length ? ids : validos;
};

/** Mantém só os ids de aninhados que ainda existem na família (devolve a mesma lista quando nada sai). */
const aninhadosSelValidos = (f: Familia, ids: string[]): string[] => {
  if (ids.length === 0) return ids;
  const existentes = new Set(Array.isArray(f.aninhados) ? f.aninhados.map((a) => a.id) : []);
  const validos = ids.filter((id) => existentes.has(id));
  return validos.length === ids.length ? ids : validos;
};

const inicial = structuredClone(FAMILIA_ARMARIO);
const historicoInicial = new HistoricoFamilia<Familia>(inicial);

export const useFamilia = create<FamiliaState>((set, get) => {
  let cancelarAssinatura: (() => void) | null = null;

  const ligar = (h: HistoricoFamilia<Familia>): void => {
    cancelarAssinatura?.();
    cancelarAssinatura = h.assinar(() => {
      set((s) => ({
        historico: h,
        versao: s.versao + 1,
        sel: s.sel !== null && h.atual.pecas.some((p) => p.id === s.sel) ? s.sel : null,
        aninhadosSel: aninhadosSelValidos(h.atual, s.aninhadosSel),
        vaoSel: vaoValidoNaFamilia(h.atual, s.vaoSel),
        vaosMarcados: marcadosValidos(h.atual, s.vaosMarcados),
      }));
    });
  };

  const { tipoId, valores } = estadoInicial(inicial);
  ligar(historicoInicial);

  return {
    aberta: false,
    historico: historicoInicial,
    versao: 0,
    tipoId,
    valores,
    sel: null,
    aninhadosSel: [],
    vista: '3d',
    frontalLado: false,
    explodir: 0,
    portas: true,
    detalhe: 'fino',
    mostrarPlanos: true,
    opacidade: 1,
    corte: { ativo: false, eixo: 'y', posicao: 0.3 },
    dialogo: null,
    aninhadoEmEdicao: null,
    catalogo: structuredClone(CATALOGO_PADRAO),
    cavilhas: false,
    ferramenta: null,
    modo3d: 'selecionar',
    camadaAtiva: CAMADA_INICIAL,
    nivel: lerNivelGuardado(armazenamentoDoNavegador()),
    selecionarCamada: (camada) => set((s) => {
      const modo = modoAoTrocarDeCamada(s.modo3d, camada);
      return {
        camadaAtiva: camada,
        modo3d: modo,
        vaosMarcados: modo === s.modo3d ? s.vaosMarcados : [],
        ...(modo === 'selecionar' ? { alvoSelecao: alvoPadraoDaCamada(camada) } : {}),
      };
    }),
    definirNivel: (nivel) => {
      guardarNivel(armazenamentoDoNavegador(), nivel);
      set((s) => (modoVisivelNoNivel(s.modo3d, nivel) ? { nivel } : { nivel, modo3d: 'selecionar', vaosMarcados: [] }));
    },
    vaosMarcados: [],
    marcarVao: (id) => set((s) => ({ vaosMarcados: marcarOuDesmarcar(s.vaosMarcados, id) })),
    limparMarcados: () => set({ vaosMarcados: [] }),
    vaoSel: null,
    hoverVao: null,
    alvoSelecao: 'peca',
    parteSel: null,
    conferenciaAberta: true,
    vaoDoUltimoClique: null,
    folhasDesenho: 1,
    ladoDesenho: 'esquerda',
    sobreposicaoDesenho: null,
    folgaDesenho: null,
    gavetasDesenho: 3,
    recuoGavetaInterna: 20,
    frenteInternaBaixa: false,
    eixoCorte: 'z',
    estiloPorta: 'giro_2',
    folhasPorta: 1,
    nPortas: 3,
    correrPorta: false,
    alvoPorta: 'vao',
    montagemFrente: 'sobreposta',
    qtdGavetas: 1,
    partesDivisao: 1,
    recuoFrentePadrao: 0,
    materialAtivo: 'comp_carvalho',
    materialNaFace: true,
    ferramentaMaterial: 'pincel',
    fitaAtiva: 'fita_pvc_1',
    abrir: () => set({ aberta: true }),
    ocultar: () => set({ aberta: false, dialogo: null, aninhadoEmEdicao: null }),
    familia: () => get().historico.atual,
    executar: (rotulo, receita) => {
      try {
        get().historico.exec(rotulo, (rascunho) => {
          const motivo = receita(rascunho as unknown as Familia);
          if (motivo !== null) throw new Recusa(motivo);
        });
        return null;
      } catch (erro) {
        if (erro instanceof Recusa) return erro.motivo;
        throw erro;
      }
    },
    agrupar: (rotulo, fn) => {
      get().historico.agrupar(rotulo, fn);
    },
    desfazer: () => get().historico.desfazer(),
    refazer: () => get().historico.refazer(),
    setValor: (id, v) => set((s) => ({ valores: { ...s.valores, [id]: v } })),
    limparValor: (id) => set((s) => {
      const valores = { ...s.valores };
      delete valores[id];
      return { valores };
    }),
    escolherTipo: (id) => {
      if (!get().historico.atual.tipos.some((t) => t.id === id)) return;
      set({ tipoId: id, valores: {} });
    },
    selecionarPeca: (id) => set({ sel: id, aninhadosSel: [] }),
    selecionarAninhado: (id, somar = false) => set((s) => {
      if (id === null) return { aninhadosSel: [] };
      // Selecionar módulo aninhado tira a peça própria da seleção (o gizmo e o diálogo seguem o módulo).
      if (!somar) return { sel: null, aninhadosSel: [id] };
      const presente = s.aninhadosSel.includes(id);
      const aninhadosSel = presente ? s.aninhadosSel.filter((x) => x !== id) : [...s.aninhadosSel, id];
      return { sel: null, aninhadosSel };
    }),
    novaFamilia: (f) => {
      const novo = new HistoricoFamilia<Familia>(structuredClone(f));
      ligar(novo);
      const estado = estadoInicial(novo.atual);
      set((s) => ({
        historico: novo,
        versao: s.versao + 1,
        ...estado,
        sel: null,
        aninhadosSel: [],
        vaoSel: null,
        hoverVao: null,
        parteSel: null,
        vaoDoUltimoClique: null,
        aninhadoEmEdicao: null,
      }));
    },
    setCatalogo: (c) => set({ catalogo: c }),
    set: (patch) => {
      // O item "Módulo aninhado" da faixa não é uma ferramenta: em vez de só troca-la na barra de status,
      // abre o diálogo do módulo aninhado (a faixa em si não é editável nesta ficha).
      if (patch.ferramenta === 'Módulo aninhado') {
        set({ ...patch, ferramenta: null, dialogo: 'aninhado', aninhadoEmEdicao: null });
        return;
      }
      // Escolher um modo 3D (botão, atalho H/V/P/D, tela) leva a faixa à camada dessa ferramenta.
      const camadaDoNovoModo = patch.modo3d === undefined || patch.camadaAtiva !== undefined ? null : camadaDoModo(patch.modo3d);
      set(camadaDoNovoModo === null ? patch : { ...patch, camadaAtiva: camadaDoNovoModo });
    },
  };
});

interface CacheResolucao {
  versao: number;
  tipoId: string | null;
  valores: Record<string, Valor>;
  /** Versão do projeto: famílias de fora (aninhados) podem mudar com o projeto, não com o histórico da família. */
  projetoVersao: number;
  resolucao: ResolucaoFamilia;
}

let cache: CacheResolucao | null = null;

/** Biblioteca para a resolução: famílias do projeto aberto primeiro, depois a biblioteca base (um aninhado pode apontar para qualquer uma). */
function familiaParaResolucao(id: string): Familia | undefined {
  return editor.store.project.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
}

/** Resolução da família corrente, memoizada por (versão, tipo, valores e projeto): a mesma referência enquanto nada mudar. */
export function resolucaoCorrente(): ResolucaoFamilia {
  const s = useFamilia.getState();
  const projetoVersao = editor.store.version;
  if (cache !== null && cache.versao === s.versao && cache.tipoId === s.tipoId && cache.valores === s.valores && cache.projetoVersao === projetoVersao) {
    return cache.resolucao;
  }
  const resolucao = resolverFamilia(s.historico.atual, { tipoId: s.tipoId ?? undefined, valores: s.valores, biblioteca: familiaParaResolucao });
  cache = { versao: s.versao, tipoId: s.tipoId, valores: s.valores, projetoVersao, resolucao };
  return resolucao;
}

/** Assina versão, tipo e valores e devolve a resolução memoizada do estado corrente. */
export function useResolucao(): ResolucaoFamilia {
  useFamilia((s) => s.versao);
  useFamilia((s) => s.tipoId);
  useFamilia((s) => s.valores);
  return resolucaoCorrente();
}
