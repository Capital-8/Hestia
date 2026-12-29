import { isOpening, isWall, levelElevation, wallThicknessOf, wallType, type Id, type Project } from '@hestia/model';
import { planejarCaminhoEmbutido } from './eletrodutoEmbutido.ts';
import { conferirDentroDaConstrucao } from './lajeSobre.ts';
import { planejarRotaNaLaje } from './rotaNaLaje.ts';
import { nivelTemParedeObliqua, planejarRotasDoTubo, type OpcoesRotaDoTubo } from './rotaPorTubo.ts';
import type { PortaDeEletroduto } from './ligarCircuitoAoQuadro.ts';

export type { PortaDeEletroduto } from './ligarCircuitoAoQuadro.ts';

/*
 * Rota pela laje (M54): sai da porta do ponto/caixa, sobe até `cotaM` (topo da laje menos desconto),
 * percorre o plano horizontal em caminho ortogonal contornando aberturas (portas e janelas) do pavimento
 * e desce alinhado até a porta do destino (quadro ou caixa já ligada). Função pura.
 */

export type V3 = [number, number, number];

export interface CaixaAberturaXY {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  zMin: number;
  zMax: number;
}

const PASSO_PORTA_M = 0.25;
const MIN_PERNA_M = 0.24;
const DESVIO_CURTO_M = 0.3;
const FOLGA_ABERTURA_M = 0.15;
const EPS = 1e-4;
/**
 * Trecho reto mínimo (m) para as duas conexões caberem no eletroduto embutido. Valor típico de mercado (conferir): dois
 * joelhos de 90° de eletroduto rígido DN 20 recuam cerca de 69 mm cada. Abaixo disso a rota embutida é descartada e o
 * caminho sobe à laje em vez de ser recusado na gravação por conexões sobrepostas.
 */
const MIN_TRECHO_EMBUTIDO_M = 0.15;

/** Retângulos XY (+ faixa Z) ocupados por portas e janelas do pavimento. */
export function caixasAberturasDoNivel(p: Project, levelId: Id): CaixaAberturaXY[] {
  const elev = levelElevation(p, levelId);
  const out: CaixaAberturaXY[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isOpening(e)) continue;
    const w = p.elements[e.hostId];
    if (!isWall(w) || w.levelId !== levelId) continue;
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    if (len < EPS) continue;
    const ux = (w.b.x - w.a.x) / len;
    const uy = (w.b.y - w.a.y) / len;
    const nx = -uy;
    const ny = ux;
    const ot = p.openingTypes[e.typeId];
    const hw = (ot?.width ?? 0.8) / 2 + FOLGA_ABERTURA_M;
    const ht = wallThicknessOf(wallType(p, w)) / 2 + FOLGA_ABERTURA_M;
    const cx = w.a.x + ux * e.offset;
    const cy = w.a.y + uy * e.offset;
    const rx = Math.abs(ux) * hw + Math.abs(nx) * ht;
    const ry = Math.abs(uy) * hw + Math.abs(ny) * ht;
    const zMin = elev + (e.sillOverride ?? ot?.sill ?? 0);
    const zMax = zMin + (e.heightOverride ?? ot?.height ?? 2.1);
    out.push({ minX: cx - rx, maxX: cx + rx, minY: cy - ry, maxY: cy + ry, zMin, zMax });
  }
  return out;
}

/** O segmento ortogonal XY `[a -> b]` cruza o interior da caixa `c`? */
function segmentoCruzaCaixa(ax: number, ay: number, bx: number, by: number, c: CaixaAberturaXY): boolean {
  const sMinX = Math.min(ax, bx);
  const sMaxX = Math.max(ax, bx);
  const sMinY = Math.min(ay, by);
  const sMaxY = Math.max(ay, by);
  return sMaxX > c.minX + EPS && sMinX < c.maxX - EPS && sMaxY > c.minY + EPS && sMinY < c.maxY - EPS;
}

const livreXY = (ax: number, ay: number, bx: number, by: number, caixas: readonly CaixaAberturaXY[]): boolean =>
  !caixas.some((c) => segmentoCruzaCaixa(ax, ay, bx, by, c));

function valoresUnicosOrdenados(xs: number[]): number[] {
  const s = [...xs].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of s) {
    if (out.length === 0 || Math.abs(v - out[out.length - 1]!) > 0.01) out.push(v);
  }
  return out;
}

/** Menor caminho ortogonal 2D no plano da laje desviando das caixas de abertura (grade Hanan com pernas >= MIN_PERNA_M). */
function caminhoHorizontalSemAberturas(ax: number, ay: number, bx: number, by: number, caixas: readonly CaixaAberturaXY[]): [number, number][] {
  const dx = Math.abs(bx - ax);
  const dy = Math.abs(by - ay);
  if (Math.hypot(dx, dy) < EPS) return [[ax, ay]];
  if ((dx < EPS || dx >= MIN_PERNA_M) && (dy < EPS || dy >= MIN_PERNA_M)) {
    if ((dx < EPS || dy < EPS) && livreXY(ax, ay, bx, by, caixas)) return [[ax, ay], [bx, by]];
    if (livreXY(ax, ay, bx, ay, caixas) && livreXY(bx, ay, bx, by, caixas)) return [[ax, ay], [bx, ay], [bx, by]];
    if (livreXY(ax, ay, ax, by, caixas) && livreXY(ax, by, bx, by, caixas)) return [[ax, ay], [ax, by], [bx, by]];
  }

  const extrasX = dx > EPS && dx < MIN_PERNA_M ? [ax - DESVIO_CURTO_M, ax + DESVIO_CURTO_M, bx - DESVIO_CURTO_M, bx + DESVIO_CURTO_M] : [];
  const extrasY = dy > EPS && dy < MIN_PERNA_M ? [ay - DESVIO_CURTO_M, ay + DESVIO_CURTO_M, by - DESVIO_CURTO_M, by + DESVIO_CURTO_M] : [];
  const xs = valoresUnicosOrdenados([ax, bx, ...extrasX, ...caixas.flatMap((c) => [c.minX, c.maxX])]);
  const ys = valoresUnicosOrdenados([ay, by, ...extrasY, ...caixas.flatMap((c) => [c.minY, c.maxY])]);
  const ixA = xs.reduce((best, x, i) => (Math.abs(x - ax) < Math.abs(xs[best]! - ax) ? i : best), 0);
  const iyA = ys.reduce((best, y, i) => (Math.abs(y - ay) < Math.abs(ys[best]! - ay) ? i : best), 0);
  const ixB = xs.reduce((best, x, i) => (Math.abs(x - bx) < Math.abs(xs[best]! - bx) ? i : best), 0);
  const iyB = ys.reduce((best, y, i) => (Math.abs(y - by) < Math.abs(ys[best]! - by) ? i : best), 0);

  const key = (ix: number, iy: number, eixo: 'x' | 'y' | null): string => `${ix},${iy},${eixo ?? 'n'}`;
  const dist = new Map<string, number>([[key(ixA, iyA, null), 0]]);
  const prev = new Map<string, string>();
  const fila: Array<{ ix: number; iy: number; eixo: 'x' | 'y' | null; d: number }> = [{ ix: ixA, iy: iyA, eixo: null, d: 0 }];

  while (fila.length > 0) {
    fila.sort((u, v) => u.d - v.d);
    const cur = fila.shift()!;
    const ck = key(cur.ix, cur.iy, cur.eixo);
    if (cur.ix === ixB && cur.iy === iyB) break;
    if (cur.d > (dist.get(ck) ?? Infinity) + EPS) continue;
    const x0 = xs[cur.ix]!;
    const y0 = ys[cur.iy]!;

    const tentar = (nx: number, ny: number, novoEixo: 'x' | 'y'): void => {
      if (nx === cur.ix && ny === cur.iy) return;
      const x1 = xs[nx]!;
      const y1 = ys[ny]!;
      const seg = Math.abs(x1 - x0) + Math.abs(y1 - y0);
      if (seg < MIN_PERNA_M) return;
      if (!livreXY(x0, y0, x1, y1, caixas)) return;
      const nd = cur.d + seg;
      const nk = key(nx, ny, novoEixo);
      if (nd + EPS < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nd);
        prev.set(nk, ck);
        fila.push({ ix: nx, iy: ny, eixo: novoEixo, d: nd });
      }
    };
    if (cur.eixo !== 'x') for (let nx = 0; nx < xs.length; nx++) tentar(nx, cur.iy, 'x');
    if (cur.eixo !== 'y') for (let ny = 0; ny < ys.length; ny++) tentar(cur.ix, ny, 'y');
  }

  let bestKey: string | null = null;
  let bestDist = Infinity;
  for (const e of ['x', 'y', null] as const) {
    const k = key(ixB, iyB, e);
    const d = dist.get(k);
    if (d !== undefined && d < bestDist) { bestDist = d; bestKey = k; }
  }
  if (!bestKey) return [[ax, ay], [bx, ay], [bx, by]];
  const rev: [number, number][] = [];
  let curKey: string | undefined = bestKey;
  while (curKey) {
    const [sx, sy, se] = curKey.split(',');
    rev.push([xs[Number(sx)]!, ys[Number(sy)]!]);
    if (se === 'n') break;
    curKey = prev.get(curKey);
  }
  const pts = rev.reverse();
  pts[0] = [ax, ay];
  pts[pts.length - 1] = [bx, by];
  return pts;
}

function alinharPontoComEntrada(p: PortaDeEletroduto, alvoX: number, alvoY: number, saida: boolean): { pts: V3[]; plano: [number, number] } {
  const [x, y, z] = p.xyz;
  const dx = p.direcao[0] ?? 0;
  const dy = p.direcao[1] ?? 0;
  const dz = p.direcao[2] ?? 0;
  if (dz > 0.5) return { pts: [[x, y, z]], plano: [x, y] };
  if (dz < -0.5) {
    const ux = Math.abs(alvoX - x) >= Math.abs(alvoY - y) ? Math.sign(alvoX - x) || 1 : 0;
    const uy = ux === 0 ? Math.sign(alvoY - y) || 1 : 0;
    const rec: V3 = [x, y, z - PASSO_PORTA_M];
    const lat: V3 = [x + ux * PASSO_PORTA_M, y + uy * PASSO_PORTA_M, z - PASSO_PORTA_M];
    return { pts: saida ? [[x, y, z], rec, lat] : [lat, rec, [x, y, z]], plano: [lat[0], lat[1]] };
  }
  const f: V3 = [x + dx * PASSO_PORTA_M, y + dy * PASSO_PORTA_M, z];
  return { pts: saida ? [[x, y, z], f] : [f, [x, y, z]], plano: [f[0], f[1]] };
}

/**
 * Todos os trechos do caminho embutido cabem as conexões? Um trecho reto entre duas portas (sem curva, como as tomadas de costas
 * ligadas pelo fundo) pode ser curto: não há joelho para recuar. Com curvas, cada trecho precisa do mínimo entre conexões.
 */
function trechosCabemEmbutido(pontos: readonly V3[]): boolean {
  if (pontos.length === 2) return true;
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < MIN_TRECHO_EMBUTIDO_M - 1e-9) return false;
  }
  return true;
}

/** Rota embutida viável (planner + encaixes) entre duas portas, ou null quando a parede não comporta. */
export function caminhoEmbutidoViavel(p: Project, levelId: Id, de: PortaDeEletroduto, para: PortaDeEletroduto): V3[] | null {
  const rota = planejarCaminhoEmbutido(p, levelId, de, para);
  return rota && trechosCabemEmbutido(rota.pontos) ? rota.pontos : null;
}

/** Remove pontos coincidentes ou colineares no meio de um segmento (sem afetar o alinhamento de entrada/saída). */
function limparColineares(pts: readonly V3[]): V3[] {
  const semDup: V3[] = [];
  for (const p of pts) {
    const u = semDup[semDup.length - 1];
    if (!u || Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) > 0.005) semDup.push([p[0], p[1], p[2]]);
  }
  const out: V3[] = [];
  for (let i = 0; i < semDup.length; i++) {
    const ant = out[out.length - 1];
    const cur = semDup[i]!;
    const prox = semDup[i + 1];
    if (ant && prox) {
      const a0 = [cur[0] - ant[0], cur[1] - ant[1], cur[2] - ant[2]];
      const a1 = [prox[0] - cur[0], prox[1] - cur[1], prox[2] - cur[2]];
      const n0 = Math.hypot(a0[0]!, a0[1]!, a0[2]!);
      const n1 = Math.hypot(a1[0]!, a1[1]!, a1[2]!);
      if (n0 > EPS && n1 > EPS) {
        const c = (a0[0]! * a1[0]! + a0[1]! * a1[1]! + a0[2]! * a1[2]!) / (n0 * n1);
        if (c > 0.999) continue;
      }
    }
    out.push(cur);
  }
  return out;
}

function atravessaVao(p: Project, levelId: Id, pts: readonly V3[]): boolean {
  const trechos = pts.slice(1).map((b, i) => ({ a: pts[i]!, b }));
  return conferirDentroDaConstrucao(p, levelId, trechos, 0.01) === 'atravessa_vao';
}

/**
 * Traça o caminho ortogonal pela laje de `de` até `para` em `cotaM`:
 * sai da porta de origem, sobe até `cotaM`, corre pela laje desviando de portas e janelas do pavimento e desce até `para`.
 */
export function calcularCaminhoPelaLaje(
  p: Project,
  levelId: Id,
  de: PortaDeEletroduto,
  para: PortaDeEletroduto,
  cotaM: number,
  tubo: Partial<OpcoesRotaDoTubo> = {},
): V3[] {
  // Mesma parede: o eletroduto corre embutido dentro da espessura e não sobe até a laje (ficha fix-embutido). Quando os
  // pontos estão a profundidades diferentes, o desvio entre as paredes internas da caixa e do quadro é curto demais para
  // as conexões; aí a rota sobe à laje em vez de ser recusada na gravação.
  const embutido = planejarCaminhoEmbutido(p, levelId, de, para, { flexivel: tubo.flexivel === true });
  // Embutido na parede só quando não passa por dentro de porta ou janela.
  if (embutido && trechosCabemEmbutido(embutido.pontos) && !atravessaVao(p, levelId, embutido.pontos)) return embutido.pontos;
  // Flexível com laje de concreto acima: corre dentro dela, nunca solto junto à parede.
  if (tubo.flexivel === true) {
    // Folgas pelo DN 32 (o maior da linha): o diâmetro pode subir depois pela ocupação e o traçado continua valendo.
    const naLaje = planejarRotaNaLaje(p, levelId, de, para, 0.016, Math.max(tubo.raioMinimoM ?? 0, 0.192));
    if (naLaje) return naLaje;
  }
  // O tubo flexível (e o rígido em pavimento com parede inclinada ou curva) segue as paredes: embutido, margeando ou atravessando.
  if (tubo.flexivel === true || nivelTemParedeObliqua(p, levelId)) {
    const rota = planejarRotasDoTubo(p, levelId, de, para, { ...tubo, flexivel: tubo.flexivel === true })[0];
    if (rota) return rota.pontos;
  }
  const entDe = alinharPontoComEntrada(de, para.xyz[0], para.xyz[1], true);
  const entPara = alinharPontoComEntrada(para, de.xyz[0], de.xyz[1], false);
  const mesmoXy = Math.hypot(entPara.plano[0] - entDe.plano[0], entPara.plano[1] - entDe.plano[1]) < EPS;
  if (mesmoXy) {
    return limparColineares([...entDe.pts, ...entPara.pts]);
  }
  const caixas = caixasAberturasDoNivel(p, levelId);
  const planoPts = caminhoHorizontalSemAberturas(entDe.plano[0], entDe.plano[1], entPara.plano[0], entPara.plano[1], caixas);
  // As portas chegam no mundo local do pavimento (`matrizDoComponente` não soma a cota do nível); a cota da laje é absoluta.
  const cotaLocal = cotaM - levelElevation(p, levelId);
  const caminho: V3[] = [
    ...entDe.pts,
    ...planoPts.map(([x, y]): V3 => [x, y, cotaLocal]),
    ...entPara.pts,
  ];
  return limparColineares(caminho);
}
