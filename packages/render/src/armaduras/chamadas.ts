/**
 * Desenho das chamadas de armadura e da barra desdobrada (apresentação, sem cálculo): âncora na barra real, forma
 * desdobrada ao lado da chamada, cotas por trecho e ganchos. Coordenadas em metros da vista; medidas de papel em mm.
 */
import type { Vec2 } from '@hestia/geom';
import {
  caixaChamadaMm,
  geometriaDaForma,
  posicoesComBarrasDoElemento,
  type ArmaduraBarra,
  type ElementTag,
  type FormaBarra,
  type Project,
} from '@hestia/model';
import type { CaixaVista, PlanoDeVista } from './tipos.ts';
import { pontoNaCaixa, projetarComQuadro, quadroDaVista } from './plano.ts';
import type { LabelOp, StrokeOp } from '../plan/types.ts';

/** Corpo do texto da chamada em mm de papel (a mesma escala de papel das demais anotações). */
export const FONTE_CHAMADA_ARMADURA_MM = 1.6;
/** Corpo das cotas da forma desdobrada em mm de papel. */
export const FONTE_COTA_FORMA_MM = 1.1;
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

const fmtCotaForma = (mm: number): string => {
  const cm = Math.round(mm) / 10;
  return Number.isInteger(cm) ? String(cm) : cm.toFixed(1).replace('.', ',');
};

export interface FormaDesenhadaOps {
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/**
 * Operações da barra desdobrada ao lado da chamada: contorno da forma, cotas por trecho (em cm, letra A/B/C…) e
 * ângulos de gancho (90°/180°; 135° só quando o papel é estribo). Tudo em mm de papel (mesmo tamanho em 1:50 e 1:100).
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
}): FormaDesenhadaOps {
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  const escala = Number.isFinite(a.escala) && a.escala > 0 ? a.escala : 100;
  const mPorMm = escala / 1000;
  const geo = geometriaDaForma(a.forma, { ehEstribo: a.ehEstribo });
  const wMm = Math.max(geo.larguraMm, 1);
  const hMm = Math.max(geo.alturaMm, 1);
  const fator = Math.min(MAX_FORMA_MM.w / wMm, MAX_FORMA_MM.h / hMm);
  const larguraPapelMm = wMm * fator;
  const alturaPapelMm = hMm * fator;
  const chamadaBox = caixaChamadaMm(a.textoChamada, FONTE_CHAMADA_ARMADURA_MM);
  // Forma logo abaixo do texto da chamada, centralizada com ele.
  const origemX = a.at.x - (larguraPapelMm * mPorMm) / 2;
  const origemY = a.at.y - (chamadaBox.h * mPorMm) / 2 - 1.6 * mPorMm - alturaPapelMm * mPorMm;
  const conv = (p: Vec2): Vec2 => ({
    x: origemX + (p.x - geo.minX) * fator * mPorMm,
    y: origemY + (p.y - geo.minY) * fator * mPorMm,
  });
  const cor = a.corDestaque ?? a.cor;
  const peso = { mm: 0.35, escala };
  const pesoCota = { mm: 0.2, escala };
  for (const s of geo.segmentos) {
    const pa = conv(s.a);
    const pb = conv(s.b);
    strokes.push({ pts: [pa, pb], closed: false, widthPx: 1, papel: peso, color: cor, alpha: 1 });
  }
  // Centro da forma para decidir o lado externo das cotas.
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
    const off = 3.2 * mPorMm;
    const ca = { x: pa.x + nx * off, y: pa.y + ny * off };
    const cb = { x: pb.x + nx * off, y: pb.y + ny * off };
    strokes.push({ pts: [pa, ca], closed: false, widthPx: 1, papel: pesoCota, color: cor, alpha: 0.85 });
    strokes.push({ pts: [pb, cb], closed: false, widthPx: 1, papel: pesoCota, color: cor, alpha: 0.85 });
    strokes.push({ pts: [ca, cb], closed: false, widthPx: 1, papel: pesoCota, color: cor, alpha: 0.85 });
    labels.push({
      at: { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 + 1.1 * mPorMm },
      text: `${c.rotulo}=${fmtCotaForma(c.valorMm)}`,
      center: true,
      color: cor,
      papel: { escala, fontMm: FONTE_COTA_FORMA_MM },
    });
  }
  for (const g of geo.ganchos) {
    // 135° só em estribo (a geometria já filtra), reforçado aqui na hora de desenhar.
    if (g.angulo === 135 && !a.ehEstribo) continue;
    const p = conv(g.at);
    const r = 2.2 * mPorMm;
    const dir = g.angulo === 90 ? 1 : -1;
    strokes.push({ pts: [{ x: p.x - r, y: p.y + dir * r }, { x: p.x + r, y: p.y - dir * r }], closed: false, widthPx: 1, papel: peso, color: cor, alpha: 0.9 });
    labels.push({
      at: { x: p.x + 2.4 * mPorMm, y: p.y + 2.4 * mPorMm },
      text: `${g.angulo}°`,
      center: true,
      color: cor,
      papel: { escala, fontMm: FONTE_COTA_FORMA_MM },
    });
  }
  return { strokes, labels };
}

/** Operações do líder da chamada: do texto até a barra, com pequeno cotovelo como as etiquetas existentes. */
export function liderDaChamadaOps(a: {
  ancora: Vec2;
  labelAt: Vec2;
  escala: number;
  cor: string;
}): StrokeOp[] {
  const escala = Number.isFinite(a.escala) && a.escala > 0 ? a.escala : 100;
  const mPorMm = escala / 1000;
  const dx = a.labelAt.x - a.ancora.x;
  const dy = a.labelAt.y - a.ancora.y;
  const elbowMax = 3.5 * mPorMm;
  const elbow = Math.min(elbowMax, Math.abs(dx) * 0.45);
  const sinal = Math.sign(dx) || 1;
  const pts: Vec2[] = Math.abs(dx) > 0.04 && Math.abs(dy) > 1e-6
    ? [a.ancora, { x: a.labelAt.x - sinal * elbow, y: a.labelAt.y }, { x: a.labelAt.x - sinal * Math.max(0.01, Math.min(elbow, Math.abs(dx) * 0.5)), y: a.labelAt.y }]
    : [a.ancora, a.labelAt];
  const r = 0.9 * mPorMm;
  return [
    { pts, closed: false, widthPx: 1, papel: { mm: 0.25, escala }, color: a.cor, alpha: 0.95 },
    { pts: [{ x: a.ancora.x - r, y: a.ancora.y }, { x: a.ancora.x + r, y: a.ancora.y }], closed: false, widthPx: 1.2, papel: { mm: 0.35, escala }, color: a.cor, alpha: 1 },
    { pts: [{ x: a.ancora.x, y: a.ancora.y - r }, { x: a.ancora.x, y: a.ancora.y + r }], closed: false, widthPx: 1.2, papel: { mm: 0.35, escala }, color: a.cor, alpha: 1 },
  ];
}
