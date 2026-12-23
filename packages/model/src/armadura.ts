/* eslint-disable max-lines -- gerador paramétrico de armaduras, validação e geometria de dobras/ganchos no mesmo módulo. */
/**
 * Modelo de armadura paramétrica (barras de aço) para elementos estruturais nativos.
 *
 * Puro e determinístico: não usa engine/THREE/Rust, não altera o projeto e devolve coordenadas de mundo em metros
 * (X, Y em planta; Z para cima). As regras vivem no TIPO do elemento (`ColumnType.armadura`, `BeamType.armadura`,
 * `FootingType.armadura`, `WallType.armadura`, `SlabType.armadura`, `FloorType.armadura`) e descrevem papel, direção,
 * face, bitola, espaçamento/quantidade, recobrimento, material e zonas.
 *
 * A geração é DIDÁTICA e geométrica, não normativa: representa a barra pelo seu eixo com:
 * - cobrimento pela SUPERFÍCIE da barra (centro = face + cobrimento + raio, ou mais interno quando há estribo/camada);
 * - dobras circulares densificadas (raio da linha do eixo conforme bitola/aço) e ganchos com trecho reto;
 * - estribos fechados com cantos arredondados e gancho de 135° abraçando o longitudinal de canto;
 * - malhas de parede/laje/piso/sapata em camadas empilhadas por bitola (sem sobreposição entre X/Y ou faces);
 * - conectores de parede e arranques de sapata com dobras/ganchos.
 * Ver `docs/plugins/19-estrutura-armaduras.md`.
 */
import {
  arcPointAt,
  arcSample,
  arcTangentAt,
  boxOf,
  dist,
  pointInPolygon,
  pointInRing,
  type Arc,
  type Vec2,
} from '@hestia/geom';
import { negativasComoRegras } from './vigaApoios.ts';
import { faixaEstrutural } from './wallType.ts';
import { comprimentoTranspasseM, pilarAcima } from './pilarContinuidade.ts';
import { COMPRIMENTO_BARRA_PADRAO_MM, EMENDA_PADRAO_DIAMETROS, partirNoComprimentoMaximo, type ZonasDeEmenda } from './emendaBarras.ts';
import { dependenciaDasEmendas, zonasDeEmendaDaViga } from './vigaEmendas.ts';
import { beamArc, beamElevationSpan, beamJustifyOffsets, beamLength, beamPolygon, type Beam, type BeamType } from './beam.ts';
import { columnElevationSpan, type Column, type ColumnType } from './column.ts';
import {
  findPileType,
  footingCenteredRectWorld,
  footingElevationSpan,
  footingLocalToWorld,
  footingPileWorld,
  footingPolygon,
  footingSectionAtZ,
  footingShapeDims,
  pileElevationSpan,
  type Footing,
  type FootingPilePlacement,
  type FootingType,
  type Pile,
  type PileType,
} from './footing.ts';
import {
  levelElevation,
  openingHeight,
  openingSill,
  openingType,
  openingsOfWall,
  wallArc,
  stairBaseZ,
  stairTopZ,
  wallBaseElevation,
  wallHeight,
  wallLength,
} from './queries.ts';
import { slabRiseAt } from './slab.ts';
import { cosSenDirecao, grausDirecaoLaje } from './direcaoLaje.ts';
import {
  isBeam,
  isColumn,
  isFloor,
  isSlab,
  isWall,
  type Element,
  type Floor,
  type FloorType,
  type Project,
  type Slab,
  type SlabType,
  type Stair,
  type StairLanding,
  type StairRun,
  type StairType,
  type Wall,
  type WallType,
} from './types.ts';
import { wallThicknessOf } from './wallType.ts';

export type ArmaduraPapel =
  | 'longitudinal'
  | 'estribo'
  | 'malha'
  | 'borda'
  | 'abertura'
  | 'conector'
  | 'arranque'
  | 'pele'
  | 'estriboVertical'
  | 'diagonalX';
export type ArmaduraDirecao = 'axial' | 'transversal' | 'vertical' | 'horizontal' | 'x' | 'y' | 'normal' | 'diagonalA' | 'diagonalB' | 'diagonalAmbas';
export type ArmaduraFace =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'ambas'
  | 'inferior'
  | 'superior'
  | 'faces'
  | 'cantos'
  | 'lateralA'
  | 'lateralB'
  | 'laterais';

/** Ângulo de gancho aceito nas regras (graus). `0`/`reta` = sem gancho. */
export type ArmaduraGanchoAngulo = 0 | 90 | 135 | 180;
/** Valor de `gancho` aceito em JSON (número em graus ou texto). */
export type ArmaduraGanchoValor = ArmaduraGanchoAngulo | 'reta' | 'nenhum' | 'nenhuma' | '0' | '90' | '135' | '180';
/** Forma didática da barra (defaults por papel; a geometria é sempre derivada do papel + regra). */
export type ArmaduraForma =
  | 'reta'
  | 'estribo'
  | 'fechado'
  | 'fechada'
  | 'aberto'
  | 'aberta'
  | 'u'
  | 'z'
  | 'l'
  | 'malha'
  | 'dobra'
  | 'gancho'
  | 'retangular'
  | 'circular'
  | 'espiral';

/** Trecho ao longo do elemento (m) com espaçamento/quantidade próprios, sobrepondo a regra-mãe. */
export interface ArmaduraZona {
  de?: number;
  ate?: number;
  espacamentoCm?: number;
  quantidade?: number;
}

export type ArmaduraDobraModo = 'auto' | 'ateFaceOposta' | 'fixo';
export const ARMADURA_DOBRA_MODOS: readonly ArmaduraDobraModo[] = ['auto', 'ateFaceOposta', 'fixo'];

/** Regra paramétrica de armadura de um tipo estrutural. */
export interface ArmaduraDef {
  id?: string;
  papel: ArmaduraPapel;
  direcao?: ArmaduraDirecao;
  face?: ArmaduraFace;
  bitolaMm: number;
  espacamentoCm?: number;
  quantidade?: number;
  recobrimentoMm?: number;
  material?: string;
  zonas?: ArmaduraZona[];
  observacao?: string;
  /** Opcional aditivo: ângulo do gancho (0/90/135/180°) ou 'reta'/'nenhum'. Default por papel. */
  gancho?: ArmaduraGanchoValor;
  /** Opcional aditivo: ângulo de gancho na extremidade inicial (pé/topo conforme o elemento); sobrepõe `gancho`. */
  ganchoInicio?: ArmaduraGanchoValor;
  /** Opcional aditivo: ângulo de gancho na extremidade final (topo/fim conforme o elemento); sobrepõe `gancho`. */
  ganchoFim?: ArmaduraGanchoValor;
  /** Opcional aditivo: forma didática desejada (default por papel). */
  forma?: ArmaduraForma;
  /** Opcional aditivo: índice de camada (0 = mais externa) para malhas, longitudinais e vigas/pilares. */
  camada?: number;
  /** Opcional aditivo: folga livre entre camadas (mm) em vigas/pilares; padrão 10 mm. */
  folgaCamadaMm?: number;
  /** Modo do trecho reto do gancho na extremidade inicial: automático (norma), até a face/malha oposta ou fixo. */
  dobraInicioModo?: ArmaduraDobraModo;
  /** Modo do trecho reto do gancho na extremidade final. */
  dobraFimModo?: ArmaduraDobraModo;
  /** Trecho reto fixo do gancho inicial (mm), usado quando `dobraInicioModo === 'fixo'`. */
  dobraInicioMm?: number;
  /** Trecho reto fixo do gancho final (mm), usado quando `dobraFimModo === 'fixo'`. */
  dobraFimMm?: number;
  /** Trecho reto fixo do gancho inicial em múltiplos do diâmetro da barra (alternativa a `dobraInicioMm`). */
  dobraInicioDiametros?: number;
  /** Trecho reto fixo do gancho final em múltiplos do diâmetro da barra (alternativa a `dobraFimMm`). */
  dobraFimDiametros?: number;
  /**
   * Pilar com pilar em cima: as longitudinais sobem acima do nível por este comprimento (mm) e se acomodam à parte
   * (desvio em rampa para dentro) para não ocupar o lugar da armadura do pilar de cima. 0 = sem transpasse. Ausente (e sem
   * `transpasseSuperiorDiametros`) = 40 diâmetros. Sem pilar em cima não tem efeito.
   */
  transpasseSuperiorMm?: number;
  /** Transpasse superior em múltiplos do diâmetro da barra (alternativa a `transpasseSuperiorMm`). */
  transpasseSuperiorDiametros?: number;
  /**
   * Comprimento de barra comprada (mm): barra aberta mais longa sai dividida e emendada por transpasse. Ausente = 12 m;
   * 0 = não dividir. Não vale para estribos nem grampos.
   */
  comprimentoMaximoMm?: number;
  /** Transpasse da emenda das barras divididas, em diâmetros. Ausente = 40. */
  emendaDiametros?: number;
  /** Arranque de sapata: nível de destino do topo do arranque (elevação do nível + deslocamento). */
  arranqueNivelId?: string;
  /** Arranque de sapata: deslocamento vertical somado à elevação de `arranqueNivelId` (m). */
  arranqueDeslocamentoM?: number;
  /** Arranque de sapata: altura fixa acima do topo da sapata (alternativa a `arranqueNivelId`). */
  arranqueAlturaM?: number;
  /**
   * Arranque de sapata: gera uma barra para cada longitudinal vertical do pilar associado, com a mesma bitola, aço,
   * cobrimento e posição (ignora bitola/quantidade/espaçamento/próprios do arranque; término e gancho continuam da regra).
   */
  arranqueIgualPilar?: boolean;
  /**
   * Estaca (longitudinal em bloco sob estaca): altura personalizada do topo da barra acima da face inferior do bloco
   * (m). Ausente = até o topo do bloco descontado o recobrimento/raio. Máximo prático = topo do bloco menos
   * recobrimento (o gerador limita/avisa se exceder).
   */
  estacaAlturaM?: number;
  /**
   * Viga, longitudinal: trecho parcial ao longo do vão. `inicioParcial`/`fimParcial` são fração do vão (0..1) quando
   * `unidadeParcial` é 'fracao' (padrão) ou distância em metros a partir do apoio inicial quando 'distancia'. Ausentes
   * os dois = barra de ponta a ponta (vão inteiro).
   */
  inicioParcial?: number;
  fimParcial?: number;
  unidadeParcial?: 'fracao' | 'distancia';
}

export const ARMADURA_LIMITS = {
  /** Máximo de regras por tipo. */
  maxRegras: 32,
  /** Máximo de zonas por regra. */
  maxZonas: 20,
  bitolaMinMm: 4,
  bitolaMaxMm: 40,
  espacamentoMinCm: 5,
  espacamentoMaxCm: 50,
  recobrimentoMinMm: 10,
  recobrimentoMaxMm: 100,
  quantidadeMax: 1000,
  /** Máximo de camadas explícitas por regra (índice 0..camadaMax). */
  camadaMax: 50,
  folgaCamadaMinMm: 0,
  folgaCamadaMaxMm: 200,
  dobraFixaMinMm: 0,
  dobraFixaMaxMm: 100000,
  dobraFixaMaxDiametros: 1000,
  /** Teto de barras geradas por elemento (proteção contra regras patológicas). */
  maxBarrasPorRegra: 5000,
  densidadeAcoKgM3: 7850,
} as const;

export const ARMADURA_PADROES = {
  recobrimentoMm: 25,
  material: 'CA-50',
  /** Gancho padrão de estribos (graus). */
  ganchoEstriboGraus: 135,
  /** Estribo circular (pilar redondo e estaca): 90° para dentro, as duas pontas paralelas, uma de cada lado da barra. */
  ganchoEstriboCircularGraus: 90,
  /** Gancho padrão de bordas/aberturas/conectores/arranques (graus). */
  ganchoBordaGraus: 90,
} as const;

/**
 * Constantes didáticas de dobra/gancho (regra simplificada).
 * `fatorPino` é o diâmetro interno do pino (mandril) em múltiplos de Ø; o raio da LINHA DO EIXO é
 * `(fatorPino + 1) × Ø / 2` (pino 4Ø → eixo 2,5Ø). `fatorReto` é o trecho reto do gancho em múltiplos de Ø, nunca
 * menor que `retoMinimoMm` (vale para todo gancho, inclusive o de comprimento fixo digitado).
 */
export const ARMADURA_DOBRAS = {
  pinos: {
    ca50Ate20: 4,
    ca50Acima20: 5,
    ca60Ate20: 5,
    ca60Acima20: 6,
    outros: 4,
  },
  /** Trecho reto mínimo do gancho por ângulo (múltiplos de Ø). 180° documentado como 10Ø. */
  fatorReto: { 90: 10, 135: 5, 180: 10 } as Record<number, number>,
  /** Menor ponta reta de um gancho (mm). */
  retoMinimoMm: 50,
  /** Segmentos por arco (4–8 pontos/segmentos por arco de 90/135/180°). */
  segmentosArco: { 90: 4, 135: 6, 180: 8 } as Record<number, number>,
} as const;

const PAPEIS: readonly ArmaduraPapel[] = [
  'longitudinal', 'estribo', 'malha', 'borda', 'abertura', 'conector', 'arranque', 'pele',
  'estriboVertical', 'diagonalX',
];
const DIRECOES: readonly ArmaduraDirecao[] = ['axial', 'transversal', 'vertical', 'horizontal', 'x', 'y', 'normal', 'diagonalA', 'diagonalB', 'diagonalAmbas'];
const FACES: readonly ArmaduraFace[] = ['A', 'B', 'C', 'D', 'ambas', 'inferior', 'superior', 'faces', 'cantos', 'lateralA', 'lateralB', 'laterais'];
const UNIDADES_PARCIAL: readonly ('fracao' | 'distancia')[] = ['fracao', 'distancia'];
const FORMAS: readonly ArmaduraForma[] = ['reta', 'estribo', 'fechado', 'fechada', 'aberto', 'aberta', 'u', 'z', 'l', 'malha', 'dobra', 'gancho', 'retangular', 'circular', 'espiral'];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const inSet = <T extends string>(v: unknown, set: readonly T[]): v is T => typeof v === 'string' && (set as readonly string[]).includes(v);
const msg = (contexto: string, texto: string): string => `${contexto}: ${texto}`;

/** Converte `gancho` em ângulo (0/90/135/180). Retorna `null` quando o valor é inválido. */
function parseGancho(v: unknown): ArmaduraGanchoAngulo | null {
  if (isNum(v)) return v === 0 || v === 90 || v === 135 || v === 180 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase().replace(/°|graus?$/g, '');
  if (t === '' || t === 'reta' || t === 'nenhum' || t === 'nenhuma') return 0;
  if (t === '0' || t === '90' || t === '135' || t === '180') return Number(t) as ArmaduraGanchoAngulo;
  return null;
}

/** Normaliza o gancho da regra; ausente/`undefined` usa `padrao`. */
function anguloGancho(v: unknown, padrao: number): ArmaduraGanchoAngulo {
  if (v === undefined || v === null) return parseGancho(padrao) ?? 0;
  return parseGancho(v) ?? (parseGancho(padrao) ?? 0);
}

/**
 * Ângulo de gancho efetivo de uma extremidade: `ganchoInicio ?? gancho ?? padrao` (início) ou
 * `ganchoFim ?? gancho ?? padrao` (fim). `0`/`'reta'` explícitos resultam em sem gancho.
 */
function ganchoEfetivo(regra: ArmaduraDef, ponta: 'inicio' | 'fim', padrao: number): ArmaduraGanchoAngulo {
  const especifico = ponta === 'inicio' ? regra.ganchoInicio : regra.ganchoFim;
  const valor = especifico !== undefined && especifico !== null ? especifico : regra.gancho;
  return anguloGancho(valor, padrao);
}

/** Modo de dobra efetivo da ponta (`auto` quando ausente). */
function modoDobra(regra: ArmaduraDef, ponta: 'inicio' | 'fim'): ArmaduraDobraModo {
  const valor = ponta === 'inicio' ? regra.dobraInicioModo : regra.dobraFimModo;
  return valor === 'ateFaceOposta' || valor === 'fixo' ? valor : 'auto';
}

/** Comprimento fixo configurado para o trecho reto do gancho (m), ou `null` quando não informado/inválido. */
function retoFixoGanchoM(regra: ArmaduraDef, ponta: 'inicio' | 'fim'): number | null {
  const mm = ponta === 'inicio' ? regra.dobraInicioMm : regra.dobraFimMm;
  const diam = ponta === 'inicio' ? regra.dobraInicioDiametros : regra.dobraFimDiametros;
  if (typeof mm === 'number' && Number.isFinite(mm) && mm >= 0) return mm / 1000;
  if (typeof diam === 'number' && Number.isFinite(diam) && diam >= 0) return (diam * regra.bitolaMm) / 1000;
  return null;
}

/** Metadados geométricos de um gancho para a bitola/material da regra (ângulo 0 => nada). */
function parametrosGancho(regra: ArmaduraDef, angulo: ArmaduraGanchoAngulo, ponta?: 'inicio' | 'fim'): {
  angulo: ArmaduraGanchoAngulo;
  raio: number;
  reto: number;
  modo: ArmaduraDobraModo;
} {
  if (!(angulo > 0)) return { angulo: 0, raio: 0, reto: 0, modo: 'auto' };
  const modo = ponta ? modoDobra(regra, ponta) : 'auto';
  const auto = comprimentoRetoGanchoM(regra.bitolaMm, angulo);
  const fixo = ponta && modo === 'fixo' ? retoFixoGanchoM(regra, ponta) : null;
  return {
    angulo,
    raio: raioDobraCentroM(regra.bitolaMm, materialOf(regra)),
    reto: fixo !== null ? Math.max(fixo, ARMADURA_DOBRAS.retoMinimoMm / 1000) : auto,
    modo,
  };
}

/** Valida uma lista de regras de armadura. Devolve mensagens legíveis (vazio = válido). Nunca lança. */
export function validarArmadura(lista: unknown, contexto = 'armadura'): string[] {
  const issues: string[] = [];
  if (lista === undefined || lista === null) return issues;
  if (!Array.isArray(lista)) return [msg(contexto, 'deve ser uma lista de regras.')];
  if (lista.length > ARMADURA_LIMITS.maxRegras) {
    issues.push(msg(contexto, `tem ${lista.length} regras; o máximo é ${ARMADURA_LIMITS.maxRegras}.`));
  }
  lista.forEach((raw, i) => {
    const p = `regra ${i + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      issues.push(msg(contexto, `${p}: deve ser um objeto.`));
      return;
    }
    const r = raw as Record<string, unknown>;
    if (!inSet(r.papel, PAPEIS)) issues.push(msg(contexto, `${p}: papel inválido (use ${PAPEIS.join(', ')}).`));
    if (r.direcao !== undefined && !inSet(r.direcao, DIRECOES)) issues.push(msg(contexto, `${p}: direção inválida.`));
    if (r.face !== undefined && !inSet(r.face, FACES)) issues.push(msg(contexto, `${p}: face inválida.`));
    if (!isNum(r.bitolaMm) || r.bitolaMm < ARMADURA_LIMITS.bitolaMinMm || r.bitolaMm > ARMADURA_LIMITS.bitolaMaxMm) {
      issues.push(msg(contexto, `${p}: bitolaMm deve estar entre ${ARMADURA_LIMITS.bitolaMinMm} e ${ARMADURA_LIMITS.bitolaMaxMm} mm.`));
    }
    const checkEspacamento = (v: unknown, alvo: string): void => {
      if (!isNum(v) || v < ARMADURA_LIMITS.espacamentoMinCm || v > ARMADURA_LIMITS.espacamentoMaxCm) {
        issues.push(msg(contexto, `${alvo}: espacamentoCm deve estar entre ${ARMADURA_LIMITS.espacamentoMinCm} e ${ARMADURA_LIMITS.espacamentoMaxCm} cm.`));
      }
    };
    const checkQuantidade = (v: unknown, alvo: string): void => {
      if (!isNum(v) || !Number.isInteger(v) || v < 1 || v > ARMADURA_LIMITS.quantidadeMax) {
        issues.push(msg(contexto, `${alvo}: quantidade deve ser inteira entre 1 e ${ARMADURA_LIMITS.quantidadeMax}.`));
      }
    };
    if (r.espacamentoCm !== undefined) checkEspacamento(r.espacamentoCm, p);
    if (r.quantidade !== undefined) checkQuantidade(r.quantidade, p);
    if (r.recobrimentoMm !== undefined) {
      if (!isNum(r.recobrimentoMm) || r.recobrimentoMm < ARMADURA_LIMITS.recobrimentoMinMm || r.recobrimentoMm > ARMADURA_LIMITS.recobrimentoMaxMm) {
        issues.push(msg(contexto, `${p}: recobrimentoMm deve estar entre ${ARMADURA_LIMITS.recobrimentoMinMm} e ${ARMADURA_LIMITS.recobrimentoMaxMm} mm.`));
      }
    }
    if (r.material !== undefined && (typeof r.material !== 'string' || r.material.trim() === '' || r.material.length > 80)) {
      issues.push(msg(contexto, `${p}: material inválido.`));
    }
    if (r.observacao !== undefined && typeof r.observacao !== 'string') issues.push(msg(contexto, `${p}: observacao deve ser texto.`));
    if (r.id !== undefined && (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 100)) {
      issues.push(msg(contexto, `${p}: id inválido.`));
    }
    if (r.gancho !== undefined && parseGancho(r.gancho) === null) {
      issues.push(msg(contexto, `${p}: gancho inválido (use 0, 90, 135, 180 ou 'reta').`));
    }
    if (r.ganchoInicio !== undefined && parseGancho(r.ganchoInicio) === null) {
      issues.push(msg(contexto, `${p}: ganchoInicio inválido (use 0, 90, 135, 180 ou 'reta').`));
    }
    if (r.ganchoFim !== undefined && parseGancho(r.ganchoFim) === null) {
      issues.push(msg(contexto, `${p}: ganchoFim inválido (use 0, 90, 135, 180 ou 'reta').`));
    }
    const validarDobra = (ponta: 'inicio' | 'fim'): void => {
      const modoKey = ponta === 'inicio' ? 'dobraInicioModo' : 'dobraFimModo';
      const mmKey = ponta === 'inicio' ? 'dobraInicioMm' : 'dobraFimMm';
      const diamKey = ponta === 'inicio' ? 'dobraInicioDiametros' : 'dobraFimDiametros';
      const modo = r[modoKey];
      const mm = r[mmKey];
      const diam = r[diamKey];
      if (modo !== undefined && !inSet(modo, ARMADURA_DOBRA_MODOS)) {
        issues.push(msg(contexto, `${p}: ${modoKey} inválido (use auto, ateFaceOposta ou fixo).`));
      }
      if (mm !== undefined && (!isNum(mm) || mm < ARMADURA_LIMITS.dobraFixaMinMm || mm > ARMADURA_LIMITS.dobraFixaMaxMm)) {
        issues.push(msg(contexto, `${p}: ${mmKey} deve estar entre ${ARMADURA_LIMITS.dobraFixaMinMm} e ${ARMADURA_LIMITS.dobraFixaMaxMm} mm.`));
      }
      if (diam !== undefined && (!isNum(diam) || diam < 0 || diam > ARMADURA_LIMITS.dobraFixaMaxDiametros)) {
        issues.push(msg(contexto, `${p}: ${diamKey} deve estar entre 0 e ${ARMADURA_LIMITS.dobraFixaMaxDiametros} diâmetros.`));
      }
      if (modo === 'fixo') {
        if ((mm === undefined) === (diam === undefined)) {
          issues.push(msg(contexto, `${p}: modo fixo da dobra (${ponta}) exige informar ${mmKey} ou ${diamKey} (apenas um).`));
        }
        const especifico = r[ponta === 'inicio' ? 'ganchoInicio' : 'ganchoFim'];
        const valorAng = especifico !== undefined && especifico !== null ? especifico : r.gancho;
        if ((parseGancho(valorAng) ?? 0) === 0) {
          issues.push(msg(contexto, `${p}: dobra fixa (${ponta}) exige gancho com ângulo maior que 0.`));
        }
      } else {
        if (mm !== undefined || diam !== undefined) {
          issues.push(msg(contexto, `${p}: ${mmKey}/${diamKey} só podem ser definidos com ${modoKey} = fixo.`));
        }
        if (modo === 'ateFaceOposta') {
          const especifico = r[ponta === 'inicio' ? 'ganchoInicio' : 'ganchoFim'];
          const valorAng = especifico !== undefined && especifico !== null ? especifico : r.gancho;
          if ((parseGancho(valorAng) ?? 0) === 0) {
            issues.push(msg(contexto, `${p}: dobra até a face oposta (${ponta}) exige gancho com ângulo maior que 0.`));
          }
        }
      }
    };
    validarDobra('inicio');
    validarDobra('fim');
    if (r.forma !== undefined && !inSet(r.forma, FORMAS)) {
      issues.push(msg(contexto, `${p}: forma inválida (use ${FORMAS.join(', ')}).`));
    }
    if (r.camada !== undefined) {
      if (!isNum(r.camada) || !Number.isInteger(r.camada) || r.camada < 0 || r.camada > ARMADURA_LIMITS.camadaMax) {
        issues.push(msg(contexto, `${p}: camada deve ser inteira entre 0 e ${ARMADURA_LIMITS.camadaMax}.`));
      }
    }
    if (r.folgaCamadaMm !== undefined) {
      if (!isNum(r.folgaCamadaMm) || r.folgaCamadaMm < ARMADURA_LIMITS.folgaCamadaMinMm || r.folgaCamadaMm > ARMADURA_LIMITS.folgaCamadaMaxMm) {
        issues.push(msg(contexto, `${p}: folgaCamadaMm deve estar entre ${ARMADURA_LIMITS.folgaCamadaMinMm} e ${ARMADURA_LIMITS.folgaCamadaMaxMm} mm.`));
      }
    }
    if (r.arranqueNivelId !== undefined && (typeof r.arranqueNivelId !== 'string' || r.arranqueNivelId.trim() === '' || r.arranqueNivelId.length > 100)) {
      issues.push(msg(contexto, `${p}: arranqueNivelId inválido.`));
    }
    if (r.transpasseSuperiorMm !== undefined && (!isNum(r.transpasseSuperiorMm) || r.transpasseSuperiorMm < 0 || r.transpasseSuperiorMm > 5000)) {
      issues.push(msg(contexto, `${p}: transpasseSuperiorMm deve estar entre 0 e 5000 mm.`));
    }
    if (r.transpasseSuperiorDiametros !== undefined && (!isNum(r.transpasseSuperiorDiametros) || r.transpasseSuperiorDiametros < 0 || r.transpasseSuperiorDiametros > 100)) {
      issues.push(msg(contexto, `${p}: transpasseSuperiorDiametros deve estar entre 0 e 100.`));
    }
    if (r.comprimentoMaximoMm !== undefined && (!isNum(r.comprimentoMaximoMm) || (r.comprimentoMaximoMm !== 0 && (r.comprimentoMaximoMm < 3000 || r.comprimentoMaximoMm > 30000)))) {
      issues.push(msg(contexto, `${p}: comprimentoMaximoMm deve ser 0 ou estar entre 3000 e 30000 mm.`));
    }
    if (r.emendaDiametros !== undefined && (!isNum(r.emendaDiametros) || r.emendaDiametros < 0 || r.emendaDiametros > 100)) {
      issues.push(msg(contexto, `${p}: emendaDiametros deve estar entre 0 e 100.`));
    }
    if (r.arranqueDeslocamentoM !== undefined && (!isNum(r.arranqueDeslocamentoM) || r.arranqueDeslocamentoM < -1000 || r.arranqueDeslocamentoM > 1000)) {
      issues.push(msg(contexto, `${p}: arranqueDeslocamentoM deve estar entre -1000 e 1000 m.`));
    }
    if (r.arranqueAlturaM !== undefined && (!isNum(r.arranqueAlturaM) || r.arranqueAlturaM < 0 || r.arranqueAlturaM > 1000)) {
      issues.push(msg(contexto, `${p}: arranqueAlturaM deve estar entre 0 e 1000 m.`));
    }
    if (r.estacaAlturaM !== undefined && (!isNum(r.estacaAlturaM) || r.estacaAlturaM < 0 || r.estacaAlturaM > 1000)) {
      issues.push(msg(contexto, `${p}: estacaAlturaM deve estar entre 0 e 1000 m.`));
    }
    if (r.unidadeParcial !== undefined && !inSet(r.unidadeParcial, UNIDADES_PARCIAL)) {
      issues.push(msg(contexto, `${p}: unidadeParcial inválida (use fracao ou distancia).`));
    }
    const unidadeParcial = r.unidadeParcial === 'distancia' ? 'distancia' : 'fracao';
    for (const campo of ['inicioParcial', 'fimParcial'] as const) {
      const valor = r[campo];
      if (valor === undefined) continue;
      if (!isNum(valor) || valor < 0 || valor > (unidadeParcial === 'fracao' ? 1 : 1000)) {
        issues.push(
          msg(
            contexto,
            unidadeParcial === 'fracao'
              ? `${p}: ${campo} deve estar entre 0 e 1 (fração do vão).`
              : `${p}: ${campo} deve estar entre 0 e 1000 m (distância do apoio).`,
          ),
        );
      }
    }
    if (isNum(r.inicioParcial) && isNum(r.fimParcial) && r.fimParcial < r.inicioParcial) {
      issues.push(msg(contexto, `${p}: fimParcial não pode ser menor que inicioParcial.`));
    }
    if (r.arranqueIgualPilar !== undefined && typeof r.arranqueIgualPilar !== 'boolean') {
      issues.push(msg(contexto, `${p}: arranqueIgualPilar deve ser booleano.`));
    }
    if (r.zonas !== undefined) {
      if (!Array.isArray(r.zonas)) {
        issues.push(msg(contexto, `${p}: zonas deve ser uma lista.`));
      } else {
        if (r.zonas.length > ARMADURA_LIMITS.maxZonas) {
          issues.push(msg(contexto, `${p}: tem ${r.zonas.length} zonas; o máximo é ${ARMADURA_LIMITS.maxZonas}.`));
        }
        r.zonas.forEach((zr, k) => {
          const zp = `${p} zona ${k + 1}`;
          if (!zr || typeof zr !== 'object' || Array.isArray(zr)) {
            issues.push(msg(contexto, `${zp}: deve ser um objeto.`));
            return;
          }
          const z = zr as Record<string, unknown>;
          if (z.de !== undefined && (!isNum(z.de) || z.de < 0)) issues.push(msg(contexto, `${zp}: de deve ser um número >= 0 (m).`));
          if (z.ate !== undefined && (!isNum(z.ate) || z.ate < 0)) issues.push(msg(contexto, `${zp}: ate deve ser um número >= 0 (m).`));
          if (isNum(z.de) && isNum(z.ate) && z.ate < z.de) issues.push(msg(contexto, `${zp}: ate não pode ser menor que de.`));
          if (z.espacamentoCm !== undefined) checkEspacamento(z.espacamentoCm, zp);
          if (z.quantidade !== undefined) checkQuantidade(z.quantidade, zp);
        });
      }
    }
  });
  return issues;
}

/**
 * Valida e normaliza as regras (aplica padrões `recobrimentoMm = 25` e `material = 'CA-50'`, copia zonas).
 * Lança `Error` legível se houver problemas.
 */
export function normalizarArmadura(lista: unknown, contexto = 'armadura'): ArmaduraDef[] {
  const issues = validarArmadura(lista, contexto);
  if (issues.length > 0) throw new Error(issues.join(' '));
  if (!Array.isArray(lista)) return [];
  return (lista as ArmaduraDef[]).map((r) => ({
    ...r,
    material: r.material ?? ARMADURA_PADROES.material,
    recobrimentoMm: r.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm,
    ...(r.zonas ? { zonas: r.zonas.map((z) => ({ ...z })) } : {}),
  }));
}

/** Peso linear de uma barra de aço (kg/m), densidade 7850 kg/m³: πd²/4 × 7850 / 1000² (d em mm). */
export function pesoAcoKgPorMetro(bitolaMm: number): number {
  if (!Number.isFinite(bitolaMm) || bitolaMm <= 0) return 0;
  const d = bitolaMm / 1000;
  return ((Math.PI * d * d) / 4) * ARMADURA_LIMITS.densidadeAcoKgM3;
}

/**
 * Raio da LINHA DO EIXO da dobra (m) em função da bitola e do aço, pela regra didática simplificada:
 * CA-50 ≤20 mm: pino 4Ø → eixo 2,5Ø; CA-50 >20: pino 5Ø → 3Ø; CA-60 ≤20: pino 5Ø → 3Ø; CA-60 >20: pino 6Ø → 3,5Ø.
 * Demais aços: pino 4Ø (eixo 2,5Ø).
 */
export function raioDobraCentroM(bitolaMm: number, material: string = ARMADURA_PADROES.material): number {
  if (!Number.isFinite(bitolaMm) || bitolaMm <= 0) return 0;
  const mat = String(material ?? '').toUpperCase();
  const ate20 = bitolaMm <= 20;
  let fatorPino: number;
  if (mat.includes('CA-60') || mat.includes('CA60')) fatorPino = ate20 ? ARMADURA_DOBRAS.pinos.ca60Ate20 : ARMADURA_DOBRAS.pinos.ca60Acima20;
  else if (mat.includes('CA-50') || mat.includes('CA50')) fatorPino = ate20 ? ARMADURA_DOBRAS.pinos.ca50Ate20 : ARMADURA_DOBRAS.pinos.ca50Acima20;
  else fatorPino = ARMADURA_DOBRAS.pinos.outros;
  return ((fatorPino + 1) * (bitolaMm / 1000)) / 2;
}

/** Comprimento do trecho reto do gancho (m): 90° → 10Ø; 135° → 5Ø; 180° → 10Ø (documentado). */
export function comprimentoRetoGanchoM(bitolaMm: number, anguloGraus: number): number {
  if (!Number.isFinite(bitolaMm) || bitolaMm <= 0) return 0;
  const a = Number(anguloGraus);
  if (!(a > 0)) return 0;
  const fator = ARMADURA_DOBRAS.fatorReto[a] ?? (a >= 150 ? 10 : 5);
  return Math.max(fator * bitolaMm, ARMADURA_DOBRAS.retoMinimoMm) / 1000;
}

/** Segmentos usados para densificar um arco (4 para 90°, 6 para 135°, 8 para 180°). */
function segmentosArco(anguloGraus: number): number {
  return ARMADURA_DOBRAS.segmentosArco[anguloGraus] ?? Math.max(4, Math.round(Math.abs(anguloGraus) / 22.5));
}

/** Metadados de um gancho/dobra aplicado a uma barra. */
export interface ArmaduraGanchoAplicado {
  anguloGraus: ArmaduraGanchoAngulo;
  /** Trecho reto do gancho (m). */
  comprimentoRetoM: number;
  /** Raio da linha do eixo na dobra (m). */
  raioDobraM: number;
  /** Índice do ponto inicial do trecho reto na polilinha (quando identificável). */
  inicioIndice?: number;
  fimIndice?: number;
}

export interface ArmaduraBarra {
  id: string;
  papel: ArmaduraPapel;
  face?: ArmaduraFace;
  bitolaMm: number;
  material: string;
  /** Polilinha 3D em coordenadas de mundo (m), Z para cima. Comprimento real do caminho (inclui dobras/ganchos). */
  pontos: [number, number, number][];
  comprimentoM: number;
  pesoKg: number;
  /** Diâmetro nominal da barra (m). Aditivo. */
  diametroM?: number;
  /** Raio nominal da barra (m). Aditivo. */
  raioM?: number;
  /** Comprimento de corte desenvolvido (m), igual ao caminho real. Aditivo. */
  comprimentoCorteM?: number;
  /** Ganchos/dobras aplicados à barra. Aditivo. */
  ganchos?: ArmaduraGanchoAplicado[];
  /** Camada adotada em malhas/vigas (0 = mais externa). Aditivo. */
  camada?: number;
  /** Marca comum às peças de uma barra maior que o comprimento comercial, emendadas entre si por transpasse. Aditivo. */
  emenda?: string;
  /** Recobrimento da regra que gerou a barra (mm), aditivo. */
  recobrimentoMm?: number;
  /** Espaçamento da regra que gerou a barra (cm), quando houver; usado na chamada da tabela de ferros. Aditivo. */
  espacamentoCm?: number;
  /** Espaçamento local entre estribos (m) na posição desta barra, aditivo (usado pelo corte por faixa). */
  espacamentoM?: number;
  /** Barra da gaiola de uma estaca dentro do bloco: índice da estaca no tipo do bloco. Aditivo. */
  estacaIndice?: number;
  /** Lance da escada a que a barra pertence (índice 0.. dos componentes `run`). Aditivo. */
  lanceIndice?: number;
}

export interface ArmaduraResumo {
  pesoTotalKg: number;
  porBitola: Record<string, { metros: number; pesoKg: number }>;
  porPapel: Record<string, { metros: number; pesoKg: number }>;
}

export interface ArmaduraGerada {
  barras: ArmaduraBarra[];
  resumo: ArmaduraResumo;
  avisos: string[];
}

export type ArmaduraTipo = ColumnType | BeamType | FootingType | PileType | WallType | SlabType | FloorType | StairType;

/** Campos de ferragem aceitos na instância de um elemento estrutural (aditivos, opcionais). */
export interface ArmaduraElemento {
  armadura?: ArmaduraDef[];
  recobrimentoMm?: number;
}

/**
 * Armadura efetiva de um elemento: a própria da instância quando o campo `armadura` está presente (inclusive `[]`, que
 * significa elemento sem barras) ou, quando ausente, a do tipo. Função única usada por geração, coleta/overlay 3D/2D,
 * resumo e quantitativo, para não existirem dois caminhos. Nunca lança.
 */
export function armaduraEfetiva(
  elemento: ArmaduraElemento | null | undefined,
  tipo: ArmaduraElemento | null | undefined,
): ArmaduraDef[] {
  const propria =
    elemento && typeof elemento === 'object' ? (elemento as { armadura?: unknown }).armadura : undefined;
  const doTipo =
    tipo && typeof tipo === 'object' ? (tipo as { armadura?: unknown }).armadura : undefined;
  const escolhida = propria !== undefined && propria !== null ? propria : doTipo;
  const base = (Array.isArray(escolhida) ? escolhida : escolhida === undefined || escolhida === null ? [] : escolhida) as ArmaduraDef[];
  // Viga com negativas lançadas sobre apoios: as regras derivadas entram depois das da viga/tipo (memoizadas por objeto).
  const negativas = elemento && typeof elemento === 'object' ? (elemento as { negativasApoio?: unknown }).negativasApoio : undefined;
  if (Array.isArray(negativas) && negativas.length > 0 && (elemento as { kind?: unknown }).kind === 'beam') return comNegativas(elemento as unknown as Beam, base);
  return base;
}

const SEM_REGRAS: ArmaduraDef[] = [];
const NEGATIVAS_MEMO = new WeakMap<object, WeakMap<object, ArmaduraDef[]>>();

function comNegativas(beam: Beam, base: ArmaduraDef[]): ArmaduraDef[] {
  const chaveBase: object = base.length === 0 ? SEM_REGRAS : base;
  const lista = beam.negativasApoio as object;
  let porBase = NEGATIVAS_MEMO.get(lista);
  if (!porBase) {
    porBase = new WeakMap();
    NEGATIVAS_MEMO.set(lista, porBase);
  }
  const feito = porBase.get(chaveBase);
  if (feito) return feito;
  const r = [...base, ...negativasComoRegras(beam)];
  porBase.set(chaveBase, r);
  return r;
}

/**
 * Recobrimento padrão efetivo (mm) do elemento: o da instância quando definido, senão o do tipo. Usado pelas regras
 * que não informaram `recobrimentoMm` próprio. Nunca lança.
 */
export function recobrimentoEfetivo(
  elemento: ArmaduraElemento | null | undefined,
  tipo: ArmaduraElemento | null | undefined,
): unknown {
  const propria =
    elemento && typeof elemento === 'object' ? (elemento as { recobrimentoMm?: unknown }).recobrimentoMm : undefined;
  if (propria !== undefined) return propria;
  return tipo && typeof tipo === 'object' ? (tipo as { recobrimentoMm?: unknown }).recobrimentoMm : undefined;
}

export interface ArmaduraGeracaoOpts {
  /** Prefixo dos ids das barras; padrão `${element.id}:arm` (as barras viram `:b1`, `:b2`…). */
  prefixoId?: string;
}

/** Comprimento de uma polilinha 3D (m). */
export function comprimentoPolilinha3D(pontos: readonly [number, number, number][]): number {
  let total = 0;
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

/** Soma metros de aço de uma lista de barras. */
export function somarMetrosAco(barras: readonly ArmaduraBarra[]): number {
  let total = 0;
  for (const b of barras) total += Number.isFinite(b.comprimentoM) ? b.comprimentoM : 0;
  return total;
}

/** Soma peso de aço (kg) de uma lista de barras. */
export function somarPesoAco(barras: readonly ArmaduraBarra[]): number {
  let total = 0;
  for (const b of barras) {
    total += Number.isFinite(b.pesoKg) ? b.pesoKg : (Number.isFinite(b.comprimentoM) ? b.comprimentoM : 0) * pesoAcoKgPorMetro(b.bitolaMm);
  }
  return total;
}

/** Agrega barras em resumo por bitola e por papel (kg e m), somando o peso total. */
export function acumularResumoArmadura(barras: readonly ArmaduraBarra[]): ArmaduraResumo {
  const resumo: ArmaduraResumo = { pesoTotalKg: 0, porBitola: {}, porPapel: {} };
  for (const b of barras) {
    const metros = Number.isFinite(b.comprimentoM) ? b.comprimentoM : 0;
    const peso = Number.isFinite(b.pesoKg) ? b.pesoKg : metros * pesoAcoKgPorMetro(b.bitolaMm);
    resumo.pesoTotalKg += peso;
    const kb = String(b.bitolaMm);
    const gb = resumo.porBitola[kb] ?? (resumo.porBitola[kb] = { metros: 0, pesoKg: 0 });
    gb.metros += metros;
    gb.pesoKg += peso;
    const gp = resumo.porPapel[b.papel] ?? (resumo.porPapel[b.papel] = { metros: 0, pesoKg: 0 });
    gp.metros += metros;
    gp.pesoKg += peso;
  }
  return resumo;
}

// ---------------------------------------------------------------------------------------------------------------------
// Helpers geométricos / de estações
// ---------------------------------------------------------------------------------------------------------------------

function coverM(r: ArmaduraDef): number {
  return (r.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm) / 1000;
}

function materialOf(r: ArmaduraDef): string {
  return r.material ?? ARMADURA_PADROES.material;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Estações de `[inicio, fim]` com quantidade exata (uniforme) ou espaçamento máximo (uniformizado, inclui as pontas). */
function estacoesNaFaixa(inicio: number, fim: number, def: ArmaduraDef, defaultSpacingCm: number): number[] {
  const span = fim - inicio;
  if (!(span > 1e-9)) return [inicio];
  if (def.quantidade !== undefined) {
    const n = Math.max(1, Math.round(def.quantidade));
    if (n === 1) return [(inicio + fim) / 2];
    return Array.from({ length: n }, (_, i) => (i === 0 ? inicio : i === n - 1 ? fim : inicio + (span * i) / (n - 1)));
  }
  const spCm = def.espacamentoCm ?? defaultSpacingCm;
  const sp = Math.max(1e-4, spCm / 100);
  const n = Math.max(1, Math.ceil(span / sp));
  return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? inicio : i === n ? fim : inicio + (span * i) / n));
}

/**
 * Estações respeitando `zonas` (trechos em metros a partir do início do elemento). Zonas sobrescrevem espaçamento ou
 * quantidade; fora delas vale a regra-mãe quando ela define espaçamento/quantidade. Quando não há zonas, é o caso simples.
 */
function estacoesComZonas(inicio: number, fim: number, def: ArmaduraDef, defaultSpacingCm: number): number[] {
  if (!def.zonas || def.zonas.length === 0) {
    const out = estacoesNaFaixa(inicio, fim, def, defaultSpacingCm);
    return out;
  }
  if (!(fim >= inicio)) return [inicio];
  const parentHas = def.espacamentoCm !== undefined || def.quantidade !== undefined;
  const zonas = def.zonas
    .map((z) => {
      const de = clamp(z.de ?? 0, inicio, fim);
      const ate = clamp(z.ate ?? fim, inicio, fim);
      return { de, ate, z };
    })
    .filter((v) => v.ate >= v.de - 1e-9)
    .sort((a, b) => a.de - b.de || a.ate - b.ate);
  const out: number[] = [];
  let cursor = inicio;
  for (const { de, ate, z } of zonas) {
    if (de > cursor + 1e-9 && parentHas) out.push(...estacoesNaFaixa(cursor, de, def, defaultSpacingCm));
    const efetiva: ArmaduraDef = { ...def, zonas: undefined };
    if (z.espacamentoCm !== undefined) {
      efetiva.espacamentoCm = z.espacamentoCm;
      efetiva.quantidade = undefined;
    }
    if (z.quantidade !== undefined) {
      efetiva.quantidade = z.quantidade;
      efetiva.espacamentoCm = undefined;
    }
    if (efetiva.espacamentoCm !== undefined || efetiva.quantidade !== undefined) {
      out.push(...estacoesNaFaixa(de, Math.max(de, ate), efetiva, defaultSpacingCm));
    }
    cursor = Math.max(cursor, ate);
  }
  if (cursor < fim - 1e-9 && parentHas) out.push(...estacoesNaFaixa(cursor, fim, def, defaultSpacingCm));
  const limpa: number[] = [];
  for (const v of out.sort((a, b) => a - b)) {
    if (limpa.length === 0 || Math.abs(v - limpa[limpa.length - 1]!) > 1e-4) limpa.push(v);
  }
  return limpa;
}

/** Espaçamento local (m) entre estações consecutivas de um estribo, para a regra de meio espaçamento no corte. */
function espacamentoLocalEstacoes(estacoes: readonly number[], i: number, def: ArmaduraDef, defaultSpacingCm: number): number {
  const anterior = i > 0 ? estacoes[i]! - estacoes[i - 1]! : Number.POSITIVE_INFINITY;
  const proximo = i < estacoes.length - 1 ? estacoes[i + 1]! - estacoes[i]! : Number.POSITIVE_INFINITY;
  const local = Math.min(anterior, proximo);
  if (Number.isFinite(local) && local > 1e-6) return local;
  return Math.max(1e-4, (def.espacamentoCm ?? defaultSpacingCm) / 100);
}

/**
 * Estações distribuídas no interior de `[inicio, fim]`, sem tocar as extremidades (evita coincidir com barras de
 * cima/baixo na pele). Mantém a contagem de `estacoesNaFaixa` (quantidade explícita ou `ceil(span/esp)+1`).
 */
function estacoesCentradasNaFaixa(inicio: number, fim: number, def: ArmaduraDef, defaultSpacingCm: number): number[] {
  const span = fim - inicio;
  if (!(span > 1e-9)) return [(inicio + fim) / 2];
  let k: number;
  if (def.quantidade !== undefined) {
    k = Math.max(1, Math.round(def.quantidade));
  } else {
    const spCm = def.espacamentoCm ?? defaultSpacingCm;
    const sp = Math.max(1e-4, spCm / 100);
    k = Math.max(1, Math.ceil(span / sp) + 1);
  }
  if (k === 1) return [(inicio + fim) / 2];
  return Array.from({ length: k }, (_, i) => inicio + (span * (i + 1)) / (k + 1));
}

/** Trecho longitudinal parcial da viga resolvido em distâncias (m) a partir do apoio inicial. */
function resolverTrechoParcial(regra: ArmaduraDef, L: number): { inicio: number; fim: number; parcial: boolean } {
  if (regra.inicioParcial === undefined && regra.fimParcial === undefined) return { inicio: 0, fim: L, parcial: false };
  const unidade = regra.unidadeParcial === 'distancia' ? 'distancia' : 'fracao';
  const converter = (v: number | undefined, padrao: number): number => {
    if (v === undefined || !Number.isFinite(v)) return padrao;
    return unidade === 'fracao' ? v * L : v;
  };
  const inicio = clamp(converter(regra.inicioParcial, 0), 0, L);
  const fim = clamp(converter(regra.fimParcial, unidade === 'fracao' ? 1 * L : L), 0, L);
  if (fim < inicio) return { inicio: fim, fim: inicio, parcial: true };
  return { inicio, fim, parcial: true };
}

function faixaComMargem(min: number, max: number, margin: number): [number, number] {
  if (max - min > 2 * margin + 1e-9) return [min + margin, max - margin];
  return [(min + max) / 2, (min + max) / 2];
}

function cleanRing(ring: readonly Vec2[]): Vec2[] {
  if (!Array.isArray(ring)) return [];
  const out: Vec2[] = [];
  for (const p of ring) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return [];
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - p.x, prev.y - p.y) < 1e-9) continue;
    out.push({ x: p.x, y: p.y });
  }
  if (out.length > 1) {
    const a = out[0]!;
    const b = out[out.length - 1]!;
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9) out.pop();
  }
  return out;
}


/** Intervalos da reta (axis='x': y=coord, varia x; axis='y': x=coord, varia y) dentro do polígono (contorno − furos). */
function lineIntervals(boundary: readonly Vec2[], holes: readonly Vec2[][], axis: 'x' | 'y', coord: number): Array<[number, number]> {
  const vals: number[] = [];
  const addRing = (ring: readonly Vec2[]): void => {
    const n = ring.length;
    if (n < 2) return;
    for (let i = 0; i < n; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % n]!;
      const crossP = axis === 'x' ? p.y : p.x;
      const crossQ = axis === 'x' ? q.y : q.x;
      if ((crossP > coord) !== (crossQ > coord)) {
        const alongP = axis === 'x' ? p.x : p.y;
        const alongQ = axis === 'x' ? q.x : q.y;
        const t = (coord - crossP) / (crossQ - crossP);
        vals.push(alongP + (alongQ - alongP) * t);
      }
    }
  };
  addRing(boundary);
  for (const h of holes) addRing(h);
  vals.sort((a, b) => a - b);
  const uniq: number[] = [];
  for (const v of vals) {
    if (uniq.length === 0 || Math.abs(v - uniq[uniq.length - 1]!) > 1e-7) uniq.push(v);
  }
  const poly = [boundary as Vec2[], ...holes.map((h) => h as Vec2[])];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < uniq.length - 1; i++) {
    const lo = uniq[i]!;
    const hi = uniq[i + 1]!;
    if (hi - lo <= 1e-7) continue;
    const mid = (lo + hi) / 2;
    const pt = axis === 'x' ? { x: mid, y: coord } : { x: coord, y: mid };
    if (pointInPolygon(pt, poly)) out.push([lo, hi]);
  }
  return out;
}

/** Recorta a linha no polígono e aplica a margem (cobrimento + raio da barra) nas duas pontas de cada trecho. */
function clipLineMesh(
  boundary: readonly Vec2[],
  holes: readonly Vec2[][],
  axis: 'x' | 'y',
  coord: number,
  margin: number,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [lo, hi] of lineIntervals(boundary, holes, axis, coord)) {
    const a = lo + margin;
    const b = hi - margin;
    if (b - a > 1e-6) out.push([a, b]);
  }
  return out;
}

/**
 * Ajusta a faixa de distribuição `[lo, hi]` (na direção transversal à barra) para que as extremidades também gerem
 * barra recortada válida. Em contornos regulares alinhados aos eixos `lo`/`hi` já são válidos e nada muda; em
 * contornos girados/irregulares, as estações extremas do retângulo envolvente podem cair em quinas sem trecho útil
 * (a última barra sumia). Aqui encolhemos a faixa até a região onde existe trecho recortado com a margem pedida,
 * mantendo barras nas duas extremidades.
 */
function faixaValidaMalha(
  boundary: readonly Vec2[],
  holes: readonly Vec2[][],
  axis: 'x' | 'y',
  lo: number,
  hi: number,
  margin: number,
): [number, number] {
  if (!(hi >= lo - 1e-9)) return [lo, hi];
  const valido = (coord: number): boolean =>
    clipLineMesh(boundary, holes, axis, coord, margin).some(([a, b]) => b - a > 1e-6);
  if (valido(lo) && valido(hi)) return [lo, hi];
  if (Math.abs(hi - lo) < 1e-9) return [lo, hi];
  const N = 64;
  const pts: number[] = [];
  for (let i = 0; i <= N; i++) pts.push(lo + ((hi - lo) * i) / N);
  let first = -1;
  let last = -1;
  for (let i = 0; i <= N; i++) {
    if (valido(pts[i]!)) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return [lo, lo];
  let lower = pts[first]!;
  let upper = pts[last]!;
  if (first > 0) {
    let a = pts[first - 1]!;
    let b = pts[first]!;
    for (let it = 0; it < 24; it++) {
      const mid = (a + b) / 2;
      if (valido(mid)) b = mid;
      else a = mid;
    }
    lower = b;
  }
  if (last < N) {
    let a = pts[last]!;
    let b = pts[last + 1]!;
    for (let it = 0; it < 24; it++) {
      const mid = (a + b) / 2;
      if (valido(mid)) a = mid;
      else b = mid;
    }
    upper = a;
  }
  return [lower, upper];
}

// --- Vetores 3D, arcos e ganchos -------------------------------------------------------------------------------------

type P3 = [number, number, number];

const add3 = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul3 = (a: P3, s: number): P3 => [a[0] * s, a[1] * s, a[2] * s];
const dot3 = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = (a: P3): number => Math.hypot(a[0], a[1], a[2]);
const norm3 = (a: P3): P3 => {
  const l = len3(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};

function pushPoint(pts: P3[], p: P3): void {
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) return;
  const last = pts[pts.length - 1];
  if (last && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < 1e-9) return;
  pts.push(p);
}

/**
 * Arco planar de `anguloDeg` saindo de `inicio` na direção `travel` e curvando para `turn` (ambos unitários e
 * perpendiculares). O centro fica em `inicio + raio*turn`; o ponto é
 * `inicio + raio*(1 - cos t)*turn + raio*sin t*travel` e a direção final é `sin(a)*turn + cos(a)*travel`.
 */
function arcoPlano(inicio: P3, travel: P3, turn: P3, anguloDeg: number, raio: number): { pontos: P3[]; fim: P3; dirFim: P3 } {
  const t0 = norm3(travel);
  const n0 = norm3(sub3(turn, mul3(t0, dot3(turn, t0))));
  const a = (anguloDeg * Math.PI) / 180;
  const segs = segmentosArco(anguloDeg);
  const pontos: P3[] = [[inicio[0], inicio[1], inicio[2]]];
  for (let i = 1; i <= segs; i++) {
    const th = (a * i) / segs;
    const p = add3(inicio, add3(mul3(n0, raio * (1 - Math.cos(th))), mul3(t0, raio * Math.sin(th))));
    pontos.push([p[0], p[1], p[2]]);
  }
  const dirFim = norm3(add3(mul3(n0, Math.sin(a)), mul3(t0, Math.cos(a))));
  return { pontos, fim: pontos[pontos.length - 1]!, dirFim };
}

/**
 * Alcance máximo de um raio `orig + dir*t` (t >= 0) dentro da seção interna: retângulo ±`hx`,`hy` e altura
 * `[zLo, zHi]`, ou círculo de raio `r` centrado na origem (quando `round`). `orig` deve estar dentro.
 */
function alcanceRaioSecao(
  orig: P3,
  dir: P3,
  hx: number,
  hy: number,
  zLo: number,
  zHi: number,
  round: boolean,
  raio: number,
): number {
  let tmax = Infinity;
  const limitar = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-12) return o >= lo - 1e-7 && o <= hi + 1e-7;
    const t = d > 0 ? (hi - o) / d : (lo - o) / d;
    if (t < tmax) tmax = t;
    return true;
  };
  if (!limitar(orig[2], dir[2], zLo, zHi)) return 0;
  if (round) {
    const a = dir[0] * dir[0] + dir[1] * dir[1];
    if (a > 1e-12) {
      const b = 2 * (orig[0] * dir[0] + orig[1] * dir[1]);
      const c = orig[0] * orig[0] + orig[1] * orig[1] - raio * raio;
      const disc = Math.max(0, b * b - 4 * a * c);
      const t = (-b + Math.sqrt(disc)) / (2 * a);
      if (t < tmax) tmax = t;
    } else if (orig[0] * orig[0] + orig[1] * orig[1] > raio * raio + 1e-7) return 0;
  } else {
    if (!limitar(orig[0], dir[0], -hx, hx)) return 0;
    if (!limitar(orig[1], dir[1], -hy, hy)) return 0;
  }
  return Number.isFinite(tmax) ? Math.max(0, tmax) : 0;
}

/** Aplica um gancho ao FIM de uma polilinha (inicia no último ponto, viaja por `travel` e dobra para `turn`). */
function aplicarGanchoFim(
  pts: P3[],
  travel: P3,
  turn: P3,
  anguloDeg: number,
  raio: number,
  compReto: number,
): { inicioIndice: number; fimIndice: number; compRetoAplicado: number } {
  const inicio = pts[pts.length - 1]!;
  const arco = arcoPlano(inicio, travel, turn, anguloDeg, raio);
  const inicioIndice = pts.length - 1;
  for (let i = 1; i < arco.pontos.length; i++) pushPoint(pts, arco.pontos[i]!);
  if (compReto > 0) pushPoint(pts, add3(arco.fim, mul3(arco.dirFim, compReto)));
  return { inicioIndice, fimIndice: pts.length - 1, compRetoAplicado: compReto };
}

/** Aplica um gancho ao INÍCIO de uma polilinha (o gancho é calculado para trás e invertido). */
function aplicarGanchoInicio(
  pts: P3[],
  travelTras: P3,
  turn: P3,
  anguloDeg: number,
  raio: number,
  compReto: number,
): { inicioIndice: number; fimIndice: number; compRetoAplicado: number } {
  const inicio = pts[0]!;
  const arco = arcoPlano(inicio, travelTras, turn, anguloDeg, raio);
  const reversed = arco.pontos.slice().reverse();
  if (compReto > 0) reversed.unshift(add3(arco.fim, mul3(arco.dirFim, compReto)));
  const antigo = pts.slice(1);
  pts.length = 0;
  for (const p of reversed) pushPoint(pts, p);
  for (const p of antigo) pushPoint(pts, p);
  // Trecho reto do gancho é do índice 0 até o ponto onde começa o arco (comprimento compReto).
  return { inicioIndice: 0, fimIndice: 1, compRetoAplicado: compReto };
}

/**
 * Constrói o caminho de uma barra com gancho(s) nas extremidades, com ângulo/raio/trecho reto independentes em cada
 * ponta. Os campos `anguloGraus`/`raioDobraM`/`compRetoM` continuam valendo como padrão para ambas (compatibilidade);
 * `anguloInicio`/`anguloFim` (e raios/trechos correspondentes) sobrescrevem cada extremidade.
 */
function construirBarraComGanchos(
  shaft: P3[],
  opts: {
    anguloGraus: number;
    raioDobraM: number;
    compRetoM: number;
    travelInicio: P3; // direção de percurso da barra no início (para o gancho inicial, usa-se o inverso)
    turnInicio: P3;
    travelFim: P3;
    turnFim: P3;
    ganchoInicio?: boolean;
    ganchoFim?: boolean;
    anguloInicio?: number;
    anguloFim?: number;
    raioInicio?: number;
    raioFim?: number;
    compRetoInicio?: number;
    compRetoFim?: number;
  },
): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } {
  const pts = shaft.map((p) => [p[0], p[1], p[2]] as P3);
  const ganchos: ArmaduraGanchoAplicado[] = [];
  if (pts.length < 2) return { pontos: pts, ganchos };
  const aInicio = opts.anguloInicio ?? opts.anguloGraus;
  const aFim = opts.anguloFim ?? opts.anguloGraus;
  const rInicio = opts.raioInicio ?? opts.raioDobraM;
  const rFim = opts.raioFim ?? opts.raioDobraM;
  const cInicio = opts.compRetoInicio ?? opts.compRetoM;
  const cFim = opts.compRetoFim ?? opts.compRetoM;
  if (opts.ganchoInicio !== false && aInicio > 0) {
    const res = aplicarGanchoInicio(pts, mul3(opts.travelInicio, -1), opts.turnInicio, aInicio, rInicio, cInicio);
    ganchos.push({
      anguloGraus: aInicio as ArmaduraGanchoAngulo,
      comprimentoRetoM: res.compRetoAplicado,
      raioDobraM: rInicio,
      inicioIndice: res.inicioIndice,
      fimIndice: res.fimIndice,
    });
  }
  if (opts.ganchoFim !== false && aFim > 0) {
    const res = aplicarGanchoFim(pts, opts.travelFim, opts.turnFim, aFim, rFim, cFim);
    ganchos.push({
      anguloGraus: aFim as ArmaduraGanchoAngulo,
      comprimentoRetoM: res.compRetoAplicado,
      raioDobraM: rFim,
      inicioIndice: res.inicioIndice,
      fimIndice: res.fimIndice,
    });
  }
  return { pontos: pts, ganchos };
}

// --- Distribuição de barras em seção / retângulo ----------------------------------------------------------------

/** Distribui `count` longitudinais no contorno interno retangular (cantos + faces), com cantos ajustados ao raio `rho`. */
function filtrarSobreposicao(pontos: readonly Vec2[], minDist: number): { pontos: Vec2[]; cortados: number } {
  const out: Vec2[] = [];
  let cortados = 0;
  for (const p of pontos) {
    let colide = false;
    if (minDist > 0) {
      for (const q of out) {
        if (Math.hypot(p.x - q.x, p.y - q.y) < minDist - 1e-12) {
          colide = true;
          break;
        }
      }
    }
    if (colide) cortados += 1;
    else out.push(p);
  }
  return { pontos: out, cortados };
}

/**
 * Contorno interno útil (locus do centro de um longitudinal) de uma seção retangular com estribo arredondado:
 * retângulo de meias dimensões `hx`/`hy` com cantos de raio `rho` (centros em `±cx, ±cy`). Quando `rho <= 0`
 * (barra grande em relação ao raio de dobra do estribo, ou camada profunda), o contorno vira retângulo de cantos retos
 * `±hx, ±hy` — a dobra só restringe os cantos; no meio das faces a barra cabe normalmente.
 */
interface ContornoArredondado {
  hx: number;
  hy: number;
  rho: number;
  cx: number;
  cy: number;
}

function contornoArredondado(hx: number, hy: number, rho: number): ContornoArredondado {
  const r = Math.max(0, Math.min(rho, hx, hy));
  return { hx, hy, rho: r, cx: Math.max(0, hx - r), cy: Math.max(0, hy - r) };
}

function perimetroContorno(c: ContornoArredondado): number {
  return 4 * (c.cx + c.cy) + 2 * Math.PI * c.rho;
}

/**
 * Ponto do contorno arredondado a uma distância de arco `s` (m) do meio da face D (0, +hy), percorrendo o contorno no
 * sentido anti-horário (para a face A, depois C, B e de volta a D). Usado para distribuir barras de perímetro de forma
 * uniforme e simétrica, respeitando os arcos dos cantos.
 */
function pontoNoContorno(c: ContornoArredondado, s: number): Vec2 {
  const { hx, hy, rho, cx, cy } = c;
  const arc = (rho * Math.PI) / 2;
  const P = perimetroContorno(c);
  if (!(P > 1e-12)) return { x: 0, y: 0 };
  let t = ((s % P) + P) % P;
  const line = (a: Vec2, b: Vec2, len: number): Vec2 | null => {
    if (!(len > 1e-12)) return null;
    if (t <= len + 1e-12) {
      const u = clamp(t / len, 0, 1);
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }
    t -= len;
    return null;
  };
  const arcPiece = (ox: number, oy: number, a0: number, a1: number): Vec2 | null => {
    if (!(arc > 1e-12)) return null;
    if (t <= arc + 1e-12) {
      const u = clamp(t / arc, 0, 1);
      const a = a0 + (a1 - a0) * u;
      return { x: ox + rho * Math.cos(a), y: oy + rho * Math.sin(a) };
    }
    t -= arc;
    return null;
  };
  // Sentido anti-horário a partir do meio da face D (0, +hy): topo -> canto TL -> face A -> canto BL -> face C ->
  // canto BR -> face B -> canto TR -> topo. Os segmentos degenerados (rho = 0 ou cx/cy = 0) têm comprimento zero.
  return (
    line({ x: 0, y: hy }, { x: -cx, y: hy }, cx) ??
    arcPiece(-cx, cy, Math.PI / 2, Math.PI) ??
    line({ x: -hx, y: cy }, { x: -hx, y: -cy }, 2 * cy) ??
    arcPiece(-cx, -cy, Math.PI, 1.5 * Math.PI) ??
    line({ x: -cx, y: -hy }, { x: cx, y: -hy }, 2 * cx) ??
    arcPiece(cx, -cy, 1.5 * Math.PI, 2 * Math.PI) ??
    line({ x: hx, y: -cy }, { x: hx, y: cy }, 2 * cy) ??
    arcPiece(cx, cy, 0, Math.PI / 2) ??
    line({ x: cx, y: hy }, { x: 0, y: hy }, cx) ?? { x: 0, y: hy }
  );
}

/**
 * Distribui `count` longitudinais no contorno interno arredondado de um pilar retangular:
 * - 1: centro da seção;
 * - 2: meios das faces A e B (`±hx, 0`, simétrico);
 * - 4: diagonais internas dos 4 cantos arredondados (`±(cx+rho/√2)`, `±(cy+rho/√2)`): um por canto;
 * - 3: igualmente espaçados por comprimento de arco sobre o contorno (compatibilidade);
 * - >= 4 (demais): SEMPRE as 4 barras de canto acima e as `count - 4` restantes nas faces retas entre os cantos.
 *   A distribuição restante é SIMÉTRICA e proporcional ao comprimento reto de cada par de faces opostas:
 *   faces verticais `x = ±hx` (trecho reto `2·cy`, faces de 40 cm no pilar 20×40) e faces horizontais
 *   `y = ±hy` (trecho reto `2·cx`, faces de 20 cm no 20×40). Cada par recebe a mesma quantidade em cada face
 *   oposta (alocação em pares pelo método do maior divisor sobre `L/(n+1)`, para respeitar a
 *   proporção entre os trechos retos; ex.: 20×40 com 6 barras → 1 em cada face longa; 20×40 com 8 → 2 em cada
 *   face longa; 30×30 com 8 → 1 em cada face). Dentro de cada face as barras ficam igualmente espaçadas no
 *   trecho reto aberto entre os cantos (`k/(n+1)`), dividindo o vão em `n+1` intervalos iguais. Se sobrar uma
 *   barra (contagem ímpar), uma face horizontal (D, `y = +hy`) recebe uma barra a mais que a face oposta C,
 *   mantendo o espaçamento uniforme em cada face e a reflexão em x, e descartando a reflexão em y apenas no
 *   ímpar. O contorno degenerado sem trecho reto cai na distribuição uniforme por arco.
 * Barras coincidentes (contorno pequeno demais) são descartadas com contagem `cortados`.
 */
function distribuirLongitudinaisRetangulo(
  hx: number,
  hy: number,
  rho: number,
  count: number,
  diametro = 0,
): { pontos: Vec2[]; cortados: number } {
  if (count <= 0) return { pontos: [], cortados: 0 };
  if (!(hx > 1e-9 && hy > 1e-9)) return { pontos: [], cortados: 0 };
  if (count === 1) return { pontos: [{ x: 0, y: 0 }], cortados: 0 };
  if (count === 2) return { pontos: [{ x: -hx, y: 0 }, { x: hx, y: 0 }], cortados: 0 };
  const c = contornoArredondado(hx, hy, rho);
  const d = c.rho / Math.SQRT2;
  const cx = c.cx + d;
  const cy = c.cy + d;
  const cantos: Vec2[] = [
    { x: -cx, y: -cy },
    { x: cx, y: -cy },
    { x: cx, y: cy },
    { x: -cx, y: cy },
  ];
  let pontos: Vec2[];
  if (count === 4) {
    pontos = cantos;
  } else if (count > 4) {
    const Lv = 2 * c.cy; // faces x = ±hx, trecho reto ao longo de y
    const Lh = 2 * c.cx; // faces y = ±hy, trecho reto ao longo de x
    const extras = count - 4;
    const pares = Math.floor(extras / 2);
    const sobra = extras % 2;
    const uniforme = (): Vec2[] => {
      const P = perimetroContorno(c);
      if (!(P > 1e-12)) return [{ x: 0, y: 0 }];
      return Array.from({ length: count }, (_, k) => pontoNoContorno(c, (k * P) / count));
    };
    if (!(Lv + Lh > 1e-12)) {
      pontos = uniforme();
    } else {
      // Aloca os pares (uma barra em cada face oposta) proporcionalmente ao comprimento reto de cada par.
      let nV = 0;
      let nH = 0;
      for (let k = 0; k < pares; k++) {
        const scoreV = Lv > 0 ? Lv / (nV + 1) : Number.NEGATIVE_INFINITY;
        const scoreH = Lh > 0 ? Lh / (nH + 1) : Number.NEGATIVE_INFINITY;
        if (scoreV >= scoreH) nV += 1;
        else nH += 1;
      }
      // Coordenadas internas igualmente espaçadas no trecho reto aberto (-meia, +meia): k/(n+1).
      const posicoes = (meia: number, n: number): number[] =>
        n > 0 ? Array.from({ length: n }, (_, k) => -meia + (2 * meia * (k + 1)) / (n + 1)) : [];
      pontos = [...cantos];
      for (const t of posicoes(c.cy, nV)) {
        pontos.push({ x: -hx, y: t }, { x: hx, y: t });
      }
      // No ímpar, a face D (y=+hy) recebe uma barra a mais que a oposta C: reflexão em x mantida, espaçamento
      // uniforme em cada face e apenas a reflexão em y descartada.
      for (const t of posicoes(c.cx, nH)) pontos.push({ x: t, y: -hy });
      for (const t of posicoes(c.cx, nH + sobra)) pontos.push({ x: t, y: hy });
    }
  } else {
    const P = perimetroContorno(c);
    if (!(P > 1e-12)) return { pontos: [{ x: 0, y: 0 }], cortados: 0 };
    pontos = Array.from({ length: count }, (_, k) => pontoNoContorno(c, (k * P) / count));
  }
  if (diametro > 0) {
    const minDist = diametro * 1.02 + 0.002;
    return filtrarSobreposicao(pontos, minDist);
  }
  return { pontos, cortados: 0 };
}

/** Largura útil (meia) de uma camada longitudinal de viga em coordenada vertical `zAbs` (distância ao centro). */
function meiaLarguraVigaUtil(zAbs: number, Lx0: number, Cx: number, Cy: number, rho: number): number {
  if (!(rho > 1e-9)) return Math.max(0, Lx0);
  if (zAbs <= Cy) return Math.max(0, Lx0);
  const dz = zAbs - Cy;
  if (dz >= rho) return Math.max(0, Math.min(Lx0, Cx));
  return Math.max(0, Math.min(Lx0, Cx + Math.sqrt(Math.max(0, rho * rho - dz * dz))));
}

type PeleSide = 'lateralA' | 'lateralB';

/** Laterais onde a armadura de pele é distribuída: lateralA = +lateral (esquerda de a→b), lateralB = -lateral. */
function peleSidesDe(face: ArmaduraFace | undefined): { sides: PeleSide[]; aviso: boolean } {
  if (face === 'lateralA') return { sides: ['lateralA'], aviso: false };
  if (face === 'lateralB') return { sides: ['lateralB'], aviso: false };
  if (face === undefined || face === 'ambas' || face === 'faces' || face === 'laterais') {
    return { sides: ['lateralA', 'lateralB'], aviso: false };
  }
  return { sides: ['lateralA', 'lateralB'], aviso: true };
}

/** Posição angular da primeira barra de uma gaiola circular: é nela que os ganchos do estribo circular fecham. */
export const FASE_GAIOLA_CIRCULAR = Math.PI / 4;

function pontosCirculo(raio: number, count: number, fase = FASE_GAIOLA_CIRCULAR): Vec2[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: 0, y: 0 }];
  return Array.from({ length: count }, (_, i) => {
    const a = fase + (2 * Math.PI * i) / count;
    return { x: raio * Math.cos(a), y: raio * Math.sin(a) };
  });
}

// --- Estribos (retângulo arredondado com gancho de 135°/90°/180°) -----------------------------------------------

interface Estribo2D {
  pontos: Vec2[];
  ganchos: Array<{ anguloGraus: ArmaduraGanchoAngulo; comprimentoRetoM: number; raioDobraM: number }>;
}

const CORNER_DEFS: ReadonlyArray<{ sx: number; sy: number; uIn: [number, number]; uOut: [number, number] }> = [
  { sx: 1, sy: 1, uIn: [1, 0], uOut: [0, -1] }, // TR (sentido horário)
  { sx: 1, sy: -1, uIn: [0, -1], uOut: [-1, 0] }, // BR
  { sx: -1, sy: -1, uIn: [-1, 0], uOut: [0, 1] }, // BL
  { sx: -1, sy: 1, uIn: [0, 1], uOut: [1, 0] }, // TL
];

const rot2 = (p: [number, number], ang: number): [number, number] => {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};
const rotCW2 = (p: [number, number]): [number, number] => [p[1], -p[0]];

/**
 * Estribo retangular de cantos arredondados (raio centerline `R`) e ganchos de `anguloGraus` em um dos cantos.
 * `anguloGraus = 0` gera o laço fechado sem ganchos. Com 135°, os dois trechos retos ficam paralelos, inclinados
 * para dentro do canto, abraçando o longitudinal de canto sem sobrepor os ramos principais.
 */
export function estriboRetangular2D(
  W: number,
  H: number,
  R: number,
  hookCorner: number,
  anguloGraus: number,
  compReto: number,
  raioDobraM: number,
): Estribo2D {
  const pts: Vec2[] = [];
  const add = (p: Vec2): void => {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-9) return;
    pts.push(p);
  };
  const addArc = (cx: number, cy: number, raio: number, angIni: number, angFim: number, segs: number, skipFirst: boolean): void => {
    for (let i = skipFirst ? 1 : 0; i <= segs; i++) {
      const a = angIni + ((angFim - angIni) * i) / segs;
      add({ x: cx + raio * Math.cos(a), y: cy + raio * Math.sin(a) });
    }
  };
  const ganchos: Estribo2D['ganchos'] = [];
  const A = anguloGraus;
  const aRad = (A * Math.PI) / 180;

  if (!(A > 0)) {
    // Estribo fechado: 4 cantos de 90° (sem ganchos), começando no canto TR.
    for (let k = 0; k < 4; k++) {
      const cd = CORNER_DEFS[k]!;
      const V = { x: cd.sx * W, y: cd.sy * H };
      const uIn: [number, number] = cd.uIn;
      const uOut: [number, number] = cd.uOut;
      const Tin = { x: V.x - uIn[0] * R, y: V.y - uIn[1] * R };
      const rout = rotCW2(uIn);
      const C = { x: Tin.x + R * rout[0], y: Tin.y + R * rout[1] };
      const angIni = Math.atan2(Tin.y - C.y, Tin.x - C.x);
      add(Tin);
      addArc(C.x, C.y, R, angIni, angIni - Math.PI / 2, segmentosArco(90), true);
      const Tout = { x: V.x + uOut[0] * R, y: V.y + uOut[1] * R };
      add(Tout);
    }
    // Fecha o laço (aresta entre o último canto e o primeiro), formando uma barra contínua de perímetro completo.
    if (pts.length > 0) add(pts[0]!);
    return { pontos: pts, ganchos };
  }

  const h = ((Math.trunc(hookCorner) % 4) + 4) % 4;
  const cdH = CORNER_DEFS[h]!;
  const VH = { x: cdH.sx * W, y: cdH.sy * H };
  const uInH: [number, number] = cdH.uIn;
  const uOutH: [number, number] = cdH.uOut;

  // Gancho de saída (liga a ponta livre ao ramo de saída, no sentido horário).
  const ToutH = { x: VH.x + uOutH[0] * R, y: VH.y + uOutH[1] * R };
  const rcwOut = rotCW2(uOutH);
  const COut = { x: ToutH.x + R * rcwOut[0], y: ToutH.y + R * rcwOut[1] };
  const rEndOut: [number, number] = [ToutH.x - COut.x, ToutH.y - COut.y];
  const rStartOut = rot2(rEndOut, aRad);
  const PStartOut = { x: COut.x + rStartOut[0], y: COut.y + rStartOut[1] };
  const travelStart: [number, number] = [rStartOut[1] / R, -rStartOut[0] / R]; // tangente horária
  // A ponta livre fica para trás do sentido de percurso: E1 = PStart - compReto * travelStart
  const E1 = { x: PStartOut.x - compReto * travelStart[0], y: PStartOut.y - compReto * travelStart[1] };
  add(E1);
  add(PStartOut);
  const angStart = Math.atan2(rStartOut[1], rStartOut[0]);
  addArc(COut.x, COut.y, R, angStart, angStart - aRad, segmentosArco(A), true);
  // último ponto do arco é ToutH

  // Percorre os outros 3 cantos (arcos normais de 90°) até a aresta de entrada do canto do gancho.
  for (let k = 1; k <= 3; k++) {
    const idx = (h + k) % 4;
    const cd = CORNER_DEFS[idx]!;
    const V = { x: cd.sx * W, y: cd.sy * H };
    const uIn: [number, number] = cd.uIn;
    const Tin = { x: V.x - uIn[0] * R, y: V.y - uIn[1] * R };
    // aresta reta do canto anterior até Tin
    add(Tin);
    const rout = rotCW2(uIn);
    const C = { x: Tin.x + R * rout[0], y: Tin.y + R * rout[1] };
    const angIni = Math.atan2(Tin.y - C.y, Tin.x - C.x);
    addArc(C.x, C.y, R, angIni, angIni - Math.PI / 2, segmentosArco(90), true);
  }

  // Gancho de entrada: do ramo de entrada (uIn) ao redor do mesmo canto, no sentido horário, saindo para dentro.
  const TinH = { x: VH.x - uInH[0] * R, y: VH.y - uInH[1] * R };
  add(TinH); // aresta reta do último canto normal até TinH
  const rcwIn = rotCW2(uInH);
  const CIn = { x: TinH.x + R * rcwIn[0], y: TinH.y + R * rcwIn[1] };
  const rStartIn: [number, number] = [TinH.x - CIn.x, TinH.y - CIn.y];
  const angIn = Math.atan2(rStartIn[1], rStartIn[0]);
  addArc(CIn.x, CIn.y, R, angIn, angIn - aRad, segmentosArco(A), true);
  const rEndIn = rot2(rStartIn, -aRad);
  const PEndIn = { x: CIn.x + rEndIn[0], y: CIn.y + rEndIn[1] };
  const travelEnd: [number, number] = [rEndIn[1] / R, -rEndIn[0] / R]; // tangente horária no fim
  const E2 = { x: PEndIn.x + compReto * travelEnd[0], y: PEndIn.y + compReto * travelEnd[1] };
  add(E2);

  ganchos.push({ anguloGraus: A as ArmaduraGanchoAngulo, comprimentoRetoM: compReto, raioDobraM });
  ganchos.push({ anguloGraus: A as ArmaduraGanchoAngulo, comprimentoRetoM: compReto, raioDobraM });
  return { pontos: pts, ganchos };
}

/**
 * Estribo circular (pilar redondo/estaca): **anel circular completo** de raio de eixo `Rc` fechado por dois ganchos de
 * `anguloGraus` que abraçam a mesma barra longitudinal, a da posição angular `anguloFecho` (a primeira da gaiola).
 *
 * Cada ponta sai do anel no ponto de tangência `T`, dobra `A` graus (medidos a partir da direção do anel) com raio `R`,
 * centro `C = (Rc − R, 0)` no referencial do fecho, e segue reta por `compReto`. A barra encostada por dentro do anel
 * em `T` fica dentro das duas dobras. O padrão é `A = 90°`: num laço circular os dois ramos chegam em `T` em sentidos
 * opostos, e só com a dobra de 90° as pontas entram no núcleo paralelas (afastadas de `2R`, uma de cada lado da barra),
 * fechando em U sem se cruzar. Outro ângulo só quando a regra o pede. `A = 0` gera anel fechado exato sem ganchos.
 * A ponta reta nunca passa do centro da seção (seções pequenas com barra grossa).
 */
export function estriboCircular2D(
  Rc: number,
  R: number,
  anguloGraus: number,
  compReto: number,
  raioDobraM: number,
  anguloFecho = 0,
): Estribo2D {
  const A = anguloGraus;
  if (!(A > 0)) {
    const N = 48;
    const loop: Vec2[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (2 * Math.PI * i) / N;
      loop.push({ x: Rc * Math.cos(a), y: Rc * Math.sin(a) });
    }
    return { pontos: loop, ganchos: [] };
  }
  const reto = Math.min(compReto, Math.max(0, Rc - R));
  const rad = (graus: number): number => (graus * Math.PI) / 180;
  // o ângulo no centro da dobra é o quanto a barra vira a partir da direção do anel
  const anguloTopo = A;
  const anguloBase = -A;
  const varredura = Math.abs(anguloTopo - anguloBase);
  const passosTotais = Math.max(4, Math.round(varredura / 22.5));
  const passosPre = Math.max(1, Math.round(passosTotais * (varredura > 0 ? Math.abs(anguloTopo) / varredura : 0.5)));
  const passosPos = Math.max(1, passosTotais - passosPre);
  const centro: Vec2 = { x: Rc - R, y: 0 };
  const ponto = (graus: number): Vec2 => ({
    x: centro.x + R * Math.cos(rad(graus)),
    y: R * Math.sin(rad(graus)),
  });
  const tangenteHoraria = (graus: number): Vec2 => ({ x: Math.sin(rad(graus)), y: -Math.cos(rad(graus)) });
  const arco = (ini: number, fim: number, passos: number): Vec2[] => {
    const pts: Vec2[] = [];
    for (let i = 0; i <= passos; i++) pts.push(ponto(ini + ((fim - ini) * i) / passos));
    return pts;
  };
  const arcoPre = arco(anguloTopo, 0, passosPre);
  const arcoPos = arco(0, anguloBase, passosPos);
  const P1 = arcoPre[0]!;
  const P2 = arcoPos[arcoPos.length - 1]!;
  const t1 = tangenteHoraria(anguloTopo);
  const t2 = tangenteHoraria(anguloBase);
  const E1: Vec2 = { x: P1.x - reto * t1.x, y: P1.y - reto * t1.y };
  const E2: Vec2 = { x: P2.x + reto * t2.x, y: P2.y + reto * t2.y };
  const NAnel = 96;
  const anel: Vec2[] = [];
  for (let i = 0; i <= NAnel; i++) {
    const a = (-2 * Math.PI * i) / NAnel;
    anel.push({ x: Rc * Math.cos(a), y: Rc * Math.sin(a) });
  }
  const pts: Vec2[] = [];
  const add = (p: Vec2): void => {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-9) return;
    pts.push(p);
  };
  // Caminho contínuo: ponta 1 -> metade superior do U -> T -> anel circular completo -> T -> metade inferior do U
  // -> ponta 2. O anel é uma circunferência exata (raio Rc em todos os pontos), sem transição curvada para dentro.
  add(E1);
  for (const p of arcoPre) add(p);
  for (let i = 1; i <= NAnel; i++) add(anel[i]!);
  for (let i = 1; i < arcoPos.length; i++) add(arcoPos[i]!);
  add(E2);
  const c = Math.cos(anguloFecho);
  const sn = Math.sin(anguloFecho);
  return {
    pontos: anguloFecho === 0 ? pts : pts.map((q) => ({ x: q.x * c - q.y * sn, y: q.x * sn + q.y * c })),
    ganchos: [
      { anguloGraus: A as ArmaduraGanchoAngulo, comprimentoRetoM: reto, raioDobraM },
      { anguloGraus: A as ArmaduraGanchoAngulo, comprimentoRetoM: reto, raioDobraM },
    ],
  };
}

// --- Camadas (malhas de parede/laje/piso/sapata) --------------------------------------------------------------

interface CamadaInfo {
  camada: number;
  centerDepth: number;
  farDepth: number;
  valid: boolean;
}

function chaveCamada(regra: ArmaduraDef, auto: number): number {
  return regra.camada !== undefined ? regra.camada : auto;
}

/** Planeja camadas de malha de parede por face (A/B), medindo profundidade a partir da face. */
function planejarCamadasParede(regras: ArmaduraDef[], thickness: number): Map<string, CamadaInfo> {
  const map = new Map<string, CamadaInfo>();
  for (const side of ['A', 'B'] as const) {
    const entries = regras
      .map((regra, i) => ({ regra, i }))
      .filter(({ regra }) => regra.papel === 'malha' && wallSides(regra.face, true).some((s) => s.label === side));
    const horizontalOf = (r: ArmaduraDef): boolean => r.direcao === 'horizontal' || r.direcao === 'x';
    entries.sort((a, b) => {
      const ka = chaveCamada(a.regra, horizontalOf(a.regra) ? 1 : 0);
      const kb = chaveCamada(b.regra, horizontalOf(b.regra) ? 1 : 0);
      return ka - kb || a.i - b.i;
    });
    let far = 0;
    let layer = 0;
    for (const { regra, i } of entries) {
      const cover = coverM(regra);
      const rad = regra.bitolaMm / 2000;
      const surface = Math.max(cover, far);
      const center = surface + rad;
      const farNew = center + rad;
      const valid = center >= cover + rad - 1e-9 && farNew <= thickness / 2 + 1e-9;
      map.set(`${i}:${side}`, { camada: layer, centerDepth: center, farDepth: farNew, valid });
      far = Math.max(far, farNew);
      layer += 1;
    }
  }
  return map;
}

/** Planeja camadas de malha de laje/piso/sapata por face (inferior/superior). */
function planejarCamadasSuperficie(regras: ArmaduraDef[], thickness: number): Map<string, CamadaInfo> {
  const map = new Map<string, CamadaInfo>();
  for (const face of ['inferior', 'superior'] as const) {
    const entries = regras
      .map((regra, i) => ({ regra, i }))
      .filter(({ regra }) => regra.papel === 'malha' && surfaceFaces(regra.face).includes(face));
    const dirXOf = (r: ArmaduraDef): boolean => r.direcao !== 'y' && r.direcao !== 'vertical';
    entries.sort((a, b) => {
      const ka = chaveCamada(a.regra, dirXOf(a.regra) ? 0 : 1);
      const kb = chaveCamada(b.regra, dirXOf(b.regra) ? 0 : 1);
      return ka - kb || a.i - b.i;
    });
    let far = 0;
    let layer = 0;
    for (const { regra, i } of entries) {
      const cover = coverM(regra);
      const rad = regra.bitolaMm / 2000;
      const surface = Math.max(cover, far);
      const center = surface + rad;
      const farNew = center + rad;
      const valid = center >= cover + rad - 1e-9 && center <= thickness - cover - rad + 1e-9;
      map.set(`${i}:${face}`, { camada: layer, centerDepth: center, farDepth: farNew, valid });
      far = Math.max(far, farNew);
      layer += 1;
    }
  }
  // Evita que camadas das duas faces se cruzem na espessura.
  const maxFar = (f: 'inferior' | 'superior'): number => {
    let m = 0;
    for (const [k, v] of map) {
      if (k.endsWith(`:${f}`) && v.valid) m = Math.max(m, v.farDepth);
    }
    return m;
  };
  for (;;) {
    if (maxFar('inferior') + maxFar('superior') <= thickness + 1e-9) break;
    // Invalida a camada mais profunda (maior farDepth) entre as duas faces.
    let alvo: [string, CamadaInfo] | null = null;
    for (const [k, v] of map) {
      if (!v.valid) continue;
      if (!alvo || v.farDepth > alvo[1].farDepth) alvo = [k, v];
    }
    if (!alvo) break;
    alvo[1].valid = false;
  }
  return map;
}

/** Malha da face oposta mais próxima do interior (primeira barra encontrada por um gancho que atravessa a espessura). */
function malhaOpostaMaisProxima(
  regras: readonly ArmaduraDef[],
  camadas: Map<string, CamadaInfo>,
  faceOposta: 'inferior' | 'superior',
): { centerDepth: number; raio: number } | null {
  let alvo: { centerDepth: number; raio: number } | null = null;
  for (let ri = 0; ri < regras.length; ri++) {
    const r = regras[ri]!;
    if (r.papel !== 'malha' || !surfaceFaces(r.face).includes(faceOposta)) continue;
    const info = camadas.get(`${ri}:${faceOposta}`);
    if (!info || !info.valid) continue;
    const raio = r.bitolaMm / 2000;
    if (!alvo || info.centerDepth > alvo.centerDepth + 1e-9 || (Math.abs(info.centerDepth - alvo.centerDepth) <= 1e-9 && raio > alvo.raio)) {
      alvo = { centerDepth: info.centerDepth, raio };
    }
  }
  return alvo;
}

// --- Sink / barras -----------------------------------------------------------------------------------------------

interface Sink {
  idElemento: string;
  prefix: string;
  barras: ArmaduraBarra[];
  avisos: string[];
  seq: number;
  capAvisado: boolean;
  /** Centro do elemento em planta: para que lado a barra emendada se afasta. */
  centro?: { x: number; y: number };
  /** Onde a emenda de uma barra longa pode cair, por face. Ausente = peças iguais. */
  zonasDeEmenda?: (face: ArmaduraFace | undefined, pontos: readonly P3[]) => ZonasDeEmenda | undefined;
}

function pushBar(
  sink: Sink,
  regra: ArmaduraDef,
  papel: ArmaduraPapel,
  face: ArmaduraFace | undefined,
  pontos: P3[],
  opts: { ganchos?: ArmaduraGanchoAplicado[]; camada?: number; prefixo?: string; espacamentoM?: number; emenda?: string; lanceIndice?: number } = {},
): boolean {
  if (sink.barras.length >= ARMADURA_LIMITS.maxBarrasPorRegra) {
    if (!sink.capAvisado) {
      sink.capAvisado = true;
      sink.avisos.push(`Elemento ${sink.idElemento}: limite de ${ARMADURA_LIMITS.maxBarrasPorRegra} barras atingido; geração truncada.`);
    }
    return false;
  }
  if (pontos.length < 2) return true;
  const clean: P3[] = [];
  for (const p of pontos) {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) return true;
    pushPoint(clean, [p[0], p[1], p[2]]);
  }
  const comprimentoM = comprimentoPolilinha3D(clean);
  if (!(comprimentoM > 1e-9)) return true;
  if (papel !== 'estribo' && papel !== 'estriboVertical' && papel !== 'conector') {
    const d = regra.bitolaMm / 1000;
    const maximoM = (regra.comprimentoMaximoMm ?? COMPRIMENTO_BARRA_PADRAO_MM) / 1000;
    const pecas = partirNoComprimentoMaximo(clean, maximoM, (regra.emendaDiametros ?? EMENDA_PADRAO_DIAMETROS) * d, d, sink.centro, comprimentoM > maximoM ? sink.zonasDeEmenda?.(face, clean) : undefined);
    if (pecas) {
      const ganchos = opts.ganchos ?? [];
      // as peças de uma mesma barra levam a mesma marca, para o desenho cotar o transpasse entre elas
      const emenda = `${opts.prefixo ?? sink.prefix}:e${sink.seq + 1}`;
      // com um gancho só, ele é da ponta em que o caminho vira
      const viraNoInicio = ganchos.length === 1 && comecaVirando(clean);
      return pecas.every((peca, k) => {
        const daPeca = [
          ...(k === 0 && (ganchos.length > 1 || viraNoInicio) ? ganchos.slice(0, 1) : []),
          ...(k === pecas.length - 1 && (ganchos.length > 1 || (ganchos.length === 1 && !viraNoInicio)) ? ganchos.slice(-1) : []),
        ];
        return pushBar(sink, { ...regra, comprimentoMaximoMm: 0 }, papel, face, peca, { ...opts, ganchos: daPeca, emenda });
      });
    }
  }
  sink.seq += 1;
  const id = `${opts.prefixo ?? sink.prefix}:b${sink.seq}`;
  const bitolaMm = regra.bitolaMm;
  const diametroM = bitolaMm / 1000;
  sink.barras.push({
    id,
    papel,
    ...(face !== undefined ? { face } : {}),
    bitolaMm,
    material: materialOf(regra),
    pontos: clean,
    comprimentoM,
    pesoKg: comprimentoM * pesoAcoKgPorMetro(bitolaMm),
    diametroM,
    raioM: diametroM / 2,
    comprimentoCorteM: comprimentoM,
    ganchos: (opts.ganchos ?? []).map((g) => ({ ...g })),
    ...(opts.emenda !== undefined ? { emenda: opts.emenda } : {}),
    ...(opts.camada !== undefined ? { camada: opts.camada } : {}),
    ...(opts.lanceIndice !== undefined ? { lanceIndice: opts.lanceIndice } : {}),
    ...(opts.espacamentoM !== undefined && Number.isFinite(opts.espacamentoM) && opts.espacamentoM > 0
      ? { espacamentoM: opts.espacamentoM }
      : {}),
    recobrimentoMm: regra.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm,
    ...(typeof regra.espacamentoCm === 'number' && Number.isFinite(regra.espacamentoCm) && regra.espacamentoCm > 0
      ? { espacamentoCm: regra.espacamentoCm }
      : {}),
  });
  return true;
}

/** O primeiro trecho faz ângulo com o corpo da barra (há dobra na ponta inicial). */
function comecaVirando(pts: readonly P3[]): boolean {
  if (pts.length < 3) return false;
  const u = [pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1], pts[1]![2] - pts[0]![2]];
  const meio = Math.floor(pts.length / 2);
  const v = [pts[meio]![0] - pts[meio - 1]![0], pts[meio]![1] - pts[meio - 1]![1], pts[meio]![2] - pts[meio - 1]![2]];
  const c = (u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / (Math.hypot(...u) * Math.hypot(...v) || 1);
  return c < 0.85;
}

const ZERO_RESUMO = (): ArmaduraResumo => ({ pesoTotalKg: 0, porBitola: {}, porPapel: {} });

/** Verifica se um ponto 2D está dentro do concreto (contorno e fora dos furos). */
function pointInConcrete(pt: Vec2, boundary: readonly Vec2[], holes: readonly Vec2[][]): boolean {
  if (!pointInRing(pt, boundary as Vec2[])) return false;
  for (const h of holes) if (pointInRing(pt, h as Vec2[])) return false;
  return true;
}

function pontoEmPoligonoComMargem(pt: Vec2, poly: readonly Vec2[], margem: number): boolean {
  if (!pointInRing(pt, poly as Vec2[])) return false;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-18) continue;
    const t = clamp(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2, 0, 1);
    const qx = a.x + dx * t;
    const qy = a.y + dy * t;
    if (Math.hypot(pt.x - qx, pt.y - qy) < margem - 1e-9) return false;
  }
  return true;
}

/** Maior distância ao longo de `dir` a partir de `from` permanecendo no polígono com margem (passo + binário). */
function alcanceLivreNoPoligono(from: Vec2, dir: Vec2, poly: readonly Vec2[], margem: number): number {
  if (!pontoEmPoligonoComMargem(from, poly, margem)) return 0;
  const passo = 0.005;
  let ok = 0;
  for (let d = passo; d <= 20; d += passo) {
    const p = { x: from.x + dir.x * d, y: from.y + dir.y * d };
    if (!pontoEmPoligonoComMargem(p, poly, margem)) {
      let lo = ok;
      let hi = d;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        const q = { x: from.x + dir.x * mid, y: from.y + dir.y * mid };
        if (pontoEmPoligonoComMargem(q, poly, margem)) lo = mid;
        else hi = mid;
      }
      return lo;
    }
    ok = d;
  }
  return ok;
}

/**
 * Segmentos de borda deslocados para dentro do concreto por `inset` (cobrimento + raio), aparados nas pontas
 * em `inset` ao longo da aresta.
 */
function bordaInsetSegments(
  ring: readonly Vec2[],
  boundary: readonly Vec2[],
  holes: readonly Vec2[][],
  inset: number,
): Array<[Vec2, Vec2]> {
  const out: Array<[Vec2, Vec2]> = [];
  const n = ring.length;
  if (n < 2) return out;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len <= 2 * inset + 1e-6) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const nx = -uy;
    const ny = ux;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const probe = Math.min(Math.max(inset * 0.25, 1e-4), 0.01);
    const sidePos = pointInConcrete({ x: mid.x + nx * probe, y: mid.y + ny * probe }, boundary, holes);
    const sg = sidePos ? 1 : -1;
    const pA = { x: a.x + ux * inset + nx * sg * inset, y: a.y + uy * inset + ny * sg * inset };
    const pB = { x: b.x - ux * inset + nx * sg * inset, y: b.y - uy * inset + ny * sg * inset };
    if (!pointInConcrete(pA, boundary, holes) || !pointInConcrete(pB, boundary, holes)) continue;
    out.push([pA, pB]);
  }
  return out;
}

// --- Ganchos de malha em plano horizontal (laje/piso/sapata) e estribo perimetral poligonal ------------------------

/**
 * Barra horizontal de malha (segmento pA→pB, z linear zA→zB) com ganchos configuráveis por extremidade dobrando
 * para dentro da espessura (face inferior → +Z; face superior → −Z). O eixo é retraído pelo raio de dobra em cada
 * ponta para que arcos/trechos retos permaneçam no segmento útil; se a espessura útil/segmento não comportar, o
 * trecho reto é encurtado e, se ainda assim não couber, o gancho é ignorado com aviso. Todos os pontos ficam dentro
 * dos limites de Z fornecidos (`limitesZ` avalia a espessura/cobrimento no XY de cada ponto) e do segmento recortado.
 */
function barraMalhaHorizontalComGanchos(
  pA: Vec2,
  pB: Vec2,
  zA: number,
  zB: number,
  face: 'inferior' | 'superior',
  regra: ArmaduraDef,
  limitesZ: (pt: Vec2) => [number, number],
  avisar: (texto: string) => void,
  idElemento: string,
  alvoOpostoZ?: (ponta: 'inicio' | 'fim', pt: Vec2) => number | null,
): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } {
  const dx = pB.x - pA.x;
  const dy = pB.y - pA.y;
  const lenXY = Math.hypot(dx, dy);
  const reta: P3[] = [
    [pA.x, pA.y, zA],
    [pB.x, pB.y, zB],
  ];
  if (!(lenXY > 1e-9)) return { pontos: reta, ganchos: [] };
  const ux = dx / lenXY;
  const uy = dy / lenXY;
  const travel: P3 = [ux, uy, 0];
  const turn: P3 = [0, 0, face === 'inferior' ? 1 : -1];
  const gIni = parametrosGancho(regra, ganchoEfetivo(regra, 'inicio', 0), 'inicio');
  const gFim = parametrosGancho(regra, ganchoEfetivo(regra, 'fim', 0), 'fim');
  if (!(gIni.angulo > 0) && !(gFim.angulo > 0)) return { pontos: reta, ganchos: [] };

  /** Comprimento reto para a ponta alcançar o alvo oposto (face/malha), a partir do eixo da barra. */
  const retoAteAlvo = (
    ponta: 'inicio' | 'fim',
    g: ReturnType<typeof parametrosGancho>,
    zEixo: number,
    pt: Vec2,
  ): number => {
    const padrao = g.reto; // fixo (quando configurado) ou automático
    if (g.modo !== 'ateFaceOposta') return padrao;
    if (g.angulo === 180) {
      avisar(
        `Elemento ${idElemento}: dobra até a face oposta não se aplica ao gancho de 180° da malha Ø${regra.bitolaMm}mm; usando comprimento automático.`,
      );
      return padrao;
    }
    const limite = limitesZ(pt);
    const alvo = alvoOpostoZ?.(ponta, pt) ?? (face === 'inferior' ? limite[1] : limite[0]);
    const sinal = face === 'inferior' ? 1 : -1;
    const delta = sinal * (alvo - zEixo);
    const a = (g.angulo * Math.PI) / 180;
    const sin = Math.sin(a);
    if (!(sin > 1e-6)) return padrao;
    const reto = (delta - g.raio * (1 - Math.cos(a))) / sin;
    if (reto < -1e-6) {
      avisar(
        `Elemento ${idElemento}: sem espaço para a dobra até a face/malha oposta na malha Ø${regra.bitolaMm}mm; mantendo o gancho mínimo.`,
      );
      return 0;
    }
    return Math.max(0, reto);
  };

  const pontoEmS = (s: number): P3 => {
    const t = lenXY > 1e-12 ? clamp(s / lenXY, 0, 1) : 0;
    return [pA.x + dx * t, pA.y + dy * t, zA + (zB - zA) * t];
  };
  const dentro = (p: P3): boolean => {
    const [lo, hi] = limitesZ({ x: p[0], y: p[1] });
    if (!(Number.isFinite(p[2]) && p[2] >= lo - 1e-7 && p[2] <= hi + 1e-7)) return false;
    const s = (p[0] - pA.x) * ux + (p[1] - pA.y) * uy;
    return s >= -1e-7 && s <= lenXY + 1e-7;
  };
  const construir = (
    ativaIni: boolean,
    ativaFim: boolean,
    retoIni: number,
    retoFim: number,
  ): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } | null => {
    const retIni = ativaIni ? gIni.raio : 0;
    const retFim = ativaFim ? gFim.raio : 0;
    if (!(lenXY > retIni + retFim + 1e-6)) return null;
    const shaft: P3[] = [pontoEmS(retIni), pontoEmS(lenXY - retFim)];
    return construirBarraComGanchos(shaft, {
      anguloGraus: 0,
      raioDobraM: 0,
      compRetoM: 0,
      travelInicio: travel,
      turnInicio: turn,
      travelFim: travel,
      turnFim: turn,
      anguloInicio: ativaIni ? gIni.angulo : 0,
      anguloFim: ativaFim ? gFim.angulo : 0,
      raioInicio: gIni.raio,
      raioFim: gFim.raio,
      compRetoInicio: retoIni,
      compRetoFim: retoFim,
    });
  };
  const pediuIni = gIni.angulo > 0;
  const pediuFim = gFim.angulo > 0;
  let ativaIni = pediuIni;
  let ativaFim = pediuFim;
  const alvoRetoIni = pediuIni ? retoAteAlvo('inicio', gIni, zA, pA) : 0;
  const alvoRetoFim = pediuFim ? retoAteAlvo('fim', gFim, zB, pB) : 0;
  let retoIni = alvoRetoIni;
  let retoFim = alvoRetoFim;
  let encurtou = false;
  if (ativaIni) {
    let ok = false;
    for (let it = 0; it < 8; it++) {
      const Lh = alvoRetoIni * (it === 0 ? 1 : 0.5 ** it);
      const cand = construir(true, false, Lh, 0);
      if (cand && cand.pontos.every(dentro)) {
        retoIni = Lh;
        if (Lh < gIni.reto - 1e-9) encurtou = true;
        ok = true;
        break;
      }
    }
    if (!ok) ativaIni = false;
  }
  if (ativaFim) {
    let ok = false;
    for (let it = 0; it < 8; it++) {
      const Lh = alvoRetoFim * (it === 0 ? 1 : 0.5 ** it);
      const cand = construir(ativaIni, true, retoIni, Lh);
      if (cand && cand.pontos.every(dentro)) {
        retoFim = Lh;
        if (Lh < gFim.reto - 1e-9) encurtou = true;
        ok = true;
        break;
      }
    }
    if (!ok) ativaFim = false;
  }
  let final: { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } | null = null;
  if (ativaIni || ativaFim) {
    const cand = construir(ativaIni, ativaFim, retoIni, retoFim);
    if (cand && cand.pontos.every(dentro)) final = cand;
    else {
      ativaIni = false;
      ativaFim = false;
    }
  }
  if (!final) {
    if (pediuIni || pediuFim) {
      avisar(
        `Elemento ${idElemento}: gancho da malha Ø${regra.bitolaMm}mm não cabe na espessura/segmento; usando barra reta.`,
      );
    }
    return { pontos: reta, ganchos: [] };
  }
  if (encurtou) {
    avisar(
      `Elemento ${idElemento}: gancho da malha Ø${regra.bitolaMm}mm encurtado para caber na espessura útil.`,
    );
  }
  if ((pediuIni && !ativaIni) || (pediuFim && !ativaFim)) {
    avisar(
      `Elemento ${idElemento}: gancho da malha Ø${regra.bitolaMm}mm não cabe na espessura útil; extremidade sem gancho.`,
    );
  }
  return final;
}

function areaAssinada2D(poly: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Polígono de offset para dentro (para CCW, normal interna é a esquerda da aresta) por interseção das arestas. */
function offsetPoligonoInterno(polyCCW: readonly Vec2[], dist: number): Vec2[] | null {
  const n = polyCCW.length;
  if (n < 3 || !(dist > 0)) return null;
  const linhas: Array<{ q: Vec2; u: Vec2 }> = [];
  for (let i = 0; i < n; i++) {
    const a = polyCCW[i]!;
    const b = polyCCW[(i + 1) % n]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 1e-9)) return null;
    const u = { x: dx / len, y: dy / len };
    const nIn = { x: -u.y, y: u.x };
    linhas.push({ q: { x: a.x + nIn.x * dist, y: a.y + nIn.y * dist }, u });
  }
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = linhas[(i - 1 + n) % n]!;
    const curr = linhas[i]!;
    const denom = prev.u.x * curr.u.y - prev.u.y * curr.u.x;
    if (Math.abs(denom) < 1e-10) {
      out.push({ x: curr.q.x, y: curr.q.y });
      continue;
    }
    const diff = { x: curr.q.x - prev.q.x, y: curr.q.y - prev.q.y };
    const t = (diff.x * curr.u.y - diff.y * curr.u.x) / denom;
    const v = { x: prev.q.x + prev.u.x * t, y: prev.q.y + prev.u.y * t };
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
    out.push(v);
  }
  if (!(Math.abs(areaAssinada2D(out)) > 1e-12)) return null;
  for (const v of out) if (!pointInRing(v, polyCCW as Vec2[])) return null;
  return out;
}

/** Arredonda cantos convexos do polígono de offset com arcos de raio ~R (cantos reflexos ficam retos). */
function arredondarLoopPoligonal(polyCCW: readonly Vec2[], R: number): Vec2[] {
  const n = polyCCW.length;
  if (n < 3) return polyCCW.map((p) => ({ ...p }));
  const out: Vec2[] = [];
  const add = (p: Vec2): void => {
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-9) return;
    out.push(p);
  };
  for (let i = 0; i < n; i++) {
    const prev = polyCCW[(i - 1 + n) % n]!;
    const v = polyCCW[i]!;
    const next = polyCCW[(i + 1) % n]!;
    let dx1 = v.x - prev.x;
    let dy1 = v.y - prev.y;
    let dx2 = next.x - v.x;
    let dy2 = next.y - v.y;
    const l1 = Math.hypot(dx1, dy1);
    const l2 = Math.hypot(dx2, dy2);
    if (!(l1 > 1e-9 && l2 > 1e-9)) {
      add(v);
      continue;
    }
    dx1 /= l1;
    dy1 /= l1;
    dx2 /= l2;
    dy2 /= l2;
    const cross = dx1 * dy2 - dy1 * dx2;
    const dot = dx1 * dx2 + dy1 * dy2;
    if (!(R > 1e-9) || !(cross > 1e-9)) {
      add(v);
      continue;
    }
    const phi = Math.atan2(cross, dot);
    if (!(phi > 1e-6) || phi > Math.PI - 1e-4) {
      add(v);
      continue;
    }
    let t = R * Math.tan(phi / 2);
    const maxT = Math.min(l1, l2) * 0.45;
    if (t > maxT) t = maxT;
    if (!(t > 1e-7)) {
      add(v);
      continue;
    }
    const r = t / Math.tan(phi / 2);
    const T1 = { x: v.x - dx1 * t, y: v.y - dy1 * t };
    const T2 = { x: v.x + dx2 * t, y: v.y + dy2 * t };
    const nLeft = { x: -dy1, y: dx1 };
    const C = { x: T1.x + nLeft.x * r, y: T1.y + nLeft.y * r };
    const ang1 = Math.atan2(T1.y - C.y, T1.x - C.x);
    const segs = Math.max(4, Math.ceil(phi / (Math.PI / 12)));
    for (let k = 0; k <= segs; k++) {
      const a = ang1 + (phi * k) / segs;
      add({ x: C.x + r * Math.cos(a), y: C.y + r * Math.sin(a) });
    }
    add(T2);
  }
  const limpo = cleanRing(out);
  return limpo.length >= 3 ? limpo : out;
}

interface Loop2D {
  pts: Vec2[];
  segLen: number[];
  cum: number[];
  total: number;
}

function prepararLoop2D(pts: Vec2[]): Loop2D {
  const n = pts.length;
  const segLen: number[] = [];
  const cum: number[] = [0];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    segLen.push(l);
    total += l;
    cum.push(total);
  }
  return { pts, segLen, cum, total };
}



interface CantoLoopPoligonal {
  indice: number;
  convexo: boolean;
  T1: Vec2;
  T2: Vec2;
  C: Vec2 | null;
  r: number;
  phi: number;
  angIni: number;
  completo: boolean;
  folgaMin: number;
}

/** Cantos do polígono de offset (CCW) com tangentes/arcos de raio até `R`; `completo` indica raio cheio `R`. */
function cantosDoLoopPoligonal(polyCCW: readonly Vec2[], R: number): CantoLoopPoligonal[] {
  const n = polyCCW.length;
  const out: CantoLoopPoligonal[] = [];
  for (let i = 0; i < n; i++) {
    const prev = polyCCW[(i - 1 + n) % n]!;
    const v = polyCCW[i]!;
    const next = polyCCW[(i + 1) % n]!;
    const sharp = (): CantoLoopPoligonal => ({
      indice: i,
      convexo: false,
      T1: { x: v.x, y: v.y },
      T2: { x: v.x, y: v.y },
      C: null,
      r: 0,
      phi: 0,
      angIni: 0,
      completo: false,
      folgaMin: 0,
    });
    let dx1 = v.x - prev.x;
    let dy1 = v.y - prev.y;
    let dx2 = next.x - v.x;
    let dy2 = next.y - v.y;
    const l1 = Math.hypot(dx1, dy1);
    const l2 = Math.hypot(dx2, dy2);
    if (!(l1 > 1e-9 && l2 > 1e-9)) {
      out.push(sharp());
      continue;
    }
    dx1 /= l1;
    dy1 /= l1;
    dx2 /= l2;
    dy2 /= l2;
    const cross = dx1 * dy2 - dy1 * dx2;
    const dot = dx1 * dx2 + dy1 * dy2;
    const phi = Math.atan2(cross, dot);
    if (!(R > 1e-9) || !(cross > 1e-9) || !(phi > 1e-6) || phi > Math.PI - 1e-4) {
      out.push(sharp());
      continue;
    }
    const tanHalf = Math.tan(phi / 2);
    const t0 = R * tanHalf;
    const maxT = Math.min(l1, l2) * 0.45;
    const t = Math.min(t0, maxT);
    if (!Number.isFinite(t0) || !(t > 1e-7)) {
      out.push(sharp());
      continue;
    }
    const r = t / tanHalf;
    const T1: Vec2 = { x: v.x - dx1 * t, y: v.y - dy1 * t };
    const T2: Vec2 = { x: v.x + dx2 * t, y: v.y + dy2 * t };
    const nLeft: Vec2 = { x: -dy1, y: dx1 };
    const C: Vec2 = { x: T1.x + nLeft.x * r, y: T1.y + nLeft.y * r };
    const angIni = Math.atan2(T1.y - C.y, T1.x - C.x);
    const completo = t0 <= maxT + 1e-9 && Math.abs(r - R) <= 1e-9 * Math.max(1, R);
    out.push({ indice: i, convexo: true, T1, T2, C, r, phi, angIni, completo, folgaMin: Math.min(l1, l2) });
  }
  return out;
}

/**
 * Estribo perimetral poligonal fechado (sapata retangular ou `outline` livre): segue o perímetro deslocado para
 * dentro por `inset = cob + Ø/2`, com cantos convexos arredondados. O fechamento fica num canto convexo do contorno
 * deslocado, com o mesmo laço/gancho de 90/135/180° do estribo retangular de pilar/viga: as duas dobras de raio `R`
 * abraçam o canto (sobrepõem o arco do canto em `min(θ, gancho)`) e os trechos retos seguem para dentro; `0` = laço
 * fechado sem gancho. Devolve uma única polilinha contínua (ou `null` se o offset falhar).
 */
function estriboPerimetral2D(
  polygon: readonly Vec2[],
  inset: number,
  R: number,
  anguloInicio: ArmaduraGanchoAngulo,
  anguloFim: ArmaduraGanchoAngulo,
  compRetoInicio: number,
  compRetoFim: number,
): { pontos: Vec2[]; ganchos: ArmaduraGanchoAplicado[] } | null {
  const cw = areaAssinada2D(polygon) < 0 ? polygon.slice().reverse() : polygon.slice();
  const offset = offsetPoligonoInterno(cw, inset);
  if (!offset) return null;
  const fallbackFechado = (): { pontos: Vec2[]; ganchos: ArmaduraGanchoAplicado[] } | null => {
    const loopPts = arredondarLoopPoligonal(offset, R);
    const loop = prepararLoop2D(loopPts);
    if (!(loop.total > 1e-6)) return null;
    const pts = loop.pts.map((p) => ({ ...p }));
    if (pts.length > 0) pts.push({ ...pts[0]! });
    return { pontos: pts, ganchos: [] };
  };
  if (!(anguloInicio > 0) && !(anguloFim > 0)) return fallbackFechado();
  if (offset.length < 3) return fallbackFechado();

  const n = offset.length;
  const cantos = cantosDoLoopPoligonal(offset, R);
  const validar = (ps: readonly Vec2[]): boolean =>
    ps.every((p) => pontoEmPoligonoComMargem(p, polygon, Math.max(0, inset - 1e-6)));
  // Prefere cantos convexos com maior folga nas arestas (mais espaço para dobras/trechos retos); empate pela ordem.
  const candidatos = cantos
    .filter((c) => c.convexo && c.completo && c.C !== null)
    .sort((a, b) => b.folgaMin - a.folgaMin || a.indice - b.indice);
  if (candidatos.length === 0) return fallbackFechado();

  const construirParaCanto = (
    s: CantoLoopPoligonal,
    retoI: number,
    retoF: number,
  ): { pontos: Vec2[]; ganchos: ArmaduraGanchoAplicado[] } => {
    const main: Vec2[] = [];
    const addMain = (p: Vec2): void => {
      const last = main[main.length - 1];
      if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-9) return;
      main.push(p);
    };
    // Caminho principal CCW do canto escolhido: sai de T2, percorre os demais cantos arredondados e chega em T1.
    addMain(s.T2);
    for (let k = 1; k <= n; k++) {
      const idx = (s.indice + k) % n;
      if (idx === s.indice) {
        addMain(s.T1);
        break;
      }
      const c = cantos[idx]!;
      addMain(c.T1);
      if (c.convexo && c.C && c.r > 1e-9) {
        const segs = Math.max(4, Math.ceil(c.phi / (Math.PI / 12)));
        for (let j = 1; j <= segs; j++) {
          const a = c.angIni + (c.phi * j) / segs;
          addMain({ x: c.C.x + c.r * Math.cos(a), y: c.C.y + c.r * Math.sin(a) });
        }
      }
    }

    const pts: Vec2[] = [];
    const add = (p: Vec2): void => {
      const last = pts[pts.length - 1];
      if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-9) return;
      pts.push(p);
    };
    const ganchos: ArmaduraGanchoAplicado[] = [];
    const C = s.C!;
    const alphaIn = s.angIni;
    const alphaOut = alphaIn + s.phi;

    // Gancho inicial (entrada do laço): trecho reto -> arco CCW de `anguloInicio` terminando em T2 (tangente uOut).
    if (anguloInicio > 0) {
      const inicioIndice = pts.length;
      const aRad = (anguloInicio * Math.PI) / 180;
      const arcStart = alphaOut - aRad;
      const Pstart: Vec2 = { x: C.x + R * Math.cos(arcStart), y: C.y + R * Math.sin(arcStart) };
      if (retoI > 1e-12) {
        add({ x: Pstart.x + retoI * Math.sin(arcStart), y: Pstart.y - retoI * Math.cos(arcStart) });
      }
      const segs = segmentosArco(anguloInicio);
      for (let i = 0; i <= segs; i++) {
        const a = arcStart + (aRad * i) / segs;
        add({ x: C.x + R * Math.cos(a), y: C.y + R * Math.sin(a) });
      }
      ganchos.push({
        anguloGraus: anguloInicio,
        comprimentoRetoM: retoI,
        raioDobraM: R,
        inicioIndice,
        fimIndice: pts.length - 1,
      });
    }

    for (const p of main) add(p);

    // Gancho final (saída do laço): arco CCW a partir de T1 por `anguloFim` + trecho reto para dentro do canto.
    if (anguloFim > 0) {
      const inicioIndice = Math.max(0, pts.length - 1);
      const aRad = (anguloFim * Math.PI) / 180;
      const segs = segmentosArco(anguloFim);
      for (let i = 1; i <= segs; i++) {
        const a = alphaIn + (aRad * i) / segs;
        add({ x: C.x + R * Math.cos(a), y: C.y + R * Math.sin(a) });
      }
      const endAngle = alphaIn + aRad;
      const Pend: Vec2 = { x: C.x + R * Math.cos(endAngle), y: C.y + R * Math.sin(endAngle) };
      if (retoF > 1e-12) {
        add({ x: Pend.x - retoF * Math.sin(endAngle), y: Pend.y + retoF * Math.cos(endAngle) });
      }
      ganchos.push({
        anguloGraus: anguloFim,
        comprimentoRetoM: retoF,
        raioDobraM: R,
        inicioIndice,
        fimIndice: pts.length - 1,
      });
    }
    return { pontos: pts, ganchos };
  };

  const fatores = [1, 0.5, 0.25, 0.125, 0.0625, 0.03125, 0.015625, 0.0078125];
  const fatoresIni = anguloInicio > 0 ? fatores : [1];
  const fatoresFim = anguloFim > 0 ? fatores : [1];
  for (const c of candidatos) {
    for (const fi of fatoresIni) {
      for (const ff of fatoresFim) {
        const res = construirParaCanto(c, compRetoInicio * fi, compRetoFim * ff);
        if (res.pontos.length >= 2 && validar(res.pontos)) return res;
      }
    }
  }
  return fallbackFechado();
}

// ---------------------------------------------------------------------------------------------------------------------
// Pilar
// ---------------------------------------------------------------------------------------------------------------------

interface ColumnEnclosure {
  estD: number;
  estCover: number;
  estMaterial: string;
}

function columnEstEnclosure(regras: ArmaduraDef[]): ColumnEnclosure {
  let estD = 0;
  let estCover = 0;
  let estMaterial: string = ARMADURA_PADROES.material;
  for (const r of regras) {
    if (r.papel !== 'estribo') continue;
    const d = r.bitolaMm / 1000;
    if (d > estD) {
      estD = d;
      estMaterial = materialOf(r);
    }
    estCover = Math.max(estCover, coverM(r));
  }
  return { estD, estCover, estMaterial };
}

function columnLongitudinalCount(innerPerim: number, regra: ArmaduraDef, round: boolean, avisos: string[], elemId: string): number {
  if (regra.quantidade !== undefined) return Math.max(1, Math.round(regra.quantidade));
  if (regra.espacamentoCm === undefined) {
    avisos.push(`Elemento ${elemId}: regra longitudinal sem espacamentoCm/quantidade; usando 15 cm.`);
  }
  const sp = (regra.espacamentoCm ?? 15) / 100;
  return Math.max(round ? 6 : 4, Math.ceil(innerPerim / Math.max(1e-3, sp)));
}

/** Informação de camada de uma regra longitudinal em uma face: índice adotado e deslocamento a partir da face (m). */
interface CamadaLongInfo {
  camada: number;
  delta: number;
}

/**
 * Planeja as camadas de regras longitudinais/pele por face: `camada` explícita ordena as camadas (0 = mais externa);
 * regras sem `camada` ocupam a primeira camada livre, na ordem em que aparecem. O deslocamento de cada camada mede a
 * espessura das camadas anteriores (maior bitola de cada uma) mais a folga entre camadas (`folgaCamadaMm`, padrão 10 mm).
 */
function planejarCamadasLongitudinais(
  regras: readonly ArmaduraDef[],
  indices: readonly number[],
  facesDe: (regra: ArmaduraDef) => readonly string[],
): Map<string, CamadaLongInfo> {
  const out = new Map<string, CamadaLongInfo>();
  const todasFaces = new Set<string>();
  for (const ri of indices) for (const f of facesDe(regras[ri]!)) todasFaces.add(f);
  for (const faceKey of todasFaces) {
    const entradas = indices.filter((ri) => facesDe(regras[ri]!).includes(faceKey));
    if (entradas.length === 0) continue;
    const atribuidas = new Map<number, number>();
    const usadas = new Set<number>();
    for (const ri of entradas) {
      const c = regras[ri]!.camada;
      if (c !== undefined) {
        atribuidas.set(ri, c);
        usadas.add(c);
      }
    }
    for (const ri of entradas) {
      if (atribuidas.has(ri)) continue;
      let c = 0;
      while (usadas.has(c)) c += 1;
      atribuidas.set(ri, c);
      usadas.add(c);
    }
    const espessura = new Map<number, number>();
    for (const ri of entradas) {
      const c = atribuidas.get(ri)!;
      espessura.set(c, Math.max(espessura.get(c) ?? 0, regras[ri]!.bitolaMm / 1000));
    }
    const camadas = [...espessura.keys()].sort((a, b) => a - b);
    let delta = 0;
    for (const c of camadas) {
      for (const ri of entradas) {
        if (atribuidas.get(ri) === c) out.set(`${ri}|${faceKey}`, { camada: c, delta });
      }
      const folgaMm = Math.max(
        0,
        ...entradas
          .filter((ri) => atribuidas.get(ri) === c)
          .map((ri) => regras[ri]!.folgaCamadaMm ?? 10),
      );
      delta += (espessura.get(c) ?? 0) + folgaMm / 1000;
    }
  }
  return out;
}

type ColumnFaceKey = 'A' | 'B' | 'C' | 'D' | 'cantos' | 'ambas' | 'round';

function columnFaceKey(face: ArmaduraFace | undefined): ColumnFaceKey {
  if (face === 'A' || face === 'B' || face === 'C' || face === 'D' || face === 'cantos') return face;
  return 'ambas';
}

/**
 * Limite da coordenada no outro eixo de uma face retangular arredondada (estribo): dado o afastamento `coordAbs` no
 * eixo normal à face, devolve o máximo no eixo ao longo da face, considerando o arco de canto de raio `rho` centrado
 * em `cNormal`/`cOutro` e o limite reto de cobrimento `limiteBoxOutro`.
 */
function limiteOutroEixo(
  coordAbs: number,
  cNormal: number,
  cOutro: number,
  rho: number,
  limiteBoxOutro: number,
): number {
  if (!(rho > 1e-9)) return limiteBoxOutro;
  if (coordAbs <= cNormal) return Math.min(limiteBoxOutro, cOutro + rho);
  const d = coordAbs - cNormal;
  if (d >= rho) return Math.min(limiteBoxOutro, cOutro);
  return Math.min(limiteBoxOutro, cOutro + Math.sqrt(Math.max(0, rho * rho - d * d)));
}

/**
 * Transpasse superior de uma longitudinal do pilar: sobe reta até o nível do topo, desvia em rampa suave para dentro
 * (rampa de 6 desvios, dentro da zona do transpasse) e segue reta até o comprimento `lapM` acima do nível. O desvio é um
 * diâmetro mais uma folga (e mais o recuo real da seção de cima quando ela é menor). Barra de canto desvia para um lado só (o eixo da face mais longa);
 * barra de face, perpendicular à face; barra redonda, para o centro.
 */
function desvioParaDentro(
  pt: Vec2,
  o: { d: number; type: ColumnType; tipoAcima: ColumnType; Lx0: number; Ly0: number; stay: boolean },
): Vec2 | null {
  const { d, type, tipoAcima, Lx0, Ly0, stay } = o;
  const folga = 0.01;
  const base = d + folga;
  const recuoX = Math.max(0, (type.width - tipoAcima.width) / 2);
  const recuoY = Math.max(0, (type.depth - tipoAcima.depth) / 2);
  let ox = 0;
  let oy = 0;
  if (stay) {
    const r = Math.hypot(pt.x, pt.y);
    if (r > 1e-6) {
      const f = Math.min(base + Math.max(0, (type.width - tipoAcima.width) / 2), r * 0.9);
      ox = (-pt.x / r) * f;
      oy = (-pt.y / r) * f;
    }
  } else {
    const tol = Math.max(0.03, d * 1.5);
    const naX = Math.abs(pt.x) >= Lx0 - tol;
    const naY = Math.abs(pt.y) >= Ly0 - tol;
    if (!naX && !naY) return null;
    if (naX && naY) {
      // Barra de canto: desvia para UM lado só (o eixo da face mais longa), como o ferro dobrado num plano; as quatro dos cantos
      // ficam iguais (espelhadas) e entram na mesma posição da tabela. O outro eixo só recua quando a seção de cima é menor.
      const principalX = Math.abs(pt.x) > Math.abs(pt.y) + 1e-6;
      const dx = principalX ? base + recuoX : recuoX;
      const dy = principalX ? recuoY : base + recuoY;
      if (dx > 0) ox = -Math.sign(pt.x) * Math.min(dx, Math.abs(pt.x) * 1.8);
      if (dy > 0) oy = -Math.sign(pt.y) * Math.min(dy, Math.abs(pt.y) * 1.8);
    } else if (naX) ox = -Math.sign(pt.x) * Math.min(base + recuoX, Math.abs(pt.x) * 1.8);
    else oy = -Math.sign(pt.y) * Math.min(base + recuoY, Math.abs(pt.y) * 1.8);
  }
  return { x: ox, y: oy };
}

function comTranspasseSuperior(
  pts: P3[],
  pt: Vec2,
  o: { span: { z0: number; height: number }; lapM: number; d: number; type: ColumnType; tipoAcima: ColumnType; Lx0: number; Ly0: number; stay: boolean },
): P3[] {
  const { span, lapM } = o;
  const desvioXY = desvioParaDentro(pt, o);
  if (!desvioXY) return pts;
  const { x: ox, y: oy } = desvioXY;
  const zNivel = span.z0 + span.height;
  // Rampa de 6 desvios, no máximo metade do transpasse (o resto do transpasse segue reto, já fora do lugar da barra de cima).
  const desvio = Math.hypot(ox, oy);
  const rampa = Math.max(Math.min(6 * desvio, lapM / 2), 3 * desvio);
  const zTopo = zNivel + Math.max(lapM, rampa + 0.05);
  const out = pts.slice(0, -1);
  out.push([pt.x, pt.y, zNivel], [pt.x + ox, pt.y + oy, zNivel + rampa], [pt.x + ox, pt.y + oy, zTopo]);
  return out;
}

function generateColumn(project: Project, col: Column, type: ColumnType, regras: ArmaduraDef[], sink: Sink): void {
  const span = columnElevationSpan(project, col);
  if (!(span.height > 0)) {
    sink.avisos.push(`Elemento ${col.id}: altura do pilar inválida.`);
    return;
  }
  const enc = columnEstEnclosure(regras);
  const cos = Math.cos(col.rotation);
  const sin = Math.sin(col.rotation);
  const toWorld = (p: Vec2, z: number): P3 => [
    col.at.x + p.x * cos - p.y * sin,
    col.at.y + p.x * sin + p.y * cos,
    z,
  ];
  const toWorld3 = (p: P3): P3 => toWorld({ x: p[0], y: p[1] }, p[2]);
  /** Posições já ocupadas por longitudinais de regras anteriores (evita barras de regras distintas sobrepostas). */
  const ocupadosLong: Array<{ x: number; y: number; r: number }> = [];
  const indicesLongCol = regras.map((r, i) => (r.papel === 'longitudinal' ? i : -1)).filter((i) => i >= 0);
  const planoLong = planejarCamadasLongitudinais(regras, indicesLongCol, (r) =>
    [type.shape === 'round' ? 'round' : columnFaceKey(r.face)],
  );
  const maxRadLong = Math.max(0, ...indicesLongCol.map((i) => regras[i]!.bitolaMm / 1000 / 2));
  const acima = indicesLongCol.length > 0 ? pilarAcima(project, col) : null;

  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    const face = regra.face;
    if (regra.papel === 'longitudinal') {
      const d = regra.bitolaMm / 1000;
      const rad = d / 2;
      const cover = coverM(regra);
      const coverInside = Math.max(cover, enc.estCover);
      const estD = enc.estD;
      const stay = type.shape === 'round';
      const faceKey = stay ? 'round' : columnFaceKey(face);
      const camadaInfo = planoLong.get(`${ri}|${faceKey}`) ?? { camada: regra.camada ?? 0, delta: 0 };
      const deltaCamada = camadaInfo.delta;
      const gIni = parametrosGancho(regra, ganchoEfetivo(regra, 'inicio', 0), 'inicio');
      // Transpasse superior: com pilar em cima, a barra sobe além do nível e não leva gancho no topo.
      const lapM = acima ? comprimentoTranspasseM(regra) : 0;
      const gFimBase = parametrosGancho(regra, ganchoEfetivo(regra, 'fim', 0), 'fim');
      const gFim = lapM > 0 ? { ...gFimBase, angulo: 0 as const } : gFimBase;

      // Dimensões do contorno interno do estribo (centro da barra de estribo) e do retângulo útil da barra longitudinal.
      // O contorno útil é o retângulo erodido pelo estribo + raio da barra: meias dimensões Lx0/Ly0 e raio de canto
      // rho = Rst - radEst - rad. Se rho <= 0 (barra grande para o raio de dobra do estribo), os cantos ficam retos
      // (±Lx0, ±Ly0) e a barra continua cabendo no meio das faces — a dobra só limita os cantos.
      const radEst = estD / 2;
      const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, enc.estMaterial) : 0;
      const rhoBase = estD > 0 ? Rst - radEst - rad : 0;
      const Lx0 = type.width / 2 - coverInside - estD - rad;
      const Ly0 = type.depth / 2 - coverInside - estD - rad;
      const rInner = type.width / 2 - coverInside - estD - rad;
      if (stay ? !(rInner > 1e-6) : !(Lx0 > 1e-6 && Ly0 > 1e-6)) {
        sink.avisos.push(`Elemento ${col.id}: seção insuficiente para longitudinal Ø${regra.bitolaMm}mm com recobrimento/estribo; regra ignorada.`);
        continue;
      }
      // Separação mínima entre dois longitudinais: diâmetro + folga pequena.
      const rhoPerim = Math.max(0, rhoBase);
      const innerPerim = stay ? 2 * Math.PI * rInner : 4 * (Lx0 + Ly0) - 8 * rhoPerim + 2 * Math.PI * rhoPerim;
      const capPerim = Math.max(1, Math.floor((stay ? innerPerim : 2 * Math.PI * Math.max(0, rInner)) / Math.max(1e-4, d * 1.05 + 0.002)));
      const faceC = face === 'C' || face === 'D';
      const faceEspecifica = !stay && (face === 'A' || face === 'B' || face === 'C' || face === 'D');
      const faceCantos = !stay && face === 'cantos';
      const recuoCanto = rad + maxRadLong + 0.002;
      let count: number;
      let locais: Vec2[];
      if (faceCantos) {
        // Cantos: uma barra na diagonal interna de cada canto arredondado do contorno já deslocado pela camada.
        if (regra.quantidade !== undefined && Math.round(regra.quantidade) !== 4) {
          sink.avisos.push(`Elemento ${col.id}: face "cantos" gera 4 barras (quantidade ${regra.quantidade} ignorada).`);
        }
        const hxL = Lx0 - deltaCamada;
        const hyL = Ly0 - deltaCamada;
        if (!(hxL > 1e-6 && hyL > 1e-6)) {
          sink.avisos.push(`Elemento ${col.id}: camada ${camadaInfo.camada} não cabe na seção para longitudinal Ø${regra.bitolaMm}mm; regra ignorada.`);
          continue;
        }
        const canto = contornoArredondado(hxL, hyL, rhoBase - deltaCamada);
        const dx = canto.rho / Math.SQRT2;
        const cx = canto.cx + dx;
        const cy = canto.cy + dx;
        locais = [
          { x: -cx, y: -cy },
          { x: cx, y: -cy },
          { x: cx, y: cy },
          { x: -cx, y: cy },
        ];
        count = 4;
      } else if (faceEspecifica) {
        // Regra presa a uma face: quantidade é o número de barras NAQUELA face, no trecho reto entre cantos.
        const hxL = Lx0 - deltaCamada;
        const hyL = Ly0 - deltaCamada;
        if (!(hxL > 1e-6 && hyL > 1e-6)) {
          sink.avisos.push(`Elemento ${col.id}: camada ${camadaInfo.camada} não cabe na seção para longitudinal Ø${regra.bitolaMm}mm; regra ignorada.`);
          continue;
        }
        const cont = contornoArredondado(hxL, hyL, rhoBase - deltaCamada);
        const coordNormal = faceC ? cont.hy : cont.hx;
        // Trecho reto útil da face: face C/D ao longo de x (meia largura ±cont.cx); face A/B ao longo de y (±cont.cy).
        const alongMax = faceC ? cont.cx : cont.cy;
        let limiteOutro = alongMax - recuoCanto;
        if (!(limiteOutro > 1e-6)) {
          if (regra.quantidade !== undefined && Math.round(regra.quantidade) > 1) {
            sink.avisos.push(`Elemento ${col.id}: face ${face} sem trecho reto suficiente para ${regra.quantidade} barras; usando 1 no meio.`);
          }
          limiteOutro = 0;
        }
        if (regra.quantidade !== undefined) count = Math.max(1, Math.round(regra.quantidade));
        else {
          if (regra.espacamentoCm === undefined) {
            sink.avisos.push(`Elemento ${col.id}: regra longitudinal sem espacamentoCm/quantidade; usando 15 cm.`);
          }
          const sp = Math.max(1e-3, (regra.espacamentoCm ?? 15) / 100);
          count = limiteOutro > 1e-6 ? Math.max(1, Math.ceil((2 * limiteOutro) / sp) + 1) : 1;
        }
        const capFace = limiteOutro > 1e-6 ? Math.max(1, Math.floor((2 * limiteOutro) / Math.max(1e-4, d * 1.05 + 0.002)) + 1) : 1;
        if (count > capFace) {
          sink.avisos.push(`Elemento ${col.id}: quantidade ${count} de longitudinais não cabe na face ${face} sem sobreposição; limitada a ${capFace}.`);
          count = capFace;
        }
        if (limiteOutro <= 1e-6) {
          locais = [{ x: faceC ? 0 : face === 'A' ? -coordNormal : coordNormal, y: faceC ? (face === 'C' ? -coordNormal : coordNormal) : 0 }];
        } else if (count <= 1) {
          locais = [faceC ? { x: 0, y: face === 'C' ? -coordNormal : coordNormal } : { x: face === 'A' ? -coordNormal : coordNormal, y: 0 }];
        } else {
          locais = Array.from({ length: count }, (_, k) => {
            const t = -limiteOutro + (2 * limiteOutro * k) / (count - 1);
            return faceC
              ? { x: t, y: face === 'C' ? -coordNormal : coordNormal }
              : { x: face === 'A' ? -coordNormal : coordNormal, y: t };
          });
        }
      } else {
        count = columnLongitudinalCount(innerPerim, regra, stay, sink.avisos, col.id);
        if (count > capPerim) {
          sink.avisos.push(`Elemento ${col.id}: quantidade ${count} de longitudinais não cabe sem sobreposição; limitada a ${capPerim}.`);
          count = capPerim;
        }
        if (stay) {
          const rLayer = rInner - deltaCamada;
          if (!(rLayer > 1e-6)) {
            sink.avisos.push(`Elemento ${col.id}: camada ${camadaInfo.camada} não cabe na seção circular; regra ignorada.`);
            continue;
          }
          const filtrado = filtrarSobreposicao(pontosCirculo(rLayer, count), d * 1.02 + 0.002);
          locais = filtrado.pontos;
          if (filtrado.cortados > 0) sink.avisos.push(`Elemento ${col.id}: ${filtrado.cortados} longitudinal(is) descartado(s) por sobreposição na seção circular.`);
        } else {
          const hxL = Lx0 - deltaCamada;
          const hyL = Ly0 - deltaCamada;
          if (!(hxL > 1e-6 && hyL > 1e-6)) {
            sink.avisos.push(`Elemento ${col.id}: camada ${camadaInfo.camada} não cabe na seção para longitudinal Ø${regra.bitolaMm}mm; regra ignorada.`);
            continue;
          }
          const dist = distribuirLongitudinaisRetangulo(hxL, hyL, rhoBase - deltaCamada, count, d);
          locais = dist.pontos;
          if (dist.cortados > 0) sink.avisos.push(`Elemento ${col.id}: ${dist.cortados} longitudinal(is) descartado(s) por sobreposição na seção.`);
          if (count >= 4 && locais.length < 4) {
            sink.avisos.push(`Elemento ${col.id}: não foi possível distribuir 4 longitudinais na seção; regra ignorada.`);
            continue;
          }
        }
      }
      // Colisão entre regras diferentes: não deixa duas barras ocuparem o mesmo espaço (ex.: mesma face/camada em duas regras).
      {
        const aceitos: Vec2[] = [];
        let conflitos = 0;
        for (const pt of locais) {
          const colide = ocupadosLong.some((o) => Math.hypot(pt.x - o.x, pt.y - o.y) < o.r + rad + 0.002 - 1e-9);
          if (colide) {
            conflitos += 1;
            continue;
          }
          aceitos.push(pt);
          ocupadosLong.push({ x: pt.x, y: pt.y, r: rad });
        }
        if (conflitos > 0) {
          sink.avisos.push(`Elemento ${col.id}: ${conflitos} longitudinal(is) descartado(s) por sobreposição com outra regra de armadura.`);
        }
        locais = aceitos;
        if (locais.length === 0) continue;
      }
      const zMin = cover + rad;
      const zMax = span.height - cover - rad;
      if (!(zMax > zMin + 1e-6)) {
        sink.avisos.push(`Elemento ${col.id}: altura insuficiente para longitudinal Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      if ((gIni.modo === 'ateFaceOposta' && gIni.angulo === 180) || (gFim.modo === 'ateFaceOposta' && gFim.angulo === 180)) {
        const av = `Elemento ${col.id}: dobra até a face oposta não se aplica ao gancho de 180° do longitudinal; usando comprimento automático.`;
        if (!sink.avisos.includes(av)) sink.avisos.push(av);
      }
      const alturaGanchoInsuficiente =
        (gIni.angulo > 0 || gFim.angulo > 0) &&
        zMax - zMin <= (gIni.angulo > 0 ? gIni.raio : 0) + (gFim.angulo > 0 ? gFim.raio : 0) + 1e-6;
      for (const pt of locais) {
        if (alturaGanchoInsuficiente) {
          sink.avisos.push(`Elemento ${col.id}: altura insuficiente para gancho do longitudinal; usando barra reta.`);
          pushBar(sink, regra, regra.papel, face, [toWorld(pt, span.z0 + zMin), toWorld(pt, span.z0 + zMax)], { camada: camadaInfo.camada });
          continue;
        }
        const dirCentroX = Math.abs(pt.x) + Math.abs(pt.y) > 1e-9 ? -pt.x : 1;
        const dirCentroY = Math.abs(pt.x) + Math.abs(pt.y) > 1e-9 ? -pt.y : 0;
        const angRadial = Math.atan2(dirCentroY, dirCentroX);
        const hdir = norm3([dirCentroX, dirCentroY, 0]);
        // Limita o gancho à seção interna (cobrimento + raio da barra) e à altura útil.
        const dentro = (p: P3): boolean => {
          if (p[2] < span.z0 + cover + rad - 1e-7 || p[2] > span.z0 + span.height - cover - rad + 1e-7) return false;
          if (stay) return Math.hypot(p[0], p[1]) <= type.width / 2 - cover - rad + 1e-7;
          return Math.abs(p[0]) <= type.width / 2 - cover - rad + 1e-7 && Math.abs(p[1]) <= type.depth / 2 - cover - rad + 1e-7;
        };
        const giros = [0, Math.PI / 2, -Math.PI / 2, Math.PI / 4, -Math.PI / 4, (3 * Math.PI) / 4, -(3 * Math.PI) / 4, Math.PI];
        type CandidatoPilar = { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] };
        const construirCandidato = (
          ativaIni: boolean,
          ativaFim: boolean,
          turnIni: P3,
          turnFim: P3,
          retoIni: number,
          retoFim: number,
        ): CandidatoPilar | null => {
          const shaftLo = zMin + (ativaIni ? gIni.raio : 0);
          const shaftHi = zMax - (ativaFim ? gFim.raio : 0);
          if (shaftHi - shaftLo < 1e-6) return null;
          const shaft: P3[] = [
            [pt.x, pt.y, span.z0 + shaftLo],
            [pt.x, pt.y, span.z0 + shaftHi],
          ];
          return construirBarraComGanchos(shaft, {
            anguloGraus: 0,
            raioDobraM: 0,
            compRetoM: 0,
            travelInicio: [0, 0, 1],
            turnInicio: turnIni,
            travelFim: [0, 0, 1],
            turnFim: turnFim,
            anguloInicio: ativaIni ? gIni.angulo : 0,
            anguloFim: ativaFim ? gFim.angulo : 0,
            raioInicio: gIni.raio,
            raioFim: gFim.raio,
            compRetoInicio: retoIni,
            compRetoFim: retoFim,
          });
        };
        // Prefere o gancho radial para dentro; se o trecho reto cheio não couber (ex.: barra no meio da face curta),
        // tenta a mesma dobra girada no plano da seção antes de encurtar o trecho reto. Cada ponta é escolhida
        // independentemente (ângulos/trechos retos próprios), mantendo o comportamento radial do legado.
        const pediuIni = gIni.angulo > 0;
        const pediuFim = gFim.angulo > 0;
        let ativaIni = pediuIni;
        let ativaFim = pediuFim;
        let turnIni: P3 = hdir;
        let turnFim: P3 = hdir;
        let retoIni = gIni.reto;
        let retoFim = gFim.reto;
        const retoParaTurnPilar = (
          ponta: 'inicio' | 'fim',
          g: ReturnType<typeof parametrosGancho>,
          turn: P3,
          ativaIniTeste: boolean,
          ativaFimTeste: boolean,
        ): number => {
          if (g.modo !== 'ateFaceOposta' || g.angulo === 180) return g.reto;
          const shaftLo = zMin + (ativaIniTeste ? gIni.raio : 0);
          const shaftHi = zMax - (ativaFimTeste ? gFim.raio : 0);
          const shaftPt: P3 = ponta === 'inicio' ? [pt.x, pt.y, shaftLo] : [pt.x, pt.y, shaftHi];
          const arco = ponta === 'inicio'
            ? arcoPlano(shaftPt, [0, 0, -1], turn, g.angulo, g.raio)
            : arcoPlano(shaftPt, [0, 0, 1], turn, g.angulo, g.raio);
          const rInner = type.width / 2 - cover - rad;
          const alcance = alcanceRaioSecao(
            arco.fim,
            arco.dirFim,
            rInner,
            type.depth / 2 - cover - rad,
            zMin,
            zMax,
            stay,
            rInner,
          );
          return Math.max(0, alcance - 1e-6);
        };
        const escolherPonta = (
          ponta: 'inicio' | 'fim',
          g: ReturnType<typeof parametrosGancho>,
          outraAtiva: boolean,
          outroTurn: P3,
          outroReto: number,
        ): { turn: P3; reto: number } | null => {
          const ativaIniTeste = ponta === 'inicio' ? true : outraAtiva;
          const ativaFimTeste = ponta === 'fim' ? true : outraAtiva;
          const testar = (turn: P3, reto: number): boolean => {
            const turnIniTeste = ponta === 'inicio' ? turn : outroTurn;
            const turnFimTeste = ponta === 'fim' ? turn : outroTurn;
            const retoIniTeste = ponta === 'inicio' ? reto : outroReto;
            const retoFimTeste = ponta === 'fim' ? reto : outroReto;
            const cand = construirCandidato(ativaIniTeste, ativaFimTeste, turnIniTeste, turnFimTeste, retoIniTeste, retoFimTeste);
            return !!cand && cand.pontos.every(dentro);
          };
          for (const giro of giros) {
            const a = angRadial + giro;
            const dirG: P3 = [Math.cos(a), Math.sin(a), 0];
            const retoG = retoParaTurnPilar(ponta, g, dirG, ativaIniTeste, ativaFimTeste);
            if (testar(dirG, retoG)) return { turn: dirG, reto: retoG };
          }
          if (g.modo === 'ateFaceOposta' && g.angulo !== 180) return null;
          for (let it = 0; it < 8; it++) {
            const Lr = g.reto * (it === 0 ? 1 : 0.5 ** it);
            if (testar(hdir, Lr)) return { turn: hdir, reto: Lr };
          }
          return null;
        };
        if (ativaIni) {
          const r = escolherPonta('inicio', gIni, false, hdir, 0);
          if (r) {
            turnIni = r.turn;
            retoIni = r.reto;
          } else {
            ativaIni = false;
          }
        }
        if (ativaFim) {
          const r = escolherPonta('fim', gFim, ativaIni, turnIni, retoIni);
          if (r) {
            turnFim = r.turn;
            retoFim = r.reto;
          } else {
            ativaFim = false;
          }
        }
        let ptsLocal: P3[] = [
          [pt.x, pt.y, span.z0 + zMin],
          [pt.x, pt.y, span.z0 + zMax],
        ];
        let ganchos: ArmaduraGanchoAplicado[] = [];
        let avisouQuedaReta = false;
        const final = construirCandidato(ativaIni, ativaFim, turnIni, turnFim, retoIni, retoFim);
        if (final && final.pontos.every(dentro)) {
          ptsLocal = final.pontos;
          ganchos = final.ganchos;
        } else {
          if (pediuIni || pediuFim) {
            avisouQuedaReta = true;
            sink.avisos.push(`Elemento ${col.id}: gancho do longitudinal não cabe na seção; usando barra reta.`);
          }
          ptsLocal = [
            [pt.x, pt.y, span.z0 + zMin],
            [pt.x, pt.y, span.z0 + zMax],
          ];
          ganchos = [];
        }
        if (!avisouQuedaReta && ((pediuIni && !ativaIni) || (pediuFim && !ativaFim))) {
          sink.avisos.push(
            ganchos.length === 0
              ? `Elemento ${col.id}: gancho do longitudinal não cabe na seção; usando barra reta.`
              : `Elemento ${col.id}: gancho do longitudinal não cabe na seção; extremidade sem gancho.`,
          );
        }
        if (lapM > 0 && acima) ptsLocal = comTranspasseSuperior(ptsLocal, pt, { span, lapM, d, type, tipoAcima: acima.tipo, Lx0, Ly0, stay });
        if (!pushBar(sink, regra, regra.papel, face, ptsLocal.map(toWorld3), { ganchos, camada: camadaInfo.camada })) return;
      }
    } else if (regra.papel === 'estribo') {
      const d = regra.bitolaMm / 1000;
      const rad = d / 2;
      const cover = coverM(regra);
      const R = raioDobraCentroM(regra.bitolaMm, materialOf(regra));
      const stay = type.shape === 'round';
      const W = type.width / 2 - cover - rad;
      const H = type.depth / 2 - cover - rad;
      if (stay) {
        if (!(W > R + 1e-6)) {
          sink.avisos.push(`Elemento ${col.id}: seção insuficiente para estribo circular Ø${regra.bitolaMm}mm (cobrimento/dobra); regra ignorada.`);
          continue;
        }
      } else if (!(W > 1e-6 && H > 1e-6 && W >= R - 1e-9 && H >= R - 1e-9)) {
        sink.avisos.push(`Elemento ${col.id}: seção insuficiente para estribo Ø${regra.bitolaMm}mm com raio de dobra ${(R * 1000).toFixed(1)} mm; regra ignorada.`);
        continue;
      }
      const lo = cover + rad;
      const hi = span.height - cover - rad;
      if (!(hi > lo + 1e-9)) {
        sink.avisos.push(`Elemento ${col.id}: altura insuficiente para estribo Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      const estacoes = estacoesComZonas(lo, hi, regra, 20);
      const ang = anguloGancho(regra.gancho, stay ? ARMADURA_PADROES.ganchoEstriboCircularGraus : ARMADURA_PADROES.ganchoEstriboGraus);
      const hookLen = ang > 0 ? comprimentoRetoGanchoM(regra.bitolaMm, ang) : 0;
      for (let i = 0; i < estacoes.length; i++) {
        const z = span.z0 + estacoes[i]!;
        const corner = i % 2 === 0 ? 0 : 3;
        const est = stay ? estriboCircular2D(W, R, ang, hookLen, R, FASE_GAIOLA_CIRCULAR) : estriboRetangular2D(W, H, R, corner, ang, hookLen, R);
        const pts = est.pontos.map((p) => toWorld(p, z));
        const ganchos: ArmaduraGanchoAplicado[] = est.ganchos.map((g) => ({ ...g }));
        const espacamentoM = espacamentoLocalEstacoes(estacoes, i, regra, 20);
        if (!pushBar(sink, regra, regra.papel, face, pts, { ganchos, espacamentoM })) return;
      }
    } else {
      sink.avisos.push(`Elemento ${col.id}: papel "${regra.papel}" não suportado para pilar.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Viga
// ---------------------------------------------------------------------------------------------------------------------

function beamFrameAt(b: Beam, t: number): { p: Vec2; u: Vec2; n: Vec2 } {
  const arc = beamArc(b);
  if (arc) {
    const p = arcPointAt(arc, t, 0);
    const u = arcTangentAt(arc, t);
    return { p, u, n: { x: -u.y, y: u.x } };
  }
  const len = dist(b.a, b.b) || 1;
  const u = { x: (b.b.x - b.a.x) / len, y: (b.b.y - b.a.y) / len };
  const n = { x: -u.y, y: u.x };
  return { p: { x: b.a.x + u.x * t, y: b.a.y + u.y * t }, u, n };
}

function beamFaces(face: ArmaduraFace | undefined): Array<'inferior' | 'superior'> {
  if (face === 'ambas' || face === 'faces') return ['superior', 'inferior'];
  if (face === 'superior' || face === 'B') return ['superior'];
  return ['inferior'];
}

interface BeamEnclosure {
  estD: number;
  estCover: number;
  estMaterial: string;
}

function beamEstEnclosure(regras: ArmaduraDef[]): BeamEnclosure {
  let estD = 0;
  let estCover = 0;
  let estMaterial: string = ARMADURA_PADROES.material;
  for (const r of regras) {
    if (r.papel !== 'estribo') continue;
    const d = r.bitolaMm / 1000;
    if (d > estD) {
      estD = d;
      estMaterial = materialOf(r);
    }
    estCover = Math.max(estCover, coverM(r));
  }
  return { estD, estCover, estMaterial };
}

function generateBeam(project: Project, beam: Beam, type: BeamType, regras: ArmaduraDef[], sink: Sink): void {
  const span = beamElevationSpan(project, beam, type);
  const L = beamLength(beam);
  if (!(L > 0)) {
    sink.avisos.push(`Elemento ${beam.id}: comprimento da viga inválido.`);
    return;
  }
  const justify = beamJustifyOffsets(beam, type);
  const arc = beamArc(beam);
  const enc = beamEstEnclosure(regras);
  const zMid = span.z0 + span.depth / 2;
  const width = justify.o2 - justify.o1;
  const indicesLongViga = regras.map((r, i) => (r.papel === 'longitudinal' ? i : -1)).filter((i) => i >= 0);
  const planoLongViga = planejarCamadasLongitudinais(regras, indicesLongViga, (r) => beamFaces(r.face));
  const indicesPele = regras.map((r, i) => (r.papel === 'pele' ? i : -1)).filter((i) => i >= 0);
  const planoPele = planejarCamadasLongitudinais(regras, indicesPele, (r) => peleSidesDe(r.face).sides);
  /** Ocupação na seção (s lateral, z absoluto) para não sobrepor barras de regras/camadas diferentes. */
  const ocupadosViga: Array<{ s: number; z: number; r: number }> = [];

  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    if (regra.papel === 'pele') continue;
    if (regra.papel === 'longitudinal') {
      const d = regra.bitolaMm / 1000;
      const rad = d / 2;
      const cover = coverM(regra);
      const coverInside = Math.max(cover, enc.estCover);
      const estD = enc.estD;
      const faces = beamFaces(regra.face);
      const margemEixo = cover + rad;
      if (!(coverInside + estD + rad <= span.depth / 2 - rad + 1e-9)) {
        sink.avisos.push(`Elemento ${beam.id}: altura insuficiente para longitudinal Ø${regra.bitolaMm}mm com estribo/cobrimento; regra ignorada.`);
        continue;
      }
      const gIni = parametrosGancho(regra, ganchoEfetivo(regra, 'inicio', 0), 'inicio');
      const gFim = parametrosGancho(regra, ganchoEfetivo(regra, 'fim', 0), 'fim');
      if ((gIni.modo === 'ateFaceOposta' && gIni.angulo === 180) || (gFim.modo === 'ateFaceOposta' && gFim.angulo === 180)) {
        const av = `Elemento ${beam.id}: dobra até a face oposta não se aplica ao gancho de 180° do longitudinal; usando comprimento automático.`;
        if (!sink.avisos.includes(av)) sink.avisos.push(av);
      }
      const folga = (regra.folgaCamadaMm ?? 10) / 1000;
      const radEst = estD / 2;
      const W = width / 2 - enc.estCover - radEst;
      const H = span.depth / 2 - enc.estCover - radEst;
      const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, enc.estMaterial) : 0;
      const Cx = Math.max(0, W - Rst);
      const Cy = Math.max(0, H - Rst);
      const rhoCanto = estD > 0 ? Rst - radEst - rad : 0;
      const Lx0 = width / 2 - coverInside - estD - rad;
      if (!(Lx0 > 1e-6)) {
        sink.avisos.push(`Elemento ${beam.id}: largura insuficiente para longitudinal Ø${regra.bitolaMm}mm com estribo/cobrimento; regra ignorada.`);
        continue;
      }
      const qty = regra.quantidade !== undefined ? Math.max(1, Math.round(regra.quantidade)) : null;
      if (qty === null && regra.espacamentoCm === undefined) {
        sink.avisos.push(`Elemento ${beam.id}: regra longitudinal sem espacamentoCm/quantidade; usando 15 cm.`);
      }
      const qtyEfetiva = qty ?? Math.max(1, Math.ceil(width / Math.max(1e-3, (regra.espacamentoCm ?? 15) / 100)));
      const trecho = resolverTrechoParcial(regra, L);
      const baseInicio = Math.max(margemEixo, trecho.inicio);
      const baseFim = Math.min(L - margemEixo, trecho.fim);
      if (!(baseFim > baseInicio + 1e-9)) {
        sink.avisos.push(`Elemento ${beam.id}: trecho parcial do longitudinal Ø${regra.bitolaMm}mm sem comprimento útil; regra ignorada.`);
        continue;
      }
      for (const face of faces) {
        const info = planoLongViga.get(`${ri}|${face}`) ?? { camada: regra.camada ?? 0, delta: 0 };
        let restantes = qtyEfetiva;
        let camadaExtra = 0;
        let avisouEspaco = false;
        while (restantes > 0) {
          const deltaCamada = info.delta + camadaExtra * (d + folga);
          const zOff = coverInside + estD + deltaCamada + rad;
          if (zOff > span.depth / 2 - rad + 1e-9) {
            if (!avisouEspaco) {
              avisouEspaco = true;
              sink.avisos.push(`Elemento ${beam.id}: espaço insuficiente para ${qtyEfetiva} longitudinais na face ${face}; excedente limitado.`);
            }
            break;
          }
          const zRel = span.depth / 2 - zOff;
          const xMax = meiaLarguraVigaUtil(zRel, Lx0, Cx, Cy, rhoCanto);
          if (!(xMax > 1e-9)) {
            if (!avisouEspaco) {
              avisouEspaco = true;
              sink.avisos.push(`Elemento ${beam.id}: espaço insuficiente para ${qtyEfetiva} longitudinais na face ${face}; excedente limitado.`);
            }
            break;
          }
          const passoBarra = d * 1.05 + 0.002;
          const capCamada = Math.max(1, Math.floor((2 * xMax) / passoBarra + 1e-9) + 1);
          const n = Math.min(restantes, capCamada);
          const z = face === 'inferior' ? span.z0 + zOff : span.z1 - zOff;
          const ss: number[] = [];
          if (n === 1) ss.push(justify.sMid);
          else for (let k = 0; k < n; k++) ss.push(justify.sMid - xMax + (2 * xMax * k) / (n - 1));
          const camadaAtual = info.camada + camadaExtra;
          let conflitos = 0;
          for (const s of ss) {
            const colide = ocupadosViga.some((o) => Math.hypot(s - o.s, z - o.z) < o.r + rad + 0.002 - 1e-9);
            if (colide) {
              conflitos += 1;
              continue;
            }
            // Eixo da barra (reta ou arco), com margem de cobrimento + raio nas extremidades axiais e retração própria
            // por ponta quando há gancho (raio de dobra de cada extremidade).
            const dentro = (p: P3): boolean => p[2] >= span.z0 + cover + rad - 1e-7 && p[2] <= span.z1 - cover - rad + 1e-7;
            const turn: P3 = [0, 0, face === 'inferior' ? 1 : -1];
            const construir = (
              ativaIni: boolean,
              ativaFim: boolean,
              retoIni: number,
              retoFim: number,
            ): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } | null => {
              const t0 = baseInicio + (ativaIni ? gIni.raio : 0);
              const t1 = baseFim - (ativaFim ? gFim.raio : 0);
              if (!(t1 > t0 + 1e-9)) return null;
              let shaft: P3[];
              let travelInicio: P3;
              let travelFim: P3;
              if (arc) {
                const pts2 = arcSample(arc, t0, t1, s, 0.01);
                shaft = pts2.map((p) => [p.x, p.y, z] as P3);
                const u0 = arcTangentAt(arc, t0);
                const u1 = arcTangentAt(arc, t1);
                travelInicio = [u0.x, u0.y, 0];
                travelFim = [u1.x, u1.y, 0];
              } else {
                const f0 = beamFrameAt(beam, t0);
                const f1 = beamFrameAt(beam, t1);
                shaft = [
                  [f0.p.x + f0.n.x * s, f0.p.y + f0.n.y * s, z],
                  [f1.p.x + f1.n.x * s, f1.p.y + f1.n.y * s, z],
                ];
                travelInicio = [f0.u.x, f0.u.y, 0];
                travelFim = [f1.u.x, f1.u.y, 0];
              }
              return construirBarraComGanchos(shaft, {
                anguloGraus: 0,
                raioDobraM: 0,
                compRetoM: 0,
                travelInicio,
                turnInicio: turn,
                travelFim,
                turnFim: turn,
                anguloInicio: ativaIni ? gIni.angulo : 0,
                anguloFim: ativaFim ? gFim.angulo : 0,
                raioInicio: gIni.raio,
                raioFim: gFim.raio,
                compRetoInicio: retoIni,
                compRetoFim: retoFim,
              });
            };
            const reta = construir(false, false, 0, 0);
            if (!reta) {
              sink.avisos.push(`Elemento ${beam.id}: comprimento insuficiente para longitudinal Ø${regra.bitolaMm}mm; regra ignorada.`);
              continue;
            }
            const pediuIni = gIni.angulo > 0;
            const pediuFim = gFim.angulo > 0;
            const retoAlvoPontaViga = (ponta: 'inicio' | 'fim', g: ReturnType<typeof parametrosGancho>): number => {
              if (g.modo !== 'ateFaceOposta' || g.angulo === 180) return g.reto;
              const zAlvo = face === 'inferior' ? span.z1 - cover - rad : span.z0 + cover + rad;
              const sinal = face === 'inferior' ? 1 : -1;
              const delta = sinal * (zAlvo - z);
              const a = (g.angulo * Math.PI) / 180;
              const sin = Math.sin(a);
              if (!(sin > 1e-6)) return g.reto;
              const reto = (delta - g.raio * (1 - Math.cos(a))) / sin;
              if (reto < -1e-6) {
                const av = `Elemento ${beam.id}: sem espaço para a dobra até a face oposta (${ponta}) no longitudinal; mantendo gancho mínimo.`;
                if (!sink.avisos.includes(av)) sink.avisos.push(av);
                return 0;
              }
              return Math.max(0, reto);
            };
            const alvoRetoIni = pediuIni ? retoAlvoPontaViga('inicio', gIni) : 0;
            const alvoRetoFim = pediuFim ? retoAlvoPontaViga('fim', gFim) : 0;
            let ativaIni = pediuIni;
            let ativaFim = pediuFim;
            let retoIni = alvoRetoIni;
            let retoFim = alvoRetoFim;
            let pontos = reta.pontos;
            let ganchos: ArmaduraGanchoAplicado[] = [];
            if (ativaIni) {
              let ok = false;
              for (let it = 0; it < 8; it++) {
                const Lh = alvoRetoIni * (it === 0 ? 1 : 0.5 ** it);
                const cand = construir(true, false, Lh, 0);
                if (cand && cand.pontos.every(dentro)) {
                  retoIni = Lh;
                  ok = true;
                  break;
                }
              }
              if (!ok) ativaIni = false;
            }
            if (ativaFim) {
              let ok = false;
              for (let it = 0; it < 8; it++) {
                const Lh = alvoRetoFim * (it === 0 ? 1 : 0.5 ** it);
                const cand = construir(ativaIni, true, retoIni, Lh);
                if (cand && cand.pontos.every(dentro)) {
                  retoFim = Lh;
                  ok = true;
                  break;
                }
              }
              if (!ok) ativaFim = false;
            }
            if (ativaIni || ativaFim) {
              const cand = construir(ativaIni, ativaFim, retoIni, retoFim);
              if (cand && cand.pontos.every(dentro)) {
                pontos = cand.pontos;
                ganchos = cand.ganchos;
              } else {
                ativaIni = false;
                ativaFim = false;
              }
            }
            if ((pediuIni && !ativaIni) || (pediuFim && !ativaFim)) {
              sink.avisos.push(
                ganchos.length === 0
                  ? `Elemento ${beam.id}: gancho do longitudinal não cabe na altura da viga; usando barra reta.`
                  : `Elemento ${beam.id}: gancho do longitudinal não cabe na altura da viga; extremidade sem gancho.`,
              );
            }
            ocupadosViga.push({ s, z, r: rad });
            if (!pushBar(sink, regra, regra.papel, face, pontos, { ganchos, camada: camadaAtual })) return;
          }
          if (conflitos > 0) {
            sink.avisos.push(`Elemento ${beam.id}: ${conflitos} longitudinal(is) descartado(s) por sobreposição na face ${face}.`);
          }
          restantes -= n;
          camadaExtra += 1;
        }
      }
    } else if (regra.papel === 'estribo') {
      const d = regra.bitolaMm / 1000;
      const rad = d / 2;
      const cover = coverM(regra);
      const R = raioDobraCentroM(regra.bitolaMm, materialOf(regra));
      const W = width / 2 - cover - rad;
      const H = span.depth / 2 - cover - rad;
      if (!(W > R - 1e-9 && H > R - 1e-9 && W > 1e-6 && H > 1e-6)) {
        sink.avisos.push(`Elemento ${beam.id}: seção insuficiente para estribo Ø${regra.bitolaMm}mm com raio de dobra ${(R * 1000).toFixed(1)} mm; regra ignorada.`);
        continue;
      }
      const margem = cover + rad;
      if (!(L > 2 * margem + 1e-9)) {
        sink.avisos.push(`Elemento ${beam.id}: comprimento insuficiente para estribo; regra ignorada.`);
        continue;
      }
      const estacoes = estacoesComZonas(margem, L - margem, regra, 20);
      const ang = anguloGancho(regra.gancho, ARMADURA_PADROES.ganchoEstriboGraus);
      const hookLen = ang > 0 ? comprimentoRetoGanchoM(regra.bitolaMm, ang) : 0;
      const sMid = (justify.o1 + justify.o2) / 2;
      for (let i = 0; i < estacoes.length; i++) {
        const t = estacoes[i]!;
        const f = beamFrameAt(beam, t);
        const corner = i % 2 === 0 ? 0 : 3;
        const est = estriboRetangular2D(W, H, R, corner, ang, hookLen, R);
        const pts: P3[] = est.pontos.map((p) => [
          f.p.x + f.n.x * (sMid + p.x),
          f.p.y + f.n.y * (sMid + p.x),
          zMid + p.y,
        ]);
        const ganchos: ArmaduraGanchoAplicado[] = est.ganchos.map((g) => ({ ...g }));
        const espacamentoM = espacamentoLocalEstacoes(estacoes, i, regra, 20);
        if (!pushBar(sink, regra, regra.papel, regra.face, pts, { ganchos, espacamentoM })) return;
      }
    } else {
      sink.avisos.push(`Elemento ${beam.id}: papel "${regra.papel}" não suportado para viga.`);
    }
  }

  // Armadura de pele: gerada depois dos longitudinais para respeitar a ocupação real das camadas.
  const ocupadosLongViga = ocupadosViga.map((o) => ({ ...o }));
  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    if (regra.papel !== 'pele') continue;
    const d = regra.bitolaMm / 1000;
    const rad = d / 2;
    const cover = coverM(regra);
    const coverInside = Math.max(cover, enc.estCover);
    const estD = enc.estD;
    const facesPele = peleSidesDe(regra.face);
    if (facesPele.aviso) {
      sink.avisos.push(`Elemento ${beam.id}: face "${regra.face}" não suportada para armadura de pele; usando as duas laterais.`);
    }
    const ang = anguloGancho(regra.gancho, 0);
    if (ang > 0) sink.avisos.push(`Elemento ${beam.id}: gancho da armadura de pele não suportado; usando barras retas.`);
    const margemEixo = cover + rad;
    const t0 = margemEixo;
    const t1 = L - margemEixo;
    if (!(t1 > t0 + 1e-9)) {
      sink.avisos.push(`Elemento ${beam.id}: comprimento insuficiente para armadura de pele; regra ignorada.`);
      continue;
    }
    const radEst = estD / 2;
    const W = width / 2 - enc.estCover - radEst;
    const H = span.depth / 2 - enc.estCover - radEst;
    const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, enc.estMaterial) : 0;
    const Cx = Math.max(0, W - Rst);
    const Cy = Math.max(0, H - Rst);
    const rhoCanto = estD > 0 ? Rst - radEst - rad : 0;
    const Lx0 = width / 2 - coverInside - estD - rad;
    const Lz0 = span.depth / 2 - coverInside - estD - rad;
    if (!(Lx0 > 1e-6 && Lz0 > 1e-6)) {
      sink.avisos.push(`Elemento ${beam.id}: seção insuficiente para armadura de pele Ø${regra.bitolaMm}mm; regra ignorada.`);
      continue;
    }
    for (const side of facesPele.sides) {
      const sign = side === 'lateralA' ? 1 : -1;
      const info = planoPele.get(`${ri}|${side}`) ?? { camada: regra.camada ?? 0, delta: 0 };
      const lateralAbs = Lx0 - info.delta;
      if (!(lateralAbs > 1e-6)) {
        sink.avisos.push(`Elemento ${beam.id}: camada ${info.camada} da pele não cabe na seção; lateral ${side} ignorada.`);
        continue;
      }
      const zMaxBase = limiteOutroEixo(lateralAbs, Cx, Cy, rhoCanto, Lz0);
      const zSpan = Math.max(0, zMaxBase - rad - 0.002);
      if (!(zSpan > 1e-6)) {
        sink.avisos.push(`Elemento ${beam.id}: altura insuficiente para armadura de pele na lateral ${side}; regra ignorada nessa face.`);
        continue;
      }
      const s = justify.sMid + sign * lateralAbs;
      // Faixa vertical livre ENTRE as camadas de cima e de baixo (não nas faces extremas): a pele é distribuída
      // no interior da face lateral, centrada e conforme o espaçamento, sem coincidir com os longitudinais.
      let zLocalLo = -zSpan;
      let zLocalHi = zSpan;
      const gap = 0.002;
      let zFundoLong = -Infinity;
      let rFundoLong = 0;
      let zTopoLong = Infinity;
      let rTopoLong = 0;
      for (const o of ocupadosLongViga) {
        if (o.z <= zMid + 1e-9 && o.z > zFundoLong) {
          zFundoLong = o.z;
          rFundoLong = o.r;
        }
        if (o.z >= zMid - 1e-9 && o.z < zTopoLong) {
          zTopoLong = o.z;
          rTopoLong = o.r;
        }
      }
      if (Number.isFinite(zFundoLong)) zLocalLo = Math.max(zLocalLo, zFundoLong + rFundoLong + rad + gap - zMid);
      if (Number.isFinite(zTopoLong)) zLocalHi = Math.min(zLocalHi, zTopoLong - rTopoLong - rad - gap - zMid);
      if (!(zLocalHi > zLocalLo + 1e-6)) {
        sink.avisos.push(`Elemento ${beam.id}: sem espaço livre para armadura de pele na lateral ${side} entre os longitudinais; regra ignorada nessa face.`);
        continue;
      }
      const estacoesZ = estacoesCentradasNaFaixa(zLocalLo, zLocalHi, regra, 20);
      for (const zLocal of estacoesZ) {
        const z = zMid + zLocal;
        let pontos: P3[];
        if (arc) {
          const pts2 = arcSample(arc, t0, t1, s, 0.01);
          pontos = pts2.map((p) => [p.x, p.y, z] as P3);
        } else {
          const f0 = beamFrameAt(beam, t0);
          const f1 = beamFrameAt(beam, t1);
          pontos = [
            [f0.p.x + f0.n.x * s, f0.p.y + f0.n.y * s, z],
            [f1.p.x + f1.n.x * s, f1.p.y + f1.n.y * s, z],
          ];
        }
        ocupadosViga.push({ s, z, r: rad });
        if (!pushBar(sink, regra, 'pele', side, pontos, { camada: info.camada })) return;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Parede estrutural
// ---------------------------------------------------------------------------------------------------------------------

function wallPoint(w: Pick<Wall, 'a' | 'b' | 'sag'>, arc: Arc | null, t: number, lateral: number): Vec2 {
  if (arc) return arcPointAt(arc, t, lateral);
  const len = dist(w.a, w.b) || 1;
  const ux = (w.b.x - w.a.x) / len;
  const uy = (w.b.y - w.a.y) / len;
  const nx = -uy;
  const ny = ux;
  return { x: w.a.x + ux * t + nx * lateral, y: w.a.y + uy * t + ny * lateral };
}

interface WallSide {
  label: 'A' | 'B';
  sign: 1 | -1;
}

/** Face A = lado esquerdo de a→b (+lateral); face B = lado direito (−lateral). */
function wallSides(face: ArmaduraFace | undefined, defaultBoth = true): WallSide[] {
  if (face === 'A') return [{ label: 'A', sign: 1 }];
  if (face === 'B') return [{ label: 'B', sign: -1 }];
  if (face === 'ambas' || face === 'faces' || face === undefined) {
    return defaultBoth ? [{ label: 'A', sign: 1 }, { label: 'B', sign: -1 }] : [{ label: 'A', sign: 1 }];
  }
  return [{ label: 'A', sign: 1 }, { label: 'B', sign: -1 }];
}

function wallHorizontalPoints(w: Wall, arc: Arc | null, t0: number, t1: number, lateral: number, z: number): P3[] {
  if (arc) return arcSample(arc, t0, t1, lateral, 0.01).map((p) => [p.x, p.y, z]);
  const a = wallPoint(w, null, t0, lateral);
  const b = wallPoint(w, null, t1, lateral);
  return [[a.x, a.y, z], [b.x, b.y, z]];
}

function wallTangentAt(w: Pick<Wall, 'a' | 'b' | 'sag'>, arc: Arc | null, t: number): Vec2 {
  if (arc) return arcTangentAt(arc, t);
  const len = dist(w.a, w.b) || 1;
  return { x: (w.b.x - w.a.x) / len, y: (w.b.y - w.a.y) / len };
}

/** Barra vertical de parede (t/lateral fixos) com ganchos opcionais por extremidade, dobrando em `hdir*`. */
function wallVerticalBar(
  wall: Wall,
  arc: Arc | null,
  t: number,
  lateral: number,
  z0: number,
  zLocalLo: number,
  zLocalHi: number,
  regra: ArmaduraDef,
  angInicio: number,
  angFim: number,
  RbInicio: number,
  RbFim: number,
  hookLenInicio: number,
  hookLenFim: number,
  hdirInicio: Vec2,
  hdirFim: Vec2,
  tMin: number,
  tMax: number,
): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } {
  const d = regra.bitolaMm / 1000;
  const rad = d / 2;
  const cover = coverM(regra);
  const base = wallPoint(wall, arc, t, lateral);
  const zMinLocal = cover + rad;
  const zLimLo = zLocalLo;
  const zLimHi = zLocalHi;
  const reta: P3[] = [
    [base.x, base.y, z0 + zLimLo],
    [base.x, base.y, z0 + zLimHi],
  ];
  const pediuIni = angInicio > 0;
  const pediuFim = angFim > 0;
  if (!pediuIni && !pediuFim) return { pontos: reta, ganchos: [] };
  const turnIni: P3 = norm3([hdirInicio.x, hdirInicio.y, 0]);
  const turnFim: P3 = norm3([hdirFim.x, hdirFim.y, 0]);
  const dentro = (p: P3): boolean => {
    if (p[2] < z0 + zMinLocal - 1e-7 || p[2] > z0 + zLimHi + 1e-7) return false;
    const rel = { x: p[0] - wall.a.x, y: p[1] - wall.a.y };
    const len = dist(wall.a, wall.b) || 1;
    const ux = (wall.b.x - wall.a.x) / len;
    const uy = (wall.b.y - wall.a.y) / len;
    const tt = arc ? t : rel.x * ux + rel.y * uy;
    return tt >= tMin - 1e-7 && tt <= tMax + 1e-7;
  };
  const construir = (
    ativaIni: boolean,
    ativaFim: boolean,
    retoIni: number,
    retoFim: number,
  ): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } | null => {
    const shaftLo = zLimLo + (ativaIni ? RbInicio : 0);
    const shaftHi = zLimHi - (ativaFim ? RbFim : 0);
    if (!(shaftHi > shaftLo + 1e-6)) return null;
    const shaft: P3[] = [
      [base.x, base.y, z0 + shaftLo],
      [base.x, base.y, z0 + shaftHi],
    ];
    return construirBarraComGanchos(shaft, {
      anguloGraus: 0,
      raioDobraM: 0,
      compRetoM: 0,
      travelInicio: [0, 0, 1],
      turnInicio: turnIni,
      travelFim: [0, 0, 1],
      turnFim: turnFim,
      anguloInicio: ativaIni ? angInicio : 0,
      anguloFim: ativaFim ? angFim : 0,
      raioInicio: RbInicio,
      raioFim: RbFim,
      compRetoInicio: retoIni,
      compRetoFim: retoFim,
    });
  };
  let ativaIni = pediuIni;
  let ativaFim = pediuFim;
  let retoIni = hookLenInicio;
  let retoFim = hookLenFim;
  if (ativaIni) {
    let ok = false;
    for (let it = 0; it < 8; it++) {
      const Lh = hookLenInicio * (it === 0 ? 1 : 0.5 ** it);
      const c = construir(true, false, Lh, 0);
      if (c && c.pontos.every(dentro)) {
        retoIni = Lh;
        ok = true;
        break;
      }
    }
    if (!ok) ativaIni = false;
  }
  if (ativaFim) {
    let ok = false;
    for (let it = 0; it < 8; it++) {
      const Lh = hookLenFim * (it === 0 ? 1 : 0.5 ** it);
      const c = construir(ativaIni, true, retoIni, Lh);
      if (c && c.pontos.every(dentro)) {
        retoFim = Lh;
        ok = true;
        break;
      }
    }
    if (!ok) ativaFim = false;
  }
  if (ativaIni || ativaFim) {
    const c = construir(ativaIni, ativaFim, retoIni, retoFim);
    if (c && c.pontos.every(dentro)) return c;
  }
  return { pontos: reta, ganchos: [] };
}

/** Barra horizontal de parede (ao longo do eixo t) com ganchos verticais opcionais por extremidade. */
function wallHorizontalBar(
  wall: Wall,
  arc: Arc | null,
  tLo: number,
  tHi: number,
  lateral: number,
  z: number,
  zLocalLo: number,
  zLocalHi: number,
  angInicio: number,
  angFim: number,
  RbInicio: number,
  RbFim: number,
  hookLenInicio: number,
  hookLenFim: number,
  turnSignInicio: 1 | -1,
  turnSignFim: 1 | -1,
  z0: number,
): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } {
  const reta = { pontos: wallHorizontalPoints(wall, arc, tLo, tHi, lateral, z), ganchos: [] as ArmaduraGanchoAplicado[] };
  const pediuIni = angInicio > 0;
  const pediuFim = angFim > 0;
  if (!pediuIni && !pediuFim) return reta;
  const dentro = (p: P3): boolean => p[2] >= z0 + zLocalLo - 1e-7 && p[2] <= z0 + zLocalHi + 1e-7;
  const construir = (
    ativaIni: boolean,
    ativaFim: boolean,
    retoIni: number,
    retoFim: number,
  ): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } | null => {
    const shaftT0 = tLo + (ativaIni ? RbInicio : 0);
    const shaftT1 = tHi - (ativaFim ? RbFim : 0);
    if (!(shaftT1 > shaftT0 + 1e-6)) return null;
    const shaft = wallHorizontalPoints(wall, arc, shaftT0, shaftT1, lateral, z);
    const u0 = wallTangentAt(wall, arc, shaftT0);
    const u1 = wallTangentAt(wall, arc, shaftT1);
    return construirBarraComGanchos(shaft, {
      anguloGraus: 0,
      raioDobraM: 0,
      compRetoM: 0,
      travelInicio: [u0.x, u0.y, 0],
      turnInicio: [0, 0, turnSignInicio],
      travelFim: [u1.x, u1.y, 0],
      turnFim: [0, 0, turnSignFim],
      anguloInicio: ativaIni ? angInicio : 0,
      anguloFim: ativaFim ? angFim : 0,
      raioInicio: RbInicio,
      raioFim: RbFim,
      compRetoInicio: retoIni,
      compRetoFim: retoFim,
    });
  };
  let ativaIni = pediuIni;
  let ativaFim = pediuFim;
  let retoIni = hookLenInicio;
  let retoFim = hookLenFim;
  if (ativaIni) {
    let ok = false;
    for (let it = 0; it < 8; it++) {
      const Lh = hookLenInicio * (it === 0 ? 1 : 0.5 ** it);
      const c = construir(true, false, Lh, 0);
      if (c && c.pontos.every(dentro)) {
        retoIni = Lh;
        ok = true;
        break;
      }
    }
    if (!ok) ativaIni = false;
  }
  if (ativaFim) {
    let ok = false;
    for (let it = 0; it < 8; it++) {
      const Lh = hookLenFim * (it === 0 ? 1 : 0.5 ** it);
      const c = construir(ativaIni, true, retoIni, Lh);
      if (c && c.pontos.every(dentro)) {
        retoFim = Lh;
        ok = true;
        break;
      }
    }
    if (!ok) ativaFim = false;
  }
  if (ativaIni || ativaFim) {
    const c = construir(ativaIni, ativaFim, retoIni, retoFim);
    if (c && c.pontos.every(dentro)) return c;
  }
  return reta;
}

/** Extensão vertical máxima de um gancho de barra horizontal de parede a partir do eixo da barra. */
function extensaoVerticalGancho(angulo: number, R: number, reto: number): number {
  if (!(angulo > 0)) return 0;
  if (angulo === 180) return 2 * R;
  if (angulo === 135) return R * (1 + Math.SQRT1_2) + Math.SQRT1_2 * reto;
  return R + reto;
}

function generateWall(project: Project, wall: Wall, type: WallType, regras: ArmaduraDef[], sink: Sink): void {
  const L = wallLength(wall);
  if (!(L > 0)) {
    sink.avisos.push(`Elemento ${wall.id}: comprimento da parede inválido.`);
    return;
  }
  const z0 = wallBaseElevation(project, wall);
  const H = wallHeight(project, wall);
  const thickness = wallThicknessOf(type);
  const arc = wallArc(wall);
  const camadas = planejarCamadasParede(regras, thickness);

  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    const d = regra.bitolaMm / 1000;
    const rad = d / 2;
    const cover = coverM(regra);
    if (regra.papel === 'malha') {
      const horizontal = regra.direcao === 'horizontal' || regra.direcao === 'x';
      const sides = wallSides(regra.face, true);
      const gIni = parametrosGancho(regra, ganchoEfetivo(regra, 'inicio', 0), 'inicio');
      const gFim = parametrosGancho(regra, ganchoEfetivo(regra, 'fim', 0), 'fim');
      for (const side of sides) {
        const info = camadas.get(`${ri}:${side.label}`);
        if (!info || !info.valid) {
          sink.avisos.push(`Elemento ${wall.id}: espessura insuficiente para malha Ø${regra.bitolaMm}mm na face ${side.label} (cobrimento/camadas); regra ignorada nessa face.`);
          continue;
        }
        const lateral = side.sign * (thickness / 2 - info.centerDepth);
        const tMin = cover + rad;
        const tMax = L - cover - rad;
        const zMin = cover + rad;
        const zMax = H - cover - rad;
        if (!(tMax > tMin + 1e-6) || !(zMax > zMin + 1e-6)) {
          sink.avisos.push(`Elemento ${wall.id}: dimensões insuficientes para malha Ø${regra.bitolaMm}mm; regra ignorada.`);
          continue;
        }
        if (horizontal) {
          const estacoesZ = estacoesComZonas(zMin, zMax, regra, 20);
          const extIni = extensaoVerticalGancho(gIni.angulo, gIni.raio, gIni.reto);
          const extFim = extensaoVerticalGancho(gFim.angulo, gFim.raio, gFim.reto);
          for (const zLocal of estacoesZ) {
            // Ganchos em malha horizontal dobram para cima/baixo (dentro do concreto), com ângulo por ponta.
            if (gIni.angulo > 0 || gFim.angulo > 0) {
              const escolherSinal = (angulo: number, ext: number): 1 | -1 => {
                if (!(angulo > 0)) return 1;
                if (zLocal + ext <= zMax + 1e-9) return 1;
                if (zLocal - ext >= zMin - 1e-9) return -1;
                return zMax - zLocal >= zLocal - zMin ? 1 : -1;
              };
              const signIni = escolherSinal(gIni.angulo, extIni);
              const signFim = escolherSinal(gFim.angulo, extFim);
              const res = wallHorizontalBar(
                wall, arc, tMin, tMax, lateral, z0 + zLocal, zMin, zMax,
                gIni.angulo, gFim.angulo, gIni.raio, gFim.raio, gIni.reto, gFim.reto,
                signIni, signFim, z0,
              );
              if (res.ganchos.length === 0) {
                sink.avisos.push(`Elemento ${wall.id}: gancho da malha horizontal não cabe no concreto; usando barra reta.`);
              }
              if (!pushBar(sink, regra, regra.papel, side.label, res.pontos, { ganchos: res.ganchos, camada: info.camada })) return;
            } else {
              const pts = wallHorizontalPoints(wall, arc, tMin, tMax, lateral, z0 + zLocal);
              if (!pushBar(sink, regra, regra.papel, side.label, pts, { camada: info.camada })) return;
            }
          }
        } else {
          const estacoesT = estacoesComZonas(tMin, tMax, regra, 20);
          for (const t of estacoesT) {
            // Ganchos verticais dobram ao longo do eixo da parede (para dentro, se houver espaço), por ponta.
            const u = wallTangentAt(wall, arc, t);
            const escolherHdir = (g: ReturnType<typeof parametrosGancho>): Vec2 => {
              if (!(g.angulo > 0)) return { x: u.x, y: u.y };
              const ext = g.raio + g.reto;
              if (t + ext <= tMax + 1e-9) return { x: u.x, y: u.y };
              if (t - ext >= tMin - 1e-9) return { x: -u.x, y: -u.y };
              return tMax - t >= t - tMin ? { x: u.x, y: u.y } : { x: -u.x, y: -u.y };
            };
            if (gIni.angulo > 0 || gFim.angulo > 0) {
              const hdirIni = escolherHdir(gIni);
              const hdirFim = escolherHdir(gFim);
              const res = wallVerticalBar(
                wall, arc, t, lateral, z0, zMin, zMax, regra,
                gIni.angulo, gFim.angulo, gIni.raio, gFim.raio, gIni.reto, gFim.reto,
                hdirIni, hdirFim, tMin, tMax,
              );
              if (res.ganchos.length === 0) {
                sink.avisos.push(`Elemento ${wall.id}: gancho da malha vertical não cabe no comprimento; usando barra reta.`);
              }
              if (!pushBar(sink, regra, regra.papel, side.label, res.pontos, { ganchos: res.ganchos, camada: info.camada })) return;
            } else {
              const p = wallPoint(wall, arc, t, lateral);
              const pts: P3[] = [
                [p.x, p.y, z0 + zMin],
                [p.x, p.y, z0 + zMax],
              ];
              if (!pushBar(sink, regra, regra.papel, side.label, pts, { camada: info.camada })) return;
            }
          }
        }
      }
    } else if (regra.papel === 'conector') {
      const angPedido = anguloGancho(regra.gancho, ARMADURA_PADROES.ganchoBordaGraus);
      if (angPedido > 0 && angPedido !== 90) {
        sink.avisos.push(`Elemento ${wall.id}: gancho de conector ${angPedido}° não suportado; usando dobra didática de 90°.`);
      }
      const ang = angPedido > 0 ? 90 : 0;
      const Rb = raioDobraCentroM(regra.bitolaMm, materialOf(regra));
      const hookLen = ang > 0 ? comprimentoRetoGanchoM(regra.bitolaMm, 90) : 0;
      const latMax = thickness / 2 - cover - rad;
      if (!(latMax > 1e-6)) {
        sink.avisos.push(`Elemento ${wall.id}: espessura insuficiente para conector Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      const tMin = cover + rad;
      const tMax = L - cover - rad;
      const zMin = cover + rad;
      const zMax = H - cover - rad;
      if (!(tMax > tMin + 1e-6) || !(zMax > zMin + 1e-6)) {
        sink.avisos.push(`Elemento ${wall.id}: dimensões insuficientes para conector; regra ignorada.`);
        continue;
      }
      // Ganchos do conector correm ao longo da parede; reserva R + trecho reto nas duas pontas da estação.
      const hookExt = ang > 0 ? Rb + hookLen : 0;
      const temHooks = ang > 0 && tMax - tMin > 2 * hookExt + 1e-6;
      if (ang > 0 && !temHooks) {
        sink.avisos.push(`Elemento ${wall.id}: comprimento insuficiente para ganchos do conector; usando conector reto.`);
      }
      const tLoEf = tMin + (temHooks ? hookExt : 0);
      const tHiEf = tMax - (temHooks ? hookExt : 0);
      const estacoes: Array<{ t: number; z: number }> = [];
      const zLocalLo = zMin;
      const zLocalHi = zMax;
      if (regra.quantidade !== undefined) {
        const total = Math.max(1, Math.round(regra.quantidade));
        const spanT = Math.max(1e-9, Math.abs(tHiEf - tLoEf));
        const spanZ = Math.max(1e-9, Math.abs(zLocalHi - zLocalLo));
        const cols = total === 1 ? 1 : Math.max(1, Math.round(Math.sqrt(total * (spanT / spanZ))));
        const rows = Math.max(1, Math.ceil(total / cols));
        const ts = total === 1 ? [(tLoEf + tHiEf) / 2] : Array.from({ length: cols }, (_, i) => tLoEf + ((tHiEf - tLoEf) * i) / Math.max(1, cols - 1));
        const zs = total === 1 ? [(zLocalLo + zLocalHi) / 2] : Array.from({ length: rows }, (_, i) => zLocalLo + ((zLocalHi - zLocalLo) * i) / Math.max(1, rows - 1));
        let feitos = 0;
        outer: for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (feitos >= total) break outer;
            estacoes.push({ t: ts[c]!, z: zs[r]! });
            feitos += 1;
          }
        }
      } else {
        if (regra.espacamentoCm === undefined) {
          sink.avisos.push(`Elemento ${wall.id}: regra conector sem espacamentoCm/quantidade; usando 40 cm.`);
        }
        const sp = (regra.espacamentoCm ?? 40) / 100;
        const grade = (i0: number, i1: number): number[] => {
          if (!(Math.abs(i1 - i0) > 1e-9)) return [i0];
          const n = Math.max(1, Math.ceil(Math.abs(i1 - i0) / Math.max(1e-3, sp)));
          return Array.from({ length: n + 1 }, (_, i) => i0 + ((i1 - i0) * i) / n);
        };
        for (const zLocal of grade(zLocalLo, zLocalHi)) for (const t of grade(tLoEf, tHiEf)) estacoes.push({ t, z: zLocal });
      }
      for (const { t, z } of estacoes) {
        const zAbs = z0 + z;
        const ganchos: ArmaduraGanchoAplicado[] = [];
        const pts: P3[] = [];
        const add = (p: P3): void => pushPoint(pts, p);
        // Mapeia coordenadas locais (lat, deslocamento ao longo da parede) para o mundo via wallPoint(t+off, lat).
        const at = (lat: number, off: number): P3 => {
          const q = wallPoint(wall, arc, t + off, lat);
          return [q.x, q.y, zAbs];
        };
        if (temHooks) {
          // U de conector: ponta/talão na face B, arco 90°, travessa, arco 90°, ponta/talão na face A.
          const eB = at(-latMax, -Rb - hookLen);
          add(eB);
          const aB = at(-latMax, -Rb);
          add(aB);
          const seg = segmentosArco(ang);
          // centro do arco B em (lat=-latMax+Rb, off=-Rb)
          for (let i = 1; i <= seg; i++) {
            const th = (ang * Math.PI * i) / (180 * seg);
            // Arco B: centro (-latMax+Rb, -Rb), de oeste para norte (horário).
            const q = { lat: -latMax + Rb - Rb * Math.cos(th), off: -Rb + Rb * Math.sin(th) };
            add(at(q.lat, q.off));
          }
          // travessa entre (-latMax+Rb, 0) e (latMax-Rb, 0)
          add(at(-latMax + Rb, 0));
          add(at(latMax - Rb, 0));
          const segA = segmentosArco(ang);
          // centro do arco A em (lat=latMax-Rb, off=+Rb), começa no ponto inferior (latMax-Rb,0)
          for (let i = 1; i <= segA; i++) {
            const th = (ang * Math.PI * i) / (180 * segA);
            const q = { lat: latMax - Rb + Rb * Math.sin(th), off: Rb - Rb * Math.cos(th) };
            add(at(q.lat, q.off));
          }
          add(at(latMax, Rb));
          add(at(latMax, Rb + hookLen));
          ganchos.push({ anguloGraus: ang as ArmaduraGanchoAngulo, comprimentoRetoM: hookLen, raioDobraM: Rb });
          ganchos.push({ anguloGraus: ang as ArmaduraGanchoAngulo, comprimentoRetoM: hookLen, raioDobraM: Rb });
        } else {
          add(at(-latMax, 0));
          add(at(latMax, 0));
        }
        if (!pushBar(sink, regra, regra.papel, regra.face ?? 'ambas', pts, { ganchos })) return;
      }
    } else if (regra.papel === 'borda') {
      const sides = wallSides(regra.face, true);
      const tMin = cover + rad;
      const tMax = L - cover - rad;
      const zMin = cover + rad;
      const zMax = H - cover - rad;
      if (!(tMax > tMin + 1e-6) || !(zMax > zMin + 1e-6)) {
        sink.avisos.push(`Elemento ${wall.id}: dimensões insuficientes para borda; regra ignorada.`);
        continue;
      }
      const ang = anguloGancho(regra.gancho, ARMADURA_PADROES.ganchoBordaGraus);
      const Rb = ang > 0 ? raioDobraCentroM(regra.bitolaMm, materialOf(regra)) : 0;
      const hookLen = ang > 0 ? comprimentoRetoGanchoM(regra.bitolaMm, ang) : 0;
      for (const side of sides) {
        const lateral = side.sign * (thickness / 2 - cover - rad);
        for (const t of [tMin, tMax]) {
          if (!(tMax - tMin > 1e-6)) continue;
          const u = wallTangentAt(wall, arc, t);
          const inward = t <= (tMin + tMax) / 2 ? 1 : -1;
          const hdir: Vec2 = { x: u.x * inward, y: u.y * inward };
          let shaft: P3[];
          let ganchos: ArmaduraGanchoAplicado[] = [];
          if (ang > 0 && zMax - zMin > 2 * Rb + 1e-6) {
            const shaftLo = zMin + Rb;
            const shaftHi = zMax - Rb;
            const base = wallPoint(wall, arc, t, lateral);
            shaft = [
              [base.x, base.y, z0 + shaftLo],
              [base.x, base.y, z0 + shaftHi],
            ];
            const turn: P3 = norm3([hdir.x, hdir.y, 0]);
            let Lh = hookLen;
            const dentro = (p: P3): boolean => {
              if (p[2] < z0 + zMin - 1e-7 || p[2] > z0 + zMax + 1e-7) return false;
              // valida aproximação do alcance em t (parede reta)
              if (!arc) {
                const len = dist(wall.a, wall.b) || 1;
                const ux = (wall.b.x - wall.a.x) / len;
                const uy = (wall.b.y - wall.a.y) / len;
                const tt = (p[0] - wall.a.x) * ux + (p[1] - wall.a.y) * uy;
                return tt >= tMin - 1e-7 && tt <= tMax + 1e-7;
              }
              return true;
            };
            let ok = false;
            let cand: { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } | null = null;
            for (let it = 0; it < 8; it++) {
              const c = construirBarraComGanchos(shaft, {
                anguloGraus: ang,
                raioDobraM: Rb,
                compRetoM: Lh,
                travelInicio: [0, 0, 1],
                turnInicio: turn,
                travelFim: [0, 0, 1],
                turnFim: turn,
              });
              if (c.pontos.every(dentro)) {
                ok = true;
                cand = c;
                break;
              }
              Lh *= 0.5;
            }
            if (ok && cand) {
              shaft = cand.pontos;
              ganchos = cand.ganchos;
            } else {
              sink.avisos.push(`Elemento ${wall.id}: gancho de borda não cabe; usando barra reta.`);
              const p = wallPoint(wall, arc, t, lateral);
              shaft = [
                [p.x, p.y, z0 + zMin],
                [p.x, p.y, z0 + zMax],
              ];
            }
          } else {
            const p = wallPoint(wall, arc, t, lateral);
            shaft = [
              [p.x, p.y, z0 + zMin],
              [p.x, p.y, z0 + zMax],
            ];
          }
          if (!pushBar(sink, regra, regra.papel, side.label, shaft, { ganchos })) return;
        }
      }
    } else if (regra.papel === 'abertura') {
      const aberturas = openingsOfWall(project, wall.id);
      if (aberturas.length === 0) {
        sink.avisos.push(`Elemento ${wall.id}: regra de abertura sem aberturas hospedadas na parede.`);
        continue;
      }
      const sides = wallSides(regra.face, true);
      const tMin = cover + rad;
      const tMax = L - cover - rad;
      const zMin = cover + rad;
      const zMax = H - cover - rad;
      const dOff = cover + rad;
      const ang = anguloGancho(regra.gancho, ARMADURA_PADROES.ganchoBordaGraus);
      const Rb = ang > 0 ? raioDobraCentroM(regra.bitolaMm, materialOf(regra)) : 0;
      const hookLen = ang > 0 ? comprimentoRetoGanchoM(regra.bitolaMm, ang) : 0;
      for (const o of aberturas) {
        let ot;
        try {
          ot = openingType(project, o);
        } catch {
          continue;
        }
        if (!(ot.width > 0) || !(ot.height > 0)) continue;
        const sill = openingSill(ot, o);
        const zB = clamp(sill, zMin, zMax);
        const zT = clamp(sill + openingHeight(ot, o), zMin, zMax);
        const tL = clamp(o.offset - ot.width / 2, tMin, tMax);
        const tR = clamp(o.offset + ot.width / 2, tMin, tMax);
        for (const side of sides) {
          const lateral = side.sign * (thickness / 2 - cover - rad);
          // Barras verticais ladeando a abertura, afastadas pela superfície (cobrimento+raio).
          const sidesT: Array<{ t: number; away: 1 | -1 }> = [
            { t: tL - dOff, away: -1 },
            { t: tR + dOff, away: 1 },
          ];
          for (const { t, away } of sidesT) {
            if (!(t >= tMin - 1e-9 && t <= tMax + 1e-9)) continue;
            const zLo = Math.max(zMin, zB - dOff);
            const zHi = Math.min(zMax, zT + dOff);
            if (!(zHi > zLo + 1e-6)) continue;
            const u = wallTangentAt(wall, arc, t);
            const hdir: Vec2 = { x: u.x * away, y: u.y * away };
            let roomOk = ang > 0 && zHi - zLo > 2 * Rb + 1e-6;
            if (roomOk && !arc) {
              roomOk = away > 0 ? t + Rb + hookLen <= tMax : t - Rb - hookLen >= tMin;
            }
            if (roomOk) {
              const res = wallVerticalBar(wall, arc, t, lateral, z0, zLo, zHi, regra, ang, ang, Rb, Rb, hookLen, hookLen, hdir, hdir, tMin, tMax);
              if (!pushBar(sink, regra, regra.papel, side.label, res.pontos, { ganchos: res.ganchos })) return;
            } else {
              const p = wallPoint(wall, arc, t, lateral);
              const pts: P3[] = [
                [p.x, p.y, z0 + zLo],
                [p.x, p.y, z0 + zHi],
              ];
              if (!pushBar(sink, regra, regra.papel, side.label, pts)) return;
            }
          }
          // Barras horizontais acima/abaixo da abertura.
          const hs: Array<{ z: number; up: 1 | -1 }> = [
            { z: zB - dOff, up: -1 },
            { z: zT + dOff, up: 1 },
          ];
          for (const { z, up } of hs) {
            if (!(z >= zMin - 1e-9 && z <= zMax + 1e-9)) continue;
            const tLo = Math.max(tMin, tL - dOff);
            const tHi = Math.min(tMax, tR + dOff);
            if (!(tHi > tLo + 1e-6)) continue;
            let roomOk = ang > 0 && tHi - tLo > 2 * Rb + 1e-6;
            if (roomOk) {
              roomOk = up > 0 ? z + Rb + hookLen <= zMax : z - Rb - hookLen >= zMin;
            }
            if (roomOk) {
              const res = wallHorizontalBar(wall, arc, tLo, tHi, lateral, z0 + z, zMin, zMax, ang, ang, Rb, Rb, hookLen, hookLen, up, up, z0);
              if (!pushBar(sink, regra, regra.papel, side.label, res.pontos, { ganchos: res.ganchos })) return;
            } else {
              const pts = wallHorizontalPoints(wall, arc, tLo, tHi, lateral, z0 + z);
              if (!pushBar(sink, regra, regra.papel, side.label, pts)) return;
            }
          }
        }
      }
    } else {
      sink.avisos.push(`Elemento ${wall.id}: papel "${regra.papel}" não suportado para parede.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Laje / Piso
// ---------------------------------------------------------------------------------------------------------------------

function surfaceFaces(face: ArmaduraFace | undefined): Array<'inferior' | 'superior'> {
  if (face === 'ambas' || face === 'faces') return ['inferior', 'superior'];
  if (face === 'superior' || face === 'B') return ['superior'];
  return ['inferior'];
}

function generateSurface(
  project: Project,
  el: Slab | Floor,
  type: SlabType | FloorType,
  regras: ArmaduraDef[],
  sink: Sink,
): void {
  // A ferragem fica só na estrutura: acabamento e argamassa acima ou abaixo dela não contam.
  const { recuo, espessura: thickness } = faixaEstrutural(type as SlabType | FloorType);
  if (!(thickness > 0)) {
    sink.avisos.push(`Elemento ${el.id}: tipo sem espessura de camadas válida.`);
    return;
  }
  // Direção da armadura da laje: a malha é gerada no quadro girado (X = direção principal) e cada barra volta ao mundo.
  const graus = el.kind === 'slab' ? grausDirecaoLaje(project, el) : 0;
  const { cos, sen } = cosSenDirecao(graus);
  const local = (q: Vec2): Vec2 => (graus === 0 ? q : { x: q.x * cos + q.y * sen, y: q.y * cos - q.x * sen });
  const mundo = (q: Vec2): Vec2 => (graus === 0 ? q : { x: q.x * cos - q.y * sen, y: q.x * sen + q.y * cos });
  const noMundo = (pts: P3[]): P3[] => (graus === 0 ? pts : pts.map(([x, y, z]) => { const q = mundo({ x, y }); return [q.x, q.y, z]; }));
  const boundary = cleanRing(el.boundary).map(local);
  if (boundary.length < 3) {
    sink.avisos.push(`Elemento ${el.id}: contorno inválido para geração de armadura.`);
    return;
  }
  const holes = (el.holes ?? []).map(cleanRing).filter((h) => h.length >= 3).map((h) => h.map(local));
  const topBase = levelElevation(project, el.levelId) + el.heightOffset - recuo;
  const slope = el.kind === 'slab' ? el.slope : null;
  const topZAt = (pt: Vec2): number => topBase + slabRiseAt(slope, mundo(pt));
  const box = boxOf(boundary);
  const camadas = planejarCamadasSuperficie(regras, thickness);
  const avisarMalha = (texto: string): void => {
    if (!sink.avisos.includes(texto)) sink.avisos.push(texto);
  };

  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    if (regra.papel === 'malha') {
      const d = regra.bitolaMm / 1000;
      const rad = d / 2;
      const cover = coverM(regra);
      const dirX = regra.direcao !== 'y' && regra.direcao !== 'vertical';
      const faces = surfaceFaces(regra.face);
      if (regra.zonas && regra.zonas.length > 0) {
        sink.avisos.push(`Elemento ${el.id}: zonas ignoradas na malha de laje/piso.`);
      }
      const margin = cover + rad;
      for (const face of faces) {
        const info = camadas.get(`${ri}:${face}`);
        if (!info || !info.valid) {
          sink.avisos.push(`Elemento ${el.id}: espessura insuficiente para malha Ø${regra.bitolaMm}mm na face ${face} (cobrimento/camadas); regra ignorada nessa face.`);
          continue;
        }
        if (box.maxX - box.minX <= 2 * margin + 1e-9 || box.maxY - box.minY <= 2 * margin + 1e-9) {
          sink.avisos.push(`Elemento ${el.id}: contorno pequeno demais para malha Ø${regra.bitolaMm}mm com cobrimento; regra ignorada.`);
          continue;
        }
        const [crossLo0, crossHi0] = dirX
          ? faixaComMargem(box.minY, box.maxY, margin)
          : faixaComMargem(box.minX, box.maxX, margin);
        const [crossLo, crossHi] = faixaValidaMalha(boundary, holes, dirX ? 'x' : 'y', crossLo0, crossHi0, margin);
        if (!(crossHi >= crossLo - 1e-9)) continue;
        const stations = estacoesNaFaixa(crossLo, crossHi, regra, 20);
        const axis: 'x' | 'y' = dirX ? 'x' : 'y';
        for (const station of stations) {
          const segments = clipLineMesh(boundary, holes, axis, station, margin);
          for (const [a0, b0] of segments) {
            const pA: Vec2 = dirX ? { x: a0, y: station } : { x: station, y: a0 };
            const pB: Vec2 = dirX ? { x: b0, y: station } : { x: station, y: b0 };
            const zA = face === 'inferior' ? topZAt(pA) - thickness + info.centerDepth : topZAt(pA) - info.centerDepth;
            const zB = face === 'inferior' ? topZAt(pB) - thickness + info.centerDepth : topZAt(pB) - info.centerDepth;
            const limitesZ = (pt: Vec2): [number, number] => {
              const topo = topZAt(pt);
              return [topo - thickness + cover + rad, topo - cover - rad];
            };
            const opostaInfo = malhaOpostaMaisProxima(regras, camadas, face === 'inferior' ? 'superior' : 'inferior');
            const alvoOpostoZ = (_ponta: 'inicio' | 'fim', pt: Vec2): number => {
              const topo = topZAt(pt);
              if (face === 'inferior') {
                return opostaInfo
                  ? topo - opostaInfo.centerDepth - (opostaInfo.raio + rad)
                  : topo - cover - rad;
              }
              return opostaInfo
                ? topo - thickness + opostaInfo.centerDepth + (opostaInfo.raio + rad)
                : topo - thickness + cover + rad;
            };
            const res = barraMalhaHorizontalComGanchos(pA, pB, zA, zB, face, regra, limitesZ, avisarMalha, el.id, alvoOpostoZ);
            if (!pushBar(sink, regra, regra.papel, face, noMundo(res.pontos), { camada: info.camada, ganchos: res.ganchos })) return;
          }
        }
      }
    } else if (regra.papel === 'borda') {
      const d = regra.bitolaMm / 1000;
      const rad = d / 2;
      const cover = coverM(regra);
      const inset = cover + rad;
      if (!(thickness > 2 * inset + 1e-6)) {
        sink.avisos.push(`Elemento ${el.id}: espessura insuficiente para borda Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      const faces = surfaceFaces(regra.face);
      const rings = [boundary, ...holes];
      for (const ring of rings) {
        const segs = bordaInsetSegments(ring, boundary, holes, inset);
        for (const [pA, pB] of segs) {
          for (const face of faces) {
            const zA = face === 'inferior' ? topZAt(pA) - thickness + inset : topZAt(pA) - inset;
            const zB = face === 'inferior' ? topZAt(pB) - thickness + inset : topZAt(pB) - inset;
            if (!pushBar(sink, regra, regra.papel, face, noMundo([[pA.x, pA.y, zA], [pB.x, pB.y, zB]]))) return;
          }
        }
      }
    } else {
      sink.avisos.push(`Elemento ${el.id}: papel "${regra.papel}" não suportado para laje/piso.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Sapata
// ---------------------------------------------------------------------------------------------------------------------

interface FootingEstEnclosure {
  estD: number;
  estCover: number;
  estMaterial: string;
}

/** Envoltória do estribo perimetral da sapata (`papel: 'estribo'` ou legado `'borda'`), se existir. */
function footingEstEnclosure(regras: ArmaduraDef[]): FootingEstEnclosure {
  let estD = 0;
  let estCover = 0;
  let estMaterial: string = ARMADURA_PADROES.material;
  for (const r of regras) {
    if (r.papel !== 'estribo' && r.papel !== 'borda') continue;
    const d = r.bitolaMm / 1000;
    if (d > estD) {
      estD = d;
      estMaterial = materialOf(r);
    }
    estCover = Math.max(estCover, coverM(r));
  }
  return { estD, estCover, estMaterial };
}

function anguloUnicoEstribo(regra: ArmaduraDef, padrao: number): ArmaduraGanchoAngulo {
  const aIni = ganchoEfetivo(regra, 'inicio', padrao);
  const aFim = ganchoEfetivo(regra, 'fim', padrao);
  if (aIni > 0) return aIni;
  return aFim > 0 ? aFim : 0;
}

function generateFooting(project: Project, e: Footing, type: FootingType, regras: ArmaduraDef[], sink: Sink): void {
  const dims = footingShapeDims(type);
  const isPiramidal = dims.shape === 'piramidal';
  const isBloco = dims.shape === 'blocoEstaca';
  const polygon = cleanRing(footingPolygon(e, type));
  if (polygon.length < 3) {
    sink.avisos.push(`Elemento ${e.id}: contorno da sapata inválido para geração de armadura.`);
    return;
  }
  const span = footingElevationSpan(project, e, type);
  const thickness = span.thickness;
  const camadas = planejarCamadasSuperficie(regras, thickness);
  const enc = footingEstEnclosure(regras);
  const temEstriboPerimetral = enc.estD > 0;
  /**
   * Margem em planta para malhas/ganchos/arranques: quando há estribo perimetral, tudo fica por dentro dele,
   * com centro em `max(cob, cobEst) + Øest + Øbarra/2` da face; sem estribo, vale o `cob + Øbarra/2` antigo.
   */
  const margemPlanta = (cob: number, raioBarra: number): number =>
    temEstriboPerimetral ? Math.max(cob, enc.estCover) + enc.estD + raioBarra : cob + raioBarra;
  const avisarMalha = (texto: string): void => {
    if (!sink.avisos.includes(texto)) sink.avisos.push(texto);
  };

  const centerWorld = footingLocalToWorld(e, 0, 0);
  const cosR = Math.cos(e.rotation);
  const sinR = Math.sin(e.rotation);
  const worldToLocal = (pt: Vec2): Vec2 => {
    const dx = pt.x - centerWorld.x;
    const dy = pt.y - centerWorld.y;
    return { x: dx * cosR + dy * sinR, y: -dx * sinR + dy * cosR };
  };
  const topPolygon = isPiramidal ? cleanRing(footingCenteredRectWorld(e, dims.topWidth, dims.topLength)) : polygon;
  const kxPy = isPiramidal && dims.slopedHeight > 1e-9 ? (dims.width - dims.topWidth) / (2 * dims.slopedHeight) : 0;
  const kyPy = isPiramidal && dims.slopedHeight > 1e-9 ? (dims.length - dims.topLength) / (2 * dims.slopedHeight) : 0;
  const fxPy = Math.hypot(1, kxPy);
  const fyPy = Math.hypot(1, kyPy);
  const zIniTroncoPy = span.z0 + dims.baseHeight;
  /** Fatores de inset horizontal para cobrimento perpendicular nas faces inclinadas da sapata piramidal. */
  const fatoresFacePy = (zAbs: number): { fx: number; fy: number } => {
    if (!isPiramidal || !(dims.slopedHeight > 1e-9)) return { fx: 1, fy: 1 };
    const emTronco = zAbs > zIniTroncoPy + 1e-9;
    return { fx: emTronco ? fxPy : 1, fy: emTronco ? fyPy : 1 };
  };
  /** Meias dimensões úteis (centro da barra) na seção a `zAbs`, descontando `margem` perpendicular às faces. */
  const meiasFacePy = (zAbs: number, margem: number): { hx: number; hy: number } => {
    const sec = footingSectionAtZ(dims, span.z0, span.z1, zAbs);
    const { fx, fy } = fatoresFacePy(zAbs);
    return { hx: sec.width / 2 - margem * fx, hy: sec.length / 2 - margem * fy };
  };
  /**
   * Altura máxima (Z) admissível num ponto local (lx,ly) para um centro de barra manter `margem` perpendicular às
   * faces laterais (inclinadas ou verticais) da sapata piramidal. Retorna -Infinity se o ponto não cabe nem no prisma.
   */
  const zMaxLateralPy = (lx: number, ly: number, margem: number): number => {
    if (!isPiramidal || !(dims.slopedHeight > 1e-9)) return span.z1;
    const ax = Math.abs(lx);
    const ay = Math.abs(ly);
    if (dims.baseHeight > 1e-9) {
      if (ax > dims.width / 2 - margem + 1e-7 || ay > dims.length / 2 - margem + 1e-7) return -Infinity;
      let zAcima = span.z1;
      if (kxPy > 1e-12) {
        zAcima = Math.min(zAcima, zIniTroncoPy + (dims.width / 2 - ax - margem * fxPy) / kxPy);
      } else if (ax > dims.width / 2 - margem + 1e-7) {
        return -Infinity;
      }
      if (kyPy > 1e-12) {
        zAcima = Math.min(zAcima, zIniTroncoPy + (dims.length / 2 - ay - margem * fyPy) / kyPy);
      } else if (ay > dims.length / 2 - margem + 1e-7) {
        return -Infinity;
      }
      return Math.min(span.z1, Math.max(zIniTroncoPy, zAcima));
    }
    let zMax = span.z1;
    if (kxPy > 1e-12) {
      zMax = Math.min(zMax, zIniTroncoPy + (dims.width / 2 - ax - margem * fxPy) / kxPy);
    } else if (ax > dims.width / 2 - margem + 1e-7) {
      return -Infinity;
    }
    if (kyPy > 1e-12) {
      zMax = Math.min(zMax, zIniTroncoPy + (dims.length / 2 - ay - margem * fyPy) / kyPy);
    } else if (ay > dims.length / 2 - margem + 1e-7) {
      return -Infinity;
    }
    return zMax;
  };
  const polygonAtZ = (zAbs: number): Vec2[] => {
    if (!isPiramidal) return polygon;
    const sec = footingSectionAtZ(dims, span.z0, span.z1, zAbs);
    return cleanRing(footingCenteredRectWorld(e, sec.width, sec.length));
  };
  const indicesVerticais = regras.map((r, i) => (r.papel === 'estriboVertical' ? i : -1)).filter((i) => i >= 0);
  const planoVertical = planejarCamadasLongitudinais(regras, indicesVerticais, () => ['gaiola']);
  // Base de apoio dos arranques: superfície superior da malha inferior (ou 0 se não houver malha inferior).
  let baseMalhaInferior = 0;
  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    if (regra.papel !== 'malha') continue;
    if (!surfaceFaces(regra.face).includes('inferior')) continue;
    const info = camadas.get(`${ri}:inferior`);
    if (info && info.valid) baseMalhaInferior = Math.max(baseMalhaInferior, info.farDepth);
  }

  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    const d = regra.bitolaMm / 1000;
    const rad = d / 2;
    const cover = coverM(regra);
    if (regra.papel === 'malha') {
      const dirX = regra.direcao !== 'y' && regra.direcao !== 'vertical';
      const faces = surfaceFaces(regra.face);
      if (regra.zonas && regra.zonas.length > 0) {
        sink.avisos.push(`Elemento ${e.id}: zonas ignoradas na malha de sapata.`);
      }
      const margin = margemPlanta(cover, rad);
      for (const face of faces) {
        const info = camadas.get(`${ri}:${face}`);
        if (!info || !info.valid) {
          sink.avisos.push(`Elemento ${e.id}: espessura insuficiente para malha Ø${regra.bitolaMm}mm na face ${face} (cobrimento/camadas); regra ignorada nessa face.`);
          continue;
        }
        const zBar = face === 'superior' ? span.z1 - info.centerDepth : span.z0 + info.centerDepth;
        let polyFace: Vec2[];
        let marginClip = margin;
        if (isPiramidal) {
          const meias = meiasFacePy(zBar, margin);
          let hx = meias.hx;
          let hy = meias.hy;
          if (face === 'superior') {
            hx = Math.min(hx, dims.topWidth / 2 - margin);
            hy = Math.min(hy, dims.topLength / 2 - margin);
          }
          if (!(hx > 1e-6 && hy > 1e-6)) {
            sink.avisos.push(`Elemento ${e.id}: seção da sapata piramidal insuficiente para malha Ø${regra.bitolaMm}mm na face ${face} (cobrimento/inclinação); regra ignorada nessa face.`);
            continue;
          }
          // Expande a face útil pelo próprio `marginClip` (`u`) para que as estações nas duas extremidades fiquem
          // dentro do contorno de recorte (não sobre a aresta) e o primeiro/último barra de malha não desapareçam.
          const u = 1e-4;
          polyFace = cleanRing(footingCenteredRectWorld(e, 2 * (hx + u), 2 * (hy + u)));
          marginClip = u;
        } else {
          polyFace = polygon;
        }
        if (polyFace.length < 3) {
          sink.avisos.push(`Elemento ${e.id}: topo da sapata piramidal inválido para malha Ø${regra.bitolaMm}mm; regra ignorada nessa face.`);
          continue;
        }
        const boxFace = boxOf(polyFace);
        if (boxFace.maxX - boxFace.minX <= 2 * marginClip + 1e-9 || boxFace.maxY - boxFace.minY <= 2 * marginClip + 1e-9) {
          sink.avisos.push(`Elemento ${e.id}: contorno pequeno demais para malha Ø${regra.bitolaMm}mm com cobrimento; regra ignorada.`);
          continue;
        }
        const [crossLo0, crossHi0] = dirX
          ? faixaComMargem(boxFace.minY, boxFace.maxY, marginClip)
          : faixaComMargem(boxFace.minX, boxFace.maxX, marginClip);
        const [crossLo, crossHi] = faixaValidaMalha(polyFace, [], dirX ? 'x' : 'y', crossLo0, crossHi0, marginClip);
        if (!(crossHi >= crossLo - 1e-9)) continue;
        const stations = estacoesNaFaixa(crossLo, crossHi, regra, 20);
        const axis: 'x' | 'y' = dirX ? 'x' : 'y';
        for (const station of stations) {
          const segments = clipLineMesh(polyFace, [], axis, station, marginClip);
          for (const [a0, b0] of segments) {
            const pA: Vec2 = dirX ? { x: a0, y: station } : { x: station, y: a0 };
            const pB: Vec2 = dirX ? { x: b0, y: station } : { x: station, y: b0 };
            const z = zBar;
            const limitesZ = (pt: Vec2): [number, number] => {
              const lo = span.z0 + cover + rad;
              if (!isPiramidal) return [lo, span.z1 - cover - rad];
              const loc = worldToLocal(pt);
              const zLat = zMaxLateralPy(loc.x, loc.y, margin);
              const hi = Math.min(Number.isFinite(zLat) ? zLat : span.z0, span.z1 - cover - rad);
              return [lo, Math.max(lo, hi)];
            };
            const opostaInfo = malhaOpostaMaisProxima(regras, camadas, face === 'inferior' ? 'superior' : 'inferior');
            const topMeshCoverAt = (pt: Vec2): boolean => !isPiramidal || pointInRing(pt, topPolygon as Vec2[]);
            const alvoOpostoZ = (_ponta: 'inicio' | 'fim', pt: Vec2): number => {
              const lim = limitesZ(pt);
              if (face === 'inferior') {
                if (opostaInfo && topMeshCoverAt(pt)) {
                  const alvo = span.z1 - opostaInfo.centerDepth - (opostaInfo.raio + rad);
                  return Math.min(alvo, lim[1]);
                }
                return lim[1];
              }
              if (opostaInfo) return span.z0 + opostaInfo.centerDepth + (opostaInfo.raio + rad);
              return lim[0];
            };
            const res = barraMalhaHorizontalComGanchos(pA, pB, z, z, face, regra, limitesZ, avisarMalha, e.id, alvoOpostoZ);
            if (!pushBar(sink, regra, regra.papel, face, res.pontos, { camada: info.camada, ganchos: res.ganchos })) return;
          }
        }
      }
    } else if (regra.papel === 'arranque') {
      if (!e.columnId) {
        sink.avisos.push(`Elemento ${e.id}: sapata sem pilar associado (columnId) para arranque.`);
        continue;
      }
      const col = project.elements[e.columnId];
      if (!isColumn(col)) {
        sink.avisos.push(`Elemento ${e.id}: pilar "${e.columnId}" não encontrado para arranque.`);
        continue;
      }
      const colType = project.columnTypes?.[col.typeId];
      if (!colType) {
        sink.avisos.push(`Elemento ${e.id}: tipo do pilar "${col.typeId}" não encontrado para arranque.`);
        continue;
      }
      const avisarArranque = (texto: string): void => {
        if (!sink.avisos.includes(texto)) sink.avisos.push(texto);
      };
      const cos = Math.cos(col.rotation);
      const sin = Math.sin(col.rotation);
      const colSpan = columnElevationSpan(project, col);
      type ArranqueBarra = {
        ptLocal: Vec2;
        bitolaMm: number;
        material: string;
        recobrimentoMm: number;
        face?: ArmaduraFace;
      };
      let arranques: ArranqueBarra[] = [];
      if (regra.arranqueIgualPilar === true) {
        // Igual ao pilar: uma barra de arranque para cada longitudinal vertical do pilar associado, na mesma posição
        // local (relativa ao centro/rotação do pilar), mesma bitola, mesmo aço e mesmo cobrimento.
        const colGerado = gerarArmaduraEstrutural(project, col, colType);
        const longs = colGerado.barras.filter((b) => b.papel === 'longitudinal');
        if (longs.length === 0) {
          sink.avisos.push(`Elemento ${e.id}: pilar "${col.id}" não possui longitudinal para o arranque igual ao pilar; regra ignorada.`);
          continue;
        }
        const zRef = colSpan.z0 + colSpan.height / 2;
        arranques = longs.map((b) => {
          let melhor = b.pontos[0]!;
          let melhorDist = Infinity;
          for (const p of b.pontos) {
            const dd = Math.abs(p[2] - zRef);
            if (dd < melhorDist) {
              melhorDist = dd;
              melhor = p;
            }
          }
          const dx = melhor[0] - col.at.x;
          const dy = melhor[1] - col.at.y;
          return {
            ptLocal: { x: dx * cos + dy * sin, y: -dx * sin + dy * cos },
            bitolaMm: b.bitolaMm,
            material: b.material,
            recobrimentoMm: b.recobrimentoMm ?? regra.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm,
            face: b.face,
          };
        });
      } else {
        const coverCol = cover;
        const stay = colType.shape === 'round';
        const hx = colType.width / 2 - coverCol - rad;
        const hy = colType.depth / 2 - coverCol - rad;
        const rInner = colType.width / 2 - coverCol - rad;
        if (stay ? !(rInner > 1e-6) : !(hx > 1e-6 && hy > 1e-6)) {
          sink.avisos.push(`Elemento ${e.id}: seção do pilar insuficiente para arranque Ø${regra.bitolaMm}mm; regra ignorada.`);
          continue;
        }
        const innerPerim = stay ? 2 * Math.PI * rInner : 2 * (hx + hy);
        let count = regra.quantidade !== undefined ? Math.max(1, Math.round(regra.quantidade)) : Math.max(stay ? 6 : 4, Math.ceil(innerPerim / Math.max(1e-3, (regra.espacamentoCm ?? 15) / 100)));
        if (regra.quantidade === undefined && regra.espacamentoCm === undefined) {
          sink.avisos.push(`Elemento ${e.id}: arranque sem espacamentoCm/quantidade; usando 15 cm.`);
        }
        const cap = stay ? Math.max(1, Math.floor((2 * Math.PI * rInner) / Math.max(1e-4, d * 1.05 + 0.002))) : Math.max(1, Math.floor((2 * Math.PI * Math.max(1e-4, Math.hypot(hx, hy))) / Math.max(1e-4, d * 1.05 + 0.002)));
        if (count > cap) {
          sink.avisos.push(`Elemento ${e.id}: quantidade ${count} de arranques não cabe sem sobreposição; limitada a ${cap}.`);
          count = cap;
        }
        const locais = stay
          ? filtrarSobreposicao(pontosCirculo(rInner, count), d * 1.02 + 0.002).pontos
          : distribuirLongitudinaisRetangulo(hx, hy, 0, count, d).pontos;
        arranques = locais.map((ptLocal) => ({
          ptLocal,
          bitolaMm: regra.bitolaMm,
          material: materialOf(regra),
          recobrimentoMm: regra.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm,
          face: regra.face,
        }));
      }
      const Lx0Arr = Math.max(0, ...arranques.map((a) => Math.abs(a.ptLocal.x)));
      const Ly0Arr = Math.max(0, ...arranques.map((a) => Math.abs(a.ptLocal.y)));
      // O pé de 90° é controlado por `gancho` (legado); `ganchoInicio` sobrescreve o pé quando presente.
      const angPedido = ganchoEfetivo(regra, 'inicio', ARMADURA_PADROES.ganchoBordaGraus);
      const ang = angPedido > 0 ? 90 : 0;
      let avisouDobra = false;
      let avisouFora = false;
      for (const arq of arranques) {
        const dBar = arq.bitolaMm / 1000;
        const radBar = dBar / 2;
        const coverBar = (arq.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm) / 1000;
        const materialBar = arq.material || materialOf(regra);
        const regraBar: ArmaduraDef = {
          ...regra,
          bitolaMm: arq.bitolaMm,
          material: materialBar,
          recobrimentoMm: arq.recobrimentoMm ?? regra.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm,
        };
        const ptLocal = arq.ptLocal;
        const wx = col.at.x + ptLocal.x * cos - ptLocal.y * sin;
        const wy = col.at.y + ptLocal.x * sin + ptLocal.y * cos;
        const margemArranque = margemPlanta(coverBar, radBar);
        if (!pontoEmPoligonoComMargem({ x: wx, y: wy }, polygon, margemArranque)) {
          if (!avisouFora) {
            avisouFora = true;
            sink.avisos.push(`Elemento ${e.id}: posição do arranque fora do contorno da sapata com cobrimento; regra ignorada.`);
          }
          continue;
        }
        const zFoot = span.z0 + baseMalhaInferior + radBar;
        let arranqueSoTranspasse = false;
        // Destino do topo do arranque: nível + deslocamento (precedência) > altura fixa acima da sapata > topo do pilar.
        let zEnd: number;
        if (regra.arranqueNivelId !== undefined) {
          const nivel = project.levels?.find((l) => l.id === regra.arranqueNivelId);
          if (nivel) {
            zEnd = levelElevation(project, regra.arranqueNivelId) + (regra.arranqueDeslocamentoM ?? 0) - coverBar - radBar;
          } else {
            avisarArranque(
              `Elemento ${e.id}: nível "${regra.arranqueNivelId}" do arranque não encontrado; usando o topo do pilar.`,
            );
            zEnd = colSpan.z1 - coverBar - radBar;
          }
        } else if (regra.arranqueAlturaM !== undefined) {
          zEnd = span.z1 + regra.arranqueAlturaM - coverBar - radBar;
        } else {
          // Padrão: o arranque sobe só o comprimento de transpasse acima do topo da fundação (40 diâmetros, editável por
          // `transpasseSuperiorMm`/`transpasseSuperiorDiametros`); a armadura do pilar começa na base dele, então as duas
          // famílias nunca cobrem a mesma altura.
          const lapArr = regra.arranqueIgualPilar === true ? comprimentoTranspasseM({ ...regra, bitolaMm: arq.bitolaMm }) : 0;
          zEnd = lapArr > 0 ? Math.max(span.z1, colSpan.z0) + lapArr : colSpan.z1 - coverBar - radBar;
          arranqueSoTranspasse = lapArr > 0;
        }
        if (!(zEnd > zFoot + 1e-6)) {
          avisarArranque(
            `Elemento ${e.id}: altura insuficiente para o arranque alcançar o destino (topo do pilar/nível/altura); regra ignorada.`,
          );
          continue;
        }
        const Rb = raioDobraCentroM(arq.bitolaMm, materialBar);
        const hookLen = comprimentoRetoGanchoM(arq.bitolaMm, 90);
        // Direção radial para fora (para a dobra de pé) no plano da sapata.
        let dirOut: Vec2;
        const rl = Math.hypot(ptLocal.x, ptLocal.y);
        // O desvio em rampa na junta (arranque só do transpasse) define o plano da barra: o pé sai para o lado contrário ao
        // desvio, de modo que a barra dobra num plano só (a de canto fica igual à de face, espelhada).
        const desvioArr = arranqueSoTranspasse ? desvioParaDentro(ptLocal, { d: arq.bitolaMm / 1000, type: colType, tipoAcima: colType, Lx0: Lx0Arr, Ly0: Ly0Arr, stay: colType.shape === 'round' }) : null;
        const dvl = desvioArr ? Math.hypot(desvioArr.x, desvioArr.y) : 0;
        if (desvioArr && dvl > 1e-9) {
          dirOut = { x: -(desvioArr.x * cos - desvioArr.y * sin) / dvl, y: -(desvioArr.x * sin + desvioArr.y * cos) / dvl };
        } else if (rl > 1e-9) {
          dirOut = { x: (ptLocal.x * cos - ptLocal.y * sin) / rl, y: (ptLocal.x * sin + ptLocal.y * cos) / rl };
        } else {
          dirOut = { x: cos, y: sin };
        }
        let pontos: P3[] = [];
        let ganchos: ArmaduraGanchoAplicado[] = [];
        let aplicouDobra = false;
        if (ang > 0) {
          // Verifica espaço para a dobra de pé para fora dentro da sapata (margem externa/estribo).
          const start = { x: wx, y: wy };
          const maxOut = alcanceLivreNoPoligono(start, dirOut, polygon, margemArranque);
          const Lh = Math.min(hookLen, Math.max(0, maxOut - Rb));
          if (maxOut >= Rb + 1e-6 && Lh > 1e-6 && zEnd > zFoot + Rb + 1e-6) {
            // Caminho: ponta livre do pé -> arco 90° -> coluna vertical até zEnd.
            const P0: P3 = [start.x + dirOut.x * Rb, start.y + dirOut.y * Rb, zFoot];
            const arco = arcoPlano(P0, [-dirOut.x, -dirOut.y, 0], [0, 0, 1], 90, Rb);
            const pts: P3[] = [];
            pushPoint(pts, [start.x + dirOut.x * (Rb + Lh), start.y + dirOut.y * (Rb + Lh), zFoot]);
            for (const p of arco.pontos) pushPoint(pts, p);
            // arco.fim deve ser (start.x, start.y, zFoot + Rb)
            pushPoint(pts, [start.x, start.y, zFoot + Rb]);
            if (zEnd > zFoot + Rb + 1e-6) pushPoint(pts, [start.x, start.y, zEnd]);
            // Confere se a ponta do pé permanece no concreto.
            const ponta = pts[0]!;
            if (pontoEmPoligonoComMargem({ x: ponta[0], y: ponta[1] }, polygon, margemArranque)) {
              pontos = pts;
              ganchos = [{ anguloGraus: 90, comprimentoRetoM: Lh, raioDobraM: Rb }];
              aplicouDobra = true;
            }
          }
        }
        if (!aplicouDobra) {
          if (ang > 0 && !avisouDobra) {
            avisouDobra = true;
            sink.avisos.push(`Elemento ${e.id}: dobra de pé do arranque não cabe na sapata; usando barra reta.`);
          }
          pontos = [
            [wx, wy, zFoot],
            [wx, wy, zEnd],
          ];
          ganchos = [];
        }
        // Zona do transpasse: o arranque sai do lugar da barra do pilar (rampa para dentro no nível da junta), lado a lado com ela.
        if (arranqueSoTranspasse && pontos.length >= 2) {
          const zJunta = Math.max(span.z1, colSpan.z0);
          const desvio = desvioArr;
          const penultimo = pontos[pontos.length - 2]!;
          if (desvio && penultimo[2] < zJunta - 1e-6 && zEnd > zJunta + 0.05) {
            const wxo = desvio.x * cos - desvio.y * sin;
            const wyo = desvio.x * sin + desvio.y * cos;
            const dv = Math.hypot(desvio.x, desvio.y);
            const rampa = Math.max(Math.min(6 * dv, (zEnd - zJunta) / 2), 3 * dv);
            pontos = [...pontos.slice(0, -1), [wx, wy, zJunta], [wx + wxo, wy + wyo, zJunta + rampa], [wx + wxo, wy + wyo, Math.max(zEnd, zJunta + rampa + 0.05)]];
          }
        }
        if (!pushBar(sink, regraBar, regra.papel, arq.face ?? regra.face, pontos, { ganchos })) return;
      }
    } else if (regra.papel === 'estribo' || regra.papel === 'borda') {
      // Estribo perimetral fechado (inclusive legado `borda` em sapata): laço(s) horizontal(is) em XY ao redor do
      // contorno deslocado por `cob + Ø/2`, cantos arredondados e ganchos num canto convexo (padrão 135°; 0 = sem).
      // Com `quantidade`/`espacamentoCm`, distribui laços ao longo da altura/espessura (Z entre `lo` e `hi`);
      // sem eles mantém o comportamento legado por `face` (inferior/superior/ambas).
      const rotulo = regra.papel === 'borda' ? 'borda perimetral' : 'estribo perimetral';
      const inset = cover + rad;
      if (!(thickness > 2 * inset + 1e-6)) {
        sink.avisos.push(`Elemento ${e.id}: espessura insuficiente para ${rotulo} Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      const lo = span.z0 + cover + rad;
      const hi = span.z1 - cover - rad;
      const R = raioDobraCentroM(regra.bitolaMm, materialOf(regra));
      const angIni = ganchoEfetivo(regra, 'inicio', ARMADURA_PADROES.ganchoEstriboGraus);
      const angFim = ganchoEfetivo(regra, 'fim', ARMADURA_PADROES.ganchoEstriboGraus);
      const retoIni = angIni > 0 ? parametrosGancho(regra, angIni, 'inicio').reto : 0;
      const retoFim = angFim > 0 ? parametrosGancho(regra, angFim, 'fim').reto : 0;
      const temDistribuicao = regra.quantidade !== undefined || regra.espacamentoCm !== undefined;
      const estacoes: Array<{ z: number; face: ArmaduraFace }> = [];
      if (temDistribuicao) {
        const faceMeta: ArmaduraFace = regra.face ?? 'ambas';
        for (const z of estacoesNaFaixa(lo, hi, regra, 20)) estacoes.push({ z, face: faceMeta });
      } else {
        // Legado: `face` escolhe face inferior/superior (ambas/faces/ausente = duas faces; `lo ≈ hi` não duplica).
        const faces =
          regra.face === undefined
            ? (['inferior', 'superior'] as Array<'inferior' | 'superior'>)
            : surfaceFaces(regra.face);
        for (const face of faces) {
          const z = face === 'superior' ? hi : lo;
          if (estacoes.some((s) => Math.abs(s.z - z) < 1e-9)) continue;
          estacoes.push({ z, face });
        }
      }
      let avisouEst = false;
      for (const estacao of estacoes) {
        let est: { pontos: Vec2[]; ganchos: ArmaduraGanchoAplicado[] } | null;
        if (isPiramidal) {
          const meias = meiasFacePy(estacao.z, inset);
          if (!(meias.hx > 1e-6 && meias.hy > 1e-6)) {
            est = null;
          } else {
            // `estriboPerimetral2D` desloca um polígono uniformemente por `u`; expandimos o retângulo útil por `u`
            // para obter o retângulo com inset próprio de cada eixo inclinado (cobrimento perpendicular real).
            const u = 1e-3;
            const outer = cleanRing(footingCenteredRectWorld(e, 2 * (meias.hx + u), 2 * (meias.hy + u)));
            est = estriboPerimetral2D(outer, u, R, angIni, angFim, retoIni, retoFim);
          }
        } else {
          const polyEst = polygonAtZ(estacao.z);
          est = estriboPerimetral2D(polyEst, inset, R, angIni, angFim, retoIni, retoFim);
        }
        if (!est) {
          if (!avisouEst) {
            avisouEst = true;
            sink.avisos.push(
              `Elemento ${e.id}: não foi possível gerar ${rotulo} Ø${regra.bitolaMm}mm no contorno (cobrimento/raio de dobra); regra ignorada.`,
            );
          }
          continue;
        }
        if ((angIni > 0 || angFim > 0) && est.ganchos.length === 0 && !avisouEst) {
          avisouEst = true;
          sink.avisos.push(
            `Elemento ${e.id}: gancho do ${rotulo} Ø${regra.bitolaMm}mm não cabe no contorno; usando laço fechado sem gancho.`,
          );
        }
        const pts: P3[] = est.pontos.map((p) => [p.x, p.y, estacao.z]);
        if (!pushBar(sink, regra, regra.papel, estacao.face, pts, { ganchos: est.ganchos })) return;
      }
    } else if (regra.papel === 'estriboVertical') {
      if (!isBloco) {
        sink.avisos.push(`Elemento ${e.id}: estribo vertical (gaiola) só é suportado em bloco sob estaca; regra ignorada.`);
        continue;
      }
      const info = planoVertical.get(`${ri}|gaiola`) ?? { camada: regra.camada ?? 0, delta: 0 };
      const dirX = regra.direcao !== 'y';
      const planoW = (dirX ? dims.width : dims.length) / 2 - cover - rad - info.delta;
      const planoH = thickness / 2 - cover - rad - info.delta;
      const perpHalf = (dirX ? dims.length : dims.width) / 2 - cover - rad - info.delta;
      if (!(planoW > 1e-6 && planoH > 1e-6 && perpHalf > 1e-6)) {
        sink.avisos.push(`Elemento ${e.id}: dimensões insuficientes para estribo vertical Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      const R = raioDobraCentroM(regra.bitolaMm, materialOf(regra));
      const ang = anguloUnicoEstribo(regra, ARMADURA_PADROES.ganchoEstriboGraus);
      const hookLen = ang > 0 ? parametrosGancho(regra, ang, 'fim').reto : 0;
      const estacoes = estacoesNaFaixa(-perpHalf, perpHalf, regra, 20);
      const zMid = span.z0 + thickness / 2;
      for (let k = 0; k < estacoes.length; k++) {
        const station = estacoes[k]!;
        const corner = k % 2 === 0 ? 0 : 3;
        const est = estriboRetangular2D(planoW, planoH, R, corner, ang, hookLen, R);
        const pts: P3[] = est.pontos.map((p) => {
          const lx = dirX ? p.x : station;
          const ly = dirX ? station : p.x;
          const w = footingLocalToWorld(e, lx, ly);
          return [w.x, w.y, zMid + p.y];
        });
        const ganchos = est.ganchos.map((g) => ({ ...g }));
        if (!pushBar(sink, regra, regra.papel, regra.face, pts, { ganchos, camada: info.camada })) return;
      }
    } else if (regra.papel === 'diagonalX') {
      if (!isBloco) {
        sink.avisos.push(`Elemento ${e.id}: estribo diagonal só é suportado em bloco sob estaca; regra ignorada.`);
        continue;
      }
      // Estribo vertical fechado em plano vertical que atravessa o eixo do bloco por uma das duas diagonais em planta:
      // `diagonalA` = canto (-X,-Y) ↔ (+X,+Y); `diagonalB` = canto (-X,+Y) ↔ (+X,-Y); ausente/`diagonalAmbas` gera as
      // duas direções (formando o X em planta). Sem quantidade/espaçamento, um laço central por direção; com
      // quantidade/espaçamento, laços paralelos na perpendicular de cada diagonal.
      const c = cover + rad;
      const ix = dims.width / 2 - c;
      const iy = dims.length / 2 - c;
      const zLo = span.z0 + c;
      const zHi = span.z1 - c;
      if (!(ix > 1e-6 && iy > 1e-6 && zHi - zLo > 1e-6)) {
        sink.avisos.push(`Elemento ${e.id}: dimensões insuficientes para estribo diagonal Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      const D = Math.hypot(dims.width, dims.length);
      const direcoesDiag: Array<'A' | 'B'> =
        regra.direcao === 'diagonalA' ? ['A'] : regra.direcao === 'diagonalB' ? ['B'] : ['A', 'B'];
      const R = raioDobraCentroM(regra.bitolaMm, materialOf(regra));
      const ang = anguloUnicoEstribo(regra, ARMADURA_PADROES.ganchoEstriboGraus);
      const hookLen = ang > 0 ? parametrosGancho(regra, ang, 'fim').reto : 0;
      const Hplano = (zHi - zLo) / 2;
      const zMid = (zLo + zHi) / 2;
      let seqLaco = 0;
      for (const dirDiag of direcoesDiag) {
        const ux = dims.width / D;
        const uy = (dirDiag === 'A' ? 1 : -1) * (dims.length / D);
        const nx = -uy;
        const ny = ux;
        const maxS = ix * Math.abs(nx) + iy * Math.abs(ny);
        const sHalf = maxS * 0.85;
        const temDistribuicao = regra.quantidade !== undefined || regra.espacamentoCm !== undefined;
        const offsets = temDistribuicao && sHalf > 1e-6 ? estacoesNaFaixa(-sHalf, sHalf, regra, 20) : [0];
        for (const s of offsets) {
          let tLo = -Infinity;
          let tHi = Infinity;
          let valido = true;
          const clipEixo = (p0: number, d: number, lim: number): void => {
            if (Math.abs(d) < 1e-12) {
              if (Math.abs(p0) > lim + 1e-7) valido = false;
              return;
            }
            const a = (-lim - p0) / d;
            const b = (lim - p0) / d;
            const lo = Math.min(a, b);
            const hi = Math.max(a, b);
            if (lo > tLo) tLo = lo;
            if (hi < tHi) tHi = hi;
          };
          clipEixo(s * nx, ux, ix);
          clipEixo(s * ny, uy, iy);
          if (!valido || !(tHi - tLo > 1e-5)) continue;
          const halfLen = (tHi - tLo) / 2;
          const midT = (tLo + tHi) / 2;
          const midX = s * nx + midT * ux;
          const midY = s * ny + midT * uy;
          const est = estriboRetangular2D(halfLen, Hplano, R, seqLaco % 2 === 0 ? 0 : 3, ang, hookLen, R);
          seqLaco += 1;
          const pts: P3[] = est.pontos.map((p) => {
            const lx = midX + p.x * ux;
            const ly = midY + p.x * uy;
            const w = footingLocalToWorld(e, lx, ly);
            return [w.x, w.y, zMid + p.y];
          });
          if (!pushBar(sink, regra, regra.papel, undefined, pts, { ganchos: est.ganchos.map((g) => ({ ...g })) })) return;
        }
      }
    } else {
      sink.avisos.push(`Elemento ${e.id}: papel "${regra.papel}" não suportado para sapata.`);
    }
  }

  if (isBloco && Array.isArray(type.piles) && type.piles.length > 0) {
    for (let pi = 0; pi < type.piles.length; pi++) {
      const pile = type.piles[pi]!;
      generatePileArmor(project, e, type, pile, pi, sink);
    }
  }
}

interface PileArmorGeom {
  zPileBot: number;
  zBlockTop: number;
  zBlockBottom: number;
  thickness: number;
  abaixo: number;
  penetracao: number;
}

/** Núcleo comum da armadura de estaca (bloco sob estaca e estaca isolada): fuste circular e gaiola circular ou quadrada. */
function generatePileArmorCore(
  e: { id: string },
  centroPilha: string,
  center: Vec2,
  pileType: PileType,
  geom: PileArmorGeom,
  sink: Sink,
): void {
  const radius = pileType.radiusM;
  const penetracao = geom.penetracao;
  const abaixo = geom.abaixo;
  if (!(radius > 0) || !(abaixo > 0) || !(penetracao >= 0) || penetracao > geom.thickness + 1e-9) {
    sink.avisos.push(`Elemento ${e.id} (${centroPilha}): geometria inválida (raio/penetração/trecho abaixo); armadura ignorada.`);
    return;
  }
  const regras = pileType.armadura ?? [];
  if (regras.length === 0) return;
  const indicesLongPilha = regras.map((r, i) => (r.papel === 'longitudinal' ? i : -1)).filter((i) => i >= 0);
  const planoLongPilha = planejarCamadasLongitudinais(regras, indicesLongPilha, () => ['estaca']);
  const zPileBot = geom.zPileBot;
  const zBlockTop = geom.zBlockTop;
  const coverOf = (r: ArmaduraDef): number =>
    (r.recobrimentoMm ?? pileType.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm) / 1000;
  let estD = 0;
  let estCover = 0;
  let estMaterial: string = ARMADURA_PADROES.material;
  for (const r of regras) {
    if (r.papel !== 'estribo') continue;
    const dr = r.bitolaMm / 1000;
    if (dr > estD) {
      estD = dr;
      estMaterial = materialOf(r);
    }
    estCover = Math.max(estCover, coverOf(r));
  }
  const secao = pileType.secaoArmadura === 'quadrada' ? 'quadrada' : 'circular';

  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    const d = regra.bitolaMm / 1000;
    const rad = d / 2;
    const cover = coverOf(regra);
    if (regra.papel === 'longitudinal') {
      const coverInside = Math.max(cover, estCover, ...(regras.filter((r) => r.papel === 'estribo').map((r) => coverOf(r))));
      const isSquare = secao === 'quadrada';
      const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, estMaterial) : 0;
      let aCanto = 0;
      let Wcage = 0;
      if (isSquare) {
        const radEst = estD / 2;
        const maxRadCenter = Math.max(0, radius - estCover - radEst);
        Wcage = maxRadCenter > Rst ? Rst + (maxRadCenter - Rst) / Math.SQRT2 : maxRadCenter;
        const aStirMax = Wcage - rad - radEst;
        const aBarMax = Math.max(0, (radius - cover - rad) / Math.SQRT2);
        aCanto = Math.min(aStirMax, aBarMax);
        if (!(aCanto > 1e-6)) {
          sink.avisos.push(`Elemento ${e.id} (${centroPilha}): seção da estaca insuficiente para longitudinal Ø${regra.bitolaMm}mm; regra ignorada.`);
          continue;
        }
      }
      const info = planoLongPilha.get(`${ri}|estaca`) ?? { camada: regra.camada ?? 0, delta: 0 };
      const deltaCamada = info.delta;
      const zBot = zPileBot + cover + rad;
      const zTopMax = zBlockTop - cover - rad;
      let zTop = zTopMax;
      if (regra.estacaAlturaM !== undefined) {
        const alvo = geom.zBlockBottom + Math.max(0, regra.estacaAlturaM);
        if (alvo > zTopMax + 1e-9) {
          const av = `Elemento ${e.id} (${centroPilha}): altura personalizada da estaca (${regra.estacaAlturaM} m) limitada ao topo do bloco descontado o recobrimento.`;
          if (!sink.avisos.includes(av)) sink.avisos.push(av);
          zTop = zTopMax;
        } else {
          zTop = alvo;
        }
      }
      if (!(zTop > zBot + 1e-6)) {
        sink.avisos.push(`Elemento ${e.id} (${centroPilha}): altura insuficiente para longitudinal Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      const gIni = parametrosGancho(regra, ganchoEfetivo(regra, 'inicio', 0), 'inicio');
      const gFim = parametrosGancho(regra, ganchoEfetivo(regra, 'fim', 0), 'fim');
      let locais: Vec2[] = [];
      if (isSquare) {
        if (regra.quantidade !== undefined && Math.round(regra.quantidade) !== 4) {
          sink.avisos.push(`Elemento ${e.id} (${centroPilha}): seção quadrada da estaca usa 4 barras nos cantos (quantidade ${regra.quantidade} ignorada).`);
        }
        const a = aCanto - deltaCamada;
        if (!(a > 1e-6)) {
          sink.avisos.push(`Elemento ${e.id} (${centroPilha}): camada ${info.camada} não cabe na estaca quadrada; regra ignorada.`);
          continue;
        }
        locais = [
          { x: -a, y: -a },
          { x: a, y: -a },
          { x: a, y: a },
          { x: -a, y: a },
        ];
      } else {
        const rInner = radius - coverInside - estD - rad;
        const rLayer = rInner - deltaCamada;
        if (!(rLayer > 1e-6)) {
          sink.avisos.push(`Elemento ${e.id} (${centroPilha}): camada ${info.camada} não cabe na estaca circular; regra ignorada.`);
          continue;
        }
        const innerPerim = 2 * Math.PI * rInner;
        let count: number;
        if (regra.quantidade !== undefined) count = Math.max(1, Math.round(regra.quantidade));
        else {
          const sp = Math.max(1e-3, (regra.espacamentoCm ?? 15) / 100);
          count = Math.max(6, Math.ceil(innerPerim / sp));
        }
        const cap = Math.max(1, Math.floor(innerPerim / Math.max(1e-4, d * 1.05 + 0.002)));
        if (count > cap) {
          sink.avisos.push(`Elemento ${e.id} (${centroPilha}): quantidade ${count} de longitudinais não cabe na estaca; limitada a ${cap}.`);
          count = cap;
        }
        locais = filtrarSobreposicao(pontosCirculo(rLayer, count), d * 1.02 + 0.002).pontos;
      }
      if (locais.length === 0) continue;
      const dentroPilha = (p: P3): boolean => {
        if (p[2] < zPileBot + cover + rad - 1e-7 || p[2] > zBlockTop - cover - rad + 1e-7) return false;
        return Math.hypot(p[0], p[1]) <= radius - cover - rad + 1e-7;
      };
      const retoPontaPilha = (ponta: 'inicio' | 'fim', g: ReturnType<typeof parametrosGancho>, x: number, y: number): number => {
        if (g.modo !== 'ateFaceOposta' || g.angulo === 180) return g.reto;
        const rl = Math.hypot(x, y);
        const turn: P3 = rl > 1e-9 ? [-x / rl, -y / rl, 0] : [1, 0, 0];
        const shaftPt: P3 = ponta === 'inicio'
          ? [x, y, zBot + (gIni.angulo > 0 ? g.raio : 0)]
          : [x, y, zTop - (gFim.angulo > 0 ? g.raio : 0)];
        const arco = ponta === 'inicio'
          ? arcoPlano(shaftPt, [0, 0, -1], turn, g.angulo, g.raio)
          : arcoPlano(shaftPt, [0, 0, 1], turn, g.angulo, g.raio);
        const rLimite = radius - cover - rad;
        const alcance = alcanceRaioSecao(arco.fim, arco.dirFim, rLimite, rLimite, zPileBot + cover + rad, zBlockTop - cover - rad, true, rLimite);
        return Math.max(0, alcance - 1e-6);
      };
      for (const pt of locais) {
        const dirRad = Math.hypot(pt.x, pt.y) > 1e-9 ? { x: -pt.x / Math.hypot(pt.x, pt.y), y: -pt.y / Math.hypot(pt.x, pt.y) } : { x: 1, y: 0 };
        const turn: P3 = [dirRad.x, dirRad.y, 0];
        const ativaIni = gIni.angulo > 0;
        const ativaFim = gFim.angulo > 0;
        const alvoIni = ativaIni ? retoPontaPilha('inicio', gIni, pt.x, pt.y) : 0;
        const alvoFim = ativaFim ? retoPontaPilha('fim', gFim, pt.x, pt.y) : 0;
        const buildPileLong = (rIni: number, rFim: number): { pontos: P3[]; ganchos: ArmaduraGanchoAplicado[] } | null => {
          const shaftLo = zBot + (ativaIni ? gIni.raio : 0);
          const shaftHi = zTop - (ativaFim ? gFim.raio : 0);
          if (!(shaftHi > shaftLo + 1e-6)) return null;
          const shaft: P3[] = [
            [pt.x, pt.y, shaftLo],
            [pt.x, pt.y, shaftHi],
          ];
          return construirBarraComGanchos(shaft, {
            anguloGraus: 0,
            raioDobraM: 0,
            compRetoM: 0,
            travelInicio: [0, 0, 1],
            turnInicio: turn,
            travelFim: [0, 0, 1],
            turnFim: turn,
            anguloInicio: ativaIni ? gIni.angulo : 0,
            anguloFim: ativaFim ? gFim.angulo : 0,
            raioInicio: gIni.raio,
            raioFim: gFim.raio,
            compRetoInicio: rIni,
            compRetoFim: rFim,
            ganchoInicio: ativaIni,
            ganchoFim: ativaFim,
          });
        };
        let pontosLocal: P3[] = [
          [pt.x, pt.y, zBot],
          [pt.x, pt.y, zTop],
        ];
        let ganchos: ArmaduraGanchoAplicado[] = [];
        if (ativaIni || ativaFim) {
          let ok = false;
          let acertou = false;
          for (let it = 0; it < 8 && !ok; it++) {
            const fator = 0.5 ** it;
            const cand = buildPileLong(ativaIni ? alvoIni * fator : 0, ativaFim ? alvoFim * fator : 0);
            if (cand && cand.pontos.every(dentroPilha)) {
              pontosLocal = cand.pontos;
              ganchos = cand.ganchos;
              ok = true;
              acertou = it === 0;
              break;
            }
          }
          if (!ok) {
            sink.avisos.push(`Elemento ${e.id} (${centroPilha}): gancho do longitudinal Ø${regra.bitolaMm}mm não cabe na estaca; usando barra reta.`);
          } else if (!acertou && (gIni.modo === 'fixo' || gFim.modo === 'fixo' || gIni.modo === 'ateFaceOposta' || gFim.modo === 'ateFaceOposta')) {
            sink.avisos.push(`Elemento ${e.id} (${centroPilha}): dobra do longitudinal Ø${regra.bitolaMm}mm encurtada para caber na estaca.`);
          }
        }
        const ptsWorld: P3[] = pontosLocal.map((p) => [center.x + p[0], center.y + p[1], p[2]]);
        if (!pushBar(sink, regra, regra.papel, regra.face, ptsWorld, { ganchos, camada: info.camada })) return;
      }
    } else if (regra.papel === 'estribo') {
      const zLoEst = zPileBot + cover + rad;
      const zHiEst = geom.zBlockBottom - cover - rad;
      if (!(zHiEst >= zLoEst - 1e-9)) {
        sink.avisos.push(`Elemento ${e.id} (${centroPilha}): trecho abaixo do bloco insuficiente para estribo Ø${regra.bitolaMm}mm; regra ignorada.`);
        continue;
      }
      const R = raioDobraCentroM(regra.bitolaMm, materialOf(regra));
      const isSquare = secao === 'quadrada';
      const ang = anguloUnicoEstribo(regra, isSquare ? ARMADURA_PADROES.ganchoEstriboGraus : ARMADURA_PADROES.ganchoEstriboCircularGraus);
      const hookLen = ang > 0 ? parametrosGancho(regra, ang, 'fim').reto : 0;
      const estacoes = estacoesNaFaixa(zLoEst, zHiEst, regra, 20);
      if (isSquare) {
        const radEst = d / 2;
        const maxRadCenter = Math.max(0, radius - cover - radEst);
        const Wcage = maxRadCenter > R ? R + (maxRadCenter - R) / Math.SQRT2 : maxRadCenter;
        if (!(Wcage > 1e-6)) {
          sink.avisos.push(`Elemento ${e.id} (${centroPilha}): seção insuficiente para estribo quadrado Ø${regra.bitolaMm}mm; regra ignorada.`);
          continue;
        }
        for (let k = 0; k < estacoes.length; k++) {
          const z = estacoes[k]!;
          const est = estriboRetangular2D(Wcage, Wcage, R, k % 2 === 0 ? 0 : 3, ang, hookLen, R);
          const pts: P3[] = est.pontos.map((p) => [center.x + p.x, center.y + p.y, z]);
          if (!pushBar(sink, regra, regra.papel, regra.face, pts, { ganchos: est.ganchos.map((g) => ({ ...g })) })) return;
        }
      } else {
        const Rc = radius - cover - rad;
        if (!(Rc > R + 1e-6)) {
          sink.avisos.push(`Elemento ${e.id} (${centroPilha}): seção insuficiente para estribo circular Ø${regra.bitolaMm}mm; regra ignorada.`);
          continue;
        }
        for (let k = 0; k < estacoes.length; k++) {
          const z = estacoes[k]!;
          const est = estriboCircular2D(Rc, R, ang, hookLen, R, FASE_GAIOLA_CIRCULAR);
          const pts: P3[] = est.pontos.map((p) => [center.x + p.x, center.y + p.y, z]);
          if (!pushBar(sink, regra, regra.papel, regra.face, pts, { ganchos: est.ganchos.map((g) => ({ ...g })) })) return;
        }
      }
    } else {
      sink.avisos.push(`Elemento ${e.id} (${centroPilha}): papel "${regra.papel}" não suportado para estaca.`);
    }
  }
}

/** Gera a armadura de uma estaca (fuste circular; gaiola de armadura circular ou quadrada) dentro de um bloco. */
function generatePileArmor(
  project: Project,
  e: Footing,
  type: FootingType,
  pile: FootingPilePlacement,
  pileIndex: number,
  sink: Sink,
): void {
  const pileType = findPileType(project, pile.pileTypeId);
  const span = footingElevationSpan(project, e, type);
  const antes = sink.barras.length;
  generatePileArmorCore(
    e,
    `estaca ${pileIndex + 1}`,
    footingPileWorld(e, pile),
    pileType,
    {
      zPileBot: span.z0 - pile.trechoAbaixoM,
      zBlockTop: span.z1,
      zBlockBottom: span.z0,
      thickness: span.thickness,
      abaixo: pile.trechoAbaixoM,
      penetracao: pile.penetracaoM,
    },
    sink,
  );
  for (let i = antes; i < sink.barras.length; i++) sink.barras[i]!.estacaIndice = pileIndex;
}

/** Gera a armadura de uma estaca isolada (fuste circular, do topo à ponta). */
function generateStandalonePileArmor(project: Project, e: Pile, pileType: PileType, sink: Sink): void {
  const span = pileElevationSpan(project, e);
  generatePileArmorCore(
    e,
    'estaca',
    e.at,
    pileType,
    {
      zPileBot: span.z0,
      zBlockTop: span.z1,
      zBlockBottom: span.z1,
      thickness: span.length,
      abaixo: span.length,
      penetracao: 0,
    },
    sink,
  );
}

/** Regras didáticas padrão da escada quando o tipo não traz `armadura` própria (malha nas duas direções). */
const ESCADA_REGRAS_PADRAO: ArmaduraDef[] = [
  { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 15 },
  { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 20 },
];

/** Prolongamento padrão (m) da longitudinal além da ponta quando há concreto de patamar/apoio e o usuário não informou outro. */
const EXTENSAO_APOIO_PADRAO_M = 0.4;
/** Comprimento (m) dos patamares implícitos de partida/chegada desenhados quando a escada não tem componente de patamar. */
const PATAMAR_IMPLICITO_M = 0.45;

interface ApoioEscada {
  id: string;
  poly: Vec2[];
  z0: number;
  z1: number;
}

function poligonoDasCurvas(curves: StairLanding['boundary']): Vec2[] {
  const out: Vec2[] = [];
  for (const c of curves) {
    for (const p of [c.a, c.b]) {
      const last = out[out.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) out.push({ x: p.x, y: p.y });
    }
  }
  if (out.length > 1 && Math.hypot(out[0]!.x - out[out.length - 1]!.x, out[0]!.y - out[out.length - 1]!.y) <= 1e-9) out.pop();
  return out;
}

function poligonoDaParede(w: Wall, tipo: WallType): Vec2[] {
  const dx = w.b.x - w.a.x;
  const dy = w.b.y - w.a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9)) return [];
  const nx = -dy / len;
  const ny = dx / len;
  const h = Math.max(0.01, wallThicknessOf(tipo)) / 2;
  return [
    { x: w.a.x + nx * h, y: w.a.y + ny * h },
    { x: w.b.x + nx * h, y: w.b.y + ny * h },
    { x: w.b.x - nx * h, y: w.b.y - ny * h },
    { x: w.a.x - nx * h, y: w.a.y - ny * h },
  ];
}

/** Intervalos de `t` em que a reta `origem + dir*t` está dentro do polígono (contorno simples, fechado implicitamente). */
function intervalosRaioPoligono(poly: readonly Vec2[], origem: Vec2, dir: Vec2): Array<[number, number]> {
  if (poly.length < 3) return [];
  const ts: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const den = dir.x * ey - dir.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p.x - origem.x) * ey - (p.y - origem.y) * ex) / den;
    const u = ((origem.x - p.x) * dir.y - (origem.y - p.y) * dir.x) / -den;
    if (u >= -1e-9 && u <= 1 + 1e-9 && Number.isFinite(t)) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const unicos: number[] = [];
  for (const t of ts) if (!unicos.length || Math.abs(t - unicos[unicos.length - 1]!) > 1e-9) unicos.push(t);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < unicos.length; i++) {
    const a = unicos[i]!;
    const b = unicos[i + 1]!;
    if (!(b > a + 1e-12)) continue;
    const mid = { x: origem.x + dir.x * ((a + b) / 2), y: origem.y + dir.y * ((a + b) / 2) };
    if (pointInRing(mid, poly as Vec2[])) out.push([a, b]);
  }
  return out;
}

function caixaDasEscadas(stair: Stair): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of stair.components) {
    const curvas = c.kind === 'landing' ? c.boundary : [...c.boundaryLeft, ...c.boundaryRight];
    for (const cv of curvas) {
      for (const p of [cv.a, cv.b]) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Vigas e paredes próximas à escada (candidatas a apoio das pontas); também devolve as dependências para o cache. */
function apoiosDaEscada(project: Project, stair: Stair): { lista: ApoioEscada[]; deps: unknown[] } {
  const box = caixaDasEscadas(stair);
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  const margem = 1.5;
  const lista: ApoioEscada[] = [];
  const deps: unknown[] = [];
  if (!Number.isFinite(box.minX)) return { lista, deps };
  const candidatos: Array<{ a: ApoioEscada; elem: Element; tipo: unknown }> = [];
  for (const elem of Object.values(project.elements)) {
    if (isBeam(elem)) {
      const tipo = project.beamTypes?.[elem.typeId];
      if (!tipo) continue;
      const span = beamElevationSpan(project, elem, tipo);
      if (span.z1 < z0 - 1 || span.z0 > z1 + 1) continue;
      const poly = beamPolygon(elem, tipo);
      if (poly.length < 3) continue;
      const xs = poly.map((q) => q.x);
      const ys = poly.map((q) => q.y);
      if (Math.max(...xs) < box.minX - margem || Math.min(...xs) > box.maxX + margem) continue;
      if (Math.max(...ys) < box.minY - margem || Math.min(...ys) > box.maxY + margem) continue;
      candidatos.push({ a: { id: elem.id, poly, z0: span.z0, z1: span.z1 }, elem, tipo });
    } else if (isWall(elem)) {
      const tipo = project.wallTypes[elem.typeId];
      if (!tipo) continue;
      const zb = wallBaseElevation(project, elem);
      const zt = zb + wallHeight(project, elem);
      if (zt < z0 - 1 || zb > z1 + 1) continue;
      const poly = poligonoDaParede(elem, tipo);
      if (poly.length < 3) continue;
      const xs = poly.map((q) => q.x);
      const ys = poly.map((q) => q.y);
      if (Math.max(...xs) < box.minX - margem || Math.min(...xs) > box.maxX + margem) continue;
      if (Math.max(...ys) < box.minY - margem || Math.min(...ys) > box.maxY + margem) continue;
      candidatos.push({ a: { id: elem.id, poly, z0: zb, z1: zt }, elem, tipo });
    }
  }
  candidatos.sort((x, y) => (x.a.id < y.a.id ? -1 : x.a.id > y.a.id ? 1 : 0));
  for (const c of candidatos) {
    lista.push(c.a);
    deps.push(c.elem, c.tipo);
  }
  return { lista, deps };
}

interface ApoioNoRaio {
  apoio: ApoioEscada | null;
  inicio: number;
  fim: number;
}

/** Apoio (viga/parede) cujo polígono é cruzado pelo raio a partir de `origem`, com `zTip` dentro da altura do apoio. */
function apoioNoRaio(
  apoios: readonly ApoioEscada[],
  origem: Vec2,
  dir: Vec2,
  zTip: number,
  maxBusca: number,
  exigirOrigemDentro: boolean,
): ApoioNoRaio {
  let melhor: ApoioNoRaio = { apoio: null, inicio: 0, fim: 0 };
  for (const a of apoios) {
    if (zTip < a.z0 - 0.05 || zTip > a.z1 + 0.05) continue;
    for (const [t0, t1] of intervalosRaioPoligono(a.poly, origem, dir)) {
      if (t1 <= 1e-6) continue;
      const serve = exigirOrigemDentro
        ? t0 <= 1e-4
        : t0 <= maxBusca + 0.05 && t1 >= -1e-4;
      if (!serve) continue;
      if (t1 > melhor.fim) melhor = { apoio: a, inicio: t0, fim: t1 };
    }
  }
  return melhor;
}

function espessuraDaEscada(t: StairType): number {
  return t.structuralDepth > 0 ? t.structuralDepth : t.treadThickness > 0 ? t.treadThickness : 0.15;
}

function espessuraDoPatamar(t: StairType): number {
  return t.landingThickness > 0 ? t.landingThickness : espessuraDaEscada(t);
}

/**
 * Gera a armadura própria da escada (lance e patamares) a partir das regras do tipo: barras longitudinais no sentido do
 * lance (entre as duas bordas com cobrimento e dentro da espessura da laje), transversais na largura, malha/clipping no
 * patamar pelo contorno real, prolongamento real até viga/parede de apoio ou valor do usuário e armadura superior
 * opcional nos apoios. Sem cálculo estrutural nem verificação.
 */
function generateStair(project: Project, e: Stair, type: StairType, regras: ArmaduraDef[], sink: Sink): void {
  const z0 = stairBaseZ(project, e);
  const z1 = stairTopZ(project, e);
  const H = z1 - z0;
  const totalRisers = Math.max(1, e.components.reduce((n, c) => n + (c.kind === 'run' ? c.risers.length : 0), 0));
  const thRun = espessuraDaEscada(type);
  const thLanding = espessuraDoPatamar(type);
  const apoios = apoiosDaEscada(project, e).lista;
  const temPatamar = e.components.some((c) => c.kind === 'landing');
  const extensaoUsuarioBruta = (e as Stair).extensaoApoioM ?? type.extensaoApoioM;
  const extensaoUsuario =
    typeof extensaoUsuarioBruta === 'number' && Number.isFinite(extensaoUsuarioBruta) && extensaoUsuarioBruta >= 0
      ? extensaoUsuarioBruta
      : EXTENSAO_APOIO_PADRAO_M;
  const cfgSup = (e as Stair).armaduraApoioSuperior ?? type.armaduraApoioSuperior;
  const cfgSupValida =
    !!cfgSup &&
    Number.isFinite(cfgSup.bitolaMm) &&
    cfgSup.bitolaMm > 0 &&
    Number.isFinite(cfgSup.espacamentoCm) &&
    cfgSup.espacamentoCm > 0 &&
    Number.isFinite(cfgSup.comprimentoM) &&
    cfgSup.comprimentoM > 0;
  let riserAntes = 0;
  let runIdx = -1;
  const push = (
    regra: ArmaduraDef,
    papel: ArmaduraDef['papel'],
    face: ArmaduraDef['face'],
    pts: P3[],
    opts: { espacamentoM?: number; lanceIndice?: number } = {},
  ): boolean =>
    pushBar(sink, { ...regra, quantidade: undefined }, papel, face, pts, {
      ...(opts.espacamentoM !== undefined ? { espacamentoM: opts.espacamentoM } : {}),
      ...(opts.lanceIndice !== undefined ? { lanceIndice: opts.lanceIndice } : {}),
    });

  for (let ci = 0; ci < e.components.length; ci++) {
    const comp = e.components[ci]!;
    if (comp.kind === 'run') {
      runIdx += 1;
      const idxLance = runIdx;
      const run = comp as StairRun;
      const lStart = run.boundaryLeft[0]?.a;
      const lEndC = run.boundaryLeft[run.boundaryLeft.length - 1];
      const lEnd = lEndC ? lEndC.b ?? lEndC.a : undefined;
      const rStart = run.boundaryRight[0]?.a;
      const rEndC = run.boundaryRight[run.boundaryRight.length - 1];
      const rEnd = rEndC ? rEndC.b ?? rEndC.a : undefined;
      if (!lStart || !lEnd || !rStart || !rEnd) continue;
      const dx = lEnd.x - lStart.x;
      const dy = lEnd.y - lStart.y;
      const L = Math.hypot(dx, dy);
      if (!(L > 1e-6)) continue;
      const ux = dx / L;
      const uy = dy / L;
      const widthIni = Math.hypot(rStart.x - lStart.x, rStart.y - lStart.y);
      const widthFim = Math.hypot(rEnd.x - lEnd.x, rEnd.y - lEnd.y);
      const width = Math.min(widthIni, widthFim);
      if (!(width > 1e-6)) continue;
      const nR = Math.max(1, run.risers.length);
      const za = z0 + (riserAntes / totalRisers) * H;
      const zb = z0 + ((riserAntes + nR) / totalRisers) * H;
      riserAntes += nR;
      const prevComp = e.components[ci - 1];
      const nextComp = e.components[ci + 1];
      const landIni = prevComp?.kind === 'landing' ? poligonoDasCurvas(prevComp.boundary) : null;
      const landFim = nextComp?.kind === 'landing' ? poligonoDasCurvas(nextComp.boundary) : null;
      const implicitIni = !temPatamar && ci === 0;
      const implicitFim = !temPatamar && ci === e.components.length - 1;
      const pontoNoLance = (s: number, f: number): Vec2 => {
        const t = s / L;
        const lx = lStart.x + (lEnd.x - lStart.x) * t;
        const ly = lStart.y + (lEnd.y - lStart.y) * t;
        const rx = rStart.x + (rEnd.x - rStart.x) * t;
        const ry = rStart.y + (rEnd.y - rStart.y) * t;
        return { x: lx + (rx - lx) * f, y: ly + (ry - ly) * f };
      };
      const detalheApoio = (
        lado: 'inicio' | 'fim',
        tip: Vec2,
        dirOut: Vec2,
        zTip: number,
        covRad: number,
      ): { ext: number; apoio: ApoioEscada | null; fim: number; concreto: number } => {
        const land = lado === 'inicio' ? landIni : landFim;
        const implicit = lado === 'inicio' ? implicitIni : implicitFim;
        let concreto = 0;
        if (land && land.length >= 3) {
          for (const [t0, t1] of intervalosRaioPoligono(land, tip, dirOut)) {
            if (t0 <= 0.05 && t1 >= -0.05) concreto = Math.max(concreto, t1);
          }
        }
        if (implicit) concreto = Math.max(concreto, PATAMAR_IMPLICITO_M);
        const apoio = land || implicit
          ? apoioNoRaio(apoios, tip, dirOut, zTip, Math.max(concreto, 0.01), !land)
          : apoioNoRaio(apoios, tip, dirOut, zTip, 0.05, true);
        if (apoio.apoio && apoio.fim > 1e-6) {
          const maxConcreto = Math.max(concreto, apoio.fim);
          return { ext: Math.max(0, Math.min(apoio.fim - covRad, maxConcreto - covRad)), apoio: apoio.apoio, fim: apoio.fim, concreto: maxConcreto };
        }
        const ext = concreto > covRad ? Math.max(0, Math.min(extensaoUsuario, concreto - covRad)) : 0;
        return { ext, apoio: null, fim: concreto, concreto };
      };
      const ganchoNoApoio = (apoio: ApoioEscada | null, zBarra: number, covRad: number, d: number): number => {
        if (!apoio) return 0;
        const disp = zBarra - (apoio.z0 + covRad);
        if (!(disp > 0.02)) return 0;
        return Math.min(Math.max(12 * d, 0.1), disp);
      };

      // Armadura superior opcional nos apoios (bitola, espaçamento e comprimento do usuário).
      if (cfgSupValida) {
        const regraSup: ArmaduraDef = {
          papel: 'longitudinal',
          direcao: 'x',
          face: 'superior',
          bitolaMm: cfgSup!.bitolaMm,
          espacamentoCm: cfgSup!.espacamentoCm,
        };
        const covSup = coverM(regraSup) + regraSup.bitolaMm / 2000;
        for (const lado of ['inicio', 'fim'] as const) {
          const fCentro = 0.5;
          const tip = pontoNoLance(lado === 'inicio' ? 0 : L, fCentro);
          const dirOut = lado === 'inicio' ? { x: -ux, y: -uy } : { x: ux, y: uy };
          const zTip = lado === 'inicio' ? za : zb;
          const det = detalheApoio(lado, tip, dirOut, zTip, covSup);
          if (!det.apoio || det.fim <= 1e-6) continue;
          const sFar = lado === 'inicio' ? -det.fim : L + det.fim;
          const dirDentro = lado === 'inicio' ? 1 : -1;
          const larguraUtil = width - 2 * covSup;
          if (!(larguraUtil > 0.02)) continue;
          const n = Math.max(2, Math.ceil(larguraUtil / (regraSup.espacamentoCm! / 100)) + 1);
          const fMin = covSup / width;
          const fMax = 1 - fMin;
          const superficie = (s: number): number => {
            if (s < 0) return za;
            if (s > L) return zb;
            return za + ((zb - za) * s) / L;
          };
          const montarBarra = (f: number): P3[] | null => {
            const sA = sFar;
            // Ajusta o comprimento desenvolvido (3D) ao comprimento do usuário, acompanhando a face superior.
            const trecho = (dx: number): number => {
              const p = 5;
              let total = 0;
              let prev: P3 | null = null;
              for (let k = 0; k <= p; k++) {
                const s = sA + dirDentro * (dx * k) / p;
                const q2 = pontoNoLance(Math.max(0, Math.min(L, s)), f);
                const q: P3 = [q2.x, q2.y, superficie(s) - covSup];
                if (prev) total += Math.hypot(q[0] - prev[0], q[1] - prev[1], q[2] - prev[2]);
                prev = q;
              }
              return total;
            };
            let dx = cfgSup!.comprimentoM;
            for (let it = 0; it < 3; it++) {
              const atual = trecho(dx);
              if (!(atual > 1e-6)) return null;
              dx *= cfgSup!.comprimentoM / atual;
            }
            const pts: P3[] = [];
            const p = 5;
            for (let k = 0; k <= p; k++) {
              const s = sA + dirDentro * (dx * k) / p;
              const q2 = pontoNoLance(Math.max(0, Math.min(L, s)), f);
              pts.push([q2.x, q2.y, superficie(s) - covSup]);
            }
            return pts;
          };
          for (let i = 0; i < n; i++) {
            const f = n === 1 ? 0.5 : fMin + ((fMax - fMin) * i) / (n - 1);
            const pts = montarBarra(f);
            if (!pts || pts.length < 2) continue;
            if (
              !push(regraSup, 'longitudinal', 'superior', pts, {
                espacamentoM: regraSup.espacamentoCm! / 100,
                lanceIndice: idxLance,
              })
            )
              return;
          }
        }
      }

      for (const regra of regras) {
        const espM = regra.espacamentoCm ? regra.espacamentoCm / 100 : 0.15;
        const d = regra.bitolaMm / 1000;
        const covRad = coverM(regra) + d / 2;
        if (regra.papel === 'longitudinal' || regra.papel === 'malha') {
          const transversal = regra.direcao === 'y' || regra.direcao === 'transversal';
          const faces: Array<'inferior' | 'superior'> =
            regra.face === 'ambas' || regra.face === 'faces'
              ? ['inferior', 'superior']
              : [regra.face === 'superior' ? 'superior' : 'inferior'];
          if (transversal) {
            const n =
              regra.quantidade !== undefined
                ? Math.max(1, Math.round(regra.quantidade))
                : Math.max(2, Math.floor(Math.max(0, L - 2 * covRad) / espM) + 1);
            for (const face of faces) {
              for (let i = 0; i < n; i++) {
                const s = n === 1 ? L / 2 : covRad + ((L - 2 * covRad) * i) / (n - 1);
                const t = s / L;
                const lx = lStart.x + (lEnd.x - lStart.x) * t;
                const ly = lStart.y + (lEnd.y - lStart.y) * t;
                const rx = rStart.x + (rEnd.x - rStart.x) * t;
                const ry = rStart.y + (rEnd.y - rStart.y) * t;
                const dW = Math.hypot(rx - lx, ry - ly);
                if (!(dW > 2 * covRad + 0.01)) continue;
                const vx = (rx - lx) / dW;
                const vy = (ry - ly) / dW;
                const p1 = { x: lx + vx * covRad, y: ly + vy * covRad };
                const p2 = { x: rx - vx * covRad, y: ry - vy * covRad };
                const sup = za + ((zb - za) * s) / L;
                const z = face === 'superior' ? sup - covRad : sup - thRun + covRad;
                if (
                  !push(
                    regra,
                    regra.papel,
                    face,
                    [
                      [p1.x, p1.y, z],
                      [p2.x, p2.y, z],
                    ],
                    { espacamentoM: regra.espacamentoCm !== undefined ? espM : undefined, lanceIndice: idxLance },
                  )
                )
                  return;
              }
            }
          } else {
            const n =
              regra.quantidade !== undefined
                ? Math.max(1, Math.round(regra.quantidade))
                : Math.max(2, Math.floor(Math.max(0, width - 2 * covRad) / espM) + 1);
            if (!(width > 2 * covRad + 0.01)) continue;
            const fMin = covRad / width;
            const fMax = 1 - fMin;
            const slope = (zb - za) / Math.max(L, 1e-9);
            for (const face of faces) {
              for (let i = 0; i < n; i++) {
                const f = n === 1 ? 0.5 : fMin + ((fMax - fMin) * i) / (n - 1);
                const pIni = pontoNoLance(0, f);
                const pFim = pontoNoLance(L, f);
                const extIni = detalheApoio('inicio', pIni, { x: -ux, y: -uy }, za, covRad);
                const extFim = detalheApoio('fim', pFim, { x: ux, y: uy }, zb, covRad);
                const zFace = (s: number, esp: number): number => {
                  const sup = za + ((zb - za) * s) / L;
                  return face === 'superior' ? sup - covRad : sup - esp + covRad;
                };
                const pts: P3[] = [];
                const temConcretoIni = extIni.ext > 1e-6;
                const temConcretoFim = extFim.ext > 1e-6;
                const landConcretoFim = !!landFim || implicitFim;
                if (temConcretoIni) {
                  const thH = face === 'inferior' ? Math.min(thRun, landIni || implicitIni ? thLanding : thRun) : thRun;
                  const zLand = zFace(0, thH);
                  const ptExt = { x: pIni.x - ux * extIni.ext, y: pIni.y - uy * extIni.ext };
                  const gancho = ganchoNoApoio(extIni.apoio, zLand, covRad, d);
                  if (gancho > 0) pts.push([ptExt.x, ptExt.y, zLand - gancho]);
                  pts.push([ptExt.x, ptExt.y, zLand]);
                  pts.push([pIni.x, pIni.y, zLand]);
                  const zRun = zFace(0, thRun);
                  if (Math.abs(zLand - zRun) > 1e-9) pts.push([pIni.x, pIni.y, zRun]);
                } else {
                  const p0 = pontoNoLance(covRad, f);
                  pts.push([p0.x, p0.y, zFace(covRad, thRun)]);
                }
                let crossFim = 0;
                if (face === 'inferior' && landConcretoFim && slope > 1e-6) {
                  const thMin = Math.min(thRun, thLanding);
                  if (thMin > 2 * covRad + 0.02) crossFim = Math.min(0.2, ((thMin - 2 * covRad) / slope) * 0.8);
                }
                const sRunFim = temConcretoFim
                  ? L + crossFim
                  : landConcretoFim
                    ? L
                    : L - covRad;
                const pRF = pontoNoLance(sRunFim, f);
                pts.push([pRF.x, pRF.y, zFace(sRunFim, thRun)]);
                if (
                  !push(regra, regra.papel, face, pts, {
                    espacamentoM: regra.espacamentoCm !== undefined ? espM : undefined,
                    lanceIndice: idxLance,
                  })
                )
                  return;
                if (temConcretoFim) {
                  const thH = face === 'inferior' ? Math.min(thRun, landConcretoFim ? thLanding : thRun) : thRun;
                  const zLand = zFace(L, thH);
                  const back = face === 'inferior' && landConcretoFim ? crossFim : 0;
                  const ptA = { x: pFim.x - ux * back, y: pFim.y - uy * back };
                  const ptB = { x: pFim.x + ux * extFim.ext, y: pFim.y + uy * extFim.ext };
                  const ptsH: P3[] = [
                    [ptA.x, ptA.y, zLand],
                    [ptB.x, ptB.y, zLand],
                  ];
                  const gancho = ganchoNoApoio(extFim.apoio, zLand, covRad, d);
                  if (gancho > 0) ptsH.push([ptB.x, ptB.y, zLand - gancho]);
                  if (
                    !push(regra, regra.papel, face, ptsH, {
                      espacamentoM: regra.espacamentoCm !== undefined ? espM : undefined,
                      lanceIndice: idxLance,
                    })
                  )
                    return;
                }
              }
            }
          }
        } else if (regra.papel === 'estribo' || regra.papel === 'estriboVertical') {
          const n =
            regra.quantidade !== undefined
              ? Math.max(1, Math.round(regra.quantidade))
              : Math.max(2, Math.floor(L / espM) + 1);
          for (let i = 0; i < n; i++) {
            const t = n === 1 ? 0.5 : i / (n - 1);
            const cx = lStart.x + (lEnd.x - lStart.x) * t;
            const cy = lStart.y + (lEnd.y - lStart.y) * t;
            const rx = rStart.x + (rEnd.x - rStart.x) * t;
            const ry = rStart.y + (rEnd.y - rStart.y) * t;
            const z = za + ((zb - za) * t);
            const face = regra.face === 'superior' ? 'superior' : 'inferior';
            const zf = face === 'superior' ? z - covRad : z - thRun + covRad;
            if (
              !push(
                regra,
                regra.papel,
                face,
                [
                  [cx, cy, zf],
                  [rx, ry, zf],
                ],
                { espacamentoM: regra.espacamentoCm !== undefined ? espM : undefined, lanceIndice: idxLance },
              )
            )
              return;
          }
        }
      }
    } else {
      const land = comp as StairLanding;
      const poly = poligonoDasCurvas(land.boundary);
      if (poly.length < 3) continue;
      const xs = poly.map((q) => q.x);
      const ys = poly.map((q) => q.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const zLand = z0 + (riserAntes / totalRisers) * H;
      // Barra de patamar aparece no corte do lance anterior (se houver) ou do seguinte.
      let idxLancePatamar = -1;
      for (let k = ci - 1; k >= 0; k--) if (e.components[k]!.kind === 'run') { idxLancePatamar = e.components.slice(0, k + 1).filter((x) => x.kind === 'run').length - 1; break; }
      if (idxLancePatamar < 0) {
        for (let k = ci + 1; k < e.components.length; k++) if (e.components[k]!.kind === 'run') { idxLancePatamar = e.components.slice(0, k + 1).filter((x) => x.kind === 'run').length - 1; break; }
      }
      for (const regra of regras) {
        if (regra.papel !== 'malha' && regra.papel !== 'longitudinal') continue;
        const espM = regra.espacamentoCm ? regra.espacamentoCm / 100 : 0.15;
        const d = regra.bitolaMm / 1000;
        const covRad = coverM(regra) + d / 2;
        const barrasParalelasY = regra.direcao === 'y' || regra.direcao === 'transversal';
        const faces: Array<'inferior' | 'superior'> =
          regra.face === 'ambas' || regra.face === 'faces'
            ? ['inferior', 'superior']
            : [regra.face === 'superior' ? 'superior' : 'inferior'];
        const span = barrasParalelasY ? maxX - minX : maxY - minY;
        const util = span - 2 * covRad;
        if (!(util > 0)) continue;
        const n =
          regra.quantidade !== undefined
            ? Math.max(1, Math.round(regra.quantidade))
            : Math.max(2, Math.floor(util / espM) + 1);
        for (const face of faces) {
          const z = face === 'superior' ? zLand - covRad : zLand - thLanding + covRad;
          for (let i = 0; i < n; i++) {
            const st = n === 1 ? (barrasParalelasY ? (minX + maxX) / 2 : (minY + maxY) / 2) : (barrasParalelasY ? minX : minY) + covRad + (util * i) / (n - 1);
            const origem = barrasParalelasY ? { x: st, y: minY - 1 } : { x: minX - 1, y: st };
            const dir = barrasParalelasY ? { x: 0, y: 1 } : { x: 1, y: 0 };
            for (const [a, b] of intervalosRaioPoligono(poly, origem, dir)) {
              if (!(b - a > 2 * covRad + 0.01)) continue;
              const a2 = a + covRad;
              const b2 = b - covRad;
              const p1 = { x: origem.x + dir.x * a2, y: origem.y + dir.y * a2 };
              const p2 = { x: origem.x + dir.x * b2, y: origem.y + dir.y * b2 };
              if (
                !push(
                  regra,
                  regra.papel,
                  face,
                  [
                    [p1.x, p1.y, z],
                    [p2.x, p2.y, z],
                  ],
                  {
                    espacamentoM: regra.espacamentoCm !== undefined ? espM : undefined,
                    ...(idxLancePatamar >= 0 ? { lanceIndice: idxLancePatamar } : {}),
                  },
                )
              )
                return;
            }
          }
        }
      }
    }
  }
}
// ---------------------------------------------------------------------------------------------------------------------
// API principal
// ---------------------------------------------------------------------------------------------------------------------

function resolveTipo(project: Project, element: Element): ArmaduraTipo | undefined {
  switch (element.kind) {
    case 'column':
      return project.columnTypes?.[element.typeId];
    case 'beam':
      return project.beamTypes?.[element.typeId];
    case 'footing':
      return project.footingTypes?.[element.typeId];
    case 'pile':
      return project.pileTypes?.[element.typeId] ?? findPileType(project, element.typeId);
    case 'wall':
      return project.wallTypes[element.typeId];
    case 'slab':
      return project.slabTypes[element.typeId];
    case 'floor':
      return project.floorTypes[element.typeId];
    case 'stair':
      return project.stairTypes?.[element.typeId];
    default:
      return undefined;
  }
}

/**
 * Gera as barras parametrizadas de um elemento estrutural a partir do tipo (`tipo.armadura`). Pura, nunca lança:
 * ausência de tipo/regras/flag `estrutural` (paredes, lajes e pisos) devolve barras vazias + avisos.
 */
function gerarArmaduraEstruturalDireto(
  project: Project,
  element: Element | null | undefined,
  tipo?: ArmaduraTipo | null,
  opts: ArmaduraGeracaoOpts = {},
): ArmaduraGerada {
  const vazio = (avisos: string[]): ArmaduraGerada => ({ barras: [], resumo: ZERO_RESUMO(), avisos });
  if (!element || typeof element !== 'object' || typeof (element as { id?: unknown }).id !== 'string') {
    return vazio(['Elemento inválido para geração de armadura.']);
  }
  const id = element.id;
  const resolved = tipo ?? resolveTipo(project, element);
  if (!resolved) return vazio([`Tipo do elemento ${id} não encontrado.`]);
  // Caminho único: campos próprios da instância substituem os do tipo quando presentes.
  const armaStair = element.kind === 'stair'
    ? ((element as { armadura?: unknown }).armadura ?? (resolved as { armadura?: unknown }).armadura)
    : undefined;
  const rawRules: unknown = element.kind === 'stair' && armaStair === undefined
    ? ESCADA_REGRAS_PADRAO
    : armaduraEfetiva(element as ArmaduraElemento, resolved);
  const footingBloque = element.kind === 'footing' ? (resolved as FootingType) : null;
  const temArmaduraEstacas =
    footingBloque?.shape === 'blocoEstaca' &&
    (footingBloque.piles ?? []).some((pl) => (findPileType(project, pl.pileTypeId).armadura?.length ?? 0) > 0);
  if ((rawRules === undefined || rawRules === null) && !temArmaduraEstacas) {
    return vazio([`Tipo do elemento ${id} não possui regras de armadura.`]);
  }
  const contexto = `Armadura do tipo do elemento ${id}`;
  const issues = validarArmadura(rawRules ?? [], contexto);
  if (issues.length > 0) return vazio(issues);
  let regras: ArmaduraDef[];
  try {
    regras = normalizarArmadura(rawRules ?? [], contexto);
  } catch (err) {
    return vazio([err instanceof Error ? err.message : String(err)]);
  }
  if (regras.length === 0 && !temArmaduraEstacas) return vazio([`Tipo do elemento ${id} não possui regras de armadura.`]);
  if (footingBloque?.shape === 'blocoEstaca') {
    const issuesEstacas: string[] = [];
    for (let pi = 0; pi < (footingBloque.piles ?? []).length; pi++) {
      const pl = footingBloque.piles![pi]!;
      const pt = findPileType(project, pl.pileTypeId);
      for (const m of validarArmadura(pt.armadura ?? [], `Armadura da estaca ${pi + 1} do tipo do elemento ${id}`)) {
        if (!issuesEstacas.includes(m)) issuesEstacas.push(m);
      }
    }
    if (issuesEstacas.length > 0) return vazio(issuesEstacas);
  }
  // Recobrimento padrão efetivo (instância quando presente, senão tipo): vale para regras sem `recobrimentoMm`.
  const tipoRec = recobrimentoEfetivo(element as ArmaduraElemento, resolved);
  if (isNum(tipoRec) && tipoRec >= ARMADURA_LIMITS.recobrimentoMinMm && tipoRec <= ARMADURA_LIMITS.recobrimentoMaxMm && Array.isArray(rawRules)) {
    (rawRules as unknown[]).forEach((raw, i) => {
      if (raw && typeof raw === 'object' && !Array.isArray(raw) && (raw as { recobrimentoMm?: unknown }).recobrimentoMm === undefined && regras[i]) {
        regras[i]!.recobrimentoMm = tipoRec;
      }
    });
  }

  if (element.kind === 'wall' || element.kind === 'floor' || element.kind === 'slab') {
    const estrutural = (resolved as { estrutural?: unknown }).estrutural;
    if (estrutural !== true) return vazio([`Tipo do elemento ${id} não está marcado como estrutural.`]);
  }

  const sink: Sink = {
    idElemento: id,
    prefix: opts.prefixoId ?? `${id}:arm`,
    barras: [],
    avisos: [],
    seq: 0,
    capAvisado: false,
  };

  if (element.kind === 'beam') {
    sink.centro = { x: (element.a.x + element.b.x) / 2, y: (element.a.y + element.b.y) / 2 };
    sink.zonasDeEmenda = (face, pontos) => zonasDeEmendaDaViga(project, element, face, pontos);
  } else if (element.kind === 'slab' || element.kind === 'floor') {
    const b = element.boundary;
    if (b.length > 0) sink.centro = { x: b.reduce((s, q) => s + q.x, 0) / b.length, y: b.reduce((s, q) => s + q.y, 0) / b.length };
  }

  try {
    switch (element.kind) {
      case 'column':
        generateColumn(project, element, resolved as ColumnType, regras, sink);
        break;
      case 'beam':
        generateBeam(project, element, resolved as BeamType, regras, sink);
        break;
      case 'wall':
        generateWall(project, element, resolved as WallType, regras, sink);
        break;
      case 'slab':
      case 'floor':
        generateSurface(project, element, resolved as SlabType | FloorType, regras, sink);
        break;
      case 'footing':
        generateFooting(project, element, resolved as FootingType, regras, sink);
        break;
      case 'pile':
        generateStandalonePileArmor(project, element, resolved as PileType, sink);
        break;
      case 'stair':
        generateStair(project, element as Stair, resolved as StairType, regras, sink);
        break;
      default:
        sink.avisos.push(`Elemento ${id}: tipo "${String((element as { kind?: unknown }).kind)}" não suporta armadura.`);
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return vazio([`Elemento ${id}: falha ao gerar armadura — ${detail}`]);
  }

  return { barras: sink.barras, resumo: acumularResumoArmadura(sink.barras), avisos: sink.avisos };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cache por elemento (fluidez em projetos grandes): mover/selecionar/inserir um elemento não regenera os demais.
// Cada entrada é validada contra as dependências reais do elemento (tipo, regras efetivas, recobrimento, prefixo e
// cotas/aberturas/estacas/coluna vinculada quando aplicável); qualquer mudança nela refaz só aquele elemento.
// ---------------------------------------------------------------------------------------------------------------------

interface EntradaCacheArmadura {
  deps: unknown[];
  resultado: ArmaduraGerada;
  /** Dono da geração: permite reaproveitar a mesma referência restaurada por desfazer/refazer. */
  elemento: Element;
  tipo: ArmaduraTipo;
}

const CACHE_ARMADURA = new WeakMap<object, EntradaCacheArmadura>();
/** Índice por tipo + id: desfazer/refazer pode dar ao elemento uma nova referência estruturalmente igual. */
const CACHE_ARMADURA_POR_TIPO = new WeakMap<object, Map<string, EntradaCacheArmadura>>();
let calculosArmadura = 0;
let acertosArmadura = 0;

function igualEstruturalArmadura(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!igualEstruturalArmadura(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!igualEstruturalArmadura((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/** Contadores do cache de geração de armaduras (para testes de fluidez). */
export function estatisticasCacheArmadura(): { calculos: number; acertos: number } {
  return { calculos: calculosArmadura, acertos: acertosArmadura };
}

/** Zera os contadores do cache (não apaga as entradas; usado por testes). */
export function limparEstatisticasCacheArmadura(): void {
  calculosArmadura = 0;
  acertosArmadura = 0;
}

function mesmasDependencias(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (Object.is(x, y)) continue;
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.length !== y.length) return false;
      for (let k = 0; k < x.length; k++) if (!Object.is(x[k], y[k])) return false;
      continue;
    }
    return false;
  }
  return true;
}

function dependenciasArmadura(
  project: Project,
  element: Element,
  resolved: ArmaduraTipo,
  rawRules: unknown,
  tipoRec: unknown,
  prefixo: string,
): unknown[] {
  const deps: unknown[] = [resolved, rawRules, tipoRec, prefixo, project.levels];
  if (element.kind === 'column') {
    const span = columnElevationSpan(project, element);
    deps.push(span.z0, span.z1);
    const ac = pilarAcima(project, element);
    deps.push(ac ? ac.coluna : null, ac ? ac.tipo : null);
  } else if (element.kind === 'beam') {
    deps.push(levelElevation(project, element.levelId));
    deps.push(dependenciaDasEmendas(project, element, rawRules));
  } else if (element.kind === 'wall') {
    deps.push(wallBaseElevation(project, element), wallHeight(project, element));
    const aberturas = openingsOfWall(project, element.id);
    deps.push(aberturas.length);
    for (const o of aberturas) {
      deps.push(o);
      try {
        deps.push(openingType(project, o));
      } catch {
        deps.push(null);
      }
    }
  } else if (element.kind === 'slab' || element.kind === 'floor') {
    deps.push(levelElevation(project, element.levelId), element.kind === 'slab' ? grausDirecaoLaje(project, element) : 0);
  } else if (element.kind === 'stair') {
    const stair = element as Stair;
    deps.push(stairBaseZ(project, stair), stairTopZ(project, stair), stair.components, stair.extensaoApoioM ?? null, stair.armaduraApoioSuperior ?? null);
    for (const d of apoiosDaEscada(project, stair).deps) deps.push(d);
  } else if (element.kind === 'footing') {
    const e = element as Footing;
    deps.push(levelElevation(project, e.levelId));
    const ft = resolved as FootingType;
    for (const pl of ft.piles ?? []) deps.push(findPileType(project, pl.pileTypeId));
    if (e.columnId) {
      const col = project.elements[e.columnId];
      deps.push(col);
      if (col && isColumn(col)) {
        deps.push(project.columnTypes?.[col.typeId]);
        const cs = columnElevationSpan(project, col);
        deps.push(cs.z0, cs.z1);
      }
    }
    if (Array.isArray(rawRules)) {
      for (const regra of rawRules as ArmaduraDef[]) {
        if (regra && typeof regra === 'object' && typeof regra.arranqueNivelId === 'string') {
          deps.push(levelElevation(project, regra.arranqueNivelId));
        }
      }
    }
  }
  return deps;
}

/**
 * Gera as barras parametrizadas de um elemento estrutural a partir do tipo (`tipo.armadura`), com cache por elemento.
 * Pura, nunca lança: ausência de tipo/regras/flag `estrutural` (paredes, lajes e pisos) devolve barras vazias + avisos.
 */
export function gerarArmaduraEstrutural(
  project: Project,
  element: Element | null | undefined,
  tipo?: ArmaduraTipo | null,
  opts: ArmaduraGeracaoOpts = {},
): ArmaduraGerada {
  if (!element || typeof element !== 'object' || typeof (element as { id?: unknown }).id !== 'string') {
    return gerarArmaduraEstruturalDireto(project, element, tipo, opts);
  }
  const resolved = tipo ?? resolveTipo(project, element);
  if (!resolved) return gerarArmaduraEstruturalDireto(project, element, tipo, opts);
  const rawRules = armaduraEfetiva(element as ArmaduraElemento, resolved);
  const tipoRec = recobrimentoEfetivo(element as ArmaduraElemento, resolved);
  const prefixo = opts.prefixoId ?? `${element.id}:arm`;
  let deps: unknown[];
  try {
    deps = dependenciasArmadura(project, element, resolved, rawRules, tipoRec, prefixo);
  } catch {
    return gerarArmaduraEstruturalDireto(project, element, tipo, opts);
  }
  const existente = CACHE_ARMADURA.get(element);
  if (existente && mesmasDependencias(existente.deps, deps)) {
    acertosArmadura += 1;
    return existente.resultado;
  }
  // Desfazer/refazer pode restaurar o elemento como uma nova referência estruturalmente igual: reaproveita a geração
  // anterior do mesmo tipo/id sem regenerar, desde que as dependências também coincidam.
  let porTipo = CACHE_ARMADURA_POR_TIPO.get(resolved as object);
  const anterior = porTipo?.get(element.id);
  if (
    anterior &&
    anterior.tipo === resolved &&
    mesmasDependencias(anterior.deps, deps) &&
    igualEstruturalArmadura(anterior.elemento, element)
  ) {
    acertosArmadura += 1;
    const reaproveitada: EntradaCacheArmadura = { deps, resultado: anterior.resultado, elemento: element, tipo: resolved };
    CACHE_ARMADURA.set(element, reaproveitada);
    porTipo!.set(element.id, reaproveitada);
    return anterior.resultado;
  }
  calculosArmadura += 1;
  const resultado = gerarArmaduraEstruturalDireto(project, element, tipo, opts);
  const entrada: EntradaCacheArmadura = { deps, resultado, elemento: element, tipo: resolved };
  CACHE_ARMADURA.set(element, entrada);
  if (!porTipo) {
    porTipo = new Map();
    CACHE_ARMADURA_POR_TIPO.set(resolved as object, porTipo);
  }
  porTipo.set(element.id, entrada);
  return resultado;
}

/** Agrega o peso de aço de todos os elementos estruturais do projeto (ignora elementos sem regras de armadura). */
export function resumoArmaduraProjeto(project: Project): ArmaduraResumo {
  const elements = Object.values(project.elements).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const todas: ArmaduraBarra[] = [];
  for (const e of elements) {
    let tipo: ArmaduraTipo | undefined;
    if (isColumn(e)) tipo = project.columnTypes?.[e.typeId];
    else if (isBeam(e)) tipo = project.beamTypes?.[e.typeId];
    else if (isWall(e)) tipo = project.wallTypes[e.typeId];
    else if (isSlab(e)) tipo = project.slabTypes[e.typeId];
    else if (isFloor(e)) tipo = project.floorTypes[e.typeId];
    else if (e.kind === 'footing') tipo = project.footingTypes?.[e.typeId];
    else if (e.kind === 'pile') tipo = project.pileTypes?.[e.typeId] ?? findPileType(project, e.typeId);
    else if (e.kind === 'stair') tipo = project.stairTypes?.[e.typeId];
    else continue;
    if (e.kind === 'stair') {
      const proprio = (e as { armadura?: unknown }).armadura ?? (tipo as { armadura?: unknown }).armadura;
      if (proprio === undefined) {
        const g = gerarArmaduraEstrutural(project, e, tipo);
        todas.push(...g.barras);
        continue;
      }
    }
    if (!tipo) continue;
    const regrasEfetivas = armaduraEfetiva(e as ArmaduraElemento, tipo);
    const temRegras = Array.isArray(regrasEfetivas) && regrasEfetivas.length > 0;
    const temEstacas =
      e.kind === 'footing' &&
      (tipo as FootingType).shape === 'blocoEstaca' &&
      ((tipo as FootingType).piles ?? []).some((pl) => (findPileType(project, pl.pileTypeId).armadura?.length ?? 0) > 0);
    if (!temRegras && !temEstacas) continue;
    const gerado = gerarArmaduraEstrutural(project, e, tipo);
    if (gerado.barras.length > 0) todas.push(...gerado.barras);
  }
  return acumularResumoArmadura(todas);
}
