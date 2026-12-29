import type { Expr, NivelDetalhe } from './tipos.ts';
import type { Deformador, Espelho, Matriz } from './transformacoes.ts';

/*
 * CONTRATO dos CORPOS paramétricos (ADR 0061 §D2; especificação completa em docs/familias-parametricas/CONTRATO.md).
 * SÓ tipos e constantes: nada aqui tem lógica. O corpo é o sólido de FORMA CURVA ou de seção qualquer (tubo, curva, cone,
 * perfil laminado, cilindro), ao lado da `Peca` (chapa prismática da marcenaria), que continua igual.
 *
 * Texto em MILÍMETROS e GRAUS (como o resto da família); a resolução devolve metros e radianos (`CorpoResolvido`).
 * Perfil: coordenadas (u, v) no plano do perfil, origem no centro da seção (u = horizontal, v = vertical).
 * Quadro do corpo: `mundoLocal = Rz(rz) · Ry(ry) · Rx(rx) · ponto + origem` (rotações extrínsecas, em graus, ao redor dos
 * eixos da FAMÍLIA). A extrusão cresce em +Z do quadro; a revolução gira em torno do eixo Z do quadro; a varredura segue o
 * caminho dado nas coordenadas do quadro.
 */

export const LIMITES_CORPO = {
  corpos: 256,
  pontosCaminho: 64,
  pontosPoligono: 256,
  segmentosCirculo: 128,
  segmentosCurva: 64,
  secoes: 24,
  furosContorno: 64,
  aberturasGrelha: 3000,
  /** Triângulos por corpo resolvido: acima disso a resolução devolve erro, nunca uma malha gigante. */
  triangulosPorCorpo: 200_000,
} as const;

export type Ponto3 = [Expr, Expr, Expr];
export type Ponto2 = [Expr, Expr];

/** Contorno fechado de desenho livre (perfil `contorno` e grelha). Os pontos são (u, v) em mm. */
export type Laco =
  /** Pontos ligados por curva suave (padrão) ou por retas (`curva: false`); `cantos` lista os índices que ficam vivos. */
  | { tipo: 'pontos'; pontos: Ponto2[]; curva?: boolean; cantos?: number[] }
  | { tipo: 'circulo'; centro?: Ponto2; diametro: Expr; segmentos?: Expr }
  | { tipo: 'retangulo'; centro?: Ponto2; largura: Expr; altura: Expr; raio?: Expr };

/** Uma seção da forma `secoes`: perfil sem furos na posição dada (mm em +Z; com `caminho`, percentual 0..100 do percurso). */
export interface SecaoForma {
  perfil: Perfil;
  posicao: Expr;
  desvio?: Ponto2;
}

export type PadraoGrelha = 'rasgos' | 'aletas' | 'furos' | 'furosAlongados';

/** Seção transversal. Os perfis `oco*`, `anel` e os laminados geram contorno externo + furos. */
export type Perfil =
  | { tipo: 'circulo'; diametro: Expr; segmentos?: Expr }
  /** Contorno livre com curvas suaves e furos internos (recorte por desenho). */
  | { tipo: 'contorno'; externo: Laco; furos?: Laco[] }
  | { tipo: 'anel'; diametroExterno: Expr; diametroInterno: Expr; segmentos?: Expr }
  | { tipo: 'retangulo'; largura: Expr; altura: Expr; raio?: Expr; raioCanto?: Expr; chanfroCanto?: Expr }
  | { tipo: 'retanguloOco'; largura: Expr; altura: Expr; espessura: Expr; raioCanto?: Expr; chanfroCanto?: Expr }
  | { tipo: 'poligono'; pontos: Ponto2[]; raioCanto?: Expr; chanfroCanto?: Expr }
  | { tipo: 'perfilI'; altura: Expr; largura: Expr; almaEsp: Expr; mesaEsp: Expr; raioCanto?: Expr; chanfroCanto?: Expr }
  | { tipo: 'perfilU'; altura: Expr; largura: Expr; almaEsp: Expr; mesaEsp: Expr; raioCanto?: Expr; chanfroCanto?: Expr }
  | { tipo: 'perfilL'; abaA: Expr; abaB: Expr; esp: Expr; raioCanto?: Expr; chanfroCanto?: Expr }
  | { tipo: 'perfilT'; altura: Expr; largura: Expr; almaEsp: Expr; mesaEsp: Expr; raioCanto?: Expr; chanfroCanto?: Expr };

/**
 * Caminho 3D da varredura: polilinha pelos `pontos` (mm, no quadro do corpo). `raios[i]` é o raio de curva (mm) no vértice
 * INTERIOR `i + 1`; ausente ou 0 = canto vivo. O trecho curvo é um arco tangente aos dois segmentos (cotovelo de tubo).
 */
export interface Caminho {
  pontos: Ponto3[];
  raios?: Expr[];
  /** Curva suave passando por todos os pontos (os `raios` não se aplicam). */
  suave?: boolean;
  /**
   * Percurso fechado: o último ponto volta ao primeiro e a varredura não tem tampas (friso, junta em volta). Todos os
   * vértices podem ter curva: depois dos interiores, `raios` continua com o último ponto e, por fim, o primeiro.
   */
  fechado?: boolean;
  /** Segmentos por arco de curva (padrão 12). */
  segmentosPorCurva?: Expr;
}

/** Frações em [0, 1] que delimitam as pontas rígidas da malha importada no estiramento por 27 zonas (F6). */
export interface AncoraMalha {
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  zMin?: number;
  zMax?: number;
}

export type FormaCorpo =
  | { tipo: 'extrusao'; perfil: Perfil; comprimento: Expr; arredondarArestas?: Expr; chanfrarArestas?: Expr }
  /**
   * O perfil fica no plano (u = distância ao eixo, v = altura ao longo do eixo Z). Perfis centrados (todos menos `poligono`) são
   * deslocados para que o menor u seja `afastamento` (mm, padrão 0: encosta no eixo; um círculo com afastamento > 0 vira toro);
   * em `poligono` os u são literais, somados ao `afastamento`. Todo u final ≥ 0. `angulo` em graus (360 = volta inteira).
   */
  | { tipo: 'revolucao'; perfil: Perfil; angulo: Expr; segmentos?: Expr; afastamento?: Expr }
  | { tipo: 'varredura'; perfil: Perfil; caminho: Caminho }
  /** Mesclagem entre dois perfis ao longo de um caminho com curvas (redução curva, joelho com redução, pescoço cônico curvo). */
  | { tipo: 'varreduraMesclada'; perfilA: Perfil; perfilB: Perfil; caminho: Caminho }
  /**
   * Transição por VÁRIAS seções (2 a 24) ao longo de +Z ou de um caminho; os perfis podem ter número de pontos diferente.
   * `suave` (padrão verdadeiro) interpola em curva, sem vinco nas seções. `arredondarInicio`/`arredondarFim` (mm) fecham a
   * ponta em domo, dentro do comprimento.
   */
  | { tipo: 'secoes'; secoes: SecaoForma[]; caminho?: Caminho; suave?: boolean; arredondarInicio?: Expr; arredondarFim?: Expr }
  /**
   * Grelha recortada por um contorno: rasgos, aletas inclinadas ou furos repetidos na área interna à `margem`. A placa vai
   * de z = 0 a `espessura`; `angulo` gira o padrão; `alternado` desencontra as fileiras de furos; `travessas` corta rasgos
   * e aletas; `bordas: 'cortados'` recorta os furos pelo contorno em vez de omitir os que não cabem.
   */
  | {
      tipo: 'grelha';
      contorno: Laco;
      espessura: Expr;
      margem: Expr;
      padrao: PadraoGrelha;
      passo: Expr;
      abertura: Expr;
      passoFileira?: Expr;
      comprimentoFuro?: Expr;
      alternado?: boolean;
      angulo?: Expr;
      inclinacao?: Expr;
      travessas?: Expr;
      larguraTravessa?: Expr;
      bordas?: 'inteiros' | 'cortados';
      arredondarArestas?: Expr;
    }
  /** Mesclagem entre dois perfis ao longo de +Z (redução, cone, transição redondo → retangular). */
  | { tipo: 'transicao'; perfilA: Perfil; perfilB: Perfil; comprimento: Expr; desvio?: Ponto2 }
  /** Malha importada (GLB/glTF/OBJ/SKP) normalizada em [0..dx]×[0..dy]×[0..dz] m com estiramento por zonas (F6). */
  /**
   * Malha EDITÁVEL de polígonos (0.3.0, etapa C): `vertices` x,y,z NORMALIZADOS pelas medidas, `faces` com índices de vértice
   * (anti-horário visto de fora), `vincos` com sharpness por aresta "a-b" e `subdivisao` 0..3 (Catmull-Clark). Ver `malhaEditavel.ts`.
   */
  | {
      tipo: 'malhaEditavel';
      largura: Expr;
      profundidade: Expr;
      altura: Expr;
      vertices: number[];
      faces: number[][];
      vincos?: Record<string, number>;
      /** Material de cada face (mesmo tamanho de `faces`; '' = o do corpo): mesma biblioteca de materiais do corpo. */
      materiais?: string[];
      subdivisao?: number;
    }
  | {
      tipo: 'malha';
      largura: Expr;
      profundidade: Expr;
      altura: Expr;
      posicoes: number[];
      normais?: number[];
      indices: number[];
      dimensaoBase: [number, number, number];
      ancoras?: AncoraMalha;
      origemArquivo?: string;
    };

export type PapelCorpo = 'generico' | 'tubo' | 'conexao' | 'perfil' | 'corpo' | 'estofado' | 'tampa' | 'visor';
export type VistaFamilia = 'planta' | 'corte' | 'elevacao' | '3d';

/** Parâmetros da malha de estofado congelada (mm e fator 0..1). */
export interface GeracaoEstofado {
  largura: Expr;
  profundidade: Expr;
  altura: Expr;
  /** 0 = mais reto/quadrado, 1 = mais fofo/redondo. */
  fofo: Expr;
  segmentos?: Expr;
  /** Costura de topo (groove equatorial) quando verdadeira. */
  costura?: Expr;
  /** Planta retangular (0 = elipse, 1 = quinas vivas); ausente = 0,3. */
  quadrado?: Expr;
  /** Abaulamento do topo; ausente = derivado da fofura. */
  coroa?: Expr;
  /** Malha de travesseiro (retângulo achatado nas bordas, centro estufado); ausente/falso = almofada de caixa. */
  travesseiro?: Expr;
  /** Pano (lençol/cobertura) caído sobre um móvel: topo, quina e queda com dobras; a `altura` é o topo mais a queda. Ausente/falso = almofada. */
  pano?: Expr;
  /** Raio (mm) das quinas do contorno do pano; ausente = 40. */
  panoRaio?: Expr;
  /** Folha de cortina pendurada (pano caído com pregas macias); a `profundidade` é o dobro da amplitude das pregas mais a margem. */
  cortina?: Expr;
  /** Número de pregas da cortina; ausente = 10. */
  pregas?: Expr;
  /** Semente do padrão das dobras da cortina; ausente = 0. */
  semente?: Expr;
}

export interface QuadroCorpo {
  origem: Ponto3;
  /** Graus ao redor de X, Y e Z da família, nesta ordem de leitura `[rx, ry, rz]`. Ausente = sem rotação. */
  rotacao?: Ponto3;
}

export type AlvoTravaCorpo = 'origemX' | 'origemY' | 'origemZ' | 'comprimento' | 'largura' | 'altura';

/** Vínculo de face/origem/medida de um corpo a um plano de referência (cadeado F4). */
export interface TravaCorpo {
  alvo: AlvoTravaCorpo;
  planoId: string;
  deslocamento?: Expr;
}

export interface Corpo {
  id: string;
  nome: string;
  papel: PapelCorpo;
  forma: FormaCorpo;
  quadro: QuadroCorpo;
  /**
   * Receita do estofado congelado (0.2.9): quando presente, `forma` é uma malha gerada por `gerarMalhaEstofado` e o
   * botão "Refazer estofado" reconstrói a malha com estes parâmetros. Ausente = malha comum/importada.
   */
  estofado?: GeracaoEstofado;
  /** Vazio: subtrai dos sólidos (v1: fantasma e aviso; subtração real só na ficha F-CSG). */
  vazio?: boolean;
  /**
   * Vazio que pertence ao VÃO do hospedeiro (parede/forro) e não recorta os sólidos da própria família:
   * define a abertura a ser aberta no hospedeiro, sem custo de CSG no componente.
   */
  vazioHospedeiro?: boolean;
  /** Ids de outros corpos de EXTRUSÃO com perfil oco cujo vão (furo do perfil) é subtraído deste corpo na malha (D2); aditivo, sem bump. */
  furar?: string[];
  /** Id de parâmetro `material` ou id de material do projeto. */
  material?: string;
  repetir?: Expr;
  /** Pilha de deformadores paramétricos (0.2.9); ausente = corpo sem deformação. */
  deformar?: Deformador[];
  /** Matriz paramétrica (0.2.9); substitui `repetir` quando presente. */
  matriz?: Matriz;
  /** Espelho derivado (0.2.9); a cópia é refeita a cada resolução. */
  espelho?: Espelho;
  quando?: Expr;
  detalhe3d?: NivelDetalhe[];
  /** Vistas em que o corpo aparece; ausente = todas. */
  vistas?: VistaFamilia[];
  /** Faces/medidas travadas (cadeado) a planos de referência (F4). */
  travas?: TravaCorpo[];
  grupo?: string;
  /**
   * Variação do veio da textura do material por peça repetida (tábuas coladas): `tabuas` desloca a textura por índice;
   * `cruzado` gira o veio 90° (travessa de topo). Não muda cor nem material.
   */
  variarVeio?: 'tabuas' | 'cruzado';
}
