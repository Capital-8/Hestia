import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  estatisticasCacheArmadura,
  limparEstatisticasCacheArmadura,
  makeBeam,
  makeColumn,
  makeFooting,
  makeLevel,
  migrateProject,
  ProjectStore,
  type ArmaduraDef,
  type Element,
  type Project,
} from '@hestia/model';
import { larguraTextoMm } from './estilo.ts';
import { detalharPilar } from './pilar.ts';
import { arranquesDoPilar, fundacaoDoPilar } from './pilarArranque.ts';
import { pilhaDoPilar } from './pilarPilha.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto) as Project;

interface Caixa { x0: number; y0: number; x1: number; y1: number }
const caixaDoLabel = (d: DesenhoDetalhe, l: DesenhoDetalhe['lista']['labels'][number]): Caixa => {
  const fontMm = l.papel?.fontMm ?? 2.5;
  const escala = l.papel?.escala ?? d.escala ?? 50;
  const k = escala / 1000;
  const lw = larguraTextoMm(l.text, fontMm) * k;
  const lh = fontMm * 0.8 * k * Math.max(1, l.text.split('\n').length);
  if (Math.abs((l.rotation ?? 0) - 90) < 1e-6) return { x0: l.at.x - lh / 2, x1: l.at.x + lh / 2, y0: l.at.y - lw / 2, y1: l.at.y + lw / 2 };
  const x0 = l.center ? l.at.x - lw / 2 : l.at.x;
  return { x0, x1: x0 + lw, y0: l.at.y, y1: l.at.y + lh };
};
const cruza = (a: Caixa, b: Caixa, folga = 0): boolean => a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;

function conferirVistasColuna(
  project: Project,
  id: string,
  esperado: {
    h: { n: number; x0: number; x1: number; y0: number; y1: number; colX0: number; colX1: number };
    b: { n: number; x0: number; x1: number; y0: number; y1: number; colX0: number; colX1: number };
    chamada: string;
  },
): void {
  const d = detalharPilar(project, id, PT);
  const pilha = pilhaDoPilar(project, project.elements[id] as never);
  const zBase = pilha[0]!.z0;
  const fund = fundacaoDoPilar(project, pilha[0]!.coluna, zBase)!;
  expect(fund, id).toBeTruthy();
  for (const [vid, e, v] of [['vista-H', esperado.h, 'h'], ['vista-B', esperado.b, 'b']] as const) {
    const des = d.desenhos.find((x) => x.id === vid)!;
    const strokes = des.lista.strokes.filter((s) => s.role === 'barra-arranque');
    expect(strokes.length, `${id} ${vid} quantidade`).toBe(e.n);
    const xs = strokes.flatMap((s) => s.pts.map((q) => q.x));
    const ys = strokes.flatMap((s) => s.pts.map((q) => q.y));
    expect(Math.min(...xs), `${id} ${vid} x0`).toBeCloseTo(e.x0, 3);
    expect(Math.max(...xs), `${id} ${vid} x1`).toBeCloseTo(e.x1, 3);
    expect(Math.min(...ys), `${id} ${vid} y0`).toBeCloseTo(e.y0, 3);
    expect(Math.max(...ys), `${id} ${vid} y1`).toBeCloseTo(e.y1, 3);
    const f = v === 'h' ? fund.u : fund.v;
    for (const s of strokes) {
      expect(s.color, `${id} ${vid} cor Arranque`).toBe('#b4452a');
      for (const q of s.pts) {
        const noPilar = q.x >= e.colX0 - 1e-6 && q.x <= e.colX1 + 1e-6 && q.y >= 0;
        const noApoio = q.x >= f[0] - 1e-6 && q.x <= f[1] + 1e-6 && q.y >= fund.z0 - 1e-6 && q.y <= fund.z1 + 1e-6;
        expect(noPilar || noApoio, `${id} ${vid} ponto fora do concreto (${q.x.toFixed(4)}, ${q.y.toFixed(4)})`).toBe(true);
      }
    }
    // A chamada do arranque já está na elevação ao lado: não se repete nas vistas H/B.
    expect(des.lista.labels.map((l) => l.text), `${id} ${vid} chamada repetida`).not.toContain(esperado.chamada);
    const labels = des.lista.labels.map((l) => ({ l, c: caixaDoLabel(des, l) }));
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        expect(cruza(labels[i]!.c, labels[j]!.c), `${id} ${vid} texto "${labels[i]!.l.text}" × "${labels[j]!.l.text}"`).toBe(false);
      }
    }
  }
  const lances = d.desenhos.find((x) => x.id === 'lances')!;
  expect(lances.lista.labels.some((l) => l.text === esperado.chamada), `${id} chamada na elevação`).toBe(true);
}

describe('pilar sobre viga/fundação: arranque nas vistas H e B (031 r2)', () => {
  it('P20/P21 (sobre viga) e P1 (sobre fundação): barras reais, cor Arranque, dentro do concreto e sem repetir chamada', () => {
    // P20/P21 recuados para y=5,1 e apoiados no nó: as 6 barras têm espera (antes só 2), com os pés abrindo nas duas
    // vigas. colX é a própria seção 20×40 do pilar (±0,10 em H e ±0,20 em B). Espera em L reto (sem desvio): seis peças
    // iguais numa posição só (antes 4 + 2); a que sobe um diâmetro para não cruzar ferro aparece com o topo 12,5 mm acima.
    conferirVistasColuna(vitrine, 'P-U01-S', {
      h: { n: 4, x0: -0.219, x1: 0.219, y0: -0.401, y1: 0.5, colX0: -0.1, colX1: 0.1 },
      b: { n: 3, x0: -0.156, x1: 0.296, y0: -0.401, y1: 0.5, colX0: -0.2, colX1: 0.2 },
      chamada: '6 N3 ø12,5 C=104 (V13)',
    });
    conferirVistasColuna(vitrine, 'P-U02-S', {
      h: { n: 5, x0: -0.219, x1: 0.063, y0: -0.401, y1: 0.525, colX0: -0.1, colX1: 0.1 },
      b: { n: 4, x0: -0.156, x1: 0.296, y0: -0.401, y1: 0.525, colX0: -0.2, colX1: 0.2 },
      chamada: '6 N3 ø12,5 C=104 (V12)',
    });
    conferirVistasColuna(vitrine, 'P-C01', {
      h: { n: 5, x0: -0.269, x1: 0.269, y0: -0.643, y1: 0.5, colX0: -0.15, colX1: 0.15 },
      b: { n: 3, x0: -0.267, x1: 0.267, y0: -0.643, y1: 0.5, colX0: -0.15, colX1: 0.15 },
      chamada: '8 N10 ø12,5 C=129 (B1)',
    });
  });

  it('todas as barras projetadas do pilar entram nas vistas (a projeção não inventa ponto fora do apoio/pilar)', () => {
    for (const id of ['P-U01-S', 'P-U02-S', 'P-C01']) {
      const col = vitrine.elements[id]!;
      const pilha = pilhaDoPilar(vitrine, col as never);
      const zBase = pilha[0]!.z0;
      const arr = arranquesDoPilar(vitrine, pilha[0]!.coluna, zBase);
      expect(arr.length, id).toBeGreaterThan(0);
      const d = detalharPilar(vitrine, id, PT);
      for (const vid of ['vista-H', 'vista-B'] as const) {
        const des = d.desenhos.find((x) => x.id === vid)!;
        const ys = des.lista.strokes.filter((s) => s.role === 'barra-arranque').flatMap((s) => s.pts.map((q) => q.y));
        const zs = arr.flatMap((a) => a.barras.flat()).map((q) => q.z);
        expect(Math.min(...ys), `${id} ${vid} pé`).toBeCloseTo(Math.min(...zs), 4);
        expect(Math.max(...ys), `${id} ${vid} topo`).toBeCloseTo(Math.max(...zs), 4);
      }
    }
  });
});

describe('fluidez das vistas H/B com arranque: cenário grande', () => {
  const LONG = (bitolaMm = 12.5): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, recobrimentoMm: 25, material: 'CA-50' });
  const ESTRIBO: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' };

  function cenarioGrande(n = 100): { store: ProjectStore; pilares: string[] } {
    const base = projetoEstrutural().project;
    const p = createEmptyProject('Fluidez vistas arranque');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })];
    p.columnTypes = {
      ...base.columnTypes,
      ct_c: {
        ...base.columnTypes!['ct_conc_20x40']!,
        id: 'ct_c',
        width: 0.2,
        depth: 0.4,
        shape: 'rect',
        recobrimentoMm: 25,
        armadura: [{ ...LONG(), quantidade: 6 }, ESTRIBO],
      } as never,
    };
    p.beamTypes = {
      ...base.beamTypes,
      bt_v: {
        ...base.beamTypes!['bt_conc_20x45']!,
        id: 'bt_v',
        width: 0.15,
        depth: 0.45,
        recobrimentoMm: 25,
        armadura: [
          { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2, ganchoInicio: 90, ganchoFim: 90, recobrimentoMm: 25, material: 'CA-50' },
          { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 3, ganchoInicio: 90, ganchoFim: 90, recobrimentoMm: 25, material: 'CA-50' },
          { ...ESTRIBO },
        ],
      } as never,
    };
    p.footingTypes = { ...base.footingTypes };
    const els: Record<string, Element> = {};
    let ordem = 1;
    els['viga'] = {
      ...makeBeam({ id: 'viga', typeId: 'bt_v', levelId: 'lv_0', a: { x: -2, y: 0 }, b: { x: n * 1.5 + 2, y: 0 }, zOffset: 3, marca: 'V1', estrutural: true }),
      order: ordem++,
    } as Element;
    const pilares: string[] = [];
    for (let i = 0; i < n; i++) {
      const id = `pb_${i}`;
      pilares.push(id);
      els[id] = { ...makeColumn({ id, typeId: 'ct_c', levelId: 'lv_1', at: { x: i * 1.5, y: 0 }, height: 3, marca: `PB${i + 1}` }), order: ordem++ } as Element;
    }
    for (let i = 0; i < n; i++) {
      const id = `pf_${i}`;
      const fid = `sf_${i}`;
      pilares.push(id);
      els[id] = { ...makeColumn({ id, typeId: 'ct_t1', levelId: 'lv_0', at: { x: i * 1.5, y: 20 }, height: 3, marca: `PF${i + 1}` }), order: ordem++ } as Element;
      els[fid] = { ...makeFooting({ id: fid, typeId: 'ft_s1', levelId: 'lv_0', at: { x: i * 1.5, y: 20 }, columnId: id, marca: `SF${i + 1}`, heightOffset: -0.5 }), order: ordem++ } as Element;
    }
    p.elements = els;
    return { store: new ProjectStore(p), pilares };
  }

  it('160 pilares (80 sobre viga e 80 sobre fundação): cache quente e editar/mover/inserir não recalcula os outros', () => {
    const { store, pilares } = cenarioGrande(80);
    expect(Object.keys(store.project.elements)).toHaveLength(241);
    const t0 = performance.now();
    const primeira = pilares.map((id) => detalharPilar(store.project, id, PT));
    const frio = performance.now() - t0;
    expect(primeira.every((d) => d.desenhos.some((x) => x.id === 'vista-H') && d.desenhos.some((x) => x.id === 'vista-B'))).toBe(true);
    // Os dois tipos de apoio aparecem nas vistas: viga e fundação.
    expect(primeira.some((d) => d.desenhos.find((x) => x.id === 'vista-H')!.lista.strokes.some((s) => s.role === 'barra-arranque'))).toBe(true);
    limparEstatisticasCacheArmadura();
    const t1 = performance.now();
    const segunda = pilares.map((id) => detalharPilar(store.project, id, PT));
    const quente = performance.now() - t1;
    for (let i = 0; i < pilares.length; i++) expect(segunda[i], pilares[i]).toBe(primeira[i]);
    expect(estatisticasCacheArmadura().calculos, 'segunda passada').toBe(0);

    let antes = pilares.map((id) => detalharPilar(store.project, id, PT));
    const edicoes: Array<{ cmd: object; max: number; mudamDetalhes: number }> = [
      { cmd: { type: 'transform', ids: [pilares[3]!], transform: { kind: 'translate', d: { x: 0.02, y: 0 } } }, max: 1, mudamDetalhes: 1 },
      { cmd: { type: 'updateElements', ids: [pilares[90]!], patch: { comments: 'editado' } }, max: 2, mudamDetalhes: 1 },
      { cmd: { type: 'addColumn', column: makeColumn({ id: 'pf_novo', typeId: 'ct_t1', levelId: 'lv_0', at: { x: 0.75, y: 20 }, height: 3, marca: 'PFX' }) }, max: 1, mudamDetalhes: 0 },
      { cmd: { type: 'deleteElements', ids: [pilares[5]!] }, max: 0, mudamDetalhes: 0 },
    ];
    for (const e of edicoes) {
      limparEstatisticasCacheArmadura();
      const dt0 = performance.now();
      store.exec(e.cmd as never);
      const atual = pilares.filter((id) => store.project.elements[id]).map((id) => detalharPilar(store.project, id, PT));
      const dt = performance.now() - dt0;
      expect(atual.every((d) => d.desenhos.length > 0), JSON.stringify(e.cmd)).toBe(true);
      if (atual.length === antes.length) {
        // Os detalhes que não mudaram continuam sendo o mesmo objeto em cache (só o editado é refeito).
        expect(atual.filter((d, i) => d !== antes[i]).length, JSON.stringify(e.cmd)).toBe(e.mudamDetalhes);
      }
      expect(estatisticasCacheArmadura().calculos, JSON.stringify(e.cmd)).toBeLessThanOrEqual(e.max);
      expect(dt, JSON.stringify(e.cmd)).toBeLessThan(1500);
      antes = atual;
    }
    expect(quente).toBeLessThan(200);
    expect(frio).toBeLessThan(20_000);
    // units-ok: diagnóstico de fluidez das vistas com arranque (ms)
    console.log(`[fluidez vistas arranque 160 pilares] frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(1)} ms, cálculos 0`);
  }, 60_000);
});
