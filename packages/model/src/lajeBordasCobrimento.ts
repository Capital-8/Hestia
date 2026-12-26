/**
 * Cobrimento da barra que corre AO LADO de uma borda de concreto (vão ou borda livre da laje): a estação perto demais
 * passa para `borda + cobrimento + Ø/2` e o trecho se redistribui sem passar do espaçamento. Nenhuma barra some.
 */
import { pointInRing, type Vec2 } from '@hestia/geom';
import { beamPolygon, findBeamType } from './beam.ts';
import { isBeam, isSlab, type Project, type Slab } from './types.ts';

/** Trecho de borda de concreto; `dentro` é a normal unitária que aponta para o concreto. */
export interface BordaConcreto {
  a: Vec2;
  b: Vec2;
  dentro: Vec2;
}

/** Borda paralela às barras: coordenada transversal e de que lado dela fica o concreto. */
export interface BordaParalela {
  e: number;
  lado: 1 | -1;
}

const PASSO_AMOSTRA = 0.2;
/** Até onde as barras de uma laje avançam dentro das vizinhas (m): vãos alheios mais longe não a afetam. */
const ALCANCE_VIZINHA = 2;
const cache = new WeakMap<object, Map<string, BordaConcreto[]>>();

type Caixa = [number, number, number, number];
const caixaDe = (anel: readonly Vec2[], folga: number): Caixa => {
  const xs = anel.map((p) => p.x);
  const ys = anel.map((p) => p.y);
  return [Math.min(...xs) - folga, Math.min(...ys) - folga, Math.max(...xs) + folga, Math.max(...ys) + folga];
};
const cruzam = (a: Caixa, b: Caixa): boolean => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** Trechos do anel sem viga continuando o concreto do outro lado. */
function bordasDoAnel(
  anel: readonly Vec2[],
  furo: boolean,
  continua: (junto: Vec2) => boolean,
  out: BordaConcreto[],
): void {
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i]!;
    const b = anel[(i + 1) % anel.length]!;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-6) continue;
    let n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L };
    const sonda = { x: (a.x + b.x) / 2 + n.x * 1e-3, y: (a.y + b.y) / 2 + n.y * 1e-3 };
    // No contorno o concreto fica dentro do anel; no vão, fora dele.
    if (pointInRing(sonda, anel as Vec2[]) === furo) n = { x: -n.x, y: -n.y };
    const partes = Math.max(1, Math.ceil(L / PASSO_AMOSTRA));
    const ponto = (t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    let inicio: number | null = null;
    for (let p = 0; p <= partes; p++) {
      let livre = false;
      if (p < partes) {
        const m = ponto((p + 0.5) / partes);
        livre = !continua({ x: m.x - n.x * 0.002, y: m.y - n.y * 0.002 });
      }
      if (livre && inicio === null) inicio = p / partes;
      if (!livre && inicio !== null) {
        out.push({ a: ponto(inicio), b: ponto(p / partes), dentro: n });
        inicio = null;
      }
    }
  }
}

/**
 * Bordas que valem para as barras de uma laje: os vãos e o contorno dela onde não há viga além da linha (a malha já
 * recua do contorno, haja ou não laje ao lado), e os vãos das lajes ao alcance das barras de apoio. Mover uma laje
 * vizinha sem vão não muda o resultado.
 */
export function bordasDaLaje(project: Project, slab: Slab): BordaConcreto[] {
  let porLaje = cache.get(project.elements);
  if (!porLaje) cache.set(project.elements, (porLaje = new Map()));
  const pronto = porLaje.get(slab.id);
  if (pronto) return pronto;
  const perto = caixaDe(slab.boundary, ALCANCE_VIZINHA);
  const lajes: Slab[] = [];
  const vigas: Array<{ poly: Vec2[]; caixa: Caixa }> = [];
  for (const e of Object.values(project.elements)) {
    if (!e || !('levelId' in e) || e.levelId !== slab.levelId) continue;
    if (isSlab(e)) {
      if (e.holes?.length && cruzam(caixaDe(e.boundary, 0), perto)) lajes.push(e);
    } else if (isBeam(e)) {
      const poly = beamPolygon(e, findBeamType(project, e.typeId));
      const caixa = caixaDe(poly, 0);
      if (cruzam(caixa, perto)) vigas.push({ poly, caixa });
    }
  }
  const temViga = (p: Vec2): boolean => vigas.some((v) => cruzam(v.caixa, [p.x, p.y, p.x, p.y]) && pointInRing(p, v.poly));
  const out: BordaConcreto[] = [];
  // Onde a viga passa além da linha, o concreto continua: ali não há borda.
  // Nos extremos do contorno a malha e as faixas de distribuição já recuam sozinhas: só os degraus entram.
  const [x0, y0, x1, y1] = caixaDe(slab.boundary, -1e-4);
  const noExtremo = ({ a, b }: BordaConcreto): boolean =>
    (a.x <= x0 && b.x <= x0) || (a.x >= x1 && b.x >= x1) || (a.y <= y0 && b.y <= y0) || (a.y >= y1 && b.y >= y1);
  const contorno: BordaConcreto[] = [];
  const degraus = slab.boundary.some((q, i) => {
    const r = slab.boundary[(i + 1) % slab.boundary.length]!;
    return !noExtremo({ a: q, b: r, dentro: q });
  });
  if (degraus) bordasDoAnel(slab.boundary, false, temViga, contorno);
  out.push(...contorno.filter((borda) => !noExtremo(borda)));
  for (const laje of lajes) for (const furo of laje.holes ?? []) bordasDoAnel(furo, true, temViga, out);
  porLaje.set(slab.id, out);
  return out;
}

/** Assinatura das bordas da laje: entra nas dependências do cache de armadura dela. */
export function assinaturaDasBordas(project: Project, slab: Slab): string {
  return bordasDaLaje(project, slab)
    .map(({ a, b }) => `${a.x.toFixed(3)},${a.y.toFixed(3)},${b.x.toFixed(3)},${b.y.toFixed(3)}`) // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
    .sort()
    .join(';');
}

/**
 * Bordas paralelas a barras que correm em `aoLongo` e se distribuem em `transversal` (unitários), medidas a partir de
 * `origem`; só as que ficam ao lado do trecho `[de, ate]` que as barras ocupam.
 */
export function bordasParalelas(
  bordas: readonly BordaConcreto[],
  origem: Vec2,
  transversal: Vec2,
  aoLongo: Vec2,
  de: number,
  ate: number,
): BordaParalela[] {
  const out: BordaParalela[] = [];
  for (const { a, b, dentro } of bordas) {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs(((b.x - a.x) * transversal.x + (b.y - a.y) * transversal.y) / L) > 0.02) continue;
    const ta = (a.x - origem.x) * aoLongo.x + (a.y - origem.y) * aoLongo.y;
    const tb = (b.x - origem.x) * aoLongo.x + (b.y - origem.y) * aoLongo.y;
    if (Math.max(ta, tb) <= de + 1e-6 || Math.min(ta, tb) >= ate - 1e-6) continue;
    const e = (a.x - origem.x) * transversal.x + (a.y - origem.y) * transversal.y;
    out.push({ e, lado: dentro.x * transversal.x + dentro.y * transversal.y > 0 ? 1 : -1 });
  }
  return out;
}

/**
 * Afasta das bordas as estações sem cobrimento; sem nenhuma perto, devolve a própria lista. Só a estação sem cobrimento
 * muda de lugar: onde isso abre um passo maior que o projetado, entra mais uma barra no meio, sem mexer nas outras.
 */
export function afastarDasBordas(
  estacoes: number[],
  bordas: readonly BordaParalela[],
  margem: number,
  espacamento: number,
): number[] {
  if (bordas.length === 0 || estacoes.length === 0) return estacoes;
  const ordenadas = [...estacoes].sort((x, y) => x - y);
  const movidas = new Set<number>();
  const novas = ordenadas.map((s, i) => {
    let v = s;
    // Sair de uma borda pode encostar em outra (degrau ao lado de um vão): repete até nenhuma pedir mudança.
    for (let volta = 0; volta < 3; volta++) {
      let mudou = false;
      for (const { e, lado } of bordas) {
        const folga = (v - e) * lado;
        if (folga > -1e-6 && folga < margem - 1e-6) {
          v = e + lado * margem;
          movidas.add(i);
          mudou = true;
        }
      }
      if (!mudou) break;
    }
    return v;
  });
  if (movidas.size === 0) return estacoes;
  const out: number[] = [novas[0]!];
  for (let i = 1; i < novas.length; i++) {
    const de = novas[i - 1]!;
    const vao = novas[i]! - de;
    // Só o passo que o afastamento abriu; os que já vinham maiores (viga no meio) ficam como estavam.
    if ((movidas.has(i) || movidas.has(i - 1)) && vao > espacamento + 1e-6 && ordenadas[i]! - ordenadas[i - 1]! <= espacamento + 1e-6) {
      const n = Math.ceil(vao / espacamento - 1e-6);
      for (let p = 1; p < n; p++) out.push(de + (vao * p) / n);
    }
    out.push(novas[i]!);
  }
  return out;
}
