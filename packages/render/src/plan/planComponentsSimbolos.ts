import { pointInRing, ringArea, type Vec2 } from '@hestia/geom';
import { resolverComponente, simbolosDoComponenteNoConjunto, type DetalhePlanta, type PrimitivoResolvido, type SimboloResolvido } from '@hestia/engine';
import { CONJUNTO_PADRAO_ID, type Component, type ConjuntoSimbolos, type NivelDetalhe, type Project } from '@hestia/model';
import { pontoNoMundo } from './planComponentsGeo.ts';
import type { FillOp, LabelOp, StrokeOp } from './types.ts';

/*
 * Símbolos 2D dos componentes na planta (ficha D2, CONTRATO §4). Os primitivos chegam em METROS no plano do símbolo (já
 * resolvidos por `resolverSimbolos`); aqui viram traços e textos no mundo. Arcos e círculos são discretizados com um número
 * fixo de pontos (determinístico). Texto: altura em metros de MODELO, convertida em papel com escala 1 (1 m = 1000 mm), de
 * modo que `paperMmToPx(fontMm, zoom, 1)` = altura × zoom: o texto acompanha o zoom como o resto do modelo.
 */

/** Pontos por círculo inteiro e por passo de arco (π/18 = 10°). Valores fixos: a saída não depende do zoom. */
const PONTOS_CIRCULO = 36;
const PASSO_ARCO_RAD = Math.PI / 18;

const PARA_DETALHE: Record<DetalhePlanta, NivelDetalhe> = { coarse: 'grosso', medium: 'medio', fine: 'fino' };
const DASH_TRACEJADO: [number, number] = [4, 3];

/**
 * O símbolo aparece no nível de detalhe? Sem `detalhe` (ou vazio), vale sempre; caso contrário, apenas nos níveis
 * listados (mesmo critério de `corpoVisivel3d`).
 */
export function simboloNoDetalhe(detalhe: readonly NivelDetalhe[] | null | undefined, nivel: DetalhePlanta): boolean {
  if (detalhe === undefined || detalhe === null || detalhe.length === 0) return true;
  return detalhe.includes(PARA_DETALHE[nivel]);
}

/** `detalhe` do símbolo na família original (ou no resolvido); `undefined` quando ausente. */
export function detalheDoSimbolo(p: Project, c: Component, id: string): NivelDetalhe[] | undefined {
  return p.componentFamilies?.[c.familyId]?.simbolos?.find((s) => s.id === id)?.detalhe;
}

/** Resultado da conversão de um símbolo para o desenho: máscaras, traços e textos em coordenadas do destino. */
export interface GeometriaSimbolo {
  mascaras: Array<{ pts: Vec2[]; cor?: string; borda: boolean; tracejado: boolean; preenchimento?: boolean }>;
  strokes: Array<{ pts: Vec2[]; closed: boolean; tracejado: boolean }>;
  /** `alturaMaxima` (m de modelo) é o maior texto que ainda cabe no contorno do símbolo, quando há contorno. */
  textos: Array<{ at: Vec2; texto: string; altura: number; alturaMaxima?: number }>;
}

/** Largura média de um caractere em relação à altura do texto: caixa conservadora para o ajuste ao contorno. */
const LARGURA_CARACTERE_EM = 0.6;
/** Iterações da busca binária da altura máxima de texto que cabe no contorno (determinística, precisão de sobra). */
const PASSOS_AJUSTE_TEXTO = 24;

/** Discretiza um arco entre dois ângulos (rad) em pontos locais; a quantidade depende só do ângulo varrido. */
function pontosDoArco(cx: number, cy: number, raio: number, ini: number, fim: number): Vec2[] {
  const varrido = Math.abs(fim - ini);
  const passos = Math.max(1, Math.ceil(varrido / PASSO_ARCO_RAD));
  const pts: Vec2[] = [];
  for (let i = 0; i <= passos; i++) {
    const a = ini + ((fim - ini) * i) / passos;
    pts.push({ x: cx + raio * Math.cos(a), y: cy + raio * Math.sin(a) });
  }
  return pts;
}

/** Anéis fechados do símbolo (máscaras, polilinhas fechadas e círculos) em coordenadas locais (m). */
function aneisFechados(primitivos: readonly PrimitivoResolvido[]): Vec2[][] {
  const aneis: Vec2[][] = [];
  for (const prim of primitivos) {
    if (prim.tipo === 'mascara') aneis.push(prim.pontos.map(([x, y]) => ({ x, y })));
    else if (prim.tipo === 'polilinha' && prim.fechada) aneis.push(prim.pontos.map(([x, y]) => ({ x, y })));
    else if (prim.tipo === 'circulo') {
      const pts: Vec2[] = [];
      for (let i = 0; i < PONTOS_CIRCULO; i++) {
        const a = (2 * Math.PI * i) / PONTOS_CIRCULO;
        pts.push({ x: prim.centro[0] + prim.raio * Math.cos(a), y: prim.centro[1] + prim.raio * Math.sin(a) });
      }
      aneis.push(pts);
    }
  }
  return aneis;
}

/** Os quatro cantos da caixa do texto (largura estimada por caractere) em coordenadas locais (m). */
function cantosDoTexto(texto: string, centro: [number, number], altura: number): Vec2[] {
  const meiaLargura = (texto.length * LARGURA_CARACTERE_EM * altura) / 2;
  const meiaAltura = altura / 2;
  return [
    { x: centro[0] - meiaLargura, y: centro[1] - meiaAltura },
    { x: centro[0] + meiaLargura, y: centro[1] - meiaAltura },
    { x: centro[0] + meiaLargura, y: centro[1] + meiaAltura },
    { x: centro[0] - meiaLargura, y: centro[1] + meiaAltura },
  ];
}

/** A caixa do texto cabe inteira em algum dos contornos fechados do símbolo? */
function textoCabeNoContorno(texto: string, centro: [number, number], altura: number, aneis: readonly Vec2[][]): boolean {
  const cantos = cantosDoTexto(texto, centro, altura);
  return aneis.some((anel) => cantos.every((c) => pointInRing(c, anel)));
}

/**
 * Maior altura (m) de texto que ainda cabe no contorno do símbolo, até `desejada`. Sem contorno, ou com o texto ancorado
 * fora dele (rótulo solto, como o do registro), não há teto: devolve `undefined`. É o teto que impede o piso de
 * legibilidade do papel de estourar símbolos pequenos (extintor, detector) para fora do próprio desenho.
 */
function alturaMaximaDoTexto(prim: Extract<PrimitivoResolvido, { tipo: 'texto' }>, aneis: readonly Vec2[][], desejada: number): number | undefined {
  if (aneis.length === 0 || !aneis.some((anel) => pointInRing({ x: prim.posicao[0], y: prim.posicao[1] }, anel))) return undefined;
  if (textoCabeNoContorno(prim.texto, prim.posicao, desejada, aneis)) return undefined;
  let baixa = 0;
  let alta = desejada;
  for (let i = 0; i < PASSOS_AJUSTE_TEXTO; i++) {
    const meio = (baixa + alta) / 2;
    if (textoCabeNoContorno(prim.texto, prim.posicao, meio, aneis)) baixa = meio;
    else alta = meio;
  }
  return baixa;
}

/**
 * Converte os primitivos de um símbolo. `paraDestino(u, v)` leva um ponto LOCAL do símbolo (m, no seu plano) ao destino
 * (planta: mundo do componente; corte: (t, z)). Como a conversão é aplicada ponto a ponto, espelho e rotação valem nos arcos.
 * Com `escala > 1` (planta de prancha), cada texto recebe o teto de altura que cabe no contorno do símbolo.
 */
export function geometriaDoSimbolo(simbolo: SimboloResolvido, paraDestino: (u: number, v: number) => Vec2, escala?: number): GeometriaSimbolo {
  const saida: GeometriaSimbolo = { mascaras: [], strokes: [], textos: [] };
  const aplicar = (pts: Array<[number, number]>): Vec2[] => pts.map(([u, v]) => paraDestino(u, v));
  const aneis = escala !== undefined && escala > 1 ? aneisFechados(simbolo.primitivos) : [];
  for (const prim of simbolo.primitivos) {
    aplicarPrimitivo(prim, saida, aplicar, aneis, escala);
  }
  return saida;
}

function aplicarPrimitivo(
  prim: PrimitivoResolvido,
  saida: GeometriaSimbolo,
  aplicar: (pts: Array<[number, number]>) => Vec2[],
  aneis: readonly Vec2[][] = [],
  escala?: number,
): void {
  switch (prim.tipo) {
    case 'linha':
      saida.strokes.push({ pts: aplicar([prim.de, prim.ate]), closed: false, tracejado: prim.tracejado === true });
      return;
    case 'polilinha':
      saida.strokes.push({ pts: aplicar(prim.pontos), closed: prim.fechada, tracejado: prim.tracejado === true });
      return;
    case 'circulo': {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < PONTOS_CIRCULO; i++) {
        const a = (2 * Math.PI * i) / PONTOS_CIRCULO;
        pts.push([prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)]);
      }
      saida.strokes.push({ pts: aplicar(pts), closed: true, tracejado: prim.tracejado === true });
      return;
    }
    case 'arco': {
      const locais = pontosDoArco(prim.centro[0], prim.centro[1], prim.raio, prim.inicioRad, prim.fimRad);
      saida.strokes.push({ pts: aplicar(locais.map((q) => [q.x, q.y])), closed: false, tracejado: prim.tracejado === true });
      return;
    }
    case 'mascara': {
      const pts = aplicar(prim.pontos);
      if (pts.length >= 3 && ringArea(pts) < 0) pts.reverse();
      saida.mascaras.push({
        pts,
        ...(prim.cor ? { cor: prim.cor } : {}),
        borda: prim.borda,
        tracejado: prim.tracejado === true,
        ...(prim.preenchimento ? { preenchimento: true } : {}),
      });
      return;
    }
    case 'texto': {
      const [at] = aplicar([prim.posicao]);
      // O piso de papel (mm × escala) é o maior corpo que o rótulo pode alcançar; o teto é o que ainda cabe no contorno.
      const pisoModelo = escala !== undefined && escala > 1 ? (ALTURA_MINIMA_TEXTO_SIMBOLO_MM * escala) / 1000 : 0;
      const alturaMaxima = alturaMaximaDoTexto(prim, aneis, Math.max(prim.altura, pisoModelo));
      if (at) saida.textos.push({ at, texto: prim.texto, altura: prim.altura, ...(alturaMaxima !== undefined ? { alturaMaxima } : {}) });
      return;
    }
  }
}

/** Altura mínima legível em prancha (mm no papel) para textos de símbolos 2D nas escalas de projeto (1:50, 1:100). */
export const ALTURA_MINIMA_TEXTO_SIMBOLO_MM = 2.0;

/**
 * Ângulo de leitura (graus) do texto de um símbolo: acompanha a rotação da instância, mas fica sempre na faixa legível
 * (-90, 90] — nunca de cabeça para baixo (180/270) nem espelhado. A geometria continua com a rotação e o espelho da instância.
 */
export function anguloLegivelDoSimbolo(rotacaoGraus: number): number {
  let r = rotacaoGraus % 180;
  if (r < 0) r += 180;
  if (r > 90 + 1e-9) r -= 180;
  else if (r > 90) r = 90;
  return r === 0 ? 0 : r;
}

/**
 * Rótulo de planta de um texto de símbolo: sem escala de vista, usa `escala: 1` e corpo em mm = altura (m) × 1000.
 * Com `escala > 1` (ex.: 50 ou 100), garante o piso mínimo de `ALTURA_MINIMA_TEXTO_SIMBOLO_MM` na prancha impressa.
 * `alturaMaxima` (m de modelo, quando o texto tem contorno) limita o piso: o corpo nunca cresce além do que cabe no
 * desenho do símbolo. O piso vale para textos sem contorno (rótulo solto) e para os que ainda cabem no contorno.
 */
export function rotuloDeTexto(
  at: Vec2,
  texto: string,
  altura: number,
  cor: string,
  rotacao: number,
  escala?: number,
  alturaMaxima?: number,
): LabelOp {
  const modeloMm = Math.max(altura, 0) * 1000;
  let alvoMm = modeloMm;
  let papel: { escala: number; fontMm: number } = { escala: 1, fontMm: modeloMm };
  let centro = false;
  if (escala !== undefined && escala > 1 && modeloMm > 0) {
    const papelMm = modeloMm / escala;
    if (papelMm < ALTURA_MINIMA_TEXTO_SIMBOLO_MM) {
      alvoMm = ALTURA_MINIMA_TEXTO_SIMBOLO_MM * escala;
      papel = { escala, fontMm: ALTURA_MINIMA_TEXTO_SIMBOLO_MM };
      centro = true;
    }
  }
  const tetoMm = alturaMaxima === undefined ? Number.POSITIVE_INFINITY : Math.max(alturaMaxima, 0) * 1000;
  const rotacaoGraus = anguloLegivelDoSimbolo(rotacao);
  if (alvoMm > tetoMm) {
    // O piso estouraria o contorno do símbolo: fica no maior corpo que cabe (altura de modelo, independente da escala).
    return { at, text: texto, color: cor, rotation: rotacaoGraus, center: true, papel: { escala: 1, fontMm: tetoMm } };
  }
  return { at, text: texto, color: cor, rotation: rotacaoGraus, ...(centro ? { center: true } : {}), papel };
}

/** Símbolos da planta de um componente: máscaras, traços e textos já no mundo, e se algum deles substitui a geometria automática. */
export interface SimbolosDePlanta {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
  substituiGeometria: boolean;
}

/**
 * Símbolos de planta (`vistas` com `planta` e `plano: xy`) que valem para este detalhe. Acompanham a instância: rotação Z e
 * espelho entram por `pontoNoMundo`. Sem símbolos, devolve listas vazias e `substituiGeometria: false`.
 */
const CACHE_SIMBOLOS_PLANTA = new WeakMap<Component, { familias: unknown; porChave: Map<string, SimbolosDePlanta> }>();
const TETO_CACHE_SIMBOLOS_PLANTA = 8;

/** Identidade estável do conjunto para a chave do cache: o padrão do programa não muda de conteúdo. */
const ID_CONJUNTO = new WeakMap<object, number>();
const ID_VALORES = new WeakMap<object, number>();
let proximoIdConjunto = 1;
let proximoIdValores = 1;

function idDoConjunto(c: ConjuntoSimbolos | undefined): string {
  if (!c) return '';
  if (c.id === CONJUNTO_PADRAO_ID) return 'programa';
  let id = ID_CONJUNTO.get(c);
  if (id === undefined) {
    id = proximoIdConjunto++;
    ID_CONJUNTO.set(c, id);
  }
  return `${c.id}:${id}`;
}

function idDosValores(v: Component['values']): string {
  if (!v) return '';
  let id = ID_VALORES.get(v);
  if (id === undefined) {
    id = proximoIdValores++;
    ID_VALORES.set(v, id);
  }
  return String(id);
}

export function simbolosDePlanta(p: Project, c: Component, cor: string, detalhe: DetalhePlanta, corFundo = '#ffffff', escala?: number, conjunto?: ConjuntoSimbolos): SimbolosDePlanta {
  const familias = p.componentFamilies;
  const lang = p.lang ?? 'pt';
  const chave = JSON.stringify([
    cor, detalhe, corFundo, escala ?? null, lang, idDoConjunto(conjunto),
    c.x, c.y, c.z, c.rotation, c.mirrored ? 1 : 0, c.typeId ?? null, idDosValores(c.values),
  ]);
  const guardado = CACHE_SIMBOLOS_PLANTA.get(c);
  if (guardado && guardado.familias === familias) {
    const entrada = guardado.porChave.get(chave);
    if (entrada) return entrada;
  }
  const res = resolverComponente(p, c);
  const doConjunto = conjunto === undefined ? null : simbolosDoComponenteNoConjunto(p, c, conjunto, escala);
  const visiveis = (doConjunto ?? res.simbolos ?? []).filter(
    (s) => s.vistas.includes('planta') && s.plano === 'xy' && simboloNoDetalhe(s.detalhe ?? detalheDoSimbolo(p, c, s.id), detalhe),
  );
  const fills: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  const rotacaoGraus = (c.rotation * 180) / Math.PI;
  for (const s of visiveis) {
    const g = geometriaDoSimbolo(s, (u, v) => pontoNoMundo(c, u, v), escala);
    for (const m of g.mascaras) {
      if (m.pts.length >= 3) fills.push({ polygons: [[m.pts]], color: m.preenchimento ? cor : (m.cor ?? corFundo), alpha: 1, simbolo: true });
      if (m.borda) {
        strokes.push({ pts: m.pts, closed: true, widthPx: 1, color: cor, alpha: 1, ...(m.tracejado ? { dash: DASH_TRACEJADO } : {}) });
      }
    }
    for (const traco of g.strokes) {
      strokes.push({ pts: traco.pts, closed: traco.closed, widthPx: 1, color: cor, alpha: 1, ...(traco.tracejado ? { dash: DASH_TRACEJADO } : {}) });
    }
    for (const t of g.textos) labels.push(rotuloDeTexto(t.at, t.texto, t.altura, cor, rotacaoGraus, escala, t.alturaMaxima));
  }
  const resultado = { fills, strokes, labels, substituiGeometria: visiveis.some((s) => s.substituiGeometria) };
  const porChave = guardado && guardado.familias === familias ? guardado.porChave : new Map<string, SimbolosDePlanta>();
  if (!guardado || guardado.familias !== familias) CACHE_SIMBOLOS_PLANTA.set(c, { familias, porChave });
  porChave.set(chave, resultado);
  if (porChave.size > TETO_CACHE_SIMBOLOS_PLANTA) {
    const maisAntiga = porChave.keys().next().value;
    if (maisAntiga !== undefined) porChave.delete(maisAntiga);
  }
  return resultado;
}
