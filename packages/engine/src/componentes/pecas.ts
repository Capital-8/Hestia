import type { Corpo, Eixo, FacePeca, Familia, InteriorInstanciaQuadro, Lang, MapeamentoTexturaPeca, ModuloQuadro, NivelDetalhe, PapelPeca, Valor } from '@hestia/model';
import type { CorpoResolvido, LigacaoResolvida, SimboloResolvido } from './corposTipos.ts';
import type { DeformadorResolvido, TransformacaoResolvida } from './transformacoesTipos.ts';

/*
 * CONTRATO das peças resolvidas (ADR 0049 §5.1). É a FRONTEIRA com o Rust: só números (metros, arredondados a 1 µm),
 * nada de texto de fórmula. O TEXTO da família é em milímetros; aqui tudo já está em METROS. TypeScript é a referência de
 * correção; o núcleo Rust (fatias C, D e E) recebe estas peças em colunas (ver `colunas.ts`).
 * Eixos locais: X largura, Y profundidade, Z altura. Origem = canto mínimo da caixa de cada peça.
 */

/** Usinagem já resolvida (furo, rasgo ou recorte), em metros no plano da chapa (mesma convenção do `contorno`). */
export interface UsinagemResolvida {
  /** Id da usinagem dentro da peça (`Usinagem.id`). */
  id: string;
  tipo: 'furo' | 'rasgo' | 'recorte';
  /**
   * `a` = face da origem (w = 0); `b` = face oposta (w = espessura); `n`, `s`, `l`, `o` = bordas (norte = maior v, sul = menor v,
   * leste = maior u, oeste = menor u; só furo). Em borda, `u` é a posição ao longo da borda e `v` a distância da face `a` na espessura.
   */
  face: 'a' | 'b' | 'n' | 's' | 'l' | 'o';
  /** Centro (furo) ou canto mínimo (rasgo e recorte) no plano da chapa (m). */
  u: number;
  v: number;
  /** m; 0 quando não se aplica (rasgo e recorte). */
  diametro: number;
  /** m; 0 no furo. */
  largura: number;
  /** m; 0 no furo. */
  comprimento: number;
  /** m; -1 = passante (fura a espessura inteira). */
  profundidade: number;
}

/** Aparência resolvida de uma face (0.2.9): `material` nulo herda o da peça; `giro` orienta a UV de caixa. */
export interface AcabamentoFaceResolvido {
  material: string | null;
  veio: 'a' | 'b' | 'livre' | null;
  giro: 0 | 90 | 180 | 270;
}

/** Peça curva resolvida (0.3.0, etapa E): medidas em METROS e o ângulo em RADIANOS. */
export interface CurvaPecaResolvida {
  /** Raio da linha neutra (m). */
  raio: number;
  /** Ângulo total do arco (rad). */
  angulo: number;
  /** Largura da tira (m). */
  largura: number;
  /** Desenvolvimento do arco: `raio × angulo` (m). */
  arco: number;
  /** Sobra de fita por aresta curva (m); ausente = sobra padrão da lista. */
  sobraFita?: number;
}

export interface PecaResolvida {

  /** Id da peça na família (várias peças repetidas compartilham o id e diferem em `indice`). */
  id: string;
  nome: string;
  /** 1..n quando a peça tem `repetir`; 1 caso contrário. */
  indice: number;
  papel: PapelPeca;
  /** Direção da espessura. */
  eixo: Eixo;
  vazio: boolean;
  /** Canto mínimo da caixa da peça (m). */
  origem: [number, number, number];
  /** As duas medidas no plano da chapa (m): eixo x → [profundidade, altura]; y → [largura, altura]; z → [largura, profundidade]. */
  tamanho: [number, number];
  espessura: number;
  /** Extensão nos eixos X, Y, Z (m): x → [esp, a, b]; y → [a, esp, b]; z → [a, b, esp]. */
  extensao: [number, number, number];
  /** Contorno poligonal no plano da chapa, pares (u, v) em m, anti-horário, origem no canto mínimo; `null` = retângulo `tamanho`. */
  contorno: number[] | null;
  /** Inclinação da chapa em RADIANOS em torno do eixo `u` na borda `v = 0` (ver `Peca.inclinacao`); ausente = reta. */
  inclinacao?: number;
  /** Peça laminada/MDF flexível dobrada em arco (`Peca.curva`); ausente = peça plana. */
  curva?: CurvaPecaResolvida;
  /** Id de material do projeto ou id de chapa já resolvido (valor do parâmetro). Aparência visual da peça. */
  material: string | null;
  /** Chapa de PRODUÇÃO (0.2.9). `null` = peça de material livre, como antes. */
  chapa: string | null;
  /** Aparência por face (0.2.9); face ausente herda `material`. */
  faces?: Partial<Record<FacePeca, AcabamentoFaceResolvido>>;
  /** Escala (metros) e rotação (graus) da textura por peça (0.2.9); ausente = padrão do material. */
  mapeamento?: MapeamentoTexturaPeca;
  fita: { n?: string; s?: string; l?: string; o?: string } | null;
  veio: 'a' | 'b' | 'livre' | null;
  grupo: string | null;
  usinagens: UsinagemResolvida[];
  /** Id do `Aninhado` de que a peça veio (peças da própria família: `null`). */
  deAninhado: string | null;
  /** Níveis de detalhe em que a peça aparece (da `Peca`); ausente = decide o papel. */
  detalhe3d?: NivelDetalhe[];
  /** Pilha de deformadores já resolvida (0.2.9); ausente = sem deformação. */
  deformar?: DeformadorResolvido[];
  /** Cópia de matriz ou espelho (0.2.9); ausente = a peça original, no lugar. */
  transformacao?: TransformacaoResolvida;
}

/** Ferragem resolvida (quantidade já calculada) para a lista de peças e o custo. */
export interface FerragemResolvida {
  id: string;
  nome: string;
  codigo: string | null;
  quantidade: number;
  custo: number | null;
}

export interface ErroResolucao {
  /** Mesmo formato de `Problema.onde` de `validarFamilia`: `peca:x.origem[0]`, `parametro:x.formula`... */
  onde: string;
  mensagem: string;
}

export interface EntradaResolucao {
  /** Tipo a usar; ausente = `tipoPadrao` da família; sem tipo, valem os `padrao` dos parâmetros. */
  tipoId?: string;
  /** Valores que sobrescrevem tipo e padrão (instância ou "Flexionar"); só parâmetros sem fórmula, em mm. */
  valores?: Readonly<Record<string, Valor>>;
  /** Busca famílias por id (para `aninhados`). Ausente = aninhado vira erro. */
  biblioteca?: (id: string) => Familia | undefined;
  /** Interno: profundidade de aninhamento corrente (limite `LIMITE_ANINHAMENTO`). */
  profundidade?: number;
  /** Idioma do projeto (textos padrão das placas); ausente = português. */
  lang?: Lang;
  /** Altura do teto (mm) usada nas hastes da montagem suspensa; ausente = 2800 mm. */
  tetoMm?: number;
  /** Módulos DIN da instância do quadro de distribuição (corpos gerados um por módulo quando mostrarInterior). */
  modulosQuadro?: readonly ModuloQuadro[];
  /** Trilhos, barramentos, pentes e ligações internas da instância do quadro (ficha elet-quadro-trilhos). */
  interiorQuadro?: InteriorInstanciaQuadro;
  /** Corpos 3D do fluxo dos circuitos do quadro (ficha elet-quadro-fluxo), já na geometria local da família. */
  fluxoCorpos?: readonly Corpo[];
}

export interface ResolucaoFamilia {
  pecas: PecaResolvida[];
  /** Ferragens com `quantidade` calculada (inteiro ≥ 0) e `quando` verdadeiro. */
  ferragens: FerragemResolvida[];
  /** Nunca lança: tudo o que deu errado vem aqui e a peça (ou o aninhado) afetada fica de fora. */
  erros: ErroResolucao[];
  /** Valores finais de parâmetros, derivados e planos, em mm (para inspeção, validação e interface). */
  env: Record<string, Valor>;
  /** Categoria da família resolvida (tubulação/eletroduto usam o DN nominal na compatibilidade). */
  categoria?: string;
  /**
   * Nome do tipo resolvido (ex.: "DN 100 x 75"), quando há tipo. A bitola composta do catálogo não tem parâmetro `DN`/`DN2`:
   * as duas medidas nominais vêm do nome do tipo, para a compatibilidade comparar DN com DN.
   */
  tipoNome?: string;
  /**
   * Corpos resolvidos (ficha A7). Opcional só por compatibilidade: `resolverFamilia` sempre preenche; o retorno de "família
   * inexistente" (instancia.ts) ainda não os traz, e o consumidor trata ausente como lista vazia.
   */
  corpos?: CorpoResolvido[];
  /** Ligações resolvidas (ficha A7); mesma nota de `corpos`. */
  ligacoes?: LigacaoResolvida[];
  /** Caixa envolvente dos corpos sólidos, em m; `null` sem corpos. Mesma nota de `corpos`. */
  caixaCorpos?: { min: [number, number, number]; max: [number, number, number] } | null;
  /**
   * Símbolos 2D resolvidos (ficha A7b, D1): primitivos em m e ângulos em rad; lista vazia quando a família não tem símbolos. Os erros
   * de símbolo vão para `erros` com `onde` `simbolos[id]...`.
   */
  simbolos?: SimboloResolvido[];
}

/** Aninhamento máximo (família dentro de família dentro de…); acima disso é erro, nunca recursão infinita. */
export const LIMITE_ANINHAMENTO = 4;
