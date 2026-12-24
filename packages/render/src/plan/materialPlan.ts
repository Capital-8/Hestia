import { decodificarChaveMaterialDaCamada, hatchMinPitch, materialEfetivo, type DetailLevel, type Discipline, type HatchKind, type Id, type Material, type Project, type TamanhoPeca } from '@hestia/model';
import { mix } from './color.ts';
import { HATCH_SPACING, HATCH_MIN_PITCH_PX, hachuraDePrancha } from './hatch.ts';
import type { PlanPaint } from './style.ts';
import type { HachuraPapel } from './types.ts';

/**
 * Decisão ÚNICA da cor de preenchimento (plano de fundo) e do padrão+cor+tamanho (primeiro plano) de um material em
 * planta e corte (decisão 0056). Precedência: no CORTE, o que o TIPO do elemento define (`hachuraTipo`) ganha do
 * material; na SUPERFÍCIE VISTA o tipo nunca define hachura. Depois vem `material.graficos.{corte|superficie}` e,
 * por fim, `color`/`hatch` do material no corte e o padrão de superfície do material (`superficiePadraoDoMaterial`) na
 * superfície. Paredes e elementos cortados usam `graficos.corte`; superfícies visíveis (piso, forro, cobertura, laje
 * vista em planta) usam `graficos.superficie`. A saída leva o `tamanho` real (m) quando há peça/trama.
 */
export interface CtxPlanoMaterial {
  dark: boolean;
  detail: DetailLevel;
  /** Substituição de cor da vista (`PlanPaint.color`): vale para o fundo e para a mistura padrão do padrão. */
  paint?: Pick<PlanPaint, 'color'>;
  /** Hachura definida pelo tipo do elemento (ex.: tipo de forro): vence no CORTE; ignorada na superfície. */
  hachuraTipo?: HatchKind;
  /** Cor de fundo quando não há material (ou ele não tem cor). Padrão: cinza `#999999`. */
  fundoReserva?: string;
  /** Fração de preto/branco na mistura padrão do padrão. Padrão 0.45. */
  misturaPadrao?: number;
  /** Cor base da mistura padrão, quando difere da cor do material (ex.: telhado, que usa a cor já misturada das águas). */
  baseMisturaPadrao?: string;
  /** Giro da textura da camada (graus), quando a camada tem ajuste próprio; vence a textura do material. */
  rotacaoCamada?: number;
}

export interface CorPadraoPlano {
  /** Cor do material para o fundo (antes da mistura com o papel e da substituição da vista). */
  fundo: string;
  /** Padrão, cor, giro e tamanho real (m) do primeiro plano; indefinido = sem padrão (`none`, material ausente ou grosseiro). */
  padrao: { kind: HatchKind; color: string; tamanho?: TamanhoPeca; angulo?: number } | undefined;
}


/** Giro (graus, normalizado em [0, 360)) de um ajuste de textura de camada; `undefined` se ausente/inválido/zero. */
export function rotacaoDaTexturaCamada(textura: { rotacao?: number } | null | undefined): number | undefined {
  const raw = textura?.rotacao;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const r = ((raw % 360) + 360) % 360;
  return r === 0 ? undefined : r;
}

/** Giro da textura do material (ou da chave de camada `@tx`) em graus normalizado em [0, 360). */
function rotacaoDoMaterial(m: Material): number {
  const daCamada = rotacaoDaTexturaCamada(m.aparencia?.textura);
  if (daCamada !== undefined) return daCamada;
  const dec = decodificarChaveMaterialDaCamada(m.id);
  return dec.rotacao !== undefined ? ((dec.rotacao % 360) + 360) % 360 : 0;
}
function decidir(m: Material | undefined, ctx: CtxPlanoMaterial, camada: 'corte' | 'superficie'): CorPadraoPlano {
  const reserva = ctx.fundoReserva ?? '#999999';
  if (!m) return { fundo: reserva, padrao: undefined };
  const ef = materialEfetivo(m)[camada];
  const fundo = ef.planoDeFundo.cor;
  // `hachuraTipo` é hachura de CORTE do tipo do elemento: nunca substitui o padrão de superfície vista.
  const kind = (camada === 'corte' ? ctx.hachuraTipo : undefined) ?? ef.primeiroPlano.padrao;
  if (kind === 'none' || ctx.detail === 'coarse') return { fundo, padrao: undefined };
  const base = ctx.baseMisturaPadrao ?? ctx.paint?.color ?? m.color;
  const color = ef.primeiroPlano.cor ?? mix(base, ctx.dark ? '#ffffff' : '#000000', ctx.misturaPadrao ?? 0.45);
  const tamanho = ef.primeiroPlano.tamanho;
  const angulo = typeof ctx.rotacaoCamada === 'number' && Number.isFinite(ctx.rotacaoCamada) ? ((ctx.rotacaoCamada % 360) + 360) % 360 : rotacaoDoMaterial(m);
  return { fundo, padrao: { kind, color, ...(tamanho ? { tamanho } : {}), ...(angulo !== 0 ? { angulo } : {}) } };
}

/** Elemento cortado (parede em planta, qualquer corte em seção). Usa `graficos.corte`; `hachuraTipo` vale aqui. */
export function corPadraoCorte(m: Material | undefined, ctx: CtxPlanoMaterial): CorPadraoPlano {
  return decidir(m, ctx, 'corte');
}

/** Superfície visível (piso, forro, cobertura, laje vista em planta). Usa `graficos.superficie`; `hachuraTipo` é ignorada. */
export function corPadraoSuperficie(m: Material | undefined, ctx: CtxPlanoMaterial): CorPadraoPlano {
  return decidir(m, ctx, 'superficie');
}

/**
 * Camada que dá a superfície vista de um piso ou laje na planta: o acabamento (topo não membrana) só na Arquitetura;
 * nas demais disciplinas (estrutura, instalações, preventivo) o piso é fundo e vale a camada estrutural (sem o padrão
 * do acabamento, para não competir com os símbolos da vista). Sem tipo/camada estrutural, cai no topo como antes.
 */
export function camadaDaSuperficie<T extends { layerIndex: number; membrane: boolean }>(
  camadas: readonly T[],
  tipoCamadas: readonly { function?: string }[] | undefined,
  disciplina?: Discipline,
): T | undefined {
  const topo = camadas.find((l) => !l.membrane);
  if (disciplina === undefined || disciplina === 'arquitetura') return topo;
  return camadas.find((l) => tipoCamadas?.[l.layerIndex]?.function === 'structure') ?? topo;
}

/** Padrão da camada de topo não membrana de um piso ou laje (com a rotação da textura dessa camada). */
export function padraoSuperficieDaCamada(
  p: Pick<Project, 'materials'>,
  tipoCamadas: readonly { textura?: { rotacao?: number } }[] | undefined,
  layer: { materialId: Id; layerIndex: number } | undefined,
  detail: DetailLevel = 'medium',
): CorPadraoPlano['padrao'] {
  if (!layer) return undefined;
  const m = p.materials[layer.materialId];
  const rot = rotacaoDaTexturaCamada(tipoCamadas?.[layer.layerIndex]?.textura);
  return corPadraoSuperficie(m, { dark: false, detail, ...(rot !== undefined ? { rotacaoCamada: rot } : {}) }).padrao;
}

/**
 * Zoom mínimo em que o padrão ainda é legível na tela: o passo entre linhas precisa de pelo menos
 * `HATCH_MIN_PITCH_PX` pixels; abaixo disso ele viraria mancha e é omitido. Em prancha/PDF/DXF o padrão não depende do zoom.
 */
export function zoomMinDaHachura(padrao: { kind: HatchKind; tamanho?: TamanhoPeca }, papel?: HachuraPapel): number | undefined {
  if (padrao.kind === 'none' || padrao.kind === 'solid') return undefined;
  const passo = padrao.tamanho
    ? hatchMinPitch(padrao.kind, padrao.tamanho)
    : hatchMinPitch(padrao.kind) * (papel ? (papel.pitchMm * papel.escala) / 1000 : HATCH_SPACING);
  if (!(passo > 0)) return undefined;
  return HATCH_MIN_PITCH_PX / passo;
}

/**
 * Hachura em mm de papel (passo de 1,5 mm e linha de 0,13/0,09 mm na escala da vista) em linha oculta com o estilo de
 * prancha; nos demais casos, `undefined` (o passo de tela de sempre).
 */
export function papelDaHachura(pt: Pick<PlanPaint, 'visual' | 'prancha' | 'escala' | 'pen'> | undefined): HachuraPapel | undefined {
  if (!(pt?.visual === 'hiddenLine' && pt.prancha === true && pt.escala !== undefined && pt.escala > 0)) return undefined;
  const h = hachuraDePrancha(pt.escala);
  // Tabela única de penas: a linha da hachura vem da linha "hachura" da tabela (a mesma na tela, no PDF e no DXF).
  const mm = pt.pen?.hatch?.papel?.mm;
  return mm === undefined ? h : { ...h, lineMm: mm };
}

/**
 * Cor da hachura em prancha: cinza escuro neutro derivado da tinta do tema (`mix(ink, paper, 0.2)`), em linha oculta com
 * o estilo de prancha ligado. Fora desse caso, mantém a cor do material.
 */
export function corDaHachuraPrancha(color: string, pt: Pick<PlanPaint, 'visual' | 'prancha'> | undefined, ink: string, paper: string): string {
  return pt?.visual === 'hiddenLine' && pt.prancha === true ? mix(ink, paper, 0.2) : color;
}

/** Cor da paginação de piso em planta: o cinza de superfície, mais claro que o das linhas do modelo. */
export function corDaPaginacao(color: string, pt: Pick<PlanPaint, 'visual' | 'prancha'> | undefined, ink: string, paper: string): string {
  return pt?.visual === 'hiddenLine' && pt.prancha === true ? mix(ink, paper, 0.35) : color;
}

export { divisasDeCamada } from './penas.ts';
