import type { Id } from './types.ts';
import type { ModuloQuadro, TipoModuloQuadro, CurvaDisjuntor, FaseModulo } from './quadroModulos.ts';
import type { TrilhoQuadro } from './quadroTipos.ts';
import {
  ALTURA_MODULO_PADRAO_MM,
  LARGURA_MODULO_DIN_MM,
  PROFUNDIDADE_MODULO_MM,
  fileirasQueCabemNaAltura,
  posicoesQueCabemNoTrilho,
} from './quadroCapacidade.ts';
import {
  diametroCaboDoModulo,
  dimensoesModuloPotencia,
  type CamposPotenciaModulo,
  type OpcoesDimensaoPotencia,
} from './moduloDinPotenciaDados.ts';
import {
  dadosComunsDaDisposicao,
  disposicaoDePotencia,
  ehModuloDePotencia,
  ehTipoModuloPotencia,
  type RetanguloPotenciaMm,
} from './moduloDinPotenciaMontagem.ts';

/*
 * Dimensões e disposição física dos módulos DIN nos trilhos do quadro (extraído de quadroModulos.ts para manter o
 * arquivo compartilhado sob o limite de linhas). Todas as medidas em milímetros, valores típicos de mercado
 * (conferir). Reexportado por quadroModulos.ts, que continua sendo a porta pública.
 */

/** Centro do primeiro trilho abaixo do topo do espelho e espaçamento entre trilhos, em mm. CONFERIR. */
export const CENTRO_PRIMEIRO_TRILHO_MM = 70;
export const ESPACAMENTO_TRILHOS_MM = 120;

export interface DimensoesModuloQuadro {
  /** Largura total = polos × 18 mm. */
  larguraMm: number;
  /** Altura instalada: 83 mm (1P/2P/3P), 90 mm (DR/DPS) ou 100 mm (geral). */
  alturaMm: number;
  /** Profundidade instalada: 70 mm. */
  profundidadeMm: number;
}

/** Dimensões do módulo DIN a partir do tipo e dos polos. CONFERIR: valores típicos de mercado. */
export function dimensoesModuloQuadro(tipo: TipoModuloQuadro, polos: number, opcoes: OpcoesDimensaoPotencia = {}): DimensoesModuloQuadro {
  const potencia = dimensoesModuloPotencia(tipo, polos, opcoes);
  if (potencia) return potencia;
  const alturaMm = tipo === 'GERAL' ? 100
    : tipo === 'DR2P' || tipo === 'DR4P' || tipo === 'DPS' || tipo === 'SECCIONADOR' || tipo === 'CONTATOR' ? 90
      : ALTURA_MODULO_PADRAO_MM;
  return { larguraMm: polos * LARGURA_MODULO_DIN_MM, alturaMm, profundidadeMm: PROFUNDIDADE_MODULO_MM };
}

/** Centro vertical (z) do trilho `trilho` (1-based) no quadro de altura A. */
export function centroDoTrilhoQuadro(A: number, trilho: number): number {
  return A - CENTRO_PRIMEIRO_TRILHO_MM - (Math.max(1, trilho) - 1) * ESPACAMENTO_TRILHOS_MM;
}

export interface OpcoesDisposicaoModulos {
  L: number;
  A: number;
  P: number;
  trilhos: number;
  posicoesPorTrilho: number;
  /** Trilhos configuráveis da instância (ficha elet-quadro-trilhos); ausente = comportamento antigo. */
  trilhosConfig?: readonly TrilhoQuadro[];
}

export interface PontoNomeadoQuadro {
  id: string;
  nome: string;
  /** Ponto no sistema local da família, em mm. */
  posicao: [number, number, number];
  /** Sentido para fora do borne, em coordenadas da família. */
  direcao: [number, number, number];
  /** Diâmetro típico do cabo (mm) aceito pelo borne; a caixa moldada tem bornes grandes. Aditivo. */
  diametroCaboMm?: number;
  /** Circuito atribuído ao módulo dono deste borne (preenchido nos bornes inferiores); aditivo. */
  circuitoId?: Id;
}

export interface DisposicaoModuloQuadro extends CamposPotenciaModulo {
  moduloId: Id;
  tipo: TipoModuloQuadro;
  polos: number;
  corrente: number;
  /** Campos aditivos da montagem profissional. */
  circuitoId?: Id;
  circuitosIds?: Id[];
  curva: CurvaDisjuntor;
  ligado: boolean;
  /** `true` quando o estado veio gravado no próprio módulo; ausente = módulo antigo sem `ligado`, vale o parâmetro da instância. */
  ligadoDefinido?: boolean;
  fase?: FaseModulo;
  rotulo?: string;
  /** Posição na lista de módulos do quadro (0-based). */
  ordem: number;
  /** Trilho do módulo (1-based). */
  trilho: number;
  /** Índice do módulo dentro do trilho (0-based, contando módulos, não posições). */
  indice: number;
  /** Posição inicial em módulos DIN no trilho (0-based). */
  slot: number;
  larguraMm: number;
  alturaMm: number;
  profundidadeMm: number;
  xInicioMm: number;
  xCentroMm: number;
  yFrontalMm: number;
  zCentroMm: number;
  /** Borne de entrada (topo) e borne de saída (base) nomeados, no sistema local da família. */
  borneEntrada: PontoNomeadoQuadro;
  borneSaida: PontoNomeadoQuadro;
}

/**
 * Disposição exata dos módulos: preenche cada trilho da esquerda para a direita, com 18 mm por polo e quebra para o
 * trilho seguinte quando o módulo não cabe na posição restante. Devolve também o ponto nomeado do borne inferior de cada
 * módulo (`borneSaida`), para a ligação ao circuito.
 */
export function disporModulosQuadro(modulos: readonly ModuloQuadro[], o: OpcoesDisposicaoModulos): DisposicaoModuloQuadro[] {
  const config = o.trilhosConfig;
  const trilhos = config ? Math.max(1, config.length) : Math.max(1, Math.round(o.trilhos));
  const porTrilho = Math.max(1, Math.round(o.posicoesPorTrilho));
  // Geometria legada de 54 (5×11 em 330 × 680) continua desenhando as 5 fileiras já salvas.
  const legado54 = Math.abs(o.L - 330) < 1e-6 && Math.abs(o.A - 680) < 1e-6 && trilhos === 5 &&
    (config ? config.every((x) => Math.round(x.comprimentoModulos) === 11) : porTrilho === 11);
  const larguraCap = posicoesQueCabemNoTrilho(o.L);
  const maxFileiras = fileirasQueCabemNaAltura(o.A);
  const capDe = (t: number): number => {
    if (legado54) return config ? Math.max(0, Math.round(config[t - 1]?.comprimentoModulos ?? 0)) : porTrilho;
    if (t > maxFileiras) return 0;
    const bruto = config ? Math.max(0, Math.round(config[t - 1]?.comprimentoModulos ?? 0)) : porTrilho;
    return Math.min(bruto, larguraCap);
  };
  const xBaseDe = (t: number): number => {
    const track = config?.[t - 1];
    if (track) return track.recuoEsquerdo;
    return Math.max(0, (o.L - (config ? Math.max(0, ...config.map((x) => Math.round(x.comprimentoModulos))) : porTrilho) * LARGURA_MODULO_DIN_MM) / 2);
  };
  const zCentroDe = (t: number): number => {
    const track = config?.[t - 1];
    return track && Number.isFinite(track.z) ? track.z : centroDoTrilhoQuadro(o.A, t);
  };
  const yFrontalPadrao = Math.max(8, (o.P - PROFUNDIDADE_MODULO_MM) / 2);
  const saida: DisposicaoModuloQuadro[] = [];
  const ocupados = new Set<string>();
  const potenciasOcupadas: RetanguloPotenciaMm[] = [];
  const chave = (t: number, s: number): string => `${t}:${s}`;
  const livre = (t: number, s: number, polos: number): boolean => {
    if (t < 1 || t > trilhos || s < 0 || s + polos > capDe(t)) return false;
    for (let k = 0; k < polos; k++) if (ocupados.has(chave(t, s + k))) return false;
    return true;
  };
  const marcar = (t: number, s: number, polos: number): void => {
    for (let k = 0; k < polos; k++) ocupados.add(chave(t, s + k));
  };
  const procurarLivre = (tInicial: number, sInicial: number, polos: number): { t: number; s: number } | null => {
    const limiteTotal = config ? config.reduce((soma, x) => soma + Math.max(0, Math.round(x.comprimentoModulos)), 0) : trilhos * porTrilho;
    for (let t = tInicial; t <= trilhos; t++) {
      const cap = capDe(t);
      const inicio = t === tInicial ? Math.max(0, sInicial) : 0;
      for (let s = inicio; s + polos <= cap; s++) {
        if (livre(t, s, polos)) return { t, s };
      }
    }
    // Uma varredura de segurança pelas fileiras anteriores (listas antigas com posição explícita fora de ordem).
    if (tInicial > 1) {
      for (let t = 1; t < tInicial; t++) {
        const cap = capDe(t);
        for (let s = 0; s + polos <= cap; s++) if (livre(t, s, polos)) return { t, s };
      }
    }
    void limiteTotal;
    return null;
  };
  let trilho = 1;
  let slot = 0;
  const porTrilhoIndice = new Map<number, number>();
  modulos.forEach((m, ordem) => {
    const dim = dimensoesModuloQuadro(m.tipo, m.polos, m);
    if (ehModuloDePotencia(m.tipo)) {
      saida.push(disposicaoDePotencia(m, dim, o, potenciasOcupadas, ordem));
      return;
    }
    const larguraModulos = Math.max(1, Math.ceil(dim.larguraMm / LARGURA_MODULO_DIN_MM));
    let t: number;
    let s: number;
    if (m.trilho !== undefined && m.slot !== undefined && Number.isInteger(m.trilho) && Number.isInteger(m.slot)) {
      const tAlvo = Math.min(trilhos, Math.max(1, m.trilho));
      const sAlvo = Math.max(0, m.slot);
      if (livre(tAlvo, sAlvo, larguraModulos)) {
        t = tAlvo;
        s = sAlvo;
      } else {
        // Módulo explícito que ultrapassaria o fim do trilho ou colidiria: nunca desenha fora nem sobreposto.
        const achado = procurarLivre(tAlvo, sAlvo, larguraModulos);
        if (!achado) return;
        t = achado.t;
        s = achado.s;
      }
    } else {
      if (slot + larguraModulos > capDe(trilho) && trilho < trilhos) {
        trilho += 1;
        slot = 0;
      }
      if (!livre(trilho, slot, larguraModulos)) {
        const achado = procurarLivre(trilho, slot, larguraModulos);
        if (!achado) return;
        t = achado.t;
        s = achado.s;
      } else {
        t = trilho;
        s = slot;
      }
    }
    marcar(t, s, larguraModulos);
    const indice = porTrilhoIndice.get(t) ?? 0;
    porTrilhoIndice.set(t, indice + 1);
    const xInicioMm = xBaseDe(t) + s * LARGURA_MODULO_DIN_MM;
    const xCentroMm = xInicioMm + dim.larguraMm / 2;
    const zCentroMm = zCentroDe(t);
    const zTopo = zCentroMm + dim.alturaMm / 2;
    const zBase = zCentroMm - dim.alturaMm / 2;
    const yFrontal = ehTipoModuloPotencia(m.tipo) ? Math.max(4, (o.P - dim.profundidadeMm) / 2) : yFrontalPadrao;
    const yCentro = yFrontal + dim.profundidadeMm / 2;
    const diametro = diametroCaboDoModulo(m.tipo, m);
    saida.push({
      ...dadosComunsDaDisposicao(m, ordem),
      ...(m.ligado !== undefined ? { ligadoDefinido: true } : {}),
      trilho: t,
      indice,
      slot: s,
      larguraMm: dim.larguraMm,
      alturaMm: dim.alturaMm,
      profundidadeMm: dim.profundidadeMm,
      xInicioMm,
      xCentroMm,
      yFrontalMm: yFrontal,
      zCentroMm,
      borneEntrada: {
        id: `borne_entrada_${m.id}`,
        nome: `Borne de entrada (topo) do módulo ${m.id}`,
        posicao: [xCentroMm, yCentro, zTopo],
        direcao: [0, 0, 1],
        diametroCaboMm: diametro,
      },
      borneSaida: {
        id: `borne_saida_${m.id}`,
        nome: `Borne de saída (base) do módulo ${m.id}`,
        posicao: [xCentroMm, yCentro, zBase],
        direcao: [0, 0, -1],
        diametroCaboMm: diametro,
        ...((m.circuitoId ?? m.circuitosIds?.[0]) !== undefined ? { circuitoId: (m.circuitoId ?? m.circuitosIds?.[0])! } : {}),
      },
    });
    if (m.trilho === undefined || m.slot === undefined) slot += larguraModulos;
    else { trilho = t; slot = s + larguraModulos; }
  });
  return saida;
}

/** Pontos de saída (borne inferior) nomeados dos módulos, na ordem da disposição. */
export function pontosDeSaidaDosModulos(disposicao: readonly DisposicaoModuloQuadro[]): PontoNomeadoQuadro[] {
  return disposicao.map((d) => d.borneSaida);
}
