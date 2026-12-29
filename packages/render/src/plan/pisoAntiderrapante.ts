import type { Vec2 } from '@hestia/geom';
import { FAMILIA_PISO_ANTIDERRAPANTE, desenharChamadaPreventivo, itensLegendaPreventivo, type Id, type Lang, type Project } from '@hestia/model';
import type { FloorOps } from './floors.ts';
import { penOuMm } from './penas.ts';
import { chamadaPreventivoEmPlanta } from './planChamadasPreventivo.ts';
import type { PlanPaint } from './style.ts';
import { LIGHT, type Espessura, type FillOp, type LabelOp, type PlanTheme, type StrokeOp } from './types.ts';

/** Cor do símbolo de piso antiderrapante na planta (círculo com "PAI"). */
export const COR_PISO_ANTIDERRAPANTE = '#1f7a3a';

/** Raio do círculo em mm de papel. */
export const RAIO_PISO_ANTIDERRAPANTE_MM = 2.8;

const RAIO_MM = RAIO_PISO_ANTIDERRAPANTE_MM;

/** Espessura do círculo: usa a pena da anotação quando o projeto tem tabela única, senão 0,25 mm de papel. */
function espessuraSimbolo(paint: PlanPaint, scale: number): Espessura {
  if (paint.pen) return { widthPx: 1.2, papel: { mm: penOuMm(paint, 'dim', 0.25), escala: scale } };
  return { widthPx: 1.2, papel: { mm: 0.25, escala: scale } };
}

/** Círculo de 20 lados em coordenadas do modelo, centrado em `at`. */
function circulo(at: Vec2, raio: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    out.push({ x: at.x + Math.cos(a) * raio, y: at.y + Math.sin(a) * raio });
  }
  return out;
}

export interface OpcoesSimboloPisoAntiderrapante {
  /** Elemento do modelo dono do símbolo (chave fraca por objeto: mover outro não refaz este). */
  elemento?: object;
  /** Número único da chamada na legenda de incêndio. Ausente = sem chamada. */
  numero?: number;
  theme?: PlanTheme;
  lang?: string;
}

interface ResultadoSimboloPiso {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

const cacheSimbolo = new WeakMap<object, Map<string, ResultadoSimboloPiso>>();
const cacheNumero = new WeakMap<object, { familias: unknown; porChave: Map<string, number | null> }>();
const estatisticas = { desenhos: 0 };

/** Número único da chamada do piso antiderrapante na legenda do nível: o do elemento (classe) ou o primeiro do piso. */
export function numeroLegendaPisoAntiderrapante(p: Project, levelId: Id | undefined, lang: Lang = 'pt', elementoId?: Id): number | undefined {
  const chave = `${levelId ?? '*'}|${lang}|${elementoId ?? '*'}`;
  let guardado = cacheNumero.get(p.elements);
  if (!guardado || guardado.familias !== p.componentFamilies) {
    guardado = { familias: p.componentFamilies, porChave: new Map() };
    cacheNumero.set(p.elements, guardado);
  }
  const salvo = guardado.porChave.get(chave);
  if (salvo !== undefined) return salvo ?? undefined;
  const itens = itensLegendaPreventivo(p, { ...(levelId === undefined ? {} : { levelId }), lang }).filter((i) => i.familiaId === FAMILIA_PISO_ANTIDERRAPANTE);
  let numero: number | undefined;
  if (itens.length > 0) {
    numero = elementoId !== undefined
      ? (itens.find((i) => i.componentes.includes(elementoId)) ?? itens[0])!.numero
      : itens[0]!.numero;
  }
  guardado.porChave.set(chave, numero ?? null);
  return numero;
}

/** Contador para os testes de fluidez: símbolos de piso montados (cache miss). */
export function estatisticasSimboloPisoAntiderrapante(): { desenhos: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasSimboloPisoAntiderrapante(): void {
  estatisticas.desenhos = 0;
}

/**
 * Desenha o símbolo do piso antiderrapante (círculo verde com "PAI" e a classe, e a chamada numerada quando há número)
 * num ponto `at`, deslocado em mm de papel para não ficar em cima do rótulo do ambiente/escada/rampa. `escala` é o
 * denominador da vista. O desenho é guardado por elemento e opções: mover, selecionar ou inserir outro não o refaz.
 */
export function simboloPisoAntiderrapanteOps(
  out: FloorOps,
  at: Vec2,
  classe: string | undefined,
  paint: PlanPaint,
  scale: number,
  deslocamentoMm: { x?: number; y?: number } = { x: 0, y: -5.5 },
  opcoes: OpcoesSimboloPisoAntiderrapante = {},
): void {
  const texto = classe?.trim();
  if (!texto) return;
  const ink = opcoes.theme?.ink ?? LIGHT.ink;
  let porChave = opcoes.elemento ? cacheSimbolo.get(opcoes.elemento) : undefined;
  if (opcoes.elemento && !porChave) {
    porChave = new Map();
    cacheSimbolo.set(opcoes.elemento, porChave);
  }
  const chave = [
    at.x, at.y, texto, scale, deslocamentoMm.x ?? 0, deslocamentoMm.y ?? 0,
    opcoes.numero ?? null, ink, opcoes.lang ?? '', paint.pen ? 'pen' : 'plain',
  ].join('|');
  const guardado = porChave?.get(chave);
  if (guardado) {
    out.fills.push(...guardado.fills);
    out.strokes.push(...guardado.strokes);
    out.labels.push(...guardado.labels);
    return;
  }
  estatisticas.desenhos += 1;
  const mPorMm = scale / 1000;
  const centro = { x: at.x + (deslocamentoMm.x ?? 0) * mPorMm, y: at.y + (deslocamentoMm.y ?? 0) * mPorMm };
  const raio = RAIO_MM * mPorMm;
  if (!(raio > 0)) return;
  const fills: FillOp[] = [{ polygons: [[circulo(centro, raio)]], color: '#ffffff', alpha: 1 }];
  const strokes: StrokeOp[] = [{
    pts: circulo(centro, raio),
    closed: true,
    ...espessuraSimbolo(paint, scale),
    color: COR_PISO_ANTIDERRAPANTE,
    alpha: 1,
    role: 'piso-antiderrapante',
  }];
  const labels: LabelOp[] = [
    { at: centro, text: 'PAI', color: COR_PISO_ANTIDERRAPANTE, center: true, centroVertical: true, papel: { escala: scale, fontMm: 1.5 } },
    {
      at: { x: centro.x, y: centro.y - (RAIO_MM + 2.0) * mPorMm },
      text: texto,
      color: COR_PISO_ANTIDERRAPANTE,
      center: true,
      papel: { escala: scale, fontMm: 1.1 },
    },
  ];
  if (opcoes.numero !== undefined) {
    const ancora: [number, number] = [
      centro.x + raio * Math.SQRT1_2,
      centro.y - raio * Math.SQRT1_2,
    ];
    const desenho = desenharChamadaPreventivo({}, {
      ancora,
      escala: scale,
      numero: opcoes.numero,
      corTinta: ink,
    });
    const chamada = chamadaPreventivoEmPlanta(desenho, { escala: scale, theme: opcoes.theme ?? LIGHT });
    fills.push(...chamada.fills);
    strokes.push(...chamada.strokes);
    labels.push(...chamada.labels);
  }
  const resultado: ResultadoSimboloPiso = { fills, strokes, labels };
  porChave?.set(chave, resultado);
  out.fills.push(...fills);
  out.strokes.push(...strokes);
  out.labels.push(...labels);
}

/** Atalho para o elemento do modelo: só desenha quando `pisoAntiderrapante` está preenchido. */
export function temPisoAntiderrapante(el: { pisoAntiderrapante?: string } | undefined): boolean {
  return typeof el?.pisoAntiderrapante === 'string' && el.pisoAntiderrapante.trim() !== '';
}
