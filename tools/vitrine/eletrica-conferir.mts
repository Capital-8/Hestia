/**
 * Mede a rede de eletrodutos de um modelo contra as lajes, paredes e vãos.
 *   npx vite-node tools/vitrine/eletrica-conferir.mts -- <modelo.json> [saida.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { isComponent, levelElevation, migrateProject, type Component, type Id, type Project } from '../../packages/model/src/index.ts';
import * as E from '../../packages/engine/src/index.ts';

const args = process.argv.slice(2).filter((a) => a !== '--' && !a.endsWith('.mts'));
const [entrada, saida] = args;
const P: Project = migrateProject(JSON.parse(readFileSync(entrada!, 'utf8')));

type V = [number, number, number];
interface Peca { id: Id; fam: string; nivel: Id; dn: number; r: number; pts: V[]; portas: V[]; vizinhos: Set<Id> }

const conduite = (c: Component): boolean => /^fam_eletr(ica|oduto)_(tubo|curva|luva|rigido|corrugado)/.test(c.familyId);
const flexivel = (f: string): boolean => /corrugado/.test(f);
const pecas: Peca[] = Object.values(P.elements).filter(isComponent).filter(conduite).map((c) => {
  const base = levelElevation(P, c.levelId);
  const res = E.resolverComponente(P, c);
  const ligs = (res.ligacoes ?? []).map((l) => E.ligacaoNoMundo(l, c));
  const portas = ligs.map((m): V => [m.posicaoMundo[0]!, m.posicaoMundo[1]!, m.posicaoMundo[2]! + base]);
  let pts = portas;
  if (/curva/.test(c.familyId) && ligs.length === 2) {
    // Canto da curva: encontro das retas das duas bocas.
    const a = ligs[0]!;
    const d = a.direcaoMundo;
    const t = (portas[1]![0] - portas[0]![0]) * -d[0]! + (portas[1]![1] - portas[0]![1]) * -d[1]! + (portas[1]![2] - portas[0]![2]) * -d[2]!;
    pts = [portas[0]!, [portas[0]![0] - d[0]! * t, portas[0]![1] - d[1]! * t, portas[0]![2] - d[2]! * t], portas[1]!];
  }
  const dn = Number(c.values?.DN ?? 20);
  return { id: c.id, fam: c.familyId, nivel: c.levelId, dn, r: dn / 2000, pts, portas, vizinhos: new Set(Object.values(c.ligacoes ?? {}).map((l) => l.componenteId)) };
});

function* amostras(x: Peca, passo = 0.03): Generator<V> {
  for (let i = 1; i < x.pts.length; i++) {
    const a = x.pts[i - 1]!, b = x.pts[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / passo));
    for (let k = 0; k <= n; k++) yield [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n];
  }
}

const lajes = E.lajesEstruturais(P);
const naParede = (q: V): boolean => Object.values(P.elements).some((w) => {
  if (w.kind !== 'wall') return false;
  const z0 = levelElevation(P, w.levelId) + ((w as never as { baseOffset?: number }).baseOffset ?? 0);
  const m = E.modeloDaParedeDoTubo(P, w);
  if (!m) return false;
  const { t, s } = m.proj({ x: q[0], y: q[1] });
  return t >= -0.01 && t <= m.comprimento + 0.01 && Math.abs(s) <= m.meia + 0.001 && q[2] >= z0 - 0.3;
});

const vaos = Object.values(P.elements).flatMap((o) => {
  if (o.kind !== 'door' && o.kind !== 'window') return [];
  const w = P.elements[o.hostId];
  if (w?.kind !== 'wall') return [];
  const m = E.modeloDaParedeDoTubo(P, w)!;
  const t = P.openingTypes[o.typeId]!;
  const z0 = levelElevation(P, w.levelId) + (o.sillOverride ?? t.sill ?? 0);
  return [{ id: o.id, m, s: o.offset, meia: t.width / 2, z0, z1: z0 + (o.heightOverride ?? t.height) }];
});
const claraboias = Object.values(P.elements).filter((e) => e.kind === 'slab' && e.typeId === 'ls_v_claraboia') as unknown as { id: Id; boundary: { x: number; y: number }[]; holes: never[] }[];

/** Laje em planta do "teto" do pavimento: a união das lajes estruturais acima do piso dele. */
function dentroDoContorno(nivel: Id, x: number, y: number, r: number): boolean {
  const elev = levelElevation(P, nivel);
  const acima = lajes.filter((f) => f.fundo >= elev + 1.8);
  return [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dy]) => acima.some((f) => E.pontoNaLaje(f.slab, { x: x + dx!, y: y + dy! })));
}

const cont = { acima_do_topo: [] as Id[], fora_da_estrutura_no_topo: [] as Id[], dentro_da_laje: [] as Id[], abaixo_sem_parede: [] as Id[], fora_do_contorno: [] as Id[], cruza_vao: [] as Id[], sob_claraboia_na_cobertura: [] as Id[], em_parede_para_laje_acima: [] as Id[], dentro_do_piso: [] as Id[] };
let cobMin = Infinity;
for (const x of pecas) {
  const elev = levelElevation(P, x.nivel);
  const marca = new Set<keyof typeof cont>();
  for (const q of amostras(x)) {
    // Dentro da estrutura de qualquer laje (inclusive a de um pavimento mais alto, alcançada por prumada) está dentro.
    const laje = E.lajesEstruturais(P).find((f) => q[2] - x.r >= f.estruturaFundo - 1e-3 && q[2] + x.r <= f.estruturaTopo + 1e-3 && E.pontoNaLaje(f.slab, { x: q[0], y: q[1] })) ?? E.lajeAcima(P, { x: q[0], y: q[1] }, elev + 1.8);
    if (laje) {
      // Por dentro de parede que leva a uma laje mais alta (prumada ou parede do pavimento de cima) não é sobra sobre a laje.
      if (q[2] + x.r > laje.estruturaTopo + 1e-3 && naParede(q) && E.lajesEstruturais(P).some((f) => f.estruturaTopo >= q[2] + x.r - 1e-3 && E.pontoNaLaje(f.slab, { x: q[0], y: q[1] }))) marca.add('em_parede_para_laje_acima');
      else if (q[2] + x.r > laje.topo + 1e-3) marca.add('acima_do_topo');
      else if (q[2] + x.r > laje.estruturaTopo + 1e-3) marca.add('fora_da_estrutura_no_topo');
      else if (q[2] >= laje.fundo - 1e-3) {
        marca.add('dentro_da_laje');
        if (q[2] > laje.estruturaFundo + x.r) cobMin = Math.min(cobMin, laje.estruturaTopo - q[2] - x.r);
      }
      const portaPerto = x.portas.some((p) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.2);
      if (q[2] + x.r <= elev + 1e-3) marca.add('dentro_do_piso');
      else if (q[2] < laje.fundo - 1e-3 && !portaPerto && !naParede(q)) marca.add('abaixo_sem_parede');
    } else if (!naParede(q)) marca.add('abaixo_sem_parede');
    if (!dentroDoContorno(x.nivel, q[0], q[1], x.r) && !naParede(q)) marca.add('fora_do_contorno');
    for (const v of vaos) {
      const { t, s } = v.m.proj({ x: q[0], y: q[1] });
      if (Math.abs(t - v.s) < v.meia && Math.abs(s) < v.m.meia && q[2] > v.z0 + 1e-3 && q[2] < v.z1 - 1e-3) marca.add('cruza_vao');
    }
    if (q[2] > 5.9 && claraboias.some((c) => E.pontoNaLaje(c, { x: q[0], y: q[1] }))) marca.add('sob_claraboia_na_cobertura');
  }
  for (const k of marca) cont[k].push(x.id);
}

// Dois eletrodutos no mesmo lugar (fora das emendas e das bocas da mesma caixa).
function distSeg(a: V, b: V, q: V): number {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2 || 1;
  const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * d[0]! + (q[1] - a[1]) * d[1]! + (q[2] - a[2]) * d[2]!) / l2));
  return Math.hypot(q[0] - a[0] - d[0]! * t, q[1] - a[1] - d[1]! * t, q[2] - a[2] - d[2]! * t);
}
/** Cadeia: peças unidas entre si até a caixa ou o aparelho. */
const porId = new Map(pecas.map((x) => [x.id, x]));
const cadeia = new Map<Id, number>();
const terminais = new Map<number, Set<Id>>();
let n = 0;
for (const x of pecas) {
  if (cadeia.has(x.id)) continue;
  const fila = [x];
  cadeia.set(x.id, ++n);
  terminais.set(n, new Set());
  while (fila.length) {
    const u = fila.pop()!;
    for (const v of u.vizinhos) {
      const o = porId.get(v);
      if (!o) terminais.get(n)!.add(v);
      else if (!cadeia.has(v)) { cadeia.set(v, n); fila.push(o); }
    }
  }
}
const CEL = 0.5;
const grade = new Map<string, Peca[]>();
for (const x of pecas) {
  const chaves = new Set<string>();
  for (const q of amostras(x, 0.2)) chaves.add(`${Math.floor(q[0] / CEL)},${Math.floor(q[1] / CEL)},${Math.floor(q[2] / CEL)}`);
  for (const k of chaves) grade.set(k, [...(grade.get(k) ?? []), x]);
}
const posDe = (id: Id): V | null => {
  const c = P.elements[id];
  return isComponent(c) ? [c.x, c.y, c.z + levelElevation(P, c.levelId)] : null;
};
const sobrepostos = new Set<string>();
for (const x of pecas) {
  for (const q of amostras(x, 0.02)) {
    const [i, j, k] = q.map((v) => Math.floor(v / CEL));
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
      for (const o of grade.get(`${i! + di},${j! + dj},${k! + dk}`) ?? []) {
        if (o.id <= x.id || cadeia.get(o.id) === cadeia.get(x.id) || sobrepostos.has(`${x.id} ${o.id}`)) continue;
        const comum = [...terminais.get(cadeia.get(x.id)!)!].filter((t) => terminais.get(cadeia.get(o.id)!)!.has(t));
        if (comum.some((t) => { const c = posDe(t); return c !== null && Math.hypot(q[0] - c[0], q[1] - c[1]) < 0.3; })) continue;
        for (let s = 1; s < o.pts.length; s++) if (distSeg(o.pts[s - 1]!, o.pts[s]!, q) < x.r + o.r - 0.003) sobrepostos.add(`${x.id} ${o.id}`);
      }
    }
  }
}

const porFamilia: Record<string, number> = {};
let metros = 0, metrosRigido = 0, metrosFlex = 0;
for (const x of pecas) {
  porFamilia[x.fam] = (porFamilia[x.fam] ?? 0) + 1;
  let l = 0;
  for (let i = 1; i < x.pts.length; i++) l += Math.hypot(x.pts[i]![0] - x.pts[i - 1]![0], x.pts[i]![1] - x.pts[i - 1]![1], x.pts[i]![2] - x.pts[i - 1]![2]);
  metros += l;
  if (flexivel(x.fam)) metrosFlex += l; else if (/tubo/.test(x.fam)) metrosRigido += l;
}
const fiacao = E.fiacaoDoProjeto(P);
const diag: Record<string, number> = {};
for (const d of E.diagnosticarRede(P)) diag[d.codigo] = (diag[d.codigo] ?? 0) + 1;
const resumo = {
  porFamilia,
  rigidos: pecas.filter((x) => !flexivel(x.fam)).length,
  metros: +metros.toFixed(1), metrosRigidoTubo: +metrosRigido.toFixed(1), metrosFlexivel: +metrosFlex.toFixed(1),
  trechos: Object.fromEntries(Object.entries(cont).map(([k, v]) => [k, v.length])),
  cobrimentoMinimoSuperiorMm: Number.isFinite(cobMin) ? +(cobMin * 1000).toFixed(1) : null,
  sobrepostos: sobrepostos.size,
  semCaminho: fiacao.semCaminho.length,
  interruptoresSemLigacao: E.interruptoresSemLigacao(P).length,
  ocupacaoAcima: E.avisosDeOcupacao(P).length,
  diagnosticos: diag,
};
console.log(JSON.stringify(resumo, null, 1));
if (saida) writeFileSync(saida, JSON.stringify({ resumo, ids: cont, sobrepostos: [...sobrepostos], semCaminho: fiacao.semCaminho }, null, 1));
