import type { TabelasDimensionamento } from './tabelasDimensionamento.ts';
import type { Id } from './types.ts';

/*
 * Tipos dos campos novos do projeto na 0.2.9 (ficha M00, esquema 37). Todos opcionais em `Project`, `Level`, `PlanView`,
 * `SectionView`, `View3DSettings` e `Component`: ausente = comportamento anterior, e nada é gravado no arquivo enquanto não for
 * usado. Os comandos estão em `mep029Commands.ts`.
 */

/** Funções de peça que um tipo de tubulação escolhe (valor = id da família; ausente ou vazio = o tipo não oferece). */
export const FUNCOES_PECA_TUBULACAO = ['tubo', 'curva90', 'curva45', 'te', 'juncao45', 'luva', 'reducao', 'tampao', 'registro', 'valvula'] as const;
export type FuncaoPecaTubulacao = (typeof FUNCOES_PECA_TUBULACAO)[number];
export type RegrasPorFuncao = Record<FuncaoPecaTubulacao, string>;

/** Preferência por faixa de DN (mm, intervalo fechado): as regras da faixa valem sobre as do tipo para esse DN. */
export interface FaixaTipoTubulacao {
  dnMin: number;
  dnMax: number;
  regras: Partial<RegrasPorFuncao>;
}

/** Edição do usuário sobre um tipo de tubulação (por id do tipo). Cada campo ausente deixa valer o padrão do tipo. */
export interface EdicaoTipoTubulacao {
  regras?: Partial<RegrasPorFuncao>;
  faixas?: FaixaTipoTubulacao[];
  /** Declividade padrão (%); negativa desce. */
  declividadePadrao?: number;
  /** Comprimento máximo da barra (mm): valor único e/ou por DN. */
  comprimentoBarra?: { padrao?: number; porBitola?: Record<number, number> };
  emendaDeBarra?: 'bolsa_direta' | 'luva' | 'uniao';
  alinhamentoExcentrica?: 'fundo' | 'topo';
  /** Tubo mínimo (mm) entre duas conexões vizinhas. */
  trechoMinimoEntreConexoes?: number;
}

/** Valor de uma nota de projeto editada (a nota padrão vem de `NOTAS_PADRAO`); `conferidoPor`/`conferidoEm` tiram a marca "conferir". */
export interface NotaProjetoEditada {
  valor: number;
  conferidoPor?: string;
  conferidoEm?: string;
}

export const TIPOS_COMANDO_ELETRICO = ['simples', 'paralelo', 'intermediario'] as const;
export type TipoComandoEletrico = (typeof TIPOS_COMANDO_ELETRICO)[number];

/** Comando de iluminação: o interruptor liga as luminárias. */
export interface ComandoEletrico {
  id: Id;
  interruptorId: Id;
  luminariaIds: Id[];
  tipo: TipoComandoEletrico;
  /** Outros interruptores do mesmo comando (M56): o paralelo tem um, o intermediário um ou mais. Ausente = só o principal. */
  interruptoresExtras?: Id[];
  /** Letra ou código do comando como veio do arquivo importado; a planta o usa no lugar da letra automática. */
  codigo?: string;
}

/** Como um sistema aparece numa vista. Ausente = comportamento normal. */
export interface FiltroSistema {
  oculto?: boolean;
  tom?: 'normal' | 'halftone';
  /** Cor de destaque (#rrggbb). */
  cor?: string;
}

/** Filtro de sistemas da vista. A chave é o id do sistema (`Project.sistemasMep`), `dominio:<dominio>` ou `circuito:<id>`. */
export type FiltroSistemasVista = Record<string, FiltroSistema>;

/** Papel de um condutor no eletroduto (fiação como objeto). */
export const PAPEIS_CONDUTOR = ['fase', 'neutro', 'terra', 'retorno', 'viajante'] as const;
export type PapelCondutor = (typeof PAPEIS_CONDUTOR)[number];

/**
 * Ajustes da fiação (todos opcionais; ausente = valor padrão): sobra percentual sobre o comprimento dos trechos, sobra por caixa
 * ou quadro (m), taxa de ocupação máxima do eletroduto (%) e cor de cada papel (#rrggbb). Os condutores em si são DERIVADOS dos
 * circuitos, dos comandos de luz e da rede de eletrodutos: nada deles é gravado no arquivo.
 */
export interface ConfigFiacao {
  sobraPct?: number;
  sobraPorCaixaM?: number;
  ocupacaoMaxPct?: number;
  /** Marcas de condutores na planta (traços no eletroduto); ausente ou `true` = mostra, `false` = oculta. */
  marcasNaPlanta?: boolean;
  /** Linhas tracejadas interruptor → luminária na planta elétrica; ausente = desligadas (a letra do comando identifica). */
  linhasDeComandoNaFolha?: boolean;
  cores?: Partial<Record<PapelCondutor, string>>;
}

export interface EscolhaCircuito {
  secaoMm2?: number;
  disjuntorA?: number;
}

/** Dimensionamento básico dos circuitos: tabelas editadas (campo a campo sobre o padrão) e escolhas manuais, por circuito. */
export interface DimensionamentoEletrico {
  tabelas?: Partial<TabelasDimensionamento>;
  escolhas?: Record<Id, EscolhaCircuito>;
  /** Ajustes da fiação (sobra, ocupação máxima, cores); ausente = padrões. */
  fiacao?: ConfigFiacao;
}

/** Rota de fuga desenhada pelo usuário: polilinha em mm no nível; `saidaId` = porta marcada como saída. */
export interface RotaFuga {
  id: Id;
  nivelId: Id;
  nome: string;
  pontos: [number, number][];
  saidaId?: Id;
}
