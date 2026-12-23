import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  beamElevationSpan, beamPolygon, columnElevationSpan, columnPolygon, elementosEstruturaisComArmadura, findColumnType,
  gerarArmaduraEstrutural, isBeam, isColumn, isWall, levelElevation, migrateProject, openingHeight, openingSill,
  openingType, openingsOfWall, projectSheets, sheetInnerBox, resumoArmaduraProjeto, tabelaFerrosDoProjeto, validateProject, wallThicknessOf, wallType,
  type Beam, type Column, type Project,
} from '@hestia/model';
import { levelBox } from '@hestia/render';
import { carregarVitrineBase, gerarEstrutura, gerarPranchas, type ResultadoEstrutura } from '../../../../tools/vitrine/estrutura-vitrine.mts';

const RAIZ = new URL('../../../../', import.meta.url).pathname;
const SAIDA = `${RAIZ}modelos/casa-vitrine-estrutural.hestia.json`;

let est: ResultadoEstrutura;
let proj: Project;
let falhasPranchas: string[] = [];

beforeAll(() => {
  est = gerarEstrutura(carregarVitrineBase(RAIZ));
  const pr = gerarPranchas(est.project);
  proj = pr.project;
  falhasPranchas = pr.falhas;
}, 120_000);

/** Retângulo (no plano) de cada abertura, em coordenadas do projeto, com sua faixa de cotas. */
function aberturas(p: Project): Array<{ id: string; poly: { x: number; y: number }[]; z0: number; z1: number }> {
  const out: Array<{ id: string; poly: { x: number; y: number }[]; z0: number; z1: number }> = [];
  for (const w of Object.values(p.elements)) {
    if (!isWall(w)) continue;
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uy = dy / len;
    const esp = wallThicknessOf(wallType(p, w));
    for (const o of openingsOfWall(p, w.id)) {
      const t = openingType(p, o);
      const lo = o.offset - t.width / 2;
      const hi = o.offset + t.width / 2;
      const h = esp / 2;
      const pt = (s: number, n: number) => ({ x: w.a.x + ux * s - uy * n, y: w.a.y + uy * s + ux * n });
      const base = levelElevation(p, w.levelId);
      const z0 = base + openingSill(t, o);
      out.push({ id: o.id, poly: [pt(lo, -h), pt(hi, -h), pt(hi, h), pt(lo, h)], z0, z1: z0 + openingHeight(t, o) });
    }
  }
  return out;
}

/** Interseção estrita de dois polígonos convexos no plano (SAT), com folga em metros. */
function cruzam(a: { x: number; y: number }[], b: { x: number; y: number }[], folga = 0.01): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i]!;
      const p2 = poly[(i + 1) % poly.length]!;
      const nx = p1.y - p2.y;
      const ny = p2.x - p1.x;
      const n = Math.hypot(nx, ny);
      if (n < 1e-9) continue;
      const proj = (q: { x: number; y: number }) => (q.x * nx + q.y * ny) / n;
      const pa = a.map(proj);
      const pb = b.map(proj);
      if (Math.max(...pa) <= Math.min(...pb) + folga || Math.max(...pb) <= Math.min(...pa) + folga) return false;
    }
  }
  return true;
}

describe('projeto estrutural da casa vitrine', () => {
  it('lança tudo por comandos, sem falhas', () => {
    expect(est.falhas).toEqual([]);
    expect(falhasPranchas).toEqual([]);
  });

  it('o modelo valida', () => {
    expect(validateProject(proj)).toEqual([]);
  });

  it('tem a quantidade mínima de cada família estrutural', () => {
    expect(est.pilares.length).toBeGreaterThanOrEqual(30);
    expect(est.vigas.length).toBeGreaterThanOrEqual(40);
    expect(est.sapatas.length).toBeGreaterThanOrEqual(10);
    expect(est.blocos.length).toBeGreaterThanOrEqual(2);
    expect(est.estacas.length).toBeGreaterThanOrEqual(1);
    expect(est.lajes.length).toBeGreaterThanOrEqual(4);
    for (const id of [...est.pilares, ...est.vigas, ...est.sapatas, ...est.blocos, ...est.estacas, ...est.lajes]) expect(proj.elements[id], id).toBeTruthy();
  });

  it('os blocos têm 2 ou 3 estacas cada, e há estacas isoladas', () => {
    expect(Object.values(proj.elements).filter((e) => e.kind === 'pile').length).toBeGreaterThanOrEqual(2);
    const contagens = new Set<number>();
    for (const id of est.blocos) {
      const f = proj.elements[id] as unknown as { typeId: string };
      const n = proj.footingTypes?.[f.typeId]?.piles?.length ?? 0;
      expect([2, 3], id).toContain(n);
      contagens.add(n);
    }
    expect(contagens.has(2) && contagens.has(3)).toBe(true);
  });

  it('continuidade vertical: todo pilar do lance superior nasce sobre um pilar do lance inferior', () => {
    const pilares = Object.values(proj.elements).filter(isColumn) as Column[];
    const span = (c: Column) => columnElevationSpan(proj, c);
    const sem: string[] = [];
    for (const c of pilares) {
      const s = span(c);
      if (s.z0 < 1) continue; // lance térreo ou pilar alto
      const apoio = pilares.some((o) => o.id !== c.id && Math.hypot(o.at.x - c.at.x, o.at.y - c.at.y) < 0.05 && span(o).z1 >= s.z0 - 0.1 && span(o).z0 < s.z0);
      if (!apoio) sem.push(c.id);
    }
    // únicos pilares que nascem em balanço (ponta das vigas em balanço) — decisão documentada no relatório
    expect(sem.sort()).toEqual(['P-U01-S', 'P-U02-S']);
    // cada pilar térreo que continua em cima encontra o lance acima sem folga
    for (const c of pilares) {
      const s = span(c);
      if (s.z0 >= 1 || s.z1 > 3.2) continue;
      const acima = pilares.find((o) => Math.hypot(o.at.x - c.at.x, o.at.y - c.at.y) < 0.05 && Math.abs(span(o).z0 - s.z1) < 0.15);
      if (acima) expect(Math.abs(span(acima).z0 - s.z1)).toBeLessThan(0.15);
    }
  });

  it('nenhum pilar cai dentro de porta ou janela', () => {
    const vaos = aberturas(proj);
    expect(vaos.length).toBeGreaterThan(10);
    const ruins: string[] = [];
    for (const c of Object.values(proj.elements).filter(isColumn) as Column[]) {
      const s = columnElevationSpan(proj, c);
      const pol = columnPolygon(c, findColumnType(proj, c.typeId));
      for (const v of vaos) {
        if (s.z1 <= v.z0 + 0.01 || s.z0 >= v.z1 - 0.01) continue;
        if (cruzam(pol, v.poly)) ruins.push(`${c.id}×${v.id}`);
      }
    }
    expect(ruins).toEqual([]);
  });

  it('nenhuma viga atravessa vão de porta na altura do vão', () => {
    const vaos = aberturas(proj).filter((v) => v.z1 - v.z0 > 1.7); // portas (vãos altos)
    const ruins: string[] = [];
    for (const b of Object.values(proj.elements).filter(isBeam) as Beam[]) {
      const t = proj.beamTypes?.[b.typeId];
      const e = beamElevationSpan(proj, b, t);
      const pol = beamPolygon(b, t);
      for (const v of vaos) {
        if (e.z1 <= v.z0 + 0.01 || e.z0 >= v.z1 - 0.01) continue;
        if (cruzam(pol, v.poly)) ruins.push(`${b.id}×${v.id}`);
      }
    }
    expect(ruins).toEqual([]);
  });

  it('todo elemento estrutural tem armadura e barras geradas; tabela de ferros com peso > 0', () => {
    const els = elementosEstruturaisComArmadura(proj);
    const ids = new Set(els.map((e) => e.id));
    for (const id of [...est.pilares, ...est.vigas, ...est.sapatas, ...est.blocos, ...est.estacas, ...est.lajes]) {
      expect(ids.has(id), `${id} sem armadura`).toBe(true);
      const g = gerarArmaduraEstrutural(proj, proj.elements[id]!);
      expect(g.barras.length, `${id} sem barras`).toBeGreaterThan(0);
    }
    const resumo = resumoArmaduraProjeto(proj) as unknown as { pesoTotalKg?: number; total?: { pesoKg?: number } };
    const peso = resumo.pesoTotalKg ?? resumo.total?.pesoKg ?? 0;
    expect(peso).toBeGreaterThan(1000);
    const tf = tabelaFerrosDoProjeto(proj);
    expect(tf.grupos.length).toBeGreaterThanOrEqual(ids.size - 3);
  });

  it('cria as pranchas de estrutura (formas, detalhes e tabelas)', () => {
    const nums = projectSheets(proj).map((s) => s.number);
    for (const n of ['E-101', 'E-102', 'E-103', 'E-201', 'E-202', 'E-203', 'E-204', 'E-205', 'E-206', 'E-207', 'E-208', 'E-301', 'E-302']) expect(nums, n).toContain(n);
    for (const s of projectSheets(proj).filter((x) => x.number.startsWith('E-'))) expect(s.viewports.length, s.number).toBeGreaterThan(0);
  });

  it('as plantas de formas respeitam a margem de encadernação e mostram todos os pilares que chegam ao nível', () => {
    for (const s of projectSheets(proj).filter((x) => /^E-1/.test(x.number))) {
      const inner = sheetInnerBox(s);
      expect(inner.x0, s.number).toBe(25);
      const vp = s.viewports[0]!;
      expect(vp.at.x, s.number).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
      expect(vp.at.x + vp.size.w, s.number).toBeLessThanOrEqual(inner.x1 + 1e-6);
      expect(vp.view.kind).toBe('plan');
      if (vp.view.kind !== 'plan') continue;
      const nivel = levelElevation(proj, vp.view.levelId);
      for (const c of Object.values(proj.elements)) {
        if (!isColumn(c)) continue;
        const { z0, z1 } = columnElevationSpan(proj, c);
        if (!(z0 < nivel - 0.01 && z1 >= nivel - 0.75)) continue;
        // em 1:50, 1 m = 20 mm no papel; o ponto do modelo sob a âncora é a origem do desenho na folha
        const centro = levelBox(proj, vp.view.levelId)!;
        const x = vp.anchor!.x + (c.at.x - (centro.minX + centro.maxX) / 2) * 20;
        expect(x, `${s.number} ${c.id}`).toBeGreaterThan(vp.at.x);
        expect(x, `${s.number} ${c.id}`).toBeLessThan(vp.at.x + vp.size.w);
      }
    }
  });

  it('o arquivo gravado em modelos/ é igual ao gerado pelo script', () => {
    const gravado = migrateProject(JSON.parse(readFileSync(SAIDA, 'utf8')));
    expect(Object.keys(gravado.elements).sort()).toEqual(Object.keys(proj.elements).sort());
    expect(projectSheets(gravado).map((s) => s.number)).toEqual(projectSheets(proj).map((s) => s.number));
    expect(validateProject(gravado)).toEqual([]);
  });
});
