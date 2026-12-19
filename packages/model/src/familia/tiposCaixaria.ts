/*
 * CONTRATO de Caixaria paramétrica por árvore de vãos (sobre a base de `Familia`, em MILÍMETROS no modelo e METROS na
 * resolução 3D). A árvore compila para `pecas[]` e `ferragens[]` existentes e preserva peças/fórmulas customizadas.
 */

import type { RegistroFrentes } from './frentesModulo.ts';
import type { AcabamentoFace, FacePeca, FuncaoMaterial, MapeamentoTexturaPeca, Peca } from './tipos.ts';

export type EstruturaCaixa = 'base_topo' | 'laterais_passantes' | 'sem_topo' | 'aberta';

/** Lado da caixaria em que a sapata pode estar (frente, fundo, lateral esquerda ou direita). */
export type LadoSapata = 'frente' | 'fundo' | 'esquerda' | 'direita';

export interface RodapeCaixa {
  /** `sapata`: tábua de MDF em peça única sob o corpo; `roldana`: pés com rodízio (mesma geometria de `pes`). */
  tipo: 'nenhum' | 'recuado' | 'pes' | 'sapata' | 'roldana';
  /** Altura do rodapé, da sapata ou dos pés (mm). */
  altura: number;
  /** Recuo frontal (mm) quando `tipo === 'recuado'` ou `'sapata'`. */
  recuo: number;
  /** Só com `tipo === 'pes'` ou `'roldana'` (opcionais; ausentes = padrão de `caixariaPes.ts`): afastamento dos pés das faces externas (mm). */
  pesAfastamento?: number;
  /** Só com `tipo === 'pes'` ou `'roldana'`: passo máximo entre pés na largura (mm). */
  pesPassoLargura?: number;
  /** Só com `tipo === 'pes'` ou `'roldana'`: passo máximo entre pés na profundidade (mm). */
  pesPassoProfundidade?: number;
  /** Só com `tipo === 'pes'` ou `'roldana'`: lado do bloco quadrado de cada pé (mm). */
  pesLado?: number;
  /** Só com `tipo === 'sapata'` (padrão `'largura'`): a tábua corre na largura (L) ou na profundidade (P - recuo). Ignorado se houver `sapataLados`. */
  sapataSentido?: 'largura' | 'profundidade';
  /** Só com `tipo === 'sapata'`: lados com sapata (uma peça por lado). Ausente = sapata antiga, regida por `sapataSentido`. */
  sapataLados?: LadoSapata[];
  /** Só com `tipo === 'pes'` ou `'roldana'`: id de ferragem do catálogo de pés (`codigo` da ferragem; padrão `pe` ou `pe_roldana_75`). */
  pesModelo?: string;
}

export interface FundoCaixa {
  tipo: 'encaixado' | 'pregado' | 'espesso' | 'nenhum';
  /** Espessura do fundo (mm), padrão 6 mm (ou 15/18 mm para `espesso`). */
  espessura: number;
  /** Recuo a partir do fundo traseiro (mm) quando `tipo === 'encaixado'`. */
  recuo: number;
}

export interface RecorteTampo {
  largura: number;
  profundidade: number;
  /** Deslocamento X relativo ao centro do tampo (mm). */
  dx?: number;
  /** Deslocamento Y relativo ao centro do tampo (mm). */
  dy?: number;
}

export interface TampoCaixa {
  espessura: number;
  avancoFrente: number;
  avancoEsq: number;
  avancoDir: number;
  avancoFundo: number;
  engrossado?: boolean;
  espessuraMoldura?: number;
  recorte?: RecorteTampo;
}

export interface TamponamentoCaixa {
  esquerda?: boolean;
  direita?: boolean;
  topo?: boolean;
  base?: boolean;
  espessura?: number;
  avancoFrente?: number;
}

export type ModoDivisao = 'proporcional' | 'fixo_inicio' | 'fixo_fim';

export interface DivisaoItem {
  id: string;
  modo: ModoDivisao;
  /** Se `proporcional`: fração (0..1) da luz útil do vão pai; se `fixo_inicio` ou `fixo_fim`: distância em mm da face interna. */
  valor: number;
  /** Recuo frontal da prateleira ou divisória em relação à frente da caixaria (mm). */
  recuoFrente?: number;
}

/** `giro_n`: N folhas de giro lado a lado cobrindo o vão (`folhas`, de 2 a 12). */
export type EstiloPorta = 'giro_1' | 'giro_2' | 'giro_n' | 'basculante' | 'correr';

/**
 * Ferragens padrão do móvel (E10): ids de ferragem do catálogo (`puxador`/`dobradica`/`corredica` de
 * `ferragensMoveis.ts`). Ausente = o padrão embutido do catálogo (barra 160 na vertical da porta, horizontal na
 * gaveta, dobradiça reta, corrediça telescópica). As escolhas por porta/gaveta (`PreenchimentoVao`, `FrenteModulo`)
 * sobrepõem-se a este padrão.
 */
export interface FerragensPadraoCaixaria {
  /** Puxador das portas do móvel (id `pux_…`; `pux_nenhum` = frente lisa). */
  puxadorPorta?: string;
  /** Puxador das gavetas do móvel. */
  puxadorGaveta?: string;
  /** Dobradiça base do móvel (`dob_…`); o tipo reto/curvo/supercurvo ainda sai da vizinhança da folha. */
  dobradica?: string;
  /** Corrediça do móvel (`cor_…`). */
  corredica?: string;
  /** Sentido do puxador na porta (padrão `'vertical'`). */
  puxadorSentidoPorta?: 'horizontal' | 'vertical';
  /** Sentido do puxador na gaveta (padrão `'horizontal'`). */
  puxadorSentidoGaveta?: 'horizontal' | 'vertical';
  /** Distância (mm, 0 a 400) do eixo do puxador à borda de referência (padrão 60). */
  puxadorDistancia?: number;
}

/** Limites de folhas de giro lado a lado (N portas num vão). */
export const FOLHAS_GIRO_MIN = 2;
export const FOLHAS_GIRO_MAX = 12;
export type MontagemFrente = 'sobreposta' | 'embutida';

export type PreenchimentoVao =
  | { tipo: 'nenhum' }
  | {
    tipo: 'porta';
    estilo: EstiloPorta;
    montagem: MontagemFrente;
    dobradicaLado?: 'esquerda' | 'direita';
    folga?: number;
    folhasCorrer?: number;
    /** Só com `estilo: 'giro_n'`: quantas folhas de giro lado a lado (2 a 12). */
    folhas?: number;
    /** E10: puxador desta porta (id `pux_…`); ausente = o padrão do móvel. */
    puxador?: string;
    /** E10: dobradiça base desta porta (id `dob_…`); ausente = o padrão do móvel. */
    dobradica?: string;
    /** E10: sentido do puxador nesta porta; ausente = o padrão do móvel (`vertical`). */
    puxadorSentido?: 'horizontal' | 'vertical';
    /** E10: distância (mm, 0 a 400) do puxador à borda livre desta porta; ausente = o padrão do móvel. */
    puxadorDistancia?: number;
  }
  | {
    tipo: 'gavetas';
    quantidade: number;
    montagem: MontagemFrente;
    gavetoes?: number;
    folga?: number;
    /**
     * Gaveta INTERNA sem frente aparente (atrás de porta, inclusive de correr): só caixa e corrediça, recuadas `recuo` mm
     * (padrão 20) da frente do espaço. `frenteBaixa`: a frente interna da caixa fica baixa (100 mm) em vez de alta.
     * Ausente = gaveta com frente, como sempre foi.
     */
    interna?: { recuo?: number; frenteBaixa?: boolean };
    /** E10: puxador destas gavetas (id `pux_…`); ausente = o padrão do móvel. */
    puxador?: string;
    /** E10: corrediça destas gavetas (id `cor_…`); ausente = o padrão do móvel. */
    corredica?: string;
    /** E10: sentido do puxador nesta gaveta; ausente = o padrão do móvel (`horizontal`). */
    puxadorSentido?: 'horizontal' | 'vertical';
    /** E10: distância (mm, 0 a 400) do puxador à borda desta gaveta; ausente = o padrão do móvel. */
    puxadorDistancia?: number;
  }
  | { tipo: 'cabideiro'; alturaOffsetTopo?: number }
  | { tipo: 'ripado'; direcao: 'vertical' | 'horizontal'; larguraRipa: number; espacamento: number; profundidadeRipa?: number }
  | { tipo: 'sapateira'; quantidade: number; inclinacaoGraus?: number };

export interface DivisaoVao {
  eixo: 'x' | 'z';
  itens: DivisaoItem[];
}

export interface Vao {
  id: string;
  divisao?: DivisaoVao;
  /** Sempre `itens.length + 1` quando `divisao` estiver presente. */
  filhos?: Vao[];
  preenchimento?: PreenchimentoVao;
}

/**
 * Ajuste de uma peça `cx_*` feito ao arrastá-la no 3D (empurrar/puxar uma face). É RELATIVO à medida paramétrica da peça:
 * os milímetros somam à fórmula gerada, então a peça continua acompanhando o módulo quando L, A ou P mudam. `fixa*`
 * grava a medida absoluta (substitui a fórmula e o ajuste relativo do eixo). Vetores em ordem X, Y, Z da família.
 */
export interface AjustePecaCaixaria {
  /** Deslocamento (mm) somado à origem (canto mínimo) em X, Y, Z. */
  origem?: [number, number, number];
  /** Variação (mm) da extensão da peça em X, Y, Z (soma ao tamanho ou à espessura daquele eixo). */
  extensao?: [number, number, number];
  /** Origem absoluta (mm) por eixo; `null` = segue a fórmula (mais o ajuste relativo). */
  fixaOrigem?: [number | null, number | null, number | null];
  /** Extensão absoluta (mm) por eixo; `null` = segue a fórmula (mais o ajuste relativo). */
  fixaExtensao?: [number | null, number | null, number | null];
}

/** Sobreposição de material e fita de borda numa peça `cx_*` (E9), preservada entre compilações. */
export interface AcabamentoPecaCaixaria {
  /** Aparência visual da peça (`material`, como sempre foi; 0.2.9 separa da chapa). */
  material?: string;
  /** Aparência explícita (0.2.9); tem precedência sobre `material`. */
  aparencia?: string;
  /** Chapa de produção preservada quando a aparência muda (0.2.9). */
  chapa?: string;
  /** Aparência por face (0.2.9). */
  faces?: Partial<Record<FacePeca, AcabamentoFace>>;
  /** Escala/rotação da textura por peça (0.2.9). */
  mapeamento?: MapeamentoTexturaPeca;
  fita?: Peca['fita'];
}

export interface Caixaria {
  versao: 1;
  estrutura: EstruturaCaixa;
  rodape: RodapeCaixa;
  fundo: FundoCaixa;
  tampo?: TampoCaixa;
  tamponamentos?: TamponamentoCaixa;
  raiz: Vao;
  /** Ids de peças geradas (`cx_*`) cujas fórmulas foram editadas manualmente e não devem ser sobrescritas ao sincronizar. */
  pecasDesvinculadas?: string[];
  /** Ajustes por peça `cx_*` (id da peça → ajuste). Ausente = nenhuma peça redimensionada à mão. */
  ajustes?: Record<string, AjustePecaCaixaria>;
  /** Sobreposições de material e fita por id de peça `cx_*` (E9). */
  acabamentos?: Record<string, AcabamentoPecaCaixaria>;
  /** Material padrão aplicado às peças estruturais do corpo (`corpo`). Ausente = `corpo`. */
  materialCorpo?: string;
  /** Aparência por função no móvel inteiro (0.2.9); a peça individual ainda vence. */
  materiaisPorFuncao?: Partial<Record<FuncaoMaterial, string>>;
  /** Registro de frentes do módulo (linhas extras da grade e frentes por área). Ausente = sem frentes. */
  frentes?: RegistroFrentes;
  /** Ferragens padrão do móvel (E10): puxador, dobradiça e corrediça escolhidos por imagem. */
  ferragens?: FerragensPadraoCaixaria;
}

/** Caixa resolvida em METROS de cada vão da árvore para picking/destaque 3D no editor. */
export interface VaoResolvido {
  id: string;
  /** Canto mínimo local em metros [x0, y0, z0]. */
  min: [number, number, number];
  /** Canto máximo local em metros [x1, y1, z1]. */
  max: [number, number, number];
  folha: boolean;
  temDivisao: boolean;
  temPreenchimento: boolean;
  eixoDivisao?: 'x' | 'z';
}

export type FaceExternaCaixa = 'esquerda' | 'direita' | 'topo' | 'base' | 'frente' | 'fundo';
