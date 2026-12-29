/**
 * Geometria do concreto da escada monolítica, única para volume, armadura, corte e 3D: espessura da laje medida
 * perpendicular ao lance, degraus pelos espelhos reais e fundo que encontra o patamar (ou a laje) numa só linha de dobra.
 */
import { multiArea, type Vec2 } from '@hestia/geom';
import type { Stair, StairLanding, StairRun, StairType } from './stairTypes.ts';

export interface LanceEscada {
  /** Índice do componente e do lance (0, 1, ...). */
  ci: number;
  indice: number;
  origem: Vec2;
  eixo: Vec2;
  largura: number;
  /** Comprimento em planta, do primeiro ao último limite do lance. */
  L: number;
  /** Posição do primeiro espelho, passo (piso) e altura do espelho. */
  s0: number;
  passo: number;
  espelho: number;
  n: number;
  /** Lance liso, sem degraus (rampa): `n`, `passo` e `espelho` valem zero. */
  liso?: true;
  za: number;
  zb: number;
  /** Espessura perpendicular, cos e tangente da inclinação e a espessura medida na vertical. */
  esp: number;
  cos: number;
  tan: number;
  tv: number;
  /** Ponto em planta: `s` ao longo do lance e `f` de 0 (borda esquerda) a 1 (borda direita). */
  ponto: (s: number, f: number) => Vec2;
}

export function espessuraLance(t: StairType): number {
  return t.structuralDepth > 0 ? t.structuralDepth : t.treadThickness > 0 ? t.treadThickness : 0.15;
}

export function espessuraPatamar(t: StairType): number {
  return t.landingThickness > 0 ? t.landingThickness : espessuraLance(t);
}

export function contornoDoPatamar(land: StairLanding): Vec2[] {
  const out: Vec2[] = [];
  for (const c of land.boundary) {
    for (const p of [c.a, c.b]) {
      const last = out[out.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) out.push({ x: p.x, y: p.y });
    }
  }
  if (out.length > 1 && Math.hypot(out[0]!.x - out[out.length - 1]!.x, out[0]!.y - out[out.length - 1]!.y) <= 1e-9) out.pop();
  return out;
}

/**
 * Escada em leque, em caracol ou com trecho curvo: fora do detalhamento estrutural por enquanto (não há armadura nem
 * folha). Vale o gerador da ferramenta e também o croqui: contorno em arco ou espelhos que não são paralelos.
 */
export function escadaEmLequeOuCurva(stair: Stair): boolean {
  return stair.components.some((c) => {
    if (c.kind !== 'run') return false;
    if (c.generatedBy === 'winder' || c.generatedBy === 'spiral') return true;
    if ([...c.boundaryLeft, ...c.boundaryRight].some((q) => Math.abs(q.sag) > 1e-6)) return true;
    const dirs = c.risers.map((r) => ({ x: r.b.x - r.a.x, y: r.b.y - r.a.y, n: Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y) || 1 }));
    const d0 = dirs[0];
    return !!d0 && dirs.some((d) => Math.abs(d0.x * d.y - d0.y * d.x) / (d0.n * d.n) > 0.03);
  });
}

/** Distância em planta da primeira à última linha do lance liso (início e fim da rampa). */
function comprimentoEntreLinhas(run: StairRun): number {
  const meios = run.risers.map((r) => ({ x: (r.a.x + r.b.x) / 2, y: (r.a.y + r.b.y) / 2 }));
  const a = meios[0];
  return a ? Math.max(...meios.map((q) => Math.hypot(q.x - a.x, q.y - a.y))) : 0;
}

/** Lances da escada com as cotas entre `z0` e `z1`. Lance sem contorno válido fica de fora (os índices são mantidos). */
export function lancesDaEscada(stair: Stair, tipo: StairType, z0: number, z1: number): LanceEscada[] {
  // Na escada a altura se reparte pelos espelhos; na rampa (escada virtual), pelo comprimento dos lances.
  const liso = (stair as { rampa?: boolean }).rampa === true;
  const peso = (c: Stair['components'][number]): number => (c.kind !== 'run' ? 0 : liso ? comprimentoEntreLinhas(c) : c.risers.length);
  const total = stair.components.reduce((n, c) => n + peso(c), 0) || 1;
  const H = z1 - z0;
  const esp = espessuraLance(tipo);
  const out: LanceEscada[] = [];
  let antes = 0;
  let indice = -1;
  stair.components.forEach((comp, ci) => {
    if (comp.kind !== 'run') return;
    indice += 1;
    const run = comp as StairRun;
    const n = Math.max(1, run.risers.length);
    const za = z0 + (antes / total) * H;
    const zb = z0 + ((antes + peso(comp)) / total) * H;
    antes += peso(comp);
    let a0 = run.boundaryLeft[0]?.a;
    const fimE = run.boundaryLeft[run.boundaryLeft.length - 1];
    let b0 = run.boundaryRight[0]?.a;
    const fimD = run.boundaryRight[run.boundaryRight.length - 1];
    if (!a0 || !fimE || !b0 || !fimD) return;
    let a1 = fimE.b ?? fimE.a;
    let b1 = fimD.b ?? fimD.a;
    let L = Math.hypot(a1.x - a0.x, a1.y - a0.y);
    const largura = Math.min(Math.hypot(b0.x - a0.x, b0.y - a0.y), Math.hypot(b1.x - a1.x, b1.y - a1.y));
    if (!(L > 1e-6) || !(largura > 1e-6)) return;
    const eixo = { x: (a1.x - a0.x) / L, y: (a1.y - a0.y) / L };
    const ss = run.risers
      .map((r) => ((r.a.x + r.b.x) / 2 - (a0!.x + b0!.x) / 2) * eixo.x + ((r.a.y + r.b.y) / 2 - (a0!.y + b0!.y) / 2) * eixo.y)
      .sort((x, y) => x - y);
    let s0 = 0;
    let passo = L / n;
    if (ss.length >= 2 && ss[ss.length - 1]! - ss[0]! > 1e-6) {
      s0 = ss[0]!;
      passo = (ss[ss.length - 1]! - s0) / (ss.length - 1);
      // O lance vai do primeiro ao último espelho: linha de limite desenhada além deles não vira concreto.
      const t0 = Math.max(0, s0 / L);
      const t1 = Math.min(1, ss[ss.length - 1]! / L);
      if (t0 > 1e-4 || t1 < 1 - 1e-4) {
        const entre = (p: Vec2, q: Vec2, t: number): Vec2 => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        [a0, a1] = [entre(a0, a1, t0), entre(a0, a1, t1)];
        [b0, b1] = [entre(b0, b1, t0), entre(b0, b1, t1)];
        s0 -= t0 * L;
        L *= t1 - t0;
      }
    }
    if (liso) {
      // O lance vai de uma linha à outra, sem degraus.
      s0 = 0;
      passo = 0;
    }
    const espelho = liso ? 0 : (zb - za) / n;
    const tan = liso ? (zb - za) / L : espelho / passo;
    const cos = 1 / Math.hypot(1, tan);
    const [e0, e1, d0, d1] = [a0, a1, b0, b1];
    const ponto = (s: number, f: number): Vec2 => {
      const t = s / L;
      const lx = e0.x + (e1.x - e0.x) * t;
      const ly = e0.y + (e1.y - e0.y) * t;
      const rx = d0.x + (d1.x - d0.x) * t;
      const ry = d0.y + (d1.y - d0.y) * t;
      return { x: lx + (rx - lx) * f, y: ly + (ry - ly) * f };
    };
    out.push({ ci, indice, origem: a0, eixo, largura, L, s0, passo, espelho, n: liso ? 0 : n, ...(liso ? { liso } : {}), za, zb, esp, cos, tan, tv: esp / cos, ponto });
  });
  return out;
}

/** Linha dos cantos internos dos degraus (face de cima da laje inclinada). */
export const linhaDosDegraus = (l: LanceEscada, s: number): number => l.za + (s - l.s0) * l.tan;

/** Plano da face de baixo do lance, sem os encontros. */
export const rampaDoFundo = (l: LanceEscada, s: number): number => linhaDosDegraus(l, s) - l.tv;

/**
 * Face de baixo com os encontros: `nivelIni` é o fundo da laje/patamar de saída e `nivelFim` o da chegada (null = sem).
 * As duas faces se encontram na interseção, sem degrau. Com viga na chegada, o lance morre nela: depois da face de fora
 * (`vigaFim`) a laje segue plana. Com viga na saída vale o mesmo: a rampa entra na viga e só depois da face de fora
 * (`vigaIni`) a laje é plana.
 */
export function fundoDoLance(l: LanceEscada, s: number, nivelIni: number | null, nivelFim: number | null, vigaFim = Infinity, vigaIni = -Infinity): number {
  if (nivelFim !== null && s > vigaFim) return nivelFim;
  if (nivelIni !== null && s < vigaIni) return nivelIni;
  let z = rampaDoFundo(l, s);
  if (nivelFim !== null) z = Math.min(z, nivelFim);
  if (nivelIni !== null && vigaIni === -Infinity) z = Math.max(z, nivelIni);
  return z;
}

/** Níveis do fundo nas pontas do lance usados no volume e no 3D: patamar vizinho ou, na partida, o piso base. */
export function niveisDoCorpo(stair: Stair, tipo: StairType, l: LanceEscada, z0: number): { ini: number | null; fim: number | null } {
  const th = espessuraPatamar(tipo);
  const antes = stair.components[l.ci - 1];
  const depois = stair.components[l.ci + 1];
  return {
    ini: antes?.kind === 'landing' ? l.za - th : l.ci === 0 ? z0 : null,
    fim: depois?.kind === 'landing' ? l.zb - th : null,
  };
}

/** Perfil (s, z) da face de baixo entre `sA` e `sB`, com os pontos de dobra. */
export function perfilDoFundo(l: LanceEscada, sA: number, sB: number, nivelIni: number | null, nivelFim: number | null, vigaFim = Infinity, vigaIni = -Infinity): Vec2[] {
  const cortes = [sA, sB];
  if (nivelFim !== null && vigaFim > sA && vigaFim < sB) cortes.push(vigaFim, vigaFim + 1e-7);
  if (nivelIni !== null && vigaIni > sA && vigaIni < sB) cortes.push(vigaIni - 1e-7, vigaIni);
  for (const nivel of [nivelIni, nivelFim]) {
    if (nivel === null) continue;
    const s = l.s0 + (nivel + l.tv - l.za) / l.tan;
    if (s > sA + 1e-9 && s < sB - 1e-9) cortes.push(s);
  }
  return cortes.sort((a, b) => a - b).map((s) => ({ x: s, y: fundoDoLance(l, s, nivelIni, nivelFim, vigaFim, vigaIni) }));
}

/** Topo do lance (degraus) entre `s = 0` e `s = L`: quinas em escada. */
export function perfilDosDegraus(l: LanceEscada): Vec2[] {
  if (l.liso) return [{ x: 0, y: l.za }, { x: l.L, y: l.zb }];
  const out: Vec2[] = [{ x: Math.min(0, l.s0), y: l.za }];
  let z = l.za;
  for (let k = 0; k < l.n; k++) {
    const s = Math.min(l.L, l.s0 + k * l.passo);
    out.push({ x: s, y: z });
    z = l.za + (k + 1) * l.espelho;
    out.push({ x: s, y: z });
  }
  out.push({ x: l.L, y: z });
  return out.filter((p, i) => i === 0 || Math.hypot(p.x - out[i - 1]!.x, p.y - out[i - 1]!.y) > 1e-9);
}

const areaSob = (pts: readonly Vec2[]): number => {
  let a = 0;
  for (let i = 1; i < pts.length; i++) a += (pts[i]!.x - pts[i - 1]!.x) * ((pts[i]!.y + pts[i - 1]!.y) / 2);
  return a;
};

function recortar(poly: readonly Vec2[], dist: (p: Vec2) => number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const da = dist(a);
    const db = dist(b);
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/** Área e centróide em x (= s) de um anel. */
function momentos(poly: readonly Vec2[]): { area: number; cx: number } {
  let a2 = 0;
  let cx = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const k = p.x * q.y - q.x * p.y;
    a2 += k;
    cx += (p.x + q.x) * k;
  }
  return Math.abs(a2) < 1e-12 ? { area: 0, cx: 0 } : { area: Math.abs(a2 / 2), cx: cx / (3 * a2) };
}

/** Volume que a dobra única acrescenta (chegada) ou tira (saída) do patamar, na faixa do lance. */
function cunhaNoPatamar(l: LanceEscada, poly: readonly Vec2[], nivel: number, chegada: boolean): number {
  const local = poly.map((p) => ({
    x: (p.x - l.origem.x) * l.eixo.x + (p.y - l.origem.y) * l.eixo.y,
    y: -(p.x - l.origem.x) * l.eixo.y + (p.y - l.origem.y) * l.eixo.x,
  }));
  const lado = l.ponto(0, 1);
  const n1 = -(lado.x - l.origem.x) * l.eixo.y + (lado.y - l.origem.y) * l.eixo.x;
  const sDobra = l.s0 + (nivel + l.tv - l.za) / l.tan;
  let r = recortar(local, (p) => p.y - Math.min(0, n1));
  r = recortar(r, (p) => Math.max(0, n1) - p.y);
  r = recortar(r, (p) => (chegada ? sDobra - p.x : p.x - sDobra));
  if (chegada) r = recortar(r, (p) => p.x - l.L);
  else r = recortar(r, (p) => -p.x);
  if (r.length < 3) return 0;
  const m = momentos(r);
  return m.area * (chegada ? nivel - rampaDoFundo(l, m.cx) : -(rampaDoFundo(l, m.cx) - nivel));
}

/** Volume de concreto (lances com degraus, patamares pelo contorno real e as dobras entre eles). */
export function volumeConcretoEscada(stair: Stair, tipo: StairType, z0: number, z1: number): number {
  const lances = lancesDaEscada(stair, tipo, z0, z1);
  const th = espessuraPatamar(tipo);
  let v = 0;
  for (const l of lances) {
    const niv = niveisDoCorpo(stair, tipo, l, z0);
    v += (areaSob(perfilDosDegraus(l).filter((p) => p.x >= -1e-9)) - areaSob(perfilDoFundo(l, 0, l.L, niv.ini, niv.fim))) * l.largura;
  }
  stair.components.forEach((c, ci) => {
    if (c.kind !== 'landing') return;
    const poly = contornoDoPatamar(c);
    if (poly.length < 3) return;
    v += Math.max(0, multiArea([[poly]])) * th;
    for (const l of lances) {
      if (l.ci === ci - 1) v += cunhaNoPatamar(l, poly, l.zb - th, true);
      if (l.ci === ci + 1) v += cunhaNoPatamar(l, poly, l.za - th, false);
    }
  });
  return v;
}
