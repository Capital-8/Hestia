import type { AncoraMalha, CorSimbolo, DominioLigacao, FluxoLigacao, NivelDetalhe, PapelCorpo, PlanoSimbolo, SecaoLigacao, VistaFamilia, VistaSimbolo } from '@hestia/model';
import type { DeformadorResolvido, TransformacaoResolvida } from './transformacoesTipos.ts';

/*
 * CONTRATO dos corpos e ligações RESOLVIDOS (ADR 0061 §D2/§D3, CONTRATO.md §2.3). É a FRONTEIRA com o Rust, como
 * `PecaResolvida`: só números, em METROS e RADIANOS, nada de texto de fórmula. SÓ tipos.
 */

/** Seção resolvida: contorno externo anti-horário e furos horários, pares (u, v) em m, origem no centro da seção. */
export interface PerfilResolvido {
  externo: number[];
  furos: number[][];
  /** Arredondamento das arestas alarga os furos na tampa (contorno livre e grelha). */
  furosArredondados?: boolean;
}

/** Caminho resolvido: pontos já com as curvas discretizadas (m) e o raio de curva aplicado em cada ponto (0 em reta). */
export interface CaminhoResolvido {
  pontos: number[];
  /** Índice, em `pontos` (trio x,y,z), dos pontos que são vértices originais (para cotas e conexões). */
  vertices: number[];
  /** Percurso fechado (o último ponto repete o primeiro). */
  fechado?: boolean;
}

export type FormaCorpoResolvida =
  | { tipo: 'extrusao'; perfil: PerfilResolvido; comprimento: number; arredondarArestas?: number; chanfrarArestas?: number }
  | {
      tipo: 'revolucao';
      perfil: PerfilResolvido;
      angulo: number;
      segmentos: number;
      /** Afastamento do eixo (m, 0 por padrão); ver `posicionarPerfilRevolucao`. */
      afastamento: number;
      /** true nos perfis centrados (todos menos `poligono`): o menor u passa a ser o afastamento. */
      centradoNoEixo: boolean;
    }
  | { tipo: 'varredura'; perfil: PerfilResolvido; caminho: CaminhoResolvido }
  | { tipo: 'varreduraMesclada'; perfilA: PerfilResolvido; perfilB: PerfilResolvido; caminho: CaminhoResolvido }
  | {
      tipo: 'secoes';
      perfis: PerfilResolvido[];
      /** Posição de cada seção (m), crescente: z, ou distância ao longo do caminho. */
      posicoes: number[];
      desvios: [number, number][];
      caminho?: CaminhoResolvido;
      suave: boolean;
      domoInicio: number;
      domoFim: number;
    }
  /** Grelha de aletas inclinadas (os demais padrões resolvem para extrusão com furos). */
  | {
      tipo: 'aletas';
      moldura: PerfilResolvido;
      /** Pegada de cada lâmina no fundo, mais longa que o contorno: o recorte fica em `limite`. */
      laminas: number[][];
      /** Área onde as lâminas terminam (um pouco dentro da moldura, seguindo o contorno). */
      limite: number[][];
      montantes: number[][];
      espessura: number;
      deslocamento: [number, number];
    }
  | { tipo: 'transicao'; perfilA: PerfilResolvido; perfilB: PerfilResolvido; comprimento: number; desvio: [number, number] }
  | {
      tipo: 'malha';
      largura: number;
      profundidade: number;
      altura: number;
      posicoes: number[];
      normais?: number[];
      indices: number[];
      dimensaoBase: [number, number, number];
      ancoras?: AncoraMalha;
      /** Verdadeiro: `normais` já vêm prontas (malha editável) e não são recalculadas por vértice compartilhado. */
      normaisProntas?: boolean;
      /** Malha gerada no programa (sem UV própria): recebe UV de caixa, para a textura do material aparecer. */
      uvCaixa?: boolean;
      /** Malha editável com material por face: triângulos (índices em `indices`) de cada material; o resolvedor separa em corpos. */
      porMaterial?: Array<{ material: string; indices: number[] }>;
    };

export interface CorpoResolvido {
  id: string;
  nome: string;
  /** 1..n quando o corpo tem `repetir`; 1 caso contrário. */
  indice: number;
  papel: PapelCorpo;
  forma: FormaCorpoResolvida;
  /** Origem (m) e matriz de rotação 3×3 em ordem de linha (9 números) do quadro, já na família. */
  origem: [number, number, number];
  rotacao: number[];
  vazio: boolean;
  /** Vazio declarativo do hospedeiro (abre vão na parede/forro sem recortar o próprio componente). */
  vazioHospedeiro?: boolean;
  /** Ids de corpos de extrusão cujo vão é subtraído deste corpo (D2); ausente = sem subtração. */
  furar?: string[];
  material: string | null;
  detalhe3d: NivelDetalhe[] | null;
  vistas: VistaFamilia[] | null;
  grupo: string | null;
  /** Variação do veio da textura por índice (tábuas) ou veio cruzado; ausente = textura única do material. */
  variarVeio?: 'tabuas' | 'cruzado';
  /** Pilha de deformadores já resolvida (0.2.9); ausente = sem deformação. */
  deformar?: DeformadorResolvido[];
  /** Cópia de matriz ou espelho (0.2.9); ausente = o corpo original, no lugar. */
  transformacao?: TransformacaoResolvida;
}

export interface LigacaoResolvida {
  id: string;
  nome: string;
  dominio: DominioLigacao;
  sistema: string | null;
  secao: SecaoLigacao;
  /** Posição (m) e direção UNITÁRIA para fora, no sistema local da família. */
  posicao: [number, number, number];
  direcao: [number, number, number];
  /** m; 0 quando não se aplica à seção. */
  diametro: number;
  largura: number;
  altura: number;
  fluxo: FluxoLigacao;
  aceita: DominioLigacao[];
  propriedades: Record<string, number>;
  propagaParametro: string | null;
  /** Encaixe físico (P1): profundidade da bolsa em metros; ausente = ligação sem regra de encaixe. */
  encaixe?: { tipo: 'bolsa' | 'ponta'; profundidade: number; aceitaMesmoTipo: boolean };
  /** Ponta flexível (F2): aceita qualquer direção de chegada, sujeita ao raio mínimo de curvatura do tipo de tubulação. */
  flexivel?: boolean;
}

/** Estilo resolvido de um primitivo do desenho do símbolo (espessura em mm de PAPEL e token da paleta). */
export interface EstiloPrimitivoResolvido {
  tracoMm?: number;
  corPaleta?: CorSimbolo;
  camada?: number;
  tracejado?: boolean;
}

/** Primitivo 2D resolvido (CONTRATO §4): coordenadas em METROS no plano do símbolo; ângulos em RADIANOS. */
export type PrimitivoResolvido =
  | ({ tipo: 'linha'; de: [number, number]; ate: [number, number]; tracejado?: boolean } & EstiloPrimitivoResolvido)
  | ({ tipo: 'circulo'; centro: [number, number]; raio: number; tracejado?: boolean } & EstiloPrimitivoResolvido)
  | ({ tipo: 'arco'; centro: [number, number]; raio: number; inicioRad: number; fimRad: number; tracejado?: boolean } & EstiloPrimitivoResolvido)
  | ({ tipo: 'polilinha'; pontos: [number, number][]; fechada: boolean; tracejado?: boolean } & EstiloPrimitivoResolvido)
  | ({ tipo: 'mascara'; pontos: [number, number][]; cor?: string; borda: boolean; tracejado?: boolean; preenchimento?: boolean } & EstiloPrimitivoResolvido)
  | ({ tipo: 'texto'; posicao: [number, number]; texto: string; altura: number } & EstiloPrimitivoResolvido);

/** Símbolo 2D resolvido: só existe quando `quando` é verdadeiro e nenhum primitivo teve erro. */
export interface SimboloResolvido {
  id: string;
  nome: string;
  vistas: VistaSimbolo[];
  plano: PlanoSimbolo;
  detalhe: NivelDetalhe[] | null;
  substituiGeometria: boolean;
  primitivos: PrimitivoResolvido[];
}
