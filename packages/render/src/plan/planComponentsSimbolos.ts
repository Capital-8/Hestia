import { pointInRing, ringArea, type Vec2 } from '@hestia/geom';
import { resolverComponente, simbolosDoComponenteNoConjunto, type DetalhePlanta, type PrimitivoResolvido, type SimboloResolvido } from '@hestia/engine';
import { CONJUNTO_PADRAO_ID, ID_QUADRO_ELETRICO, PALETA_SIMBOLOS, type Component, type ConjuntoSimbolos, type CorSimbolo, type NivelDetalhe, type Project } from '@hestia/model';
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
export interface EstiloGeometriaSimbolo {
  tracoMm?: number;
  corPaleta?: CorSimbolo;
}

export interface GeometriaSimbolo {
  mascaras: Array<{ pts: Vec2[]; cor?: string; borda: boolean; tracejado: boolean; preenchimento?: boolean } & EstiloGeometriaSimbolo>;
  strokes: Array<{ pts: Vec2[]; closed: boolean; tracejado: boolean } & EstiloGeometriaSimbolo>;
  /** `alturaMaxima` (m de modelo) é o maior texto que ainda cabe no contorno do símbolo, quando há contorno. */
  textos: Array<{ at: Vec2; texto: string; altura: number; alturaMaxima?: number; corPaleta?: CorSimbolo }>;
}

/**
 * Largura conservadora de um caractere em relação à altura do texto, usada no ajuste ao contorno. A fonte sem serifa dos
 * símbolos tem letras maiúsculas mais largas que 0,6 do corpo (o M chega a ~0,85), então a caixa precisa dessa folga para
 * o texto desenhado nunca passar da borda do símbolo.
 */
const LARGURA_CARACTERE_EM = 0.85;
/** Fator conservador da altura da caixa do texto (ascendente + descendente) em relação ao corpo. */
const ALTURA_CAIXA_TEXTO_EM = 1.2;
/** Iterações da busca binária da altura máxima de texto que cabe no contorno (determinística, precisão de sobra). */
const PASSOS_AJUSTE_TEXTO = 32;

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
  const meiaAltura = (ALTURA_CAIXA_TEXTO_EM * altura) / 2;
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
export function geometriaDoSimbolo(
  simbolo: SimboloResolvido,
  paraDestino: (u: number, v: number) => Vec2,
  escala?: number,
  papelDaEscala = false,
): GeometriaSimbolo {
  const saida: GeometriaSimbolo = { mascaras: [], strokes: [], textos: [] };
  const aplicar = (pts: Array<[number, number]>): Vec2[] => pts.map(([u, v]) => paraDestino(u, v));
  const aneis = escala !== undefined && escala > 1 ? aneisFechados(simbolo.primitivos) : [];
  for (const prim of simbolo.primitivos) {
    aplicarPrimitivo(prim, saida, aplicar, aneis, escala, papelDaEscala);
  }
  return saida;
}

function estiloDe(prim: PrimitivoResolvido): EstiloGeometriaSimbolo {
  return {
    ...(prim.tracoMm !== undefined ? { tracoMm: prim.tracoMm } : {}),
    ...(prim.corPaleta !== undefined ? { corPaleta: prim.corPaleta } : {}),
  };
}

function aplicarPrimitivo(
  prim: PrimitivoResolvido,
  saida: GeometriaSimbolo,
  aplicar: (pts: Array<[number, number]>) => Vec2[],
  aneis: readonly Vec2[][] = [],
  escala?: number,
  papelDaEscala = false,
): void {
  const estilo = estiloDe(prim);
  switch (prim.tipo) {
    case 'linha':
      saida.strokes.push({ pts: aplicar([prim.de, prim.ate]), closed: false, tracejado: prim.tracejado === true, ...estilo });
      return;
    case 'polilinha':
      saida.strokes.push({ pts: aplicar(prim.pontos), closed: prim.fechada, tracejado: prim.tracejado === true, ...estilo });
      return;
    case 'circulo': {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < PONTOS_CIRCULO; i++) {
        const a = (2 * Math.PI * i) / PONTOS_CIRCULO;
        pts.push([prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)]);
      }
      saida.strokes.push({ pts: aplicar(pts), closed: true, tracejado: prim.tracejado === true, ...estilo });
      return;
    }
    case 'arco': {
      const locais = pontosDoArco(prim.centro[0], prim.centro[1], prim.raio, prim.inicioRad, prim.fimRad);
      saida.strokes.push({ pts: aplicar(locais.map((q) => [q.x, q.y])), closed: false, tracejado: prim.tracejado === true, ...estilo });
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
        ...estilo,
      });
      return;
    }
    case 'texto': {
      const [at] = aplicar([prim.posicao]);
      // Alvo em papel da vista: símbolo de papel segue a escala da vista; símbolo de modelo usa a escala de referência
      // (1:100), então o teto do contorno é medido nesse mesmo alvo e o texto sai igual em 1:50 e 1:100.
      const escalaTeto = escala !== undefined && escala > 1 ? (papelDaEscala ? escala : Math.max(escala, ESCALA_REFERENCIA_TEXTO_SIMBOLO)) : 1;
      const alvoPapelMm = escala !== undefined && escala > 1
        ? Math.max((prim.altura * 1000) / (papelDaEscala ? escala : ESCALA_REFERENCIA_TEXTO_SIMBOLO), ALTURA_MINIMA_TEXTO_SIMBOLO_MM)
        : 0;
      const desejada = escala !== undefined && escala > 1 ? (alvoPapelMm * escalaTeto) / 1000 : 0;
      const alturaMaxima = alturaMaximaDoTexto(prim, aneis, Math.max(prim.altura, desejada));
      if (at) saida.textos.push({ at, texto: prim.texto, altura: prim.altura, ...(alturaMaxima !== undefined ? { alturaMaxima } : {}), ...(prim.corPaleta !== undefined ? { corPaleta: prim.corPaleta } : {}) });
      return;
    }
  }
}

/** Altura mínima legível em prancha (mm no papel) para textos de símbolos 2D nas escalas de projeto (1:50, 1:100). */
export const ALTURA_MINIMA_TEXTO_SIMBOLO_MM = 2.0;
/** Escala de referência (1:N) do texto de símbolo de modelo: o papel é fixado em 1:100 para sair igual em 1:50 e 1:100. */
const ESCALA_REFERENCIA_TEXTO_SIMBOLO = 100;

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
 * Com `escala > 1` (ex.: 50 ou 100), o corpo vai em mm de PAPEL na escala da vista (`papel: { escala, fontMm }`),
 * como as demais anotações; na prancha `convert.ts` lê `fontMm` direto (antes ficava o mm de modelo e a letra saía
 * gigante). `papelDaEscala` indica que o próprio símbolo já veio em escala de papel (conjunto de símbolos elétricos):
 * o tamanho acompanha a vista. Símbolo de modelo (famílias do preventivo etc.) fica com o mesmo tamanho de papel nas
 * escalas de projeto (1:50 e 1:100): piso de `ALTURA_MINIMA_TEXTO_SIMBOLO_MM` e teto no que cabe no contorno do símbolo.
 * `alturaMaxima` (m de modelo, quando o texto tem contorno) limita o piso: o corpo nunca cresce além do contorno.
 */
export function rotuloDeTexto(
  at: Vec2,
  texto: string,
  altura: number,
  cor: string,
  rotacao: number,
  escala?: number,
  alturaMaxima?: number,
  papelDaEscala = false,
): LabelOp {
  const modeloMm = Math.max(altura, 0) * 1000;
  const rotacaoGraus = anguloLegivelDoSimbolo(rotacao);
  if (escala === undefined || escala <= 1 || modeloMm <= 0) {
    return { at, text: texto, color: cor, rotation: rotacaoGraus, papel: { escala: 1, fontMm: modeloMm } };
  }
  const tetoModeloMm = alturaMaxima === undefined ? Number.POSITIVE_INFINITY : Math.max(alturaMaxima, 0) * 1000;
  const naturalMm = modeloMm / escala;
  let alvoMm: number;
  let tetoMm: number;
  if (papelDaEscala) {
    // Símbolo já em escala de papel: o corpo natural em papel é altura × 1000 / escala; o teto também divide pela escala.
    alvoMm = Math.max(naturalMm, ALTURA_MINIMA_TEXTO_SIMBOLO_MM);
    tetoMm = tetoModeloMm / escala;
  } else {
    // Símbolo de modelo: o papel é o de referência (1:100), igual em 1:50 e 1:100; o teto mantém o encaixe no contorno.
    const escalaTeto = Math.max(escala, ESCALA_REFERENCIA_TEXTO_SIMBOLO);
    alvoMm = Math.max(modeloMm / ESCALA_REFERENCIA_TEXTO_SIMBOLO, ALTURA_MINIMA_TEXTO_SIMBOLO_MM);
    tetoMm = tetoModeloMm / escalaTeto;
  }
  let fontMm = Math.min(alvoMm, tetoMm);
  // Símbolo de papel com o texto limitado pelo contorno: arredonda para baixo em centésimos de mm para o mesmo
  // desenho sair com o corpo idêntico em 1:50 e 1:100 (a busca no contorno em metros tem ruído de arredondamento).
  if (papelDaEscala && fontMm < alvoMm - 1e-9) fontMm = Math.floor(fontMm * 100 + 1e-9) / 100;
  const centro = papelDaEscala
    ? naturalMm < ALTURA_MINIMA_TEXTO_SIMBOLO_MM || alvoMm > tetoMm
    : Math.abs(fontMm - naturalMm) > 1e-9;
  return { at, text: texto, color: cor, rotation: rotacaoGraus, ...(centro ? { center: true, centroVertical: true } : {}), papel: { escala, fontMm } };
}

const ALTURA_NOME_DO_QUADRO_MM = 2;
const DISTANCIA_NOME_DO_QUADRO_MM = 4.5;

/** Nome do quadro de distribuição (o do cadastro; sem ele, a marca da peça). `null` para as outras peças. */
function nomeDoQuadro(p: Project, c: Component): string | null {
  if (c.familyId !== ID_QUADRO_ELETRICO) return null;
  return p.quadrosEletricos?.[c.id]?.nome || c.mark || null;
}

function valorDoEnv(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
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

export function simbolosDePlanta(p: Project, c: Component, cor: string, detalhe: DetalhePlanta, corFundo = '#ffffff', escala?: number, conjunto?: ConjuntoSimbolos, corTexto = cor): SimbolosDePlanta {
  const familias = p.componentFamilies;
  const lang = p.lang ?? 'pt';
  const chave = JSON.stringify([
    cor, detalhe, corFundo, escala ?? null, lang, idDoConjunto(conjunto),
    c.x, c.y, c.z, c.rotation, c.mirrored ? 1 : 0, c.typeId ?? null, idDosValores(c.values), nomeDoQuadro(p, c), p.quadrosEletricos?.[c.id]?.uso ?? null,
  ]);
  const guardado = CACHE_SIMBOLOS_PLANTA.get(c);
  if (guardado && guardado.familias === familias) {
    const entrada = guardado.porChave.get(chave);
    if (entrada) return entrada;
  }
  const res = resolverComponente(p, c);
  const doConjunto = conjunto === undefined ? null : simbolosDoComponenteNoConjunto(p, c, conjunto, escala);
  const papelDaEscala = doConjunto !== null && conjunto?.escala === 'papel';
  const visiveis = (doConjunto ?? res.simbolos ?? []).filter(
    (s) => s.vistas.includes('planta') && s.plano === 'xy' && simboloNoDetalhe(s.detalhe ?? detalheDoSimbolo(p, c, s.id), detalhe),
  );
  const fills: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  const rotacaoGraus = (c.rotation * 180) / Math.PI;
  const escalaPapel = escala !== undefined && escala > 0 ? escala : 100;
  const corDe = (paleta: CorSimbolo | undefined, padrao: string): string => {
    if (paleta === undefined || paleta === 'tinta') return padrao;
    if (paleta === 'fundo') return corFundo;
    return PALETA_SIMBOLOS[paleta];
  };
  const pesoDe = (tracoMm: number | undefined): Pick<StrokeOp, 'widthPx' | 'papel'> =>
    tracoMm !== undefined ? { widthPx: 1, papel: { mm: tracoMm, escala: escalaPapel } } : { widthPx: 1 };
  for (const s of visiveis) {
    const g = geometriaDoSimbolo(s, (u, v) => pontoNoMundo(c, u, v), escala, papelDaEscala);
    for (const m of g.mascaras) {
      if (m.pts.length >= 3) fills.push({
        polygons: [[m.pts]],
        color: m.preenchimento ? corDe(m.corPaleta, cor) : (m.cor ?? corFundo),
        alpha: 1,
        simbolo: true,
      });
      if (m.borda) {
        strokes.push({
          pts: m.pts, closed: true, ...pesoDe(m.tracoMm), color: corDe(m.corPaleta, cor), alpha: 1,
          ...(m.tracejado ? { dash: DASH_TRACEJADO } : {}),
        });
      }
    }
    for (const traco of g.strokes) {
      strokes.push({
        pts: traco.pts, closed: traco.closed, ...pesoDe(traco.tracoMm), color: corDe(traco.corPaleta, cor), alpha: 1,
        ...(traco.tracejado ? { dash: DASH_TRACEJADO } : {}),
      });
    }
    for (const t of g.textos) labels.push(rotuloDeTexto(t.at, t.texto, t.altura, corDe(t.corPaleta, corTexto), rotacaoGraus, escala, t.alturaMaxima, papelDaEscala));
  }
  const nome = nomeDoQuadro(p, c);
  if (nome !== null && doConjunto !== null && visiveis.length > 0) {
    // Nome do quadro centrado e além do símbolo, do mesmo lado da parede (o símbolo fica em v negativo). `L` vem em mm.
    const centro = pontoNoMundo(c, valorDoEnv(res.env?.L) / 2000, -(DISTANCIA_NOME_DO_QUADRO_MM * escalaPapel) / 1000);
    labels.push({ ...rotuloDeTexto(centro, nome, (ALTURA_NOME_DO_QUADRO_MM * escalaPapel) / 1000, corTexto, rotacaoGraus, escala, undefined, true), center: true });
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
