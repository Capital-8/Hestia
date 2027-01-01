/* eslint-disable max-lines -- estado único do editor (seleção, visibilidade, camadas, diálogos e catálogo) num só store. */
import type { ContaGotasFamilia } from './contaGotasFamilia.ts';
import {
  CATALOGO_PADRAO,
  FAMILIA_ARMARIO,
  HistoricoFamilia,
  encontrarVao,
  familiaDaBiblioteca,
  type Catalogo,
  type MalhaControle,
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
import { idsSelecionados, mostrarNaLista, ocultarNaLista, ocultasValidas, outrasPecas } from './familiaOcultar.ts';
import { useAvisoPeca } from './familiaPecaAviso.ts';
import { registrarRecenteNoNavegador } from './criadorRecentes.ts';
import { armazenamentoDoNavegador } from './meusModelos.ts';
import { definirFonteDeIds } from './idsFamilia.ts';

/**
 * Estado do editor de famílias. Fica FORA do projeto: abrir ou ocultar a aba não mexe no projeto aberto, e a família em
 * edição sobrevive a voltar ao projeto (como a aba de família do Revit). Nada é gravado.
 */
export type VistaFamilia = '3d' | 'frente' | 'lateral' | 'planta';
export type DetalheFamilia = 'grosso' | 'medio' | 'fino';
export type DialogoFamilia = null | 'parametros' | 'tipos' | 'pecas' | 'novo' | 'catalogo' | 'catalogoMep' | 'arquivo' | 'encaixe' | 'aninhado' | 'luz' | 'trocarPeca' | 'estofado' | 'exportar';
export type EixoCorte = 'x' | 'y' | 'z';
export type AbaTransformar = 'deformar' | 'repetir';

export interface Corte {
  ativo: boolean;
  eixo: EixoCorte;
  posicao: number;
}

export interface FamiliaState {
  /** Aba da família à frente do projeto. */
  aberta: boolean;
  /** Ao abrir o criador a tela é a escolha do tipo (nenhum móvel carregado); some ao abrir um móvel de verdade. */
  escolhendoTipo: boolean;
  historico: HistoricoFamilia<Familia>;
  /** Sobe a cada mudança do histórico (inclusive desfazer, refazer e nova família). */
  versao: number;
  tipoId: string | null;
  /** Valores do Flexionar: fora do histórico, um por parâmetro. */
  valores: Record<string, Valor>;
  sel: string | null;
  /** Peças selecionadas (várias com Shift/Ctrl); a última clicada é a principal (`sel`). */
  pecasSel: string[];
  /** Peças sob o último clique do 3D, da mais próxima para a mais distante; Tab percorre as escondidas. */
  candidatosClique: string[];
  indiceClique: number;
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
  /** Parte do móvel clicada (pés, braços, encosto...: `partes.ts` do modelo) e o item exato que recebeu o clique. */
  parteMovelSel: string | null;
  itemParteSel: { tipo: 'corpo' | 'peca'; id: string } | null;
  /** Parte sob o mouse (realce e nome); `null` fora de qualquer parte. */
  parteMovelHover: { parteId: string; itemId: string; nome: string; x: number; y: number } | null;
  /** Seleciona a parte do móvel (todos os itens dela ficam realçados); `null` limpa. Tira a peça, o vão e a frente da seleção. */
  selecionarParteMovel: (parteId: string | null, item?: { tipo: 'corpo' | 'peca'; id: string } | null) => void;
  /** Conferência automática aberta na barra lateral (a faixa mostra a contagem). */
  conferenciaAberta: boolean;
  /** Espaço sob o último clique do Selecionar: para onde a peça selecionada sobe com Esc. */
  vaoDoUltimoClique: string | null;
  /** Desenhar porta: folhas (1 a 12), lado da dobradiça (1 folha), sobreposição e folga; `null` = padrão do móvel. */
  folhasDesenho: number;
  /** Desenhar porta: porta de correr (2 a 4 folhas) em vez de giro. */
  correrDesenho: boolean;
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
  /** Conta-gotas (0.2.9): material capturado e onde ele é usado (destaque no 3D e painel de ações). */
  contaGotas: ContaGotasFamilia | null;
  /** Raio-X: frentes translúcidas no 3D para ver o interior. */
  raioX: boolean;
  /** Aba do painel de transformações: Deformar ou Repetir/espelhar. */
  abaTransformar: AbaTransformar;
  /** Isolar peça no 3D (id da peça; `null` = mostrar todas). */
  isolarPeca: string | null;
  /** Prévia da malha editável durante o arrasto (fora do histórico: soltar grava UM passo). `null` = sem prévia. */
  previaMalha: { corpoId: string; malha: MalhaControle } | null;
  /**
   * Peças ocultas só na visualização do editor (as mesmas de Hide in View no projeto). Fora da família e do histórico:
   * duram enquanto o editor estiver aberto e não mudam a lista de peças nem o plano de corte.
   */
  pecasOcultas: string[];
  /** Oculta as peças dadas (padrão: a seleção atual; uma ou várias). */
  ocultarPecas: (ids?: readonly string[]) => void;
  /** Deixa visíveis só as peças dadas (padrão: a seleção); as demais ficam ocultas (Ocultar outras/isolar). */
  ocultarOutrasPecas: (ids?: readonly string[]) => void;
  /** Mostra todas as peças de novo (HR). */
  mostrarTodasPecas: () => void;
  /** Alterna uma peça pelo ícone de olho da árvore. */
  alternarPecaOculta: (id: string) => void;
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
  /** Troca o modelo do móvel gerador: muda o tipo padrão num passo do histórico e passa a resolvê-lo. */
  escolherModelo: (id: string) => void;
  /** Seleciona uma peça; `somar` (Shift/Ctrl) alterna a peça na seleção múltipla. */
  selecionarPeca: (id: string | null, somar?: boolean) => void;
  /** Tab no 3D: passa para a próxima peça sob o último clique (a que estava escondida atrás). */
  ciclarPecaSobClique: () => void;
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

/** Mantém só os ids de peças que ainda existem na família (devolve a mesma lista quando nada sai). */
const pecasSelValidas = (f: Familia, ids: string[]): string[] => {
  if (ids.length === 0) return ids;
  const existentes = new Set(Array.isArray(f.pecas) ? f.pecas.map((p) => p.id) : []);
  const validos = ids.filter((id) => existentes.has(id));
  return validos.length === ids.length ? ids : validos;
};

/** Mantém só os ids de aninhados que ainda existem na família (devolve a mesma lista quando nada sai). */
const aninhadosSelValidos = (f: Familia, ids: string[]): string[] => {
  if (ids.length === 0) return ids;
  const existentes = new Set(Array.isArray(f.aninhados) ? f.aninhados.map((a) => a.id) : []);
  const validos = ids.filter((id) => existentes.has(id));
  return validos.length === ids.length ? ids : validos;
};

/** Opções das ferramentas da faixa (fora do histórico): voltam ao padrão ao abrir outro móvel. */
const OPCOES_DE_FERRAMENTA = {
  folhasDesenho: 1,
  correrDesenho: false,
  ladoDesenho: 'esquerda' as 'esquerda' | 'direita',
  sobreposicaoDesenho: null as SobreposicaoFrente | null,
  folgaDesenho: null as number | null,
  gavetasDesenho: 3,
  recuoGavetaInterna: 20,
  frenteInternaBaixa: false,
  eixoCorte: 'z' as 'x' | 'z',
  estiloPorta: 'giro_2' as EstiloPorta,
  folhasPorta: 1,
  nPortas: 3,
  correrPorta: false,
  alvoPorta: 'vao' as 'inteiro' | 'vao',
  montagemFrente: 'sobreposta' as MontagemFrente,
  qtdGavetas: 1,
  partesDivisao: 1,
  recuoFrentePadrao: 0,
};

const inicial = structuredClone(FAMILIA_ARMARIO);
const historicoInicial = new HistoricoFamilia<Familia>(inicial);

/** Assinatura da família como foi aberta; `null` enquanto nenhum móvel foi aberto nesta sessão. */
let assinaturaDaAbertura: string | null = null;
const assinaturaDeFamilia = (f: Familia): string => JSON.stringify(f);

/** Há edições no móvel aberto que ainda não foram salvas nem descartadas? */
export function temEdicoesNaoSalvas(): boolean {
  if (assinaturaDaAbertura === null) return false;
  return assinaturaDeFamilia(useFamilia.getState().historico.atual) !== assinaturaDaAbertura;
}

export const useFamilia = create<FamiliaState>((set, get) => {
  let cancelarAssinatura: (() => void) | null = null;

  const ligar = (h: HistoricoFamilia<Familia>): void => {
    cancelarAssinatura?.();
    let tipoPadraoAnterior = h.atual.tipoPadrao;
    cancelarAssinatura = h.assinar(() => {
      const tipoPadrao = h.atual.tipoPadrao;
      const mudouTipoPadrao = tipoPadrao !== tipoPadraoAnterior;
      const anterior = tipoPadraoAnterior;
      tipoPadraoAnterior = tipoPadrao;
      set((s) => {
        const pecasSel = pecasSelValidas(h.atual, s.pecasSel);
        const isolarPeca = s.isolarPeca !== null && h.atual.pecas.some((p) => p.id === s.isolarPeca) ? s.isolarPeca : null;
        return {
          historico: h,
          versao: s.versao + 1,
          ...(mudouTipoPadrao && s.tipoId === anterior ? { tipoId: tipoPadrao ?? h.atual.tipos[0]?.id ?? null } : {}),
          sel: s.sel !== null && h.atual.pecas.some((p) => p.id === s.sel) ? s.sel : (pecasSel.at(-1) ?? null),
          pecasSel,
          isolarPeca,
          pecasOcultas: ocultasValidas(h.atual, s.pecasOcultas),
          aninhadosSel: aninhadosSelValidos(h.atual, s.aninhadosSel),
          vaoSel: vaoValidoNaFamilia(h.atual, s.vaoSel),
          vaosMarcados: marcadosValidos(h.atual, s.vaosMarcados),
        };
      });
    });
  };

  const { tipoId, valores } = estadoInicial(inicial);
  ligar(historicoInicial);

  /** Guarda o estado editado do móvel aberto em "Recentes" ao sair ou ao trocar de móvel. */
  const salvarRecenteAtual = (): void => {
    if (assinaturaDaAbertura === null) return;
    const familia = get().historico.atual;
    registrarRecenteNoNavegador(familia, familia.criadorTipo ?? null);
  };

  return {
    aberta: false,
    escolhendoTipo: false,
    historico: historicoInicial,
    versao: 0,
    tipoId,
    valores,
    sel: null,
    pecasSel: [],
    candidatosClique: [],
    indiceClique: 0,
    aninhadosSel: [],
    vista: '3d',
    frontalLado: false,
    explodir: 0,
    portas: true,
    detalhe: 'fino',
    mostrarPlanos: false,
    opacidade: 1,
    raioX: false,
    abaTransformar: 'deformar',
    isolarPeca: null,
    previaMalha: null,
    pecasOcultas: [],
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
    parteMovelSel: null,
    itemParteSel: null,
    parteMovelHover: null,
    selecionarParteMovel: (parteId, item = null) => set(parteId === null
      ? { parteMovelSel: null, itemParteSel: null }
      : { parteMovelSel: parteId, itemParteSel: item, sel: null, pecasSel: [], aninhadosSel: [], vaoSel: null, parteSel: null, candidatosClique: [], indiceClique: 0, isolarPeca: null }),
    conferenciaAberta: true,
    vaoDoUltimoClique: null,
    ...OPCOES_DE_FERRAMENTA,
    materialAtivo: 'comp_carvalho',
    materialNaFace: true,
    ferramentaMaterial: 'pincel',
    fitaAtiva: 'fita_pvc_1',
    contaGotas: null,
    abrir: () => {
      salvarRecenteAtual();
      set({ aberta: true, escolhendoTipo: true, dialogo: 'novo' });
    },
    ocultar: () => {
      salvarRecenteAtual();
      set({ aberta: false, escolhendoTipo: false, dialogo: null, aninhadoEmEdicao: null });
    },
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
    escolherModelo: (id) => {
      if (!get().historico.atual.tipos.some((t) => t.id === id)) return;
      get().executar('Modelo do móvel', (f) => { f.tipoPadrao = id; return null; });
      get().escolherTipo(id);
    },
    selecionarPeca: (id, somar = false) => set((s) => {
      // Clicar na lista de peças não pode deixar o realce azul preso na parte da frente anterior.
      const limparParte = { parteSel: null, parteMovelSel: null, itemParteSel: null, candidatosClique: [], indiceClique: 0 };
      if (id === null) {
        return { sel: null, pecasSel: [], aninhadosSel: [], isolarPeca: null, ...limparParte };
      }
      if (!somar) {
        return { sel: id, pecasSel: [id], aninhadosSel: [], isolarPeca: s.isolarPeca === null ? null : id, ...limparParte };
      }
      const presente = s.pecasSel.includes(id);
      const pecasSel = presente ? s.pecasSel.filter((x) => x !== id) : [...s.pecasSel, id];
      const sel = presente ? (pecasSel.at(-1) ?? null) : id;
      return {
        sel,
        pecasSel,
        aninhadosSel: [],
        isolarPeca: s.isolarPeca === null ? null : sel,
        ...limparParte,
      };
    }),
    ciclarPecaSobClique: () => set((s) => {
      const existentes = new Set(s.historico.atual.pecas.map((p) => p.id));
      const candidatos = s.candidatosClique.filter((id) => existentes.has(id));
      if (candidatos.length < 2) return { candidatosClique: candidatos, indiceClique: 0 };
      const indiceClique = (s.indiceClique + 1) % candidatos.length;
      const id = candidatos[indiceClique]!;
      return {
        sel: id,
        pecasSel: [id],
        candidatosClique: candidatos,
        indiceClique,
        aninhadosSel: [],
        parteSel: null,
        isolarPeca: s.isolarPeca === null ? null : id,
      };
    }),
    ocultarPecas: (ids) => set((s) => {
      const alvo = ids === undefined ? idsSelecionados(s) : [...new Set(ids)];
      if (alvo.length === 0) return {};
      const pecasOcultas = ocultarNaLista(s.pecasOcultas, alvo);
      const escondidas = new Set(pecasOcultas);
      const pecasSel = s.pecasSel.filter((id) => !escondidas.has(id));
      return {
        pecasOcultas,
        pecasSel,
        sel: s.sel !== null && escondidas.has(s.sel) ? (pecasSel.at(-1) ?? null) : s.sel,
        candidatosClique: s.candidatosClique.filter((id) => !escondidas.has(id)),
        indiceClique: 0,
        isolarPeca: s.isolarPeca !== null && escondidas.has(s.isolarPeca) ? null : s.isolarPeca,
      };
    }),
    ocultarOutrasPecas: (ids) => set((s) => {
      const alvo = ids === undefined ? idsSelecionados(s) : [...new Set(ids)];
      if (alvo.length === 0) return {};
      const manter = new Set(alvo);
      const pecasOcultas = outrasPecas(s.historico.atual.pecas.map((p) => p.id), alvo);
      const pecasSel = s.pecasSel.filter((id) => manter.has(id));
      return {
        pecasOcultas,
        pecasSel,
        sel: s.sel !== null && manter.has(s.sel) ? s.sel : (pecasSel.at(-1) ?? null),
        candidatosClique: s.candidatosClique.filter((id) => manter.has(id)),
        indiceClique: 0,
        isolarPeca: null,
      };
    }),
    mostrarTodasPecas: () => set({ pecasOcultas: [], isolarPeca: null }),
    alternarPecaOculta: (id) => set((s) => {
      if (s.pecasOcultas.includes(id)) return { pecasOcultas: mostrarNaLista(s.pecasOcultas, [id]) };
      const pecasOcultas = ocultarNaLista(s.pecasOcultas, [id]);
      const pecasSel = s.pecasSel.filter((x) => x !== id);
      return {
        pecasOcultas,
        pecasSel,
        sel: s.sel === id ? (pecasSel.at(-1) ?? null) : s.sel,
        candidatosClique: s.candidatosClique.filter((x) => x !== id),
        indiceClique: 0,
        isolarPeca: s.isolarPeca === id ? null : s.isolarPeca,
      };
    }),
    selecionarAninhado: (id, somar = false) => set((s) => {
      if (id === null) return { aninhadosSel: [], pecasSel: [], candidatosClique: [], indiceClique: 0, isolarPeca: null };
      // Selecionar módulo aninhado tira a peça própria da seleção (o gizmo e o diálogo seguem o módulo).
      if (!somar) return { sel: null, pecasSel: [], candidatosClique: [], indiceClique: 0, aninhadosSel: [id], isolarPeca: null };
      const presente = s.aninhadosSel.includes(id);
      const aninhadosSel = presente ? s.aninhadosSel.filter((x) => x !== id) : [...s.aninhadosSel, id];
      return { sel: null, pecasSel: [], candidatosClique: [], indiceClique: 0, aninhadosSel, isolarPeca: null };
    }),
    novaFamilia: (f) => {
      salvarRecenteAtual();
      useAvisoPeca.getState().limpar();
      const novo = new HistoricoFamilia<Familia>(structuredClone(f));
      assinaturaDaAbertura = assinaturaDeFamilia(novo.atual);
      ligar(novo);
      const estado = estadoInicial(novo.atual);
      set((s) => ({
        historico: novo,
        escolhendoTipo: false,
        versao: s.versao + 1,
        ...estado,
        ...OPCOES_DE_FERRAMENTA,
        ferramenta: null,
        mostrarPlanos: false,
        sel: null,
        pecasSel: [],
        candidatosClique: [],
        indiceClique: 0,
        aninhadosSel: [],
        vaoSel: null,
        hoverVao: null,
        parteSel: null,
        parteMovelSel: null,
        itemParteSel: null,
        parteMovelHover: null,
        vaoDoUltimoClique: null,
        aninhadoEmEdicao: null,
        isolarPeca: null,
        pecasOcultas: [],
      }));
    },
    setCatalogo: (c) => set({ catalogo: c }),
    set: (patch) => {
      // Abrir a galeria "+ Novo móvel" conta como sair do móvel atual: o estado editado vai para "Recentes".
      if (patch.dialogo === 'novo' && get().dialogo !== 'novo') salvarRecenteAtual();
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

// Uma peça nova não pode nascer com o id de uma família do projeto aberto nem com o da que está em edição.
definirFonteDeIds('editor', () => [...Object.keys(editor.store.project.componentFamilies ?? {}), useFamilia.getState().historico.atual.id]);

interface CacheResolucao {
  versao: number;
  previa: FamiliaState['previaMalha'];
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

/** A família com a malha de prévia no lugar da malha do corpo (só em memória); sem prévia, a própria família. */
function familiaComPrevia(f: Familia, previa: FamiliaState['previaMalha']): Familia {
  if (previa === null || f.corpos === undefined) return f;
  return {
    ...f,
    corpos: f.corpos.map((c) =>
      c.id === previa.corpoId && c.forma.tipo === 'malhaEditavel'
        ? { ...c, forma: { ...c.forma, vertices: previa.malha.vertices, faces: previa.malha.faces, ...(previa.malha.vincos !== undefined ? { vincos: previa.malha.vincos } : {}), ...(previa.malha.materiais !== undefined ? { materiais: previa.malha.materiais } : {}) } }
        : c,
    ),
  };
}

/** Resolução da família corrente, memoizada por (versão, tipo, valores e projeto): a mesma referência enquanto nada mudar. */
export function resolucaoCorrente(): ResolucaoFamilia {
  const s = useFamilia.getState();
  const projetoVersao = editor.store.version;
  if (cache !== null && cache.versao === s.versao && cache.previa === s.previaMalha && cache.tipoId === s.tipoId && cache.valores === s.valores && cache.projetoVersao === projetoVersao) {
    return cache.resolucao;
  }
  const resolucao = resolverFamilia(familiaComPrevia(s.historico.atual, s.previaMalha), { tipoId: s.tipoId ?? undefined, valores: s.valores, biblioteca: familiaParaResolucao });
  cache = { versao: s.versao, previa: s.previaMalha, tipoId: s.tipoId, valores: s.valores, projetoVersao, resolucao };
  return resolucao;
}

/** Assina versão, tipo e valores e devolve a resolução memoizada do estado corrente. */
export function useResolucao(): ResolucaoFamilia {
  useFamilia((s) => s.versao);
  useFamilia((s) => s.tipoId);
  useFamilia((s) => s.valores);
  useFamilia((s) => s.previaMalha);
  return resolucaoCorrente();
}
