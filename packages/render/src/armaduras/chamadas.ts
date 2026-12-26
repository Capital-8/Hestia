/**
 * Desenho das chamadas de armadura e da barra desdobrada (apresentação, sem cálculo): âncora na barra real, forma
 * desdobrada ao lado da chamada, cotas por trecho e ganchos. Coordenadas em metros da vista; medidas de papel em mm.
 */
import type { Vec2 } from '@hestia/geom';
import {
  caixaChamadaMm,
  ESTILO_DETALHAMENTO,
  geometriaDaForma,
  posicoesComBarrasDoElemento,
  separadorDecimalDetalhamento,
  type ArmaduraBarra,
  type ElementTag,
  type FormaBarra,
  type Lang,
  type Project,
} from '@hestia/model';
import type { CaixaVista, PlanoDeVista } from './tipos.ts';
import { pontoNaCaixa, projetarComQuadro, quadroDaVista } from './plano.ts';
import type { LabelOp, StrokeOp } from '../plan/types.ts';

/** Corpo do texto da chamada em mm de papel (estilo único: o mesmo das cotas). */
export const FONTE_CHAMADA_ARMADURA_MM = ESTILO_DETALHAMENTO.texto.corpoMm;
/** Corpo das cotas da forma desdobrada em mm de papel (o mesmo da chamada). */
export const FONTE_COTA_FORMA_MM = ESTILO_DETALHAMENTO.texto.corpoMm;
/** Tamanho máximo da barra desdobrada em mm de papel (largura × altura). */
export const MAX_FORMA_MM = { w: 15, h: 10 } as const;

export interface ContextoAncoraChamada {
  planos?: readonly PlanoDeVista[];
  janela?: CaixaVista;
}

const cacheAncora = new WeakMap<Project, Map<string, Vec2 | null>>();

function assinaturaPlanos(planos: readonly PlanoDeVista[] | undefined): string {
  if (!planos || planos.length === 0) return 'plan';
  return planos
    .map((p) => `${p.origem.join(',')}|${p.direcao.join(',')}|${p.normal.join(',')}|${p.janela.uMin},${p.janela.uMax},${p.janela.vMin},${p.janela.vMax}`)
    .join(';');
}

function pontoMedioDoCaminho(pts: readonly Vec2[]): Vec2 | null {
  if (pts.length === 0) return null;
  if (pts.length === 1) return { ...pts[0]! };
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  if (!(total > 1e-9)) return { ...pts[0]! };
  let alvo = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (seg >= alvo) {
      const t = seg > 0 ? alvo / seg : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    alvo -= seg;
  }
  return { ...pts[pts.length - 1]! };
}

function pontoDaBarra(barra: ArmaduraBarra, planos: readonly PlanoDeVista[] | undefined, janela?: CaixaVista): Vec2 | null {
  const pts = barra.pontos;
  if (!Array.isArray(pts) || pts.length === 0) return null;
  if (planos && planos.length > 0) {
    for (const plano of planos) {
      const q = quadroDaVista(plano);
      if (!q) continue;
      const caixa = janela ?? plano.janela;
      const dentro: Vec2[] = [];
      for (const p of pts) {
        if (!Array.isArray(p) || p.length < 3) continue;
        const pr = projetarComQuadro(q, [p[0]!, p[1]!, p[2]!]);
        const v = { u: pr.u, v: pr.v };
        if (pontoNaCaixa(v, caixa)) dentro.push({ x: v.u, y: v.v });
      }
      const meio = pontoMedioDoCaminho(dentro);
      if (meio) return meio;
    }
    return null;
  }
  // Planta: projeta os pontos no plano XY (o eixo horizontal/vertical da barra vira a posição no desenho).
  return pontoMedioDoCaminho(pts.map((p) => ({ x: p[0]!, y: p[1]! })));
}

/**
 * Ponto de ancoragem da chamada na barra real. Com `planos`, projeta na vista de corte/elevação; sem eles, usa a
 * planta (x,y). A barra representativa vem do cache da tabela de ferros — a mesma organização das posições N.
 */
export function ancoraDaChamadaArmadura(p: Project, tag: ElementTag, ctx: ContextoAncoraChamada = {}): Vec2 | null {
  const info = tag.armadura;
  if (!info) return null;
  const chaveCache = `${tag.hostId}\u0000${info.chave}\u0000${assinaturaPlanos(ctx.planos)}\u0000${ctx.janela ? `${ctx.janela.uMin},${ctx.janela.uMax},${ctx.janela.vMin},${ctx.janela.vMax}` : ''}`;
  let mapa = cacheAncora.get(p);
  if (!mapa) {
    mapa = new Map();
    cacheAncora.set(p, mapa);
  }
  if (mapa.has(chaveCache)) return mapa.get(chaveCache) ?? null;
  const entrada = posicoesComBarrasDoElemento(p, tag.hostId).find((x) => x.posicao.chave === info.chave);
  const pos = entrada?.barra ? pontoDaBarra(entrada.barra, ctx.planos, ctx.janela) : null;
  mapa.set(chaveCache, pos);
  return pos;
}

/** Remove a entrada do cache de âncoras para um projeto (usado por testes de fluidez). */
export function limparCacheAncorasChamadas(p: Project): void {
  cacheAncora.delete(p);
}

const fmtCotaForma = (mm: number, lang: Lang = 'pt'): string => {
  const cm = Math.round(mm) / 10;
  const texto = Number.isInteger(cm) ? String(cm) : cm.toFixed(1); // units-ok: cota de ferragem em cm por convenção; separador do idioma
  return separadorDecimalDetalhamento(lang) === ',' ? texto.replace('.', ',') : texto; // units-ok: cota de ferragem em cm por convenção; separador do idioma
};

/** Cache da geometria da forma por objeto `FormaBarra` (o cache da tabela devolve a mesma referência). */
const cacheForma = new WeakMap<FormaBarra, ReturnType<typeof geometriaDaForma>>();
function formaGeometria(forma: FormaBarra, ehEstribo: boolean): ReturnType<typeof geometriaDaForma> {
  const hit = cacheForma.get(forma);
  if (hit) return hit;
  const geo = geometriaDaForma(forma, { ehEstribo });
  cacheForma.set(forma, geo);
  return geo;
}

export interface FormaDesenhadaOps {
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/** Largura extra (mm de papel) que a forma desdobrada ocupa ao lado da chamada, incluindo cotas. */
export const RESERVA_FORMA_MM = MAX_FORMA_MM.w + 8;
/** Altura extra (mm de papel) que a forma desdobrada ocupa ao lado da chamada, incluindo cotas. */
export const RESERVA_FORMA_ALTURA_MM = MAX_FORMA_MM.h + 8;

/**
 * Operações da barra desdobrada ao lado da chamada: contorno fino da forma real (estribo retangular com gancho 135°,
 * barra reta com ganchos 90°/180°, L/U...), cotas A/B/C nos lados (em cm, separador do idioma) e ângulos de gancho.
 * A forma fica pequena, ao lado do texto, sem caixa de borda; tudo em mm de papel (mesmo tamanho em 1:50 e 1:100).
 */
export function opsDaFormaDesdobrada(a: {
  forma: FormaBarra;
  textoChamada: string;
  at: Vec2;
  escala: number;
  cor: string;
  ehEstribo: boolean;
  /** Cor de destaque (seleção/hover); ausente = `cor`. */
  corDestaque?: string;
  /** Lado do texto onde a forma é desenhada (padrão: direita). */
  lado?: 'direita' | 'esquerda';
  /** Idioma dos números das cotas (padrão: português). */
  lang?: Lang;
}): FormaDesenhadaOps {
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  const escala = Number.isFinite(a.escala) && a.escala > 0 ? a.escala : 100;
  const mPorMm = escala / 1000;
  const geo = formaGeometria(a.forma, a.ehEstribo);
  const wMm = Math.max(geo.larguraMm, 1);
  const hMm = Math.max(geo.alturaMm, 1);
  const fator = Math.min(MAX_FORMA_MM.w / wMm, MAX_FORMA_MM.h / hMm);
  const larguraPapelMm = wMm * fator;
  const alturaPapelMm = hMm * fator;
  const chamadaBox = caixaChamadaMm(a.textoChamada, FONTE_CHAMADA_ARMADURA_MM);
  const gapMm = 1.4;
  const cotaOffMm = 2.6;
  const lado = a.lado ?? 'direita';
  const leftMm = lado === 'direita'
    ? chamadaBox.w / 2 + gapMm + cotaOffMm
    : -(chamadaBox.w / 2 + gapMm + cotaOffMm + larguraPapelMm);
  const origemX = a.at.x + leftMm * mPorMm;
  const origemY = a.at.y - (alturaPapelMm * mPorMm) / 2;
  const conv = (p: Vec2): Vec2 => ({
    x: origemX + (p.x - geo.minX) * fator * mPorMm,
    y: origemY + (p.y - geo.minY) * fator * mPorMm,
  });
  const cor = a.corDestaque ?? a.cor;
  const peso = { mm: ESTILO_DETALHAMENTO.linhas.linhaFormaMm, escala };
  const pesoCota = { mm: ESTILO_DETALHAMENTO.linhas.cotaEixoMm, escala };
  for (const s of geo.segmentos) {
    strokes.push({ pts: [conv(s.a), conv(s.b)], closed: false, widthPx: 1, papel: peso, color: cor, alpha: 1 });
  }
  const centro = conv({ x: geo.minX + geo.larguraMm / 2, y: geo.minY + geo.alturaMm / 2 });
  for (const c of geo.cotas) {
    const pa = conv(c.a);
    const pb = conv(c.b);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 1e-9)) continue;
    let nx = -dy / len;
    let ny = dx / len;
    const meio = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
    // Cota para fora da forma (lado oposto ao centro).
    if ((meio.x - centro.x) * nx + (meio.y - centro.y) * ny < 0) { nx = -nx; ny = -ny; }
    const off = cotaOffMm * mPorMm;
    const ca = { x: pa.x + nx * off, y: pa.y + ny * off };
    const cb = { x: pb.x + nx * off, y: pb.y + ny * off };
    // Linha de cota afastada com marcas curtas nas pontas (sem linhas de extensão compridas que viram uma caixa).
    const tick = 0.8 * mPorMm;
    strokes.push({ pts: [ca, cb], closed: false, widthPx: 1, papel: pesoCota, color: cor, alpha: 0.85 });
    for (const p of [pa, pb]) {
      strokes.push({
        pts: [{ x: p.x - nx * tick * 0.35, y: p.y - ny * tick * 0.35 }, { x: p.x + nx * tick, y: p.y + ny * tick }],
        closed: false,
        widthPx: 1,
        papel: pesoCota,
        color: cor,
        alpha: 0.85,
      });
    }
    for (const p of [ca, cb]) {
      strokes.push({
        pts: [{ x: p.x - ny * tick, y: p.y + nx * tick }, { x: p.x + ny * tick, y: p.y - nx * tick }],
        closed: false,
        widthPx: 1,
        papel: pesoCota,
        color: cor,
        alpha: 0.85,
      });
    }
    const desloc = FONTE_COTA_FORMA_MM * 1.0 * mPorMm;
    labels.push({
      at: { x: (ca.x + cb.x) / 2 + nx * desloc, y: (ca.y + cb.y) / 2 + ny * desloc },
      text: `${c.rotulo}=${fmtCotaForma(c.valorMm, a.lang)}`,
      center: true,
      color: cor,
      papel: { escala, fontMm: FONTE_COTA_FORMA_MM },
    });
  }
  for (const g of geo.ganchos) {
    // 135° só em estribo (a geometria já filtra), reforçado aqui na hora de desenhar.
    if (g.angulo === 135 && !a.ehEstribo) continue;
    const p = conv(g.at);
    const r = 1.3 * mPorMm;
    // Pequeno arco/ângulo no canto do gancho, sem cruzar o texto.
    strokes.push({
      pts: [
        { x: p.x - r, y: p.y + r },
        { x: p.x + r * 0.4, y: p.y - r * 0.4 },
      ],
      closed: false,
      widthPx: 1,
      papel: pesoCota,
      color: cor,
      alpha: 0.9,
    });
    labels.push({
      at: { x: p.x + 2.6 * mPorMm, y: p.y + 1.9 * mPorMm },
      text: `${g.angulo}°`,
      center: true,
      color: cor,
      papel: { escala, fontMm: FONTE_COTA_FORMA_MM },
    });
  }
  return { strokes, labels };
}

interface CaixaLider { x: number; y: number; hw: number; hh: number }

function segmentoAtingeCaixa(a: Vec2, b: Vec2, c: CaixaLider, folga: number): boolean {
  const minX = c.x - c.hw - folga, maxX = c.x + c.hw + folga;
  const minY = c.y - c.hh - folga, maxY = c.y + c.hh + folga;
  const esquerda = Math.min(a.x, b.x), direita = Math.max(a.x, b.x);
  const baixo = Math.min(a.y, b.y), cima = Math.max(a.y, b.y);
  if (direita < minX || esquerda > maxX || cima < minY || baixo > maxY) return false;
  // Segmento ortogonal (horizontal/vertical) ou diagonal: checa os extremos/amostras.
  const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(c.hw, c.hh, 1e-6) * 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (x > minX && x < maxX && y > minY && y < maxY) return true;
  }
  return false;
}

/**
 * Líder ortogonal curto da chamada: sai da barra (com a cruz de referência), dobra em ângulo reto e termina na borda
 * da caixa do texto (nunca por cima dele). Se `obstaculos` tem outras caixas de texto, escolhe a rota que não as cruza.
 */
export function liderDaChamadaOps(a: {
  ancora: Vec2;
  labelAt: Vec2;
  escala: number;
  cor: string;
  /** Meia largura/altura da caixa do texto em coordenadas do modelo (para terminar na borda). */
  raioCaixa?: { hw: number; hh: number };
  /** Outras caixas de texto (modelo) que a linha deve evitar. */
  obstaculos?: readonly CaixaLider[];
}): StrokeOp[] {
  const escala = Number.isFinite(a.escala) && a.escala > 0 ? a.escala : 100;
  const mPorMm = escala / 1000;
  const hw = a.raioCaixa?.hw ?? FONTE_CHAMADA_ARMADURA_MM * 2.5 * mPorMm;
  const hh = a.raioCaixa?.hh ?? FONTE_CHAMADA_ARMADURA_MM * 0.9 * mPorMm;
  const dx = a.ancora.x - a.labelAt.x;
  const dy = a.ancora.y - a.labelAt.y;
  const horizontal = Math.abs(dx) > hw || Math.abs(dy) <= hh;
  const sinalX = Math.sign(dx) || -1;
  const sinalY = Math.sign(dy) || -1;
  let fim: Vec2;
  if (horizontal) {
    fim = { x: a.labelAt.x + sinalX * hw, y: a.labelAt.y + Math.max(-hh * 0.6, Math.min(hh * 0.6, a.ancora.y - a.labelAt.y)) };
  } else {
    fim = { x: a.labelAt.x + Math.max(-hw * 0.6, Math.min(hw * 0.6, a.ancora.x - a.labelAt.x)), y: a.labelAt.y + sinalY * hh };
  }
  const elbow = Math.min(3.0 * mPorMm, Math.max(0.6 * mPorMm, Math.abs(a.ancora.x - fim.x) * 0.35));
  const rotas: Vec2[][] = [];
  if (horizontal) {
    const ex = fim.x - sinalX * elbow;
    if (Math.abs(a.ancora.y - fim.y) > 1e-9) {
      rotas.push([a.ancora, { x: ex, y: a.ancora.y }, { x: ex, y: fim.y }, fim]);
      rotas.push([a.ancora, { x: a.ancora.x, y: fim.y }, fim]);
    } else {
      rotas.push([a.ancora, fim]);
    }
  } else {
    const ey = fim.y - sinalY * elbow;
    if (Math.abs(a.ancora.x - fim.x) > 1e-9) {
      rotas.push([a.ancora, { x: a.ancora.x, y: ey }, { x: fim.x, y: ey }, fim]);
      rotas.push([a.ancora, { x: fim.x, y: a.ancora.y }, fim]);
    } else {
      rotas.push([a.ancora, fim]);
    }
  }
  const obstaculos = a.obstaculos ?? [];
  const cruza = (pts: readonly Vec2[]): boolean => {
    for (let i = 1; i < pts.length; i++) {
      for (const o of obstaculos) {
        if (o.x === a.labelAt.x && o.y === a.labelAt.y) continue;
        if (segmentoAtingeCaixa(pts[i - 1]!, pts[i]!, o, 0.3 * mPorMm)) return true;
      }
    }
    return false;
  };
  const pts = rotas.find((r) => !cruza(r)) ?? rotas[0]!;
  const r = 0.85 * mPorMm;
  return [
    { pts, closed: false, widthPx: 1, papel: { mm: ESTILO_DETALHAMENTO.linhas.chamadaLiderMm, escala }, color: a.cor, alpha: 0.95 },
    { pts: [{ x: a.ancora.x - r, y: a.ancora.y }, { x: a.ancora.x + r, y: a.ancora.y }], closed: false, widthPx: 1.1, papel: { mm: ESTILO_DETALHAMENTO.linhas.estriboMm, escala }, color: a.cor, alpha: 1 },
    { pts: [{ x: a.ancora.x, y: a.ancora.y - r }, { x: a.ancora.x, y: a.ancora.y + r }], closed: false, widthPx: 1.1, papel: { mm: ESTILO_DETALHAMENTO.linhas.estriboMm, escala }, color: a.cor, alpha: 1 },
  ];
}
