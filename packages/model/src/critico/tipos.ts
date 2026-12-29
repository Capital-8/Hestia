import type { Polygon, Vec2 } from '@hestia/geom';
import type { Lang } from '../i18n.ts';
import type { Id } from '../types.ts';
import type { AchadoConstrutivo } from './construtivo/tipos.ts';

/** Gravidade de um problema: compromete o uso, a qualidade clara, ou é refinamento. */
export type Severidade = 'grave' | 'importante' | 'observacao';

/** Uso do ambiente, derivado da categoria e do nome. */
export type UsoAmbiente =
  | 'quarto'
  | 'sala'
  | 'jantar'
  | 'cozinha'
  | 'banho'
  | 'lavabo'
  | 'servico'
  | 'despensa'
  | 'closet'
  | 'escritorio'
  | 'circulacao'
  | 'escada'
  | 'garagem'
  | 'varanda'
  | 'outro';

export type ZonaAmbiente = 'social' | 'intima' | 'servico' | 'circulacao' | 'molhada' | 'externa' | 'indefinida';

/** Família (grupo) de regras; também agrupa as notas. */
export type FamiliaRegra = 'dimensoes' | 'luz_ar' | 'privacidade' | 'circulacao' | 'verticais' | 'mobiliario' | 'portas' | 'racionalidade' | 'construtivo';

export const FAMILIAS: readonly FamiliaRegra[] = ['dimensoes', 'luz_ar', 'privacidade', 'circulacao', 'verticais', 'mobiliario', 'portas', 'racionalidade', 'construtivo'];

/** O que há do outro lado de uma parede com abertura. */
export interface LadoAbertura {
  /** `ambiente`: ambiente do projeto; `exterior`: fora da edificação; `espaco`: espaço fechado sem ambiente cadastrado; `nenhum`: sem leitura. */
  tipo: 'ambiente' | 'exterior' | 'espaco' | 'nenhum';
  ambienteId?: Id;
}

export type Orientacao = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export interface AberturaAnalisavel {
  id: Id;
  tipo: 'porta' | 'janela';
  tipoId: Id;
  paredeId: Id;
  pavimentoId: Id;
  /** Centro do vão em planta (m). */
  centro: Vec2;
  /** Tangente da parede (a→b) e normal à esquerda. */
  u: Vec2;
  n: Vec2;
  espessuraParede: number;
  /** Largura e altura nominais do vão (m) e peitoril. */
  largura: number;
  altura: number;
  peitoril: number;
  /** Largura de passagem que a análise usa (a nominal do vão). */
  larguraLivre: number;
  areaVao: number;
  /** Fração do vão que conta como área iluminante (1 janela/vão livre; fração de vidro em porta envidraçada). */
  fatorIluminacao?: number;
  /** Fração do vão que realmente abre para ventilar (0 fixa … 1). */
  fatorVentilacao: number;
  folhas: number;
  /** Vão livre: porta sem folha. */
  vaoLivre: boolean;
  plano: string;
  /** Lado esquerdo (normal +n) e direito de a→b. */
  esquerda: LadoAbertura;
  direita: LadoAbertura;
  /** Dá para o exterior (um dos lados é exterior e o outro é ambiente). */
  paraExterior: boolean;
  /** Ambiente do lado interno quando `paraExterior`. */
  ambienteInterno?: Id;
  /** Normal que sai do ambiente interno em direção ao exterior. */
  normalExterior?: Vec2;
  /** Orientação cardeal da fachada (usa o norte verdadeiro do projeto quando definido). */
  orientacao?: Orientacao;
  /** Lado para onde a folha gira (porta de giro): +n (esquerda) ou −n (direita). Nulo para correr e vão livre. */
  giraPara: 'esquerda' | 'direita' | null;
  /** Ambiente que recebe a folha aberta. */
  ambienteQueRecebeFolha?: Id;
  /** Dobradiça: perto do início (a) ou do fim (b) da parede. */
  dobradica: 'a' | 'b' | null;
  /** Setores aproximados da varredura da folha aberta (um por folha), em planta. */
  varredura?: Vec2[][];
  /** Distância (m) do início da parede (a) ao centro do vão, medida sobre o eixo. */
  offset?: number;
  /** Dobradiça trocada (para o fim da parede) e sentido de abertura trocado, como cadastrados na abertura. */
  flipHand?: boolean;
  flipFacing?: boolean;
}

export interface MovelResumo {
  id: Id;
  origem: 'componente' | 'importado';
  nome: string;
  /** Id da família (componente) ou do asset (importado). */
  familiaId: Id;
  /** Categoria bruta do cadastro (`marcenaria`, `mobiliario`, `loucas`…); vazia no importado. */
  categoriaFamilia: string;
  categoria: CategoriaMovel;
  pavimentoId: Id;
  /** Ambiente que contém o centro do móvel (ou null). */
  ambienteId: Id | null;
  /** Cantos do retângulo ocupado em planta (anti-horário, mundo). */
  retangulo: [Vec2, Vec2, Vec2, Vec2];
  centro: Vec2;
  /** Dimensões locais (x = largura, y = profundidade) em metros. */
  largura: number;
  profundidade: number;
  rotacao: number;
  espelhado: boolean;
  /** Elevação da base sobre o piso do nível e altura (quando conhecidas). */
  z: number;
  altura: number | null;
  /** Direção da frente (unitária) quando o cadastro define (família de componente); nula no importado. */
  frente: Vec2 | null;
  /** Fixado em parede (aéreo, painel, lavatório). */
  naParede: boolean;
  /** `caixa`: caixa local da peça; `parametros`: aproximado por largura × profundidade; `asset`: caixa do arquivo importado. */
  fonteCaixa: 'caixa' | 'parametros' | 'asset';
}

export type CategoriaMovel =
  | 'cama'
  | 'beliche'
  | 'criado_mudo'
  | 'guarda_roupa'
  | 'comoda'
  | 'sofa'
  | 'poltrona'
  | 'mesa_jantar'
  | 'mesa_centro'
  | 'mesa_apoio'
  | 'escrivaninha'
  | 'cadeira'
  | 'banco'
  | 'rack_tv'
  | 'tv'
  | 'estante'
  | 'armario'
  | 'bancada'
  | 'pia'
  | 'fogao_cooktop'
  | 'geladeira'
  | 'maquina_lavar'
  | 'vaso_sanitario'
  | 'lavatorio'
  | 'box'
  | 'luminaria'
  | 'ponto_tecnico'
  | 'outro';

export interface ConexaoAmbientes {
  a: Id;
  /** Outro ambiente, ou `exterior`. */
  b: Id | 'exterior';
  via: 'porta' | 'vao' | 'aberta' | 'escada';
  aberturaId?: Id;
  /** Largura da passagem (m): vão da porta, ou extensão da divisa aberta. */
  largura: number;
  pavimentoId: Id;
}

export interface AdjacenciaAmbientes {
  a: Id;
  b: Id;
  /** Extensão (m) em que as divisas correm lado a lado. */
  compartilhado: number;
  /** Distância entre as faces (espessura da parede; ~0 = sem parede). */
  separacao: number;
}

export interface Ambiente {
  id: Id;
  nome: string;
  numero: string;
  pavimentoId: Id;
  uso: UsoAmbiente;
  zona: ZonaAmbiente;
  /** Ambiente de permanência prolongada (quarto, sala, jantar, escritório, cozinha). */
  permanencia: boolean;
  /** Úmido/hidráulico (banho, lavabo, cozinha, serviço). */
  umido: boolean;
  /** Quarto com banho privativo (ou nome de suíte). */
  suite: boolean;
  /** Quarto principal (o nome diz principal, master ou casal). */
  principal: boolean;
  /** Sem categoria nem nome reconhecível. */
  usoIndefinido: boolean;
  /** Circulação de uso coletivo (hall comum, lobby, núcleo): serve a várias unidades. */
  comum: boolean;
  poligono: Polygon;
  centro: Vec2;
  area: number;
  perimetro: number;
  /** Retângulo mínimo orientado: lado maior e menor (m). */
  comprimento: number;
  largura: number;
  /** Largura útil: menor entre o lado menor do retângulo mínimo e o do retângulo equivalente (mesma área e perímetro). */
  larguraUtil: number;
  proporcao: number;
  peDireito: number;
  aberturaIds: Id[];
  moveisIds: Id[];
  /** Área dos vãos de janela voltados ao exterior (em metros quadrados). */
  areaJanelas: number;
  areaVentilacao: number;
  temJanelaExterior: boolean;
}

/** Extremidade de uma escada: onde se pisa o primeiro degrau (pé) ou se sai do último (chegada). */
export interface PontaEscada {
  /** Meio da linha do espelho extremo. */
  ponto: Vec2;
  /** Direção unitária que se afasta da escada (pé: para trás do primeiro degrau; chegada: para frente do último). */
  fora: Vec2;
  /** Extremos da linha do espelho extremo. */
  risca: [Vec2, Vec2];
}

export interface EscadaResumo {
  id: Id;
  pavimentoBaseId: Id;
  pavimentoTopoId: Id | null;
  /** Ambiente que contém o início da escada e o que recebe o topo (quando identificáveis). */
  ambienteBaseId: Id | null;
  ambienteTopoId: Id | null;
  largura: number;
  nEspelhos: number;
  alturaTotal: number;
  espelho: number;
  piso: number;
  /** 2·espelho + piso. */
  relacao: number;
  /** Pé-direito livre sobre a escada: o modelo não fornece de forma confiável (nulo). */
  peDireitoLivre: number | null;
  /** Caixa envolvente em planta. */
  caixa: { minX: number; minY: number; maxX: number; maxY: number };
  /** Contorno aproximado do lance para desenho. */
  contorno: Vec2[][];
  tipo: 'escada' | 'rampa';
  /** Inclinação (rampa), em m/m. */
  inclinacao?: number;
  /** Pé (no pavimento de base) e chegada (no pavimento de topo); ausentes quando o croqui não tem espelhos. */
  pe?: PontaEscada;
  chegada?: PontaEscada;
  /** Como o furo da laje de cima é feito: `none` = sem furo (sem desnível livre). */
  abertura?: 'headroom' | 'full' | 'none';
  /** Guarda-corpo cadastrado: nos dois lados da escada, ou avulso junto ao furo no pavimento de cima. */
  guardaCorpo?: { esquerdo: boolean; direito: boolean; avulsoNoTopo: boolean };
}

export interface ParedeResumo {
  id: Id;
  a: Vec2;
  b: Vec2;
  sag: number;
  espessura: number;
}

/** Laje do pavimento (contorno externo + furos), usada como apoio de parede do pavimento superior. */
export interface LajeResumo {
  id: Id;
  poligono: Polygon;
}

export interface PavimentoAnalisavel {
  id: Id;
  nome: string;
  elevacao: number;
  indice: number;
  ambientes: Ambiente[];
  aberturas: AberturaAnalisavel[];
  conexoes: ConexaoAmbientes[];
  adjacencias: AdjacenciaAmbientes[];
  escadas: EscadaResumo[];
  moveis: MovelResumo[];
  paredes: ParedeResumo[];
  /** Pilares do pavimento. */
  pilares?: Array<{ id: Id; at: Vec2 }>;
  /** Espaços fechados por paredes sem ambiente cadastrado. */
  vazios?: Array<{ area: number; ponto: Vec2 }>;
  /** Lajes do pavimento (contorno em planta). */
  lajes: LajeResumo[];
  /** Vigas do pavimento (eixo, largura em `espessura` e flecha em `sag`). */
  vigas: ParedeResumo[];
  areaAmbientes: number;
  areaCirculacao: number;
}

export interface PlantaAnalisavel {
  pavimentos: PavimentoAnalisavel[];
  /** Ligações verticais: escada/rampa de um pavimento a outro. */
  ligacoes: Array<{ escadaId: Id; deId: Id; paraId: Id | null; ambienteDe: Id | null; ambientePara: Id | null }>;
  norteDefinido: boolean;
  /** Ambiente de entrada principal (porta exterior do pavimento mais baixo com ambientes), se houver. */
  entradaPrincipal: { aberturaId: Id; ambienteId: Id; pavimentoId: Id } | null;
  /** O que não pôde ser lido (para o relatório). */
  avisos: string[];
  /** Lotes do projeto: contorno anti-horário e, por lado, o papel e o recuo pedido. */
  lotes?: Array<{ id: Id; contorno: Vec2[]; lados: Array<{ papel: string; recuo: number }> }>;
  /** Achados construtivos estruturados (produzidos pelo motor quando a análise construtiva está ligada). */
  construtivo?: readonly AchadoConstrutivo[];
}

/**
 * Correção legível por máquina (para a IA que projeta). `acao` é de um vocabulário fechado; `elementoId` diz em quê agir;
 * `parametros` leva as medidas, em metros (sinal: positivo no sentido a→b da parede, ou ao longo de `direcao`).
 *  - `mover_abertura` { deslocamento }   - `inverter_dobradica` {}   - `inverter_sentido` { alternativa? }
 *  - `trocar_por_porta_de_correr` {}    - `alinhar_parede` { referenciaId, deslocamento, nx, ny }
 *  - `reposicionar_abertura` { deslocamento? }  - `prolongar_parede` { referenciaId, comprimento }
 *  - `apoiar_parede` { deslocamento, nx, ny }    - `ajustar_ao_modulo` { deslocamento }
 *  - `reduzir_largura` { largura }   - `agrupar_eixos` { linhas, ambientes, maximo }
 *  - `redistribuir_area` { excesso, alvo }   (elementoId = ambiente)
 *  - `afastar_obstaculo` { falta, extremo?, nx?, ny?, referenciaId? }  (escada: recuar parede/porta; falta em metros)
 */
export interface SugestaoEstruturada {
  acao: string;
  elementoId?: Id;
  parametros?: Record<string, number | string | boolean>;
}

export interface ProblemaCritico {
  regraId: string;
  familia: FamiliaRegra;
  nivel: Severidade;
  /** Ambientes e elementos envolvidos (ids). */
  ambienteIds: Id[];
  elementoIds: Id[];
  pavimentoId: Id;
  pavimentoNome: string;
  mensagem: string;
  sugestao: string;
  /** Mesma sugestão em campos (ação + medidas), quando a regra sabe a correção exata. */
  sugestaoEstruturada?: SugestaoEstruturada;
  medido?: number;
  recomendado?: number;
  /** Defeito que reprova: a nota não passa deste valor, por melhor que seja o resto. */
  tetoNota?: number;
}

export interface ContextoRegra {
  planta: PlantaAnalisavel;
  perfil: import('./perfis.ts').PerfilCritico;
  /** Idioma das mensagens novas (pt por padrão). */
  lang?: Lang;
}

export interface Regra {
  id: string;
  familia: FamiliaRegra;
  titulo: string;
  nivelPadrao: Severidade;
  /** A regra tem o que verificar neste projeto (ex.: vertical só com 2+ pavimentos)? */
  aplica(ctx: ContextoRegra): boolean;
  verifica(ctx: ContextoRegra): ProblemaCritico[];
}

export interface ResultadoAnalise {
  perfilId: string;
  problemas: ProblemaCritico[];
  notaGeral: number;
  notasPorFamilia: Record<FamiliaRegra, number | null>;
  porPavimento: Array<{ pavimentoId: Id; nome: string; nota: number; grave: number; importante: number; observacao: number }>;
  regrasAplicadas: string[];
}
