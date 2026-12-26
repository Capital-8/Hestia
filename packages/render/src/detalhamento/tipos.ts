import type { Id } from '@hestia/model';
import type { PlanDrawList } from '../plan/types.ts';
import type { Lang } from '../i18n.ts';
import type { PapelTraco, PerfilCor } from './estilo.ts';

/** Tipo de cada desenho do conjunto de detalhamento de um elemento. */
export type TipoDesenhoDetalhe = 'elevacao' | 'planta' | 'corte' | 'forma' | 'ganchos' | 'simbologia' | 'tabela';

/** Caixa de um desenho em unidades do desenho (metros reais), y para cima. */
export interface CaixaDesenho {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Um desenho do detalhamento: título + escala + lista de desenho no formato da planta (fills, strokes e labels), de modo
 * que o renderizador 2D, a prancha e as exportações já existentes o consomem sem mudança. As coordenadas estão em metros
 * reais do elemento (1 m = 1 m), com a origem local e y para cima; as espessuras e os corpos de texto vão em mm de papel
 * na escala do próprio desenho (`PesoPapel`/`PapelRotulo`).
 */
/** Alça de edição direta sobre o desenho (extremidade de uma negativa): posição em unidades do desenho. */
export interface AlcaDetalhe {
  x: number;
  y: number;
  acao: { tipo: 'negativa'; apoioId: string | null; s: number; lado: 'esq' | 'dir'; comprimentoM: number };
}

export interface DesenhoDetalhe {
  /** Identificador estável dentro do conjunto (`elevacao`, `corte-A`, `forma-N2`...). */
  id: string;
  tipo: TipoDesenhoDetalhe;
  /** Título impresso no desenho (`V1`, `CORTE A`...). */
  titulo: string;
  /** Denominador da escala (50 = 1:50). */
  escala: number;
  /** Texto de escala impresso (`ESC 1:50`); vazio quando o desenho é sem escala. */
  textoEscala: string;
  lista: PlanDrawList;
  caixa: CaixaDesenho;
  /**
   * Posição do canto inferior esquerdo da caixa do desenho dentro da composição do elemento, em mm de papel (y para
   * cima). Ausente = desenho solto (a aba e a prancha o colocam em grade).
   */
  posicao?: { x: number; y: number };
  /** Alças de edição direta (extremidades das negativas na elevação da viga). */
  alcas?: AlcaDetalhe[];
  /** Detalhe de dobramento de uma barra reta (sem dobra): não vai para a folha automática, que já tem a tabela. */
  formaReta?: boolean;
}

/** Tamanho (mm de papel) da composição contínua de um elemento: a unidade posicionável que a prancha distribui. */
export interface ComposicaoDetalhe {
  larguraMm: number;
  alturaMm: number;
}

export interface DetalheElemento {
  elementoId: Id;
  /** Marca impressa (`V1`); sem marca estrutural usa a marca de desenho ou o id. */
  marca: string;
  desenhos: DesenhoDetalhe[];
  /** Composição contínua do elemento (sem molduras): cada desenho traz sua `posicao` nela. Ausente = sem composição. */
  composicao?: ComposicaoDetalhe;
  /** Observações do gerador (ex.: viga sem armadura, geometria não suportada). */
  avisos: string[];
}

export type DetalheViga = DetalheElemento;

export interface OpcoesDetalhe {
  lang?: Lang;
  perfil?: PerfilCor;
  /** Escala da elevação (padrão 50) e dos cortes (padrão 25). */
  escalaElevacao?: number;
  escalaCorte?: number;
  /** Escala das barras desdobradas (ausente = escala automática do gerador). */
  escalaForma?: number;
  /** Escala do detalhe de ganchos (ausente = 5). */
  escalaGanchos?: number;
  /** Cortes locais na folha de lajes (ausente = a configuração do projeto; desligado). */
  cortesDeLaje?: boolean;
  /** Escala das plantas (ausente = escala atual do gerador). */
  escalaPlanta?: number;
  /** Marcas de elementos iguais ao detalhado (P3=P4=P5): entram no título. */
  marcasIguais?: string[];
  /** Acréscimo percentual de perda mostrado no cabeçalho do peso (padrão 0). */
  perdaPct?: number;
  /** Cores efetivas das penas do projeto, quando já conhecidas na geração (legenda usa a cor real). */
  coresTraco?: Readonly<Partial<Record<PapelTraco, string>>>;
  /** Seleciona as lajes pelo nível efetivo (cota do topo, com `heightOffset`) em vez do `levelId` cru. */
  nivelEfetivo?: boolean;
}
