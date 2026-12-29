/**
 * O que acompanha o corte da escada, como no desenho de obra: as barras desdobradas logo abaixo dele (mesma escala e
 * mesma inclinação, deslocadas só na vertical), a distribuição das transversais sobre uma linha de cota paralela ao
 * lance, a transversal desdobrada e as cotas de nível.
 */
import type { Vec2 } from '@hestia/geom';
import { type ArmaduraBarra, type PosicaoBarra } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { formaDaBarraDaPosicao } from './formaVariavel.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, simboloDecimal, textoTrecho } from './estilo.ts';
import { caixaDoTexto, caixasSeCruzam, type CaixaTextoMm, type Pincel } from './pincel.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
/** Respiro entre o que está em cima e a barra desdobrada (mm de papel): cabem os textos dos trechos. */
const RESPIRO_MM = 11;

/** Metros para cm, com uma casa só quando o valor não é inteiro (espelho 17,6; nível 152,9). */
export function textoCotaDecimal(m: number, lang?: Lang): string {
  const cm = Math.round(m * 1000) / 10;
  return String(Object.is(cm, -0) ? 0 : cm).replace('.', simboloDecimal(lang));
}

export interface BarraDesdobrada {
  posicao: PosicaoBarra;
  barra: ArmaduraBarra;
  /** A barra como aparece no corte (s, z). */
  caminho: Vec2[];
}

export type Segmento = readonly [Vec2, Vec2];

export const segmentosDe = (pts: readonly Vec2[], fechado = false): Segmento[] =>
  pts.slice(0, fechado ? pts.length : -1).map((a, i) => [a, pts[(i + 1) % pts.length]!] as const);

/** Cota mais baixa dos obstáculos na vertical `x`; Infinity quando nada passa ali. */
function fundoEm(obstaculos: readonly Segmento[], x: number): number {
  let y = Infinity;
  for (const [a, b] of obstaculos) {
    if (x < Math.min(a.x, b.x) - 1e-9 || x > Math.max(a.x, b.x) + 1e-9) continue;
    const dx = b.x - a.x;
    y = Math.min(y, Math.abs(dx) < 1e-9 ? Math.min(a.y, b.y) : a.y + ((b.y - a.y) * (x - a.x)) / dx);
  }
  return y;
}

/** Deslocamento vertical que põe o caminho inteiro `folga` abaixo dos obstáculos. */
function descida(caminho: readonly Vec2[], obstaculos: readonly Segmento[], folga: number): number {
  let dy = Infinity;
  for (const [a, b] of segmentosDe(caminho)) {
    const n = Math.max(1, Math.ceil(Math.abs(b.x - a.x) / 0.02));
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n;
      const y = Math.abs(b.x - a.x) < 1e-9 ? Math.max(a.y, b.y) : a.y + ((b.y - a.y) * i) / n;
      const f = fundoEm(obstaculos, x);
      if (Number.isFinite(f)) dy = Math.min(dy, f - folga - y);
    }
  }
  return Number.isFinite(dy) ? dy : -folga;
}

/** Comprimento (cm) de cada trecho desenhado: o da tabela de ferros quando a forma tem os mesmos trechos. */
function comprimentos(item: BarraDesdobrada, lang: Lang): string[] {
  const escrito = (t: { cm: number; texto?: string }): string => t.texto ?? textoTrecho(t.cm, lang);
  const geo = segmentosDe(item.caminho).map(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y) * 100);
  const f = formaDaBarraDaPosicao(item.barra, item.posicao, lang);
  if (!f || f.trechos.length !== geo.length) return geo.map((c) => textoTrecho(Math.round(c), lang));
  const erro = (l: readonly number[]): number => l.reduce((s, c, i) => s + Math.abs(c - geo[i]!), 0);
  const direto = f.trechos.map((t) => t.cm);
  const escritos = f.trechos.map(escrito);
  return erro(direto) <= erro([...direto].reverse()) ? escritos : escritos.reverse();
}

/** Textos inclinados já escritos: a caixa envolvente guardada pelo pincel e os pedaços que o texto ocupa de fato. */
const INCLINADOS = new WeakMap<Pincel, { envolventes: Set<CaixaTextoMm>; pedacos: CaixaTextoMm[] }>();

function pedacosDoTexto(p: Pincel, c: Vec2, r: number, largura: number, fontMm: number): CaixaTextoMm[] {
  const h = p.m(fontMm * 0.8);
  const n = Math.max(1, Math.ceil(largura / h));
  return Array.from({ length: n }, (_, i) => {
    const d = ((i + 0.5) / n - 0.5) * largura;
    const x = c.x + Math.cos(r) * d;
    const y = c.y + Math.sin(r) * d;
    return { x0: x - h / 2, y0: y - h / 2, x1: x + h / 2, y1: y + h / 2 };
  });
}

/** O segmento passa por dentro da caixa. */
export function cruzaCaixa([a, b]: Segmento, c: CaixaTextoMm): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [ini, fim, min, max] of [[a.x, b.x, c.x0, c.x1], [a.y, b.y, c.y0, c.y1]] as const) {
    const d = fim - ini;
    if (Math.abs(d) < 1e-9) {
      if (ini < min || ini > max) return false;
    } else {
      t0 = Math.max(t0, Math.min((min - ini) / d, (max - ini) / d));
      t1 = Math.min(t1, Math.max((min - ini) / d, (max - ini) / d));
    }
  }
  return t0 < t1;
}

/** Os pedaços do segmento que ficam fora das caixas. */
export function foraDasCaixas([a, b]: Segmento, caixas: readonly CaixaTextoMm[]): Segmento[] {
  const em = (t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  let trechos: [number, number][] = [[0, 1]];
  for (const c of caixas) {
    let t0 = 0;
    let t1 = 1;
    for (const [ini, fim, min, max] of [[a.x, b.x, c.x0, c.x1], [a.y, b.y, c.y0, c.y1]] as const) {
      const d = fim - ini;
      if (Math.abs(d) < 1e-9) {
        if (ini < min || ini > max) t1 = -1;
      } else {
        t0 = Math.max(t0, Math.min((min - ini) / d, (max - ini) / d));
        t1 = Math.min(t1, Math.max((min - ini) / d, (max - ini) / d));
      }
    }
    if (t0 >= t1) continue;
    trechos = trechos.flatMap(([x, y]) => [[x, Math.min(y, t0)], [Math.max(x, t1), y]] as [number, number][]).filter(([x, y]) => y - x > 1e-6);
  }
  return trechos.map(([x, y]): Segmento => [em(x), em(y)]);
}

/** Todos os traços já desenhados, como segmentos. */
export const tracosDesenhados = (p: Pincel): Segmento[] => p.lista().strokes.flatMap((s) => segmentosDe(s.pts, !!s.closed));

/** Caixas já tomadas por textos; os inclinados contam pelos pedaços ao longo deles, não pela caixa inteira. */
export function caixasOcupadas(p: Pincel): CaixaTextoMm[] {
  const ja = INCLINADOS.get(p);
  return [...p.caixasDeTexto().filter((c) => !ja?.envolventes.has(c)), ...(ja?.pedacos ?? [])];
}

/**
 * Texto ao longo do trecho `a`–`b`, do lado `lado` (+1 acima), no primeiro lugar livre ao longo dele: sem cair sobre
 * outro texto nem sobre as `linhas` dadas (se não houver, ao menos fora das `fortes`: barras e distribuição). Com
 * `aoLado` (as linhas que não se podem interromper), o texto fica junto do trecho antes de ir para além das pontas.
 * `folgaMm` é o respiro pedido até os outros textos.
 */
export function textoNoTrecho(p: Pincel, a: Vec2, b: Vec2, texto: string, lado: 1 | -1, fontMm: number, linhas: readonly Segmento[] = [], fortes: readonly Segmento[] = [], aoLado?: readonly Segmento[], folgaMm = 0.3): void {
  let graus = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (graus > 90 + 1e-6) graus -= 180;
  if (graus < -90 + 1e-6) graus += 180;
  const r = (graus * Math.PI) / 180;
  const normal = { x: -Math.sin(r), y: Math.cos(r) };
  const largura = p.m(larguraTextoMm(texto, fontMm));
  const ja = INCLINADOS.get(p) ?? { envolventes: new Set<CaixaTextoMm>(), pedacos: [] };
  INCLINADOS.set(p, ja);
  const ocupado = caixasOcupadas(p);
  const afastado = (folga: number) => (c: Vec2): boolean => pedacosDoTexto(p, c, r, largura, fontMm).every((q) => !ocupado.some((o) => caixasSeCruzam(q, o, p.m(folga))));
  const semTexto = afastado(folgaMm);
  const livreDe = (segs: readonly Segmento[]) => (c: Vec2): boolean => pedacosDoTexto(p, c, r, largura, fontMm).every((q) => !segs.some((s) => cruzaCaixa(s, q)));
  const semLinha = livreDe(linhas);
  const afastar = fontMm / 2 + 1;
  const em = (t: number, s: number, mais: number): Vec2 => ({
    x: a.x + (b.x - a.x) * t + normal.x * s * p.m(afastar + mais),
    y: a.y + (b.y - a.y) * t + normal.y * s * p.m(afastar + mais),
  });
  const fracoes = [0.5, 0.32, 0.68, 0.18, 0.82, ...(linhas.length ? [0.41, 0.59, 0.25, 0.75, 0.1, 0.9, 0.37, 0.63, 0.46, 0.54, 0.05, 0.95] : [])];
  const dentro = [0, 1.2, 3, 4.5].flatMap((mais) => [lado, -lado].flatMap((s) => fracoes.map((t) => em(t, s, mais))));
  // Sem lugar limpo ao lado do trecho, o texto segue a linha para além de uma das pontas.
  const sobra = (largura / 2 + p.m(1.5)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
  // Na prolongação, o texto fica alinhado com a barra.
  const alinhados = linhas.length ? [-sobra, 1 + sobra, -sobra * 1.3, 1 + sobra * 1.3].map((t) => em(t, 0, -afastar)) : [];
  const alem = linhas.length ? [0, 1.2, 3].flatMap((mais) => [-sobra, 1 + sobra].flatMap((t) => [lado, -lado].map((s) => em(t, s, mais)))) : [];
  const candidatos = [...dentro, ...alinhados, ...alem];
  // Ao lado do trecho vale mais que o respiro pedido: sem lugar com ele, tenta com o respiro mínimo antes de sair.
  const aqui = (t: (c: Vec2) => boolean): Vec2 | undefined => dentro.find((c) => t(c) && semLinha(c)) ?? dentro.find((c) => t(c) && livreDe(aoLado!)(c));
  const junto = aoLado && (aqui(semTexto) ?? (folgaMm > 0.3 ? aqui(afastado(0.3)) : undefined));
  const escolhido = junto ?? candidatos.find((c) => semTexto(c) && semLinha(c)) ?? (fortes.length ? candidatos.find((c) => semTexto(c) && livreDe(fortes)(c)) : undefined) ?? candidatos.find(semTexto) ?? candidatos.find(afastado(0.3)) ?? em(0.5, lado, 0);
  p.textoGirado(escolhido, graus, texto, { fontMm });
  const caixas = p.caixasDeTexto();
  ja.envolventes.add(caixas[caixas.length - 1]!);
  ja.pedacos.push(...pedacosDoTexto(p, escolhido, r, largura, fontMm));
}

/**
 * Desenha as barras desdobradas abaixo dos obstáculos, das mais altas para as mais baixas. Cada trecho leva o seu
 * comprimento e o maior leva também a chamada completa. Devolve os obstáculos acrescidos das barras.
 */
export function desenharDesdobradas(p: Pincel, itens: readonly BarraDesdobrada[], obstaculos: readonly Segmento[], lang: Lang): Segmento[] {
  const tudo = [...obstaculos];
  const media = (i: BarraDesdobrada): number => i.caminho.reduce((s, q) => s + q.y, 0) / i.caminho.length;
  for (const item of [...itens].sort((a, b) => media(b) - media(a))) {
    const dy = descida(item.caminho, tudo, p.m(RESPIRO_MM));
    const pts = item.caminho.map((q) => ({ x: q.x, y: q.y + dy }));
    p.linha('barra-desdobrada', pts, item.barra.negativaApoio ? { cor: p.paleta.negativa } : {});
    const segs = segmentosDe(pts);
    const cms = comprimentos(item, lang);
    const tamanhos = segs.map(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y));
    const maior = tamanhos.indexOf(Math.max(...tamanhos));
    const [u, v] = segs[maior]!;
    const barras = p.lista().strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa' || s.role === 'barra-desdobrada').flatMap((s) => segmentosDe(s.pts));
    textoNoTrecho(p, u, v, chamadaDaPosicao(item.posicao, lang, item.posicao.quantidade), -1, E.texto.corpoMm, barras);
    segs.forEach(([a, b], i) => {
      // Pernas na vertical: o valor vai para fora da barra.
      const vertical = Math.abs(b.x - a.x) < 1e-6;
      const paraFora = (a.x + b.x) / 2 < (pts[0]!.x + pts[pts.length - 1]!.x) / 2 ? 1 : -1;
      textoNoTrecho(p, a, b, cms[i]!, vertical ? paraFora : 1, E.texto.notaMm);
    });
    tudo.push(...segs.map(([u, v]) => [{ x: u.x, y: u.y - p.m(7) }, { x: v.x, y: v.y - p.m(7) }] as const), ...segs);
    // A barra curta do apoio também guarda folga para os lados, para a perna dela não encostar na ponta da de baixo.
    if (item.barra.negativaApoio) for (const d of [-9, 9]) tudo.push(...segs.map(([u, v]) => [{ x: u.x + p.m(d), y: u.y }, { x: v.x + p.m(d), y: v.y }] as const));
  }
  return tudo;
}

/** Linha de cota de `a` a `b` (paralela ao trecho onde as transversais se distribuem) com "n Nx c/e". */
export function cotaDistribuicao(p: Pincel, a: Vec2, b: Vec2, texto: string, maisMm = 0): Segmento[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  const abaixo = n.y > 0 ? { x: -n.x, y: -n.y } : n;
  const em = (q: Vec2, mm: number): Vec2 => ({ x: q.x + abaixo.x * p.m(mm), y: q.y + abaixo.y * p.m(mm) });
  // Abaixo da cota de espessura, que fica encostada na laje.
  const linha = [em(a, 16 + maisMm), em(b, 16 + maisMm)] as const;
  p.seg('cota', linha[0], linha[1]);
  for (const q of [a, b]) p.seg('cota', em(q, 2.5 + maisMm), em(q, 17.5 + maisMm));
  for (const q of linha) p.tique(q);
  textoNoTrecho(p, linha[0], linha[1], texto, -1, E.texto.corpoMm);
  return [[em(a, 21 + maisMm), em(b, 21 + maisMm)]];
}

/** Transversal desdobrada (forma real, pernas para cima) centrada em `x`, abaixo de `yTopo`. */
export function desenharTransversalDesdobrada(p: Pincel, posicao: PosicaoBarra, barra: ArmaduraBarra, quantas: number, x: number, yTopo: number, lang: Lang): number {
  const f = formaDaBarraDaPosicao(barra, posicao, lang);
  const cms = f?.trechos.map((t) => t.cm) ?? [posicao.comprimentoUnitarioCm];
  const escrito = (i: number): string => f?.trechos[i]?.texto ?? textoTrecho(cms[i]!, lang);
  const meio = Math.floor(cms.length / 2);
  const largura = cms[meio]! / 100;
  const perna = (i: number): number => (cms[i] ?? 0) / 100;
  const antes = cms.length > 1 ? perna(0) : 0;
  const depois = cms.length > 2 ? perna(cms.length - 1) : 0;
  const y = yTopo - p.m(6) - Math.max(antes, depois);
  const x0 = x - largura / 2;
  const x1 = x + largura / 2;
  p.linha('barra-desdobrada', [...(antes ? [{ x: x0, y: y + antes }] : []), { x: x0, y }, { x: x1, y }, ...(depois ? [{ x: x1, y: y + depois }] : [])], barra.negativaApoio ? { cor: p.paleta.negativa } : {});
  textoNoTrecho(p, { x: x0, y }, { x: x1, y }, escrito(meio), 1, E.texto.notaMm);
  if (antes) p.texto({ x: x0 - p.m(larguraTextoMm(escrito(0), E.texto.notaMm) + 1.5), y: y + p.m(0.5) }, escrito(0), { fontMm: E.texto.notaMm });
  if (depois) p.texto({ x: x1 + p.m(1.5), y: y + p.m(0.5) }, escrito(cms.length - 1), { fontMm: E.texto.notaMm });
  const texto = chamadaDaPosicao(posicao, lang, quantas, null);
  const at = { x, y: y - p.m(E.texto.corpoMm + 1.5) };
  p.texto(at, texto, { center: true });
  return caixaDoTexto(p, at, texto, { center: true }).y0;
}

/** Cota de nível: triângulo meio cheio apoiado na face superior e o valor acima da linha. */
export function cotaDeNivel(p: Pincel, x: number, y: number, texto: string): void {
  const t = p.m(2.4);
  const esq = { x: x - t * 0.6, y: y + t };
  const dir = { x: x + t * 0.6, y: y + t };
  p.linha('cota', [{ x, y }, esq, dir], { closed: true });
  p.preencher([{ x, y }, esq, { x, y: y + t }], p.paleta.texto);
  const w = p.m(larguraTextoMm(texto, E.texto.notaMm));
  p.seg('cota', { x, y: y + t }, { x: x + t + w, y: y + t });
  p.texto({ x: x + t * 0.8, y: y + t + p.m(0.6) }, texto, { fontMm: E.texto.notaMm });
}
