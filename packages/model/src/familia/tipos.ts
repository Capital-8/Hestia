/*
 * CONTRATO da família de componentes (ADR 0049 §3). SÓ tipos e constantes: nada aqui tem lógica.
 *
 * Unidade: o TEXTO da família (fórmulas, valores, padrões) é sempre em MILÍMETROS (`unidade: 'mm'`), porque é assim que o
 * marceneiro escreve (`L - 2 * esp`, 80, 18). A RESOLUÇÃO (fase E2) devolve metros, arredondados a 1 µm, e é isso que o
 * núcleo numérico (TS hoje, Rust depois) recebe: nunca texto, nunca fórmula. Ângulos em graus no texto, radianos na saída.
 * Eixos locais da família: X = largura (esquerda → direita visto de frente), Y = profundidade (frente → fundo), Z = altura.
 */

import type { FonteDeLuz } from '../fonteDeLuz.ts';
import type { Discipline } from '../planView.ts';
import type { Caixaria } from './tiposCaixaria.ts';
import type { Corpo } from './tiposCorpo.ts';
import type { Ligacao } from './tiposLigacao.ts';
import type { ClasseIfc, DetalheFamilia, Simbolo2D, TabelaFamilia, Verificacao } from './tiposRepresentacao.ts';
import type { Deformador, Espelho, Matriz } from './transformacoes.ts';

export const FAMILIA_FORMATO = 'hestia-familia';
export const FAMILIA_VERSAO = 2;

/** Limites duros (defesa e determinismo). Estourar é erro de validação, nunca laço infinito. */
export const LIMITES = {
  parametros: 256,
  pecas: 512,
  planos: 64,
  aninhados: 64,
  ferragens: 128,
  tipos: 256,
  formula: 512,
  parenteses: 32,
  repeticao: 64,
  nome: 80,
} as const;

export type Valor = number | string | boolean;
export type Expr = string;

export type CategoriaFamilia =
  | 'marcenaria' | 'mobiliario' | 'decoracao' | 'loucas' | 'equipamento' | 'generico' | 'iluminacao'
  // ADR 0061 (aditivo): tubulação, elétrica, HVAC, reservatórios e estrutura metálica.
  | 'tubulacao' | 'conexao_tubo' | 'terminal_hidraulico' | 'reservatorio'
  | 'eletroduto' | 'dispositivo_eletrico' | 'luminaria'
  | 'duto' | 'terminal_ar'
  | 'perfil_estrutural' | 'chapa_estrutural';
export type Hospedagem = 'nivel' | 'parede';
export type OrigemFamilia = 'canto' | 'centro';

/**
 * Fixação da luminária ao teto (só faz sentido em `hospedagem: 'nivel'`): a inserção usa isto para nascer com a peça
 * presa ao forro. Ausente = piso ou parede. `LUMINARIA §4`.
 */
export interface MontagemTeto {
  /** Pendurada (canopla/cabo no teto), sobreposta (topo no teto) ou embutida (aro abaixo do forro). */
  modo: 'pendurada' | 'sobreposta' | 'embutida';
  /** Embutida: espessura (mm) do aro que fica abaixo do forro. Ignorada nas demais. */
  espessuraMm?: number;
}

// ───────────────────────── parâmetros ─────────────────────────

export type TipoParametro = 'comprimento' | 'numero' | 'inteiro' | 'booleano' | 'texto' | 'enum' | 'chapa' | 'material' | 'angulo';
/** `tipo`: vale para todas as instâncias do tipo; `instancia`: cada móvel colocado pode mudar. */
export type Escopo = 'tipo' | 'instancia';

export interface OpcaoParametro {
  valor: string | number;
  rotulo?: string;
  /** Só em `chapa`: espessura nominal em mm (vira `nome.esp` nas fórmulas). Na fase E5 passa a vir do cadastro de chapas. */
  esp?: number;
}

export interface Parametro {
  /** Identificador da fórmula: letra ou `_` seguida de letras, dígitos ou `_`; único na família; diferencia maiúscula. */
  id: string;
  nome: string;
  tipo: TipoParametro;
  escopo: Escopo;
  padrao: Valor;
  min?: number;
  max?: number;
  passo?: number;
  /** `enum` e `chapa`. */
  opcoes?: OpcaoParametro[];
  /** Calculado: o valor vem da fórmula e o campo fica somente leitura. Ausente = valor livre. */
  formula?: Expr;
  grupo?: string;
}

/** Ids que toda família tem, nesta ordem: largura, altura e profundidade (comprimento, escopo `instancia`). */
export const PARAMETROS_PADRAO = ['L', 'A', 'P'] as const;

/** Posição nomeada em um eixo, dada por fórmula. Não há solver: é só um valor calculado que as peças usam pelo id. */
export interface PlanoReferencia {
  id: string;
  nome: string;
  eixo: Eixo;
  posicao: Expr;
  /** Quando verdadeiro, impede mover este plano livremente por arraste na tela. */
  trava?: boolean;
}

/** Cota entre planos de referência (ou entre `'origem'` e um plano), opcionalmente ligada a um parâmetro e travada. */
export interface CotaPlano {
  id: string;
  eixo: Eixo;
  dePlanoId: string;
  atePlanoId: string;
  parametro?: string;
  travada?: boolean;
}

// ───────────────────────── peças ─────────────────────────

export type Eixo = 'x' | 'y' | 'z';

/**
 * Face da peça no sistema local da família (0.2.9): frente (−Y), fundo (+Y), topo (+Z), base (−Z), esq. (−X) e dir. (+X).
 * A chapa é um prisma; as duas faces largas caem no par de faces do eixo da espessura e as bordas nas outras quatro.
 */
export type FacePeca = 'frente' | 'fundo' | 'topo' | 'base' | 'esq' | 'dir';

/** Aparência visual de uma face (0.2.9). Ausente = a aparência da peça inteira. */
export interface AcabamentoFace {
  /** Id de material/aparencia (projeto, acabamento ou parâmetro); ausente = a aparência da peça. */
  material?: string;
  /** Direção do veio nesta face (A ao longo de u, B ao longo de v, livre). */
  veio?: 'a' | 'b' | 'livre';
  /** Giro da textura de caixa nesta face (graus): 0, 90, 180 ou 270. */
  giro?: 0 | 90 | 180 | 270;
}

/**
 * Mapeamento da textura por peça (0.2.9): escala em METROS reais (lado do ladrilho, uniforme: nunca distorce) e rotação
 * em graus (0 = veio horizontal ao longo de u; 90 = vertical). Ausente = a escala/rotação do material da biblioteca.
 */
export interface MapeamentoTexturaPeca {
  /** Lado do ladrilho em metros (> 0). */
  escalaMetros?: number;
  /** Rotação da textura em graus (0 = horizontal, 90 = vertical). */
  rotacaoGraus?: number;
}

/**
 * Função de produção do material no móvel inteiro (0.2.9): externo (estrutura aparente), interno (prateleiras,
 * divisórias e gavetas), frente (portas e frentes de gaveta), fundo e tampo.
 */
export type FuncaoMaterial = 'externo' | 'interno' | 'frente' | 'fundo' | 'tampo';

export type PapelPeca =
  | 'lateral' | 'base' | 'topo' | 'travessa' | 'prateleira' | 'divisoria' | 'fundo' | 'porta' | 'frente_gaveta'
  | 'tampo' | 'rodape' | 'painel' | 'bloco' | 'generica';
export type NivelDetalhe = 'grosso' | 'medio' | 'fino';

/**
 * Contorno no plano da chapa, em (u, v) com origem no canto mínimo. Ausente = retângulo `tamanho[0] × tamanho[1]`.
 * `retangulo.raioCanto` arredonda os quatro cantos (mm, fórmula); `poligono.raios[k]` arredonda o vértice `k`
 * (mm, fórmula; 0/ausente = canto vivo). Os arcos são discretizados na resolução (ver CONTRATO §2.3).
 */
export type Contorno =
  | { tipo: 'retangulo'; raioCanto?: Expr }
  | { tipo: 'poligono'; pontos: Array<[Expr, Expr]>; raios?: Expr[] };

/**
 * Onde a usinagem entra: `a` (face da origem) ou `b` (face oposta) são as faces da chapa; `n`, `s`, `l`, `o` são as BORDAS
 * (norte = lado de maior v, sul = menor v, leste = maior u, oeste = menor u). Em borda só cabe `furo`: `posicao[0]` é a posição
 * AO LONGO da borda e `posicao[1]` é a distância da face `a` ao longo da espessura (o furo entra perpendicular à borda).
 */
export type FaceUsinagem = 'a' | 'b' | 'n' | 's' | 'l' | 'o';
export interface Usinagem {
  id: string;
  tipo: 'furo' | 'rasgo' | 'recorte';
  face: FaceUsinagem;
  /** Centro (furo) ou canto mínimo (rasgo e recorte), em (u, v) do plano da chapa. */
  posicao: [Expr, Expr];
  diametro?: Expr;
  largura?: Expr;
  comprimento?: Expr;
  /** `'passante'` fura a espessura inteira. */
  profundidade: Expr | 'passante';
  quantidade?: Expr;
  quando?: Expr;
}

/**
 * Peça curva (laminada / MDF flexível): tira de chapa dobrada em arco no plano da peça. O comprimento de produção é o
 * desenvolvimento do arco (`raio × ângulo`), a largura é a medida perpendicular ao arco e a espessura continua em
 * `Peca.espessura`. O material é o da própria peça (`chapa`/`material`), cuja biblioteca de materiais pode declarar o
 * raio mínimo de curvatura (`Chapa.raioCurvaturaMm`).
 */
export interface CurvaPeca {
  /** Raio da linha neutra da peça, em mm (fórmula, > 0). */
  raio: Expr;
  /** Ângulo total do arco, em graus (fórmula, 0 < ângulo ≤ 360). */
  angulo: Expr;
  /** Largura da tira, em mm (fórmula, > 0). */
  largura: Expr;
  /** Sobra de fita por aresta curva, em mm (fórmula, ≥ 0); ausente = sobra configurada na lista. */
  sobraFita?: Expr;
}

export interface Peca {
  id: string;
  nome: string;
  papel: PapelPeca;
  /** Direção da espessura. x → tamanho = [profundidade, altura]; y → [largura, altura]; z → [largura, profundidade]. */
  eixo: Eixo;
  /** Canto mínimo da peça no sistema local da família. */
  origem: [Expr, Expr, Expr];
  tamanho: [Expr, Expr];
  espessura: Expr;
  contorno?: Contorno;
  /**
   * Inclinação da chapa em graus (fórmula; -90 a 90), girando em torno da primeira medida do plano (`u`) na borda
   * `v = 0`: o encosto/painel inclina sem sair da base. Ausente = chapa reta.
   */
  inclinacao?: Expr;
  /** Peça laminada/MDF flexível dobrada em arco (0.3.0, etapa E); ausente = chapa plana como antes. */
  curva?: CurvaPeca;
  /** Vazio (Revit): subtrai dos sólidos da família em vez de somar. */
  vazio?: boolean;
  /** Id de parâmetro `material` ou `chapa`, ou id de material do projeto. Aparência visual da peça inteira. */
  material?: string;
  /**
   * Chapa de PRODUÇÃO (0.2.9): id de parâmetro `chapa` (ex.: `corpo`) ou id de chapa do catálogo (ex.: `mdf18`).
   * Ausente = `material`, como sempre foi. Escolher a aparência (`material`/`aparencia`) não muda a chapa.
   */
  chapa?: string;
  /** Aparência visual explícita (0.2.9); ausente = `material` ou, no mínimo, a chapa. */
  aparencia?: string;
  /** Aparência por face (0.2.9). Face ausente = a aparência da peça inteira. */
  faces?: Partial<Record<FacePeca, AcabamentoFace>>;
  /** Escala (metros reais) e rotação da textura por peça (0.2.9); ausente = padrão do material. */
  mapeamento?: MapeamentoTexturaPeca;
  /** Fita de borda por lado do plano da chapa (norte, sul, leste, oeste): id de fita ou 'nenhuma'. */
  fita?: { n?: string; s?: string; l?: string; o?: string };
  veio?: 'a' | 'b' | 'livre';
  /**
   * Id de parâmetro `enum` cujo valor (`a`, `b` ou `livre`) define o veio (0.2.9). Ausente = `veio`.
   * Serve aos geradores, em que a direção do veio é uma opção do móvel; valor inválido cai no `veio` literal.
   */
  veioParametro?: string;
  usinagens?: Usinagem[];
  /** `i` (1..n) e `n` ficam disponíveis nas fórmulas da peça. */
  repetir?: Expr;
  /** Pilha de deformadores paramétricos (0.2.9); ausente = peça sem deformação. */
  deformar?: Deformador[];
  /** Matriz paramétrica (0.2.9); substitui `repetir` quando presente. */
  matriz?: Matriz;
  /** Espelho derivado (0.2.9); a cópia é refeita a cada resolução. */
  espelho?: Espelho;
  /** A peça só existe quando a fórmula é verdadeira. */
  quando?: Expr;
  detalhe3d?: NivelDetalhe[];
  grupo?: string;
}

/** Outra família dentro desta (guarda-roupa de módulos, cozinha). Os `valores` são fórmulas desta família. */
export interface Aninhado {
  id: string;
  nome: string;
  familiaId: string;
  tipoId?: string;
  valores: Record<string, Expr>;
  origem: [Expr, Expr, Expr];
  /** Graus em torno de Z; múltiplos de 90 no v1. */
  rotacao?: Expr;
  repetir?: Expr;
  quando?: Expr;
}

export interface Ferragem {
  id: string;
  nome: string;
  codigo?: string;
  quantidade: Expr;
  custo?: number;
  quando?: Expr;
}

export interface Tipo {
  id: string;
  nome: string;
  codigo?: string;
  descricao?: string;
  /**
   * Qualquer parâmetro sem fórmula. Para escopo `tipo` é o valor do tipo; para `instancia` é o PADRÃO do tipo (cada móvel
   * colocado pode mudar). O que faltar vale o `padrao` do parâmetro.
   */
  valores: Record<string, Valor>;
}

// ───────────────────────── conectores e escolhas (modelagem fluida, F1/F4) ─────────────────────────

/** Face do móvel (sistema local: x = largura, y = profundidade com a FRENTE em y = 0 e o fundo em y = P, z = altura). */
export type LadoConector = 'esquerda' | 'direita' | 'frente' | 'fundo' | 'base' | 'topo';

/** Ponto de encaixe do módulo: onde ele se une a outro, a uma parede ou a uma bancada. Só dados; o encaixe é calculado no motor. */
export interface Conector {
  id: string;
  nome: string;
  lado: LadoConector;
  /** Papel do módulo nessa união: `base`, `aereo`, `torre`, `tampo`, `painel`... (texto livre, comparado com `aceita`). */
  etiqueta: string;
  /** Etiquetas de conectores do OUTRO lado com que este se une; vazio ou ausente = qualquer. */
  aceita?: string[];
  /** Folga (mm, fórmula) deixada entre as faces unidas. */
  folga?: Expr;
}

/**
 * Escolha interna do módulo (porta lisa, vidro, gaveta alta, nicho): o usuário clica na zona e escolhe a opção.
 * `parametro` é o id de um parâmetro `enum`, `booleano` ou `inteiro` da família; as opções vêm do próprio parâmetro.
 * `zona` é o `grupo` das peças onde se clica (`Peca.grupo`).
 */
export interface Escolha {
  id: string;
  nome: string;
  parametro: string;
  zona: string;
}

/**
 * Alça de arrasto de um parâmetro do gerador (0.2.9): o editor mostra uma seta na posição dada (mm, fórmulas) e o
 * arrasto grava o parâmetro com o ganho em unidades por metro. Ausente = família sem alças próprias.
 */
export interface AlcaFamilia {
  id: string;
  parametro: string;
  posicao: [Expr, Expr, Expr];
  eixo: Eixo;
  /** Sentido positivo do arrasto no eixo (padrão 1). */
  sentido?: 1 | -1;
  /** Unidades do parâmetro por metro arrastado (ex.: 1000 mm/m, 180 graus/m). */
  ganho: number;
  passo?: number;
  /** Alça só aparece quando a fórmula é verdadeira (ex.: braço curvo). */
  quando?: Expr;
}

/**
 * Restrição de topo da família por nível (0.2.9, aditivo): a instância pode terminar na altura fixa dela ou num nível de
 * topo (`Component.topLevelId`, ou o imediatamente acima quando ausente) mais uma folga. `parametro` é o id do enum que
 * escolhe o modo; `valorNivel` é a opção que liga o topo ao nível; `alturaParametro` é o parâmetro de altura total (mm)
 * que o motor recalcula para caber do nível base até o topo.
 */
export interface RestricaoTopoFamilia {
  parametro: string;
  valorNivel: string;
  alturaParametro: string;
  /** Parâmetro (mm) com a folga acima do nível de topo; ausente vale `offsetPadraoMm`. */
  offsetParametro?: string;
  /** Folga padrão acima do nível de topo (mm); ausente vale 0. */
  offsetPadraoMm?: number;
}

/**
 * Abertura vertical automática da família (0.2.9, aditivo): o componente fura lajes, pisos, forros e telhados que
 * atravessa, com a seção horizontal do próprio componente na cota do hospedeiro mais a folga. `folgaParametro` é um
 * parâmetro em mm (por lado); ausente vale `folgaMm` (padrão 0). `ativaParametro`/`ativaValor`, quando presentes, só
 * ligam a abertura quando o parâmetro resolve para aquele valor.
 */
export interface AberturaVerticalFamilia {
  folgaParametro?: string;
  folgaMm?: number;
  ativaParametro?: string;
  ativaValor?: Valor;
}

export interface Familia {
  formato: typeof FAMILIA_FORMATO;
  versao: number;
  id: string;
  nome: string;
  categoria: CategoriaFamilia;
  /**
   * Disciplina dos componentes desta família (decisão 0060, adendo 1): uma das cinco das plantas ou o id de uma disciplina do
   * projeto (0.2.9, disciplinas por configuração). Ausente = `arquitetura`, então família e arquivo antigos não mudam; só os
   * componentes a consultam (`disciplineOfElement`). Id que o projeto não declara recua para a disciplina base.
   */
  disciplina?: Discipline;
  descricao?: string;
  unidade: 'mm';
  hospedagem: Hospedagem;
  origem: OrigemFamilia;
  parametros: Parametro[];
  planos: PlanoReferencia[];
  /** Cotas entre planos ligadas opcionalmente a parâmetros e cadeado (F4). */
  cotasPlano?: CotaPlano[];
  pecas: Peca[];
  aninhados: Aninhado[];
  ferragens: Ferragem[];
  /** Pontos de encaixe do módulo (F1); ausente = o módulo usa só a caixa. */
  conectores?: Conector[];
  /** Escolhas internas por clique (F4); ausente = nenhuma. */
  escolhas?: Escolha[];
  /** Fonte de luz artificial da família (`LUMINARIA §2`); ausente = família sem luz, como nos arquivos antigos. */
  luz?: FonteDeLuz;
  /** Como a luminária de teto se apoia no forro; ausente = piso/parede ou família sem luz (`LUMINARIA §4`). */
  montagemTeto?: MontagemTeto;
  /** Árvore paramétrica de caixaria/vãos (opcional; sincronizada com `pecas` e `ferragens`). */
  caixaria?: Caixaria;
  /** Sólidos paramétricos de forma curva ou seção livre (ADR 0061 §D2); ausente = só peças. */
  corpos?: Corpo[];
  /** Alças de arrasto dos parâmetros do gerador (0.2.9); ausente = só as alças globais do móvel. */
  alcas?: AlcaFamilia[];
  /** Quando true, no detalhe médio/fino do 3D os `corpos` substituem visualmente as `pecas` nominais (F7). */
  corposSubstituemPecas3d?: boolean;
  /** Pontos de conexão tipados de MEP e estrutura (ADR 0061 §D3); ausente = nenhum. */
  ligacoes?: Ligacao[];
  /** Símbolos 2D desenhados por vista (ADR 0061 §D4); ausente = só a projeção automática. */
  simbolos?: Simbolo2D[];
  /** Vistas nomeadas da família com cotas ligadas a parâmetros (ADR 0061 §D5). */
  detalhes?: DetalheFamilia[];
  tabelas?: TabelaFamilia[];
  verificacoes?: Verificacao[];
  /** Classe IFC de exportação; ausente = a da categoria (CONTRATO.md §6). */
  ifc?: { classe: ClasseIfc; tipoPredefinido?: string };
  /**
   * Caixa de embutir embutida na própria peça (tomada/interruptor com caixa, ficha elet-caixa-encaixe): `4x2`, `4x4` ou
   * `auto` (4x2 quando L <= 80, 4x4 caso contrário). Ausente = peça sem caixa (fichas antigas continuam como estavam).
   * Campo aditivo, sem bump de SCHEMA_VERSION.
   */
  caixaEmbutida?: '4x2' | '4x4' | 'auto';
  /** Restrição de topo por nível (0.2.9, aditivo); ausente = só a altura fixa da família. */
  restricaoTopo?: RestricaoTopoFamilia;
  /** Abertura vertical automática nos hospedeiros que o componente atravessa (0.2.9, aditivo). */
  aberturaVertical?: AberturaVerticalFamilia;
  tipos: Tipo[];
  tipoPadrao?: string;
  /**
   * Tipo do criador de móveis que originou a família (0.2.9; ex.: `'sofa'`, `'cadeira'`, `'importado'`). Ausente nos
   * arquivos antigos e nas famílias que não vieram da tela "Novo componente". Só decide a aba principal e o painel do
   * editor; não muda a geometria nem a resolução.
   */
  criadorTipo?: string;
}
