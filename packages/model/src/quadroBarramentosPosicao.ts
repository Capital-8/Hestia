import type { Component, Project } from './types.ts';
import {
  ALTURA_BARRAMENTO_PADRAO_MM,
  CORES_BARRAMENTO_QUADRO,
  DISTANCIA_BASE_BARRAMENTO_QUADRO_MM,
  DISTANCIA_BORDA_BARRAMENTO_QUADRO_MM,
  MARGEM_PADRAO_BARRAMENTO_MM,
  PASSO_TERMINAL_BARRAMENTO_MM,
  PROFUNDIDADE_BARRAMENTO_PADRAO_MM,
  ROTULO_DISTRIBUICAO,
  TERMINAIS_BARRAMENTO_MAX,
  TERMINAIS_BARRAMENTO_MIN,
  type BarramentoQuadro,
  type CorBarramentoQuadro,
  type FuncaoBarramentoQuadro,
  type LadoBarramentoQuadro,
  type MontagemBarramentoQuadro,
  type OrientacaoBarramentoQuadro,
  type TrilhoQuadro,
} from './quadroTipos.ts';
import { definicaoMaterialUnico } from './catalogoMateriaisUnico.ts';
import { ALTURA_TIPICA_POR_FILEIRAS_QUADRO_MM } from './quadroCapacidade.ts';
import { dimensoesBasicasDoQuadro, alturaDoTrilhoMm, trilhosDoQuadro } from './quadroTrilhos.ts';
import type { RetanguloQuadro } from './quadroGeometria.ts';

/*
 * Posição e aparência dos barramentos do quadro (ficha elet-quadro-trilhos2): geometria própria por lado (topo, base,
 * lateral esquerda/direita ou livre em x/y mm), orientação automática pelo lado, distância editável à borda/espeho,
 * comprimento derivado dos terminais e material do catálogo único por tipo. Funções puras; medidas típicas (conferir).
 */

export const MATERIAL_BARRAMENTO_POR_TIPO: Readonly<Record<FuncaoBarramentoQuadro, string>> = {
  neutro: 'comp_barramento_neutro_azul_claro',
  terra: 'comp_barramento_terra_verde',
  fase: 'comp_terminal_fase_vermelho',
  faseR: 'comp_terminal_fase_vermelho',
  faseS: 'comp_terminal_fase_branco',
  faseT: 'comp_terminal_fase_marrom',
  ponte: 'comp_cobre_barramento_pente',
  equipotencial: 'comp_cobre_barramento_pente',
  outro: 'comp_latao',
};

/** Mapa cor editável do tipo genérico para material do catálogo único. */
export const MATERIAL_BARRAMENTO_POR_COR: Readonly<Record<CorBarramentoQuadro, string>> = {
  latao: 'comp_latao',
  cobre: 'comp_cobre_barramento_pente',
  azulClaro: 'comp_barramento_neutro_azul_claro',
  verde: 'comp_barramento_terra_verde',
  amarelo: 'comp_barramento_terra_faixa_amarela',
  verdeAmarelo: 'comp_fio_terra_verde_amarelo',
  vermelho: 'comp_terminal_fase_vermelho',
  branco: 'comp_terminal_fase_branco',
  preto: 'comp_terminal_fase_preto',
  marrom: 'comp_terminal_fase_marrom',
  azul: 'comp_terminal_fase_azul',
  cinza: 'comp_aco_zincado_trilho',
};

/** Cores do tipo genérico 'outro' — somente materiais do catálogo único. */
export const MATERIAIS_COR_BARRAMENTO_OUTRO: readonly string[] = [
  'comp_terminal_fase_vermelho',
  'comp_terminal_fase_branco',
  'comp_terminal_fase_preto',
  'comp_terminal_fase_marrom',
  'comp_terminal_fase_azul',
  'comp_barramento_neutro_azul_claro',
  'comp_barramento_terra_verde',
  'comp_cobre_barramento_pente',
  'comp_latao',
];

export function comprimentoDoBarramentoMm(terminais: number): number {
  const n = Math.max(0, Math.round(Number.isFinite(terminais) ? terminais : 0));
  return n * PASSO_TERMINAL_BARRAMENTO_MM;
}

/** Módulos DIN ocupados por um barramento clipado no trilho. */
export function modulosDoBarramentoNoTrilho(terminais: number): number {
  return Math.max(1, Math.ceil(comprimentoDoBarramentoMm(terminais) / 18));
}

export function terminaisValidosDoBarramento(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= TERMINAIS_BARRAMENTO_MIN && n <= TERMINAIS_BARRAMENTO_MAX;
}

export function ehTipoBarramentoValido(t: unknown): t is FuncaoBarramentoQuadro {
  return t === 'neutro' || t === 'terra' || t === 'fase' || t === 'faseR' || t === 'faseS' || t === 'faseT' || t === 'ponte' || t === 'equipotencial' || t === 'outro';
}

export function ehBarramentoDeFase(f: FuncaoBarramentoQuadro): boolean {
  return f === 'fase' || f === 'faseR' || f === 'faseS' || f === 'faseT';
}

export function ehBarramentoPonte(f: FuncaoBarramentoQuadro): boolean {
  return f === 'ponte' || f === 'equipotencial';
}

/** Nome legível do barramento: rótulo, nome alternativo ou id. */
export function nomeDoBarramentoQuadro(b: Pick<BarramentoQuadro, 'rotulo' | 'nome' | 'id'>): string {
  const proprio = typeof b.rotulo === 'string' ? b.rotulo.trim() : '';
  if (proprio !== '') return proprio;
  const alternativo = typeof b.nome === 'string' ? b.nome.trim() : '';
  return alternativo !== '' ? alternativo : b.id;
}

/** Material do catálogo único para o corpo da barra (automático pelo tipo; genérico/ponte aceita cor editável válida). */
export function materialDoBarramento(b: Pick<BarramentoQuadro, 'funcao' | 'corMaterial' | 'cor' | 'rotulo'>): string {
  const aceito = (v: unknown): v is string =>
    typeof v === 'string' && (definicaoMaterialUnico(v) !== undefined || v in MATERIAL_BARRAMENTO_POR_COR || (CORES_BARRAMENTO_QUADRO as readonly string[]).includes(v));
  const porCor = (v: string): string => (definicaoMaterialUnico(v) ? v : MATERIAL_BARRAMENTO_POR_COR[v as CorBarramentoQuadro] ?? MATERIAL_BARRAMENTO_POR_TIPO.outro);
  if (b.funcao === 'outro' || ehBarramentoPonte(b.funcao)) {
    if (aceito(b.corMaterial)) return porCor(b.corMaterial);
    if (typeof b.cor === 'string' && aceito(b.cor)) return porCor(b.cor);
    return MATERIAL_BARRAMENTO_POR_TIPO[b.funcao] ?? MATERIAL_BARRAMENTO_POR_TIPO.outro;
  }
  if (typeof b.corMaterial === 'string' && definicaoMaterialUnico(b.corMaterial)) return b.corMaterial;
  // A barra de distribuição é de cobre, como na janela: não se confunde com um condutor de fase nem com o neutro.
  if (b.rotulo === ROTULO_DISTRIBUICAO && ehBarramentoDeFase(b.funcao)) return 'comp_cobre_barramento_pente';
  return MATERIAL_BARRAMENTO_POR_TIPO[b.funcao] ?? MATERIAL_BARRAMENTO_POR_TIPO.outro;
}

/** Papel do condutor para validações/rotas (ponte e outro são genéricos). */
export function papelDoTipoBarramento(f: FuncaoBarramentoQuadro): 'fase' | 'neutro' | 'terra' {
  if (f === 'neutro') return 'neutro';
  if (f === 'terra') return 'terra';
  if (f === 'ponte' || f === 'equipotencial') return 'terra';
  return 'fase';
}

/** Lado efetivo do barramento, preenchendo a leitura de montagens antigas (lateral/fundo/fase). */
export function normalizarLadoBarramento(valor: unknown): LadoBarramentoQuadro | undefined {
  if (valor === 'lateralEsquerda') return 'esquerda';
  if (valor === 'lateralDireita') return 'direita';
  if (valor === 'topo' || valor === 'base' || valor === 'esquerda' || valor === 'direita' || valor === 'livre') return valor;
  return undefined;
}

export function ladoDoBarramento(b: Pick<BarramentoQuadro, 'lado' | 'montagem' | 'xMm' | 'zMm'> & { posicaoLado?: unknown; ladoAntigo?: unknown }): LadoBarramentoQuadro {
  const direto = normalizarLadoBarramento(b.posicaoLado) ?? normalizarLadoBarramento(b.lado);
  if (direto) return direto;
  if (b.montagem === 'lateral') {
    const antigo = b.ladoAntigo ?? (b as { lado?: unknown }).lado;
    return antigo === 'direita' ? 'direita' : 'esquerda';
  }
  if (b.montagem === 'trilho') return 'livre';
  if (b.xMm !== undefined || b.zMm !== undefined) return 'livre';
  return 'base';
}

/** Orientação efetiva: topo/base horizontais, laterais verticais; livre obedece a escolhida/rotação. */
export function orientacaoDoBarramento(b: Pick<BarramentoQuadro, 'lado' | 'montagem' | 'orientacao' | 'rotacao' | 'xMm' | 'zMm'> & { posicaoLado?: unknown; ladoAntigo?: unknown }): OrientacaoBarramentoQuadro {
  const lado = ladoDoBarramento(b);
  if (b.montagem === 'trilho') return 'horizontal';
  if (lado === 'topo' || lado === 'base') return 'horizontal';
  if (lado === 'esquerda' || lado === 'direita') return 'vertical';
  if (b.orientacao === 'horizontal' || b.orientacao === 'vertical') return b.orientacao;
  return b.rotacao === 90 ? 'vertical' : 'horizontal';
}

export interface InfoBarramentoQuadro {
  barramento: BarramentoQuadro;
  retangulo: RetanguloQuadro;
  /** Comprimento da barra em mm (livre nos três tipos de montagem). */
  comprimentoMm: number;
  /** Eixo em que os terminais se distribuem no plano frontal. */
  eixo: 'x' | 'z';
  xCentroMm: number;
  zCentroMm: number;
  yCentroMm: number;
  larguraMm: number;
  alturaMm: number;
  profundidadeMm: number;
  lado: LadoBarramentoQuadro;
  orientacao: OrientacaoBarramentoQuadro;
  distanciaMm: number;
}

function yDoMontagem(montagem: MontagemBarramentoQuadro, dimP: number, profundidadeMm: number, distanciaEspelho?: number): number {
  if (montagem === 'trilho') return Math.max(6, dimP - 16);
  if (montagem === 'lateral') return Math.max(6, dimP / 2 - profundidadeMm / 2);
  if (typeof distanciaEspelho === 'number' && Number.isFinite(distanciaEspelho) && distanciaEspelho >= 0) {
    return Math.max(profundidadeMm / 2 + 2, dimP - distanciaEspelho - profundidadeMm / 2);
  }
  return Math.max(4, dimP - profundidadeMm - 8);
}

/** Geometria do barramento no plano frontal (mm, sistema local da família). */
export function infoDoBarramento(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  bar: BarramentoQuadro,
  trilhos?: readonly TrilhoQuadro[],
): InfoBarramentoQuadro {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const ts = trilhos ?? trilhosDoQuadro(p, c);
  const alturaMm = Math.max(1, bar.alturaMm ?? ALTURA_BARRAMENTO_PADRAO_MM);
  const profundidadeMm = Math.max(1, bar.profundidadeMm ?? PROFUNDIDADE_BARRAMENTO_PADRAO_MM);
  const comprimentoMm = comprimentoDoBarramentoMm(bar.terminais);
  const lado = ladoDoBarramento(bar);
  const orientacao = orientacaoDoBarramento(bar);
  const distanciaBruta = bar.distanciaMm ?? bar.margemMm;
  const distanciaMm = Number.isFinite(distanciaBruta) && (distanciaBruta as number) >= 0
    ? (distanciaBruta as number)
    : (lado === 'base' || lado === 'topo' ? DISTANCIA_BASE_BARRAMENTO_QUADRO_MM : (bar.margemMm === undefined ? DISTANCIA_BORDA_BARRAMENTO_QUADRO_MM : MARGEM_PADRAO_BARRAMENTO_MM));
  let xCentro = dim.L / 2;
  let zCentro = dim.A / 2;
  let largura = 0;
  let altura = 0;
  let eixo: 'x' | 'z' = orientacao === 'horizontal' ? 'x' : 'z';
  let yCentro = yDoMontagem(bar.montagem, dim.P, profundidadeMm, bar.distanciaEspelhoMm);
  if (bar.montagem === 'trilho') {
    const tr = ts[(bar.trilho ?? 1) - 1];
    const slot = Math.max(0, bar.slot ?? 0);
    const modulos = modulosDoBarramentoNoTrilho(bar.terminais);
    const xInicio = (tr?.recuoEsquerdo ?? 0) + slot * 18;
    xCentro = xInicio + (modulos * 18) / 2;
    zCentro = tr?.z ?? dim.A / 2;
    largura = modulos * 18;
    altura = Math.min(alturaMm, alturaDoTrilhoMm(tr?.tipo));
    eixo = 'x';
    yCentro = yDoMontagem('trilho', dim.P, profundidadeMm, bar.distanciaEspelhoMm);
  } else {
    const extrusaoAltura = orientacao === 'horizontal' ? alturaMm : alturaMm;
    if (lado === 'topo') {
      xCentro = Number.isFinite(bar.xMm) ? (bar.xMm as number) : dim.L / 2;
      zCentro = dim.A - distanciaMm - extrusaoAltura / 2;
      largura = comprimentoMm;
      altura = alturaMm;
      eixo = 'x';
    } else if (lado === 'base') {
      xCentro = Number.isFinite(bar.xMm) ? (bar.xMm as number) : dim.L / 2;
      zCentro = distanciaMm + extrusaoAltura / 2;
      largura = comprimentoMm;
      altura = alturaMm;
      eixo = 'x';
    } else if (lado === 'esquerda') {
      xCentro = distanciaMm + extrusaoAltura / 2;
      zCentro = Number.isFinite(bar.zMm) ? (bar.zMm as number) : dim.A / 2;
      largura = alturaMm;
      altura = comprimentoMm;
      eixo = 'z';
    } else if (lado === 'direita') {
      xCentro = dim.L - distanciaMm - extrusaoAltura / 2;
      zCentro = Number.isFinite(bar.zMm) ? (bar.zMm as number) : dim.A / 2;
      largura = alturaMm;
      altura = comprimentoMm;
      eixo = 'z';
    } else {
      xCentro = Number.isFinite(bar.xMm) ? (bar.xMm as number) : dim.L / 2;
      zCentro = Number.isFinite(bar.zMm) ? (bar.zMm as number) : dim.A / 2;
      if (orientacao === 'vertical') {
        largura = alturaMm;
        altura = comprimentoMm;
        eixo = 'z';
      } else {
        largura = comprimentoMm;
        altura = alturaMm;
        eixo = 'x';
      }
    }
  }
  return {
    barramento: bar,
    retangulo: { x: xCentro - largura / 2, z: zCentro - altura / 2, largura, altura },
    comprimentoMm,
    eixo,
    xCentroMm: xCentro,
    zCentroMm: zCentro,
    yCentroMm: yCentro,
    larguraMm: largura,
    alturaMm: altura,
    profundidadeMm,
    lado,
    orientacao,
    distanciaMm,
  };
}

/** Quantidade de terminais que cabe na metade da largura típica do espelho (valor inicial seguro para N e PE). */
export function terminaisPadraoDoBarramento(L: number): number {
  const largura = Math.max(32, (L - 64) / 2 - 4);
  return Math.max(TERMINAIS_BARRAMENTO_MIN, Math.min(12, Math.floor(largura / PASSO_TERMINAL_BARRAMENTO_MM)));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Barramento padrão para um lado escolhido (usado pelo painel e pela ligação automática). */
export function barramentoPadraoNoLado(
  dim: { L: number; A: number },
  funcao: FuncaoBarramentoQuadro,
  id: string,
  lado: LadoBarramentoQuadro = 'base',
  terminais?: number,
  /** Vão mínimo dos lados de uma barra deitada: cabe o condutor mais grosso entrando nela. */
  margemX: number = FOLGA_LATERAL_DA_BARRA_MM,
): BarramentoQuadro {
  const n = terminais !== undefined
    ? Math.max(TERMINAIS_BARRAMENTO_MIN, Math.min(TERMINAIS_BARRAMENTO_MAX, Math.round(terminais)))
    : terminaisPadraoDoBarramento(dim.L);
  const comprimento = comprimentoDoBarramentoMm(n);
  const altura = ALTURA_BARRAMENTO_PADRAO_MM;
  const base: BarramentoQuadro = {
    id,
    funcao,
    terminais: n,
    montagem: 'fundo',
    lado,
    rotacao: 0,
    rotulo: '',
  };
  if (lado === 'topo' || lado === 'base') {
    const xPadrao = funcao === 'terra' ? dim.L - margemX - comprimento / 2 : margemX + comprimento / 2;
    const x = clamp(xPadrao, margemX + comprimento / 2, Math.max(margemX + comprimento / 2, dim.L - margemX - comprimento / 2));
    const d = lado === 'base' ? DISTANCIA_BASE_BARRAMENTO_QUADRO_MM : DISTANCIA_BORDA_BARRAMENTO_QUADRO_MM;
    return {
      ...base,
      xMm: Math.round(x * 1000) / 1000,
      zMm: lado === 'base' ? d + altura / 2 : dim.A - d - altura / 2,
      distanciaMm: d,
      orientacao: 'horizontal',
    };
  }
  if (lado === 'esquerda' || lado === 'direita') {
    const d = DISTANCIA_BORDA_BARRAMENTO_QUADRO_MM;
    const zPadrao = funcao === 'terra' ? Math.max(d + comprimento / 2, dim.A * 0.25)
      : funcao === 'neutro' ? Math.min(dim.A - d - comprimento / 2, dim.A * 0.75)
        : dim.A / 2;
    return {
      ...base,
      xMm: lado === 'esquerda' ? d + altura / 2 : dim.L - d - altura / 2,
      zMm: clamp(zPadrao, Math.min(d + comprimento / 2, dim.A / 2), Math.max(d + comprimento / 2, dim.A - d - comprimento / 2)),
      distanciaMm: d,
      orientacao: 'vertical',
    };
  }
  return {
    ...base,
    lado: 'livre',
    xMm: funcao === 'terra' ? Math.max(margemX + comprimento / 2, dim.L - margemX - comprimento / 2) : margemX + comprimento / 2,
    zMm: DISTANCIA_BASE_BARRAMENTO_QUADRO_MM + altura / 2,
    distanciaMm: DISTANCIA_BASE_BARRAMENTO_QUADRO_MM,
    orientacao: 'horizontal',
  };
}

/** Folga dos lados da barra deitada: junto da entrada dela ainda cabe o condutor mais grosso, afastado da parede. */
export const FOLGA_LATERAL_DA_BARRA_MM = 22;
/** A folga das barras já gravadas, para continuarem reconhecidas como padrão. */
const FOLGA_LATERAL_ANTERIOR_MM = 16;
/**
 * Distância das barras deitadas até a borda (de cima ou de baixo): o terra depois de um vão livre junto da boca, por
 * onde os condutores chegam às saídas sem se embolar, e o neutro logo depois.
 */
const DISTANCIA_BARRA_DEITADA_MM = { neutro: 68, terra: 48 } as const;
/** Três fileiras ou mais: o dobro de condutores em cada boca; as barras se afastam para os números se escalonarem. */
const DISTANCIA_BARRA_DEITADA_CHEIA_MM = { neutro: 72, terra: 50 } as const;
/** Distâncias que os quadros novos já usaram: a barra assim gravada ainda é a padrão e acompanha a caixa. */
const DISTANCIAS_ANTERIORES = { neutro: 62, terra: 38, neutroCheia: 68, terraCheia: 44 } as const;

export interface DimensoesParaBarramentos {
  L: number;
  A: number;
  modulosDIN?: number;
  trilhos?: number;
  posicoesPorTrilho?: number;
}

/**
 * Barramentos do quadro novo, deitados e da largura toda: o neutro e o terra de cada circuito sobem retos da boca do
 * eletroduto ao terminal que está em cima dela, sem atravessar as fases. Uma ou duas fileiras: um par embaixo, por onde
 * saem todos os circuitos (os corredores laterais ficam livres para as alimentações). Três fileiras ou mais: um par
 * também em cima, para os circuitos da primeira fileira. Sem medida típica para decidir, um neutro e um terra na base.
 */
export function barramentosPadraoNovosDoQuadro(dim: DimensoesParaBarramentos, anteriores = false, folgaAnterior = anteriores): BarramentoQuadro[] {
  const margemX = DISTANCIA_BORDA_BARRAMENTO_QUADRO_MM;
  const base = [
    barramentoPadraoNoLado(dim, 'neutro', 'b1', 'base', undefined, margemX),
    barramentoPadraoNoLado(dim, 'terra', 'b2', 'base', undefined, margemX),
  ];
  const { modulosDIN, trilhos, posicoesPorTrilho } = dim;
  if (modulosDIN === undefined || trilhos === undefined || posicoesPorTrilho === undefined) return base;
  if (dim.A !== ALTURA_TIPICA_POR_FILEIRAS_QUADRO_MM[trilhos]) return base;
  // Barras da largura toda: o neutro e o terra de cada circuito saem do terminal que está em cima da boca dele.
  const n = Math.max(TERMINAIS_BARRAMENTO_MIN, Math.min(TERMINAIS_BARRAMENTO_MAX, Math.floor((dim.L - 2 * (folgaAnterior ? FOLGA_LATERAL_ANTERIOR_MM : FOLGA_LATERAL_DA_BARRA_MM)) / PASSO_TERMINAL_BARRAMENTO_MM)));
  const deitada = (funcao: 'neutro' | 'terra', id: string, lado: 'base' | 'topo'): BarramentoQuadro => {
    const distanciaMm = anteriores
      ? DISTANCIAS_ANTERIORES[trilhos <= 2 ? funcao : (`${funcao}Cheia` as const)]
      : (trilhos <= 2 ? DISTANCIA_BARRA_DEITADA_MM : DISTANCIA_BARRA_DEITADA_CHEIA_MM)[funcao];
    return {
      ...barramentoPadraoNoLado(dim, funcao, id, lado, n),
      // Terra meio terminal ao lado: os fios do neutro passam entre os terminais do terra.
      xMm: dim.L / 2 + (funcao === 'terra' ? PASSO_TERMINAL_BARRAMENTO_MM / 4 : -PASSO_TERMINAL_BARRAMENTO_MM / 4),
      zMm: lado === 'base' ? distanciaMm + ALTURA_BARRAMENTO_PADRAO_MM / 2 : dim.A - distanciaMm - ALTURA_BARRAMENTO_PADRAO_MM / 2,
      distanciaMm,
    };
  };
  if (trilhos <= 2) return [deitada('neutro', 'b1', 'base'), deitada('terra', 'b2', 'base')];
  return [deitada('neutro', 'b1', 'base'), deitada('terra', 'b2', 'base'), deitada('neutro', 'b3', 'topo'), deitada('terra', 'b4', 'topo')];
}

/** Centro (x) de uma barra deitada com folga dos dois lados para o condutor mais grosso entrar sem tocar a parede. */
export function xDaBarraDeitadaDentroDaCaixa(L: number, terminais: number, xMm: number): number {
  const meia = comprimentoDoBarramentoMm(terminais) / 2;
  const minimo = FOLGA_LATERAL_DA_BARRA_MM + meia;
  return Math.max(minimo, Math.min(Math.max(minimo, L - FOLGA_LATERAL_DA_BARRA_MM - meia), xMm));
}

/** As listas que o programa já criou sozinho nesta caixa (distâncias e folgas de hoje e de antes). */
export function barramentosQueJaForamPadrao(dim: DimensoesParaBarramentos): BarramentoQuadro[][] {
  // Inclui o par simples da base, o que nasce quando ainda não se sabe o número de fileiras.
  return [dim, { L: dim.L, A: dim.A }].flatMap((d) => [[false, false], [false, true], [true, false], [true, true]].map(([distancias, folga]) => barramentosPadraoNovosDoQuadro(d, distancias, folga)));
}

/**
 * Conversão dos projetos antigos (sem lista): um neutro e um terra nas posições antigas calculadas da família
 * (largura `max(32, (L − 64)/2 − 4)`, centro x das extremidades e altura z abaixo do último trilho).
 */
export function barramentosPadraoLegado(
  dim: { L: number; A: number; modulosDIN?: number; trilhos?: number },
  trilhosCount?: number,
): BarramentoQuadro[] {
  const barraLargura = Math.max(32, (dim.L - 64) / 2 - 4);
  const n = Math.max(TERMINAIS_BARRAMENTO_MIN, Math.min(12, Math.floor(barraLargura / PASSO_TERMINAL_BARRAMENTO_MM)));
  const trilhos = trilhosCount ?? dim.trilhos ?? Math.max(1, Math.ceil((dim.modulosDIN ?? 12) / 12));
  const z = Math.max(28, (dim.A - 70 - (trilhos - 1) * 120) - 95);
  const xN = 32 + barraLargura / 2;
  const xT = dim.L - 32 - barraLargura / 2;
  return [
    {
      id: 'b1', funcao: 'neutro', terminais: n, montagem: 'fundo', lado: 'livre',
      xMm: xN, zMm: z, rotacao: 0, rotulo: '',
    },
    {
      id: 'b2', funcao: 'terra', terminais: n, montagem: 'fundo', lado: 'livre',
      xMm: xT, zMm: z, rotacao: 0, rotulo: '',
    },
  ];
}

/** Converte o apelido antigo `fase` para `faseR` e devolve o barramento normalizado (idempotente). */
export function normalizarBarramentoParaLeitura(b: BarramentoQuadro): BarramentoQuadro {
  if (!b || typeof b !== 'object') return b;
  let next = b;
  const funcaoBruta = (b as { funcao?: unknown }).funcao;
  if (funcaoBruta === 'fase') next = { ...next, funcao: 'faseR' };
  if (funcaoBruta === 'equipotencial') next = { ...next, funcao: 'ponte' };
  if (next.lado === undefined || normalizarLadoBarramento(next.lado) !== next.lado) {
    const lado = ladoDoBarramento(next);
    next = { ...next, lado };
  }
  if (typeof next.nome === 'string' && (next.rotulo === undefined || next.rotulo.trim() === '') && next.nome.trim() !== '') {
    next = { ...next, rotulo: next.nome };
  }
  return next;
}

/** Lista de barramentos normalizada para leitura (preserva ids, ordem e personalizações). */
export function normalizarBarramentosParaLeitura(lista: readonly BarramentoQuadro[]): { barramentos: BarramentoQuadro[]; mudou: boolean } {
  let mudou = false;
  const barramentos = lista.map((b) => {
    if (!b || typeof b !== 'object') return b;
    const n = normalizarBarramentoParaLeitura(b);
    if (n !== b) mudou = true;
    return n;
  });
  return { barramentos, mudou };
}

/** Converte ids legados de terminais (bar_<id>_t<n>) para o id estável novo (bus_<id>_t<n>). */
export function idDePontoBarramentoAtualizado(id: string): string {
  return id.startsWith('bar_') ? `bus_${id.slice(4)}` : id;
}
