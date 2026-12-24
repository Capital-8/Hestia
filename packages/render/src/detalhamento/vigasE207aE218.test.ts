import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento,
  columnElevationSpan,
  createEmptyProject,
  isBeam,
  isColumn,
  makeBeam,
  makeColumn,
  makeLevel,
  migrateProject,
  posicoesComBarrasDoElemento,
  ProjectStore,
  sheetInnerBox,
  type Beam,
  type Column,
  type Element,
  type Project,
} from '@hestia/model';
import { gruposDePecasIguais } from './iguais.ts';
import { marcasDeExibicao as marcas } from './marcas.ts';
import { detalharViga } from './viga.ts';
import { montarContextoViga } from './vigaContexto.ts';
import { apoiosDaViga } from './vigaDados.ts';

const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto.project ?? bruto) as Project;
const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const porMarca = (m: string): Beam => Object.values(vitrine.elements).find((e): e is Beam => !!e && isBeam(e) && e.marca === m)!;
const textos = (d: { lista: { labels: { text: string }[] } }): string[] => d.lista.labels.map((l) => l.text);
const viewX = (m: string): { sheet: string; x: number } => {
  const b = porMarca(m);
  for (const s of vitrine.sheets ?? []) {
    const v = s.viewports.find((vp) => vp.view.kind === 'armaduraDetail' && vp.view.elementId === b.id && vp.view.desenho === 'elevacao');
    if (v) return { sheet: s.number, x: v.at.x };
  }
  throw new Error(`sem elevação para ${m}`);
};

describe('folhas de vigas E-207 a E-218: itens 13 e 18 (pele)', () => {
  it('pele tem o número de barras que respeita c/20 e o texto da elevação bate com as barras', () => {
    for (const m of ['V19', 'V23', 'V24', 'V25', 'V27', 'V29', 'V30', 'V34', 'V42']) {
      const b = porMarca(m);
      const pele = barrasDoElemento(vitrine, b).filter((x) => x.papel === 'pele');
      expect(pele.length, m).toBe(4);
      for (const face of ['lateralA', 'lateralB'] as const) {
        const zs = pele.filter((x) => x.face === face).map((x) => x.pontos[0]![2]).sort((a, c) => a - c);
        expect(zs, `${m} ${face}`).toHaveLength(2);
        // Faixa útil + cantos: os dois níveis ficam a 1/3 da faixa (passo <= 20 cm).
        expect(zs[1]! - zs[0]!, `${m} ${face}`).toBeLessThanOrEqual(0.2 + 1e-9);
      }
      const e = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
      const ts = textos(e);
      expect(ts.some((t) => /^8 N\d+ ø6,3 c\/20/.test(t)), m).toBe(false);
      expect(ts.some((t) => /^4 N\d+ ø6,3 c\/20/.test(t)), m).toBe(true);
    }
  });
});

describe('folhas de vigas E-207 a E-218: itens 14 e 25 (apoios em vigas nas pontas)', () => {
  it('a elevação desenha e nomeia a viga que apoia cada ponta sem pilar', () => {
    const esperado: Record<string, string[]> = {
      V21: ['V15', 'V22'],
      V26: ['V23', 'V25'],
      V28: ['V10'],
      V39: ['V36', 'V38'],
      V40: ['V31', 'V35'],
      V41: ['V29'],
    };
    for (const [m, nomes] of Object.entries(esperado)) {
      const b = porMarca(m);
      const c = montarContextoViga(vitrine, b.id, PT)!;
      const deViga = [...c.apoios, ...c.intermediarios].filter((a) => (a.tipo ?? 'pilar') === 'viga').map((a) => a.nome);
      for (const n of nomes) expect(deViga, `${m} contexto`).toContain(n);
      const elev = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
      for (const n of nomes) expect(textos(elev), `${m} elevação`).toContain(n);
      const apoios = apoiosDaViga(vitrine, b, Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y));
      expect(apoios.some((a) => a.tipo === 'viga'), `${m} ponta`).toBe(true);
    }
  });
});

describe('folhas de vigas E-207 a E-218: itens 15 e 26 (corte A no meio do maior vão)', () => {
  it('V12, V13, V30 e V42 têm o corte A no maior vão, longe do pilar', () => {
    for (const m of ['V12', 'V13', 'V30', 'V42']) {
      const b = porMarca(m);
      const c = montarContextoViga(vitrine, b.id, PT)!;
      const maior = [...c.vaos].sort((a, d) => d.ate - d.de - (a.ate - a.de))[0]!;
      const centro = (maior.de + maior.ate) / 2;
      const a = c.cortes.find((x) => x.id === 'A')!;
      expect(a.s, m).toBeGreaterThan(maior.de + 0.3);
      expect(a.s, m).toBeLessThan(maior.ate - 0.3);
      expect(Math.abs(a.s - centro), m).toBeLessThan(0.15);
      // Não cai sobre o primeiro pilar nem o nome dele.
      expect(a.s, m).toBeGreaterThan(1.2);
    }
  });
});

describe('folhas de vigas E-207 a E-218: itens 16 e 28 (agrupamento x pilares)', () => {
  const assinaturaBarras = (b: Beam): string =>
    posicoesComBarrasDoElemento(vitrine, b)
      .map(({ posicao }) => `${posicao.papel}|${posicao.bitolaMm}|${posicao.quantidadeTotal}|${posicao.comprimentoUnitarioCm}`)
      .join(';');
  it('barras iguais nos pares/grupos citados, mas os apoios diferentes (largura/seção ou nível) separam os desenhos', () => {
    const iguais: string[][] = [['V4', 'V5', 'V6'], ['V29', 'V34', 'V35'], ['V32', 'V33'], ['V28', 'V41']];
    const g = gruposDePecasIguais(vitrine);
    for (const grupo of iguais) {
      const barras = grupo.map((m) => assinaturaBarras(porMarca(m)));
      for (let i = 1; i < barras.length; i++) expect(barras[i], grupo.join('=')).toBe(barras[0]);
      // Larguras dos apoios/níveis diferem entre as peças, então não viram um único desenho.
      const gruposDistintos = new Set(grupo.map((m) => g.porId.get(porMarca(m).id)));
      expect(gruposDistintos.size, grupo.join('=')).toBe(grupo.length);
    }
  });

  it('peças com mesma largura de apoio mas marcas de pilar diferentes continuam no mesmo desenho', () => {
    const p = createEmptyProject('Iguais');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    p.beamTypes!['bt_x'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_x' } as never;
    const els: Record<string, Element> = {};
    let o = 1;
    els.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }), order: o++ } as Element;
    els.c2 = { ...makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, height: 3, marca: 'P2' }), order: o++ } as Element;
    els.c3 = { ...makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 6 }, height: 3, marca: 'P3' }), order: o++ } as Element;
    els.c4 = { ...makeColumn({ id: 'c4', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 6 }, height: 3, marca: 'P4' }), order: o++ } as Element;
    els.v1 = { ...makeBeam({ id: 'v1', typeId: 'bt_x', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, zOffset: 3, marca: 'V1' }), order: o++ } as Element;
    els.v2 = { ...makeBeam({ id: 'v2', typeId: 'bt_x', levelId: 'lv_0', a: { x: 0, y: 6 }, b: { x: 4, y: 6 }, zOffset: 3, marca: 'V2' }), order: o++ } as Element;
    p.elements = els;
    expect(gruposDePecasIguais(p).porId.get('v1')?.ids).toEqual(['v1', 'v2']);
  });
});

describe('folhas de vigas E-207 a E-218: item 20 (apoios de todas as peças iguais)', () => {
  it('V23=V24=V25 agrupa as três e escreve P14, P15 e P16 no apoio', () => {
    const g = gruposDePecasIguais(vitrine);
    expect(g.porId.get(porMarca('V23').id)?.ids).toEqual([porMarca('V23').id, porMarca('V24').id, porMarca('V25').id]);
    for (const m of ['V23', 'V24', 'V25']) {
      const b = porMarca(m);
      const c = montarContextoViga(vitrine, b.id, PT)!;
      expect(c.apoios.some((a) => a.nome === 'P14, P15, P16'), m).toBe(true);
      const elev = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
      expect(textos(elev), m).toContain('P14, P15, P16');
    }
  });
});

describe('folhas de vigas E-207 a E-218: item 21 (barra de cima do balanço no vão vizinho)', () => {
  it('em V23 e V25 a barra superior atravessa o pilar (s<0) pelo comprimento editável; V24 não tem viga alinhada', () => {
    for (const m of ['V23', 'V25']) {
      const b = porMarca(m);
      const sup = barrasDoElemento(vitrine, b).filter((x) => x.papel === 'longitudinal' && x.face === 'superior');
      expect(sup.length, m).toBeGreaterThan(0);
      const L = Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y);
      const ux = (b.b.x - b.a.x) / L;
      const uy = (b.b.y - b.a.y) / L;
      for (const x of sup) {
        const ss = x.pontos.map((q) => (q[0] - b.a.x) * ux + (q[1] - b.a.y) * uy);
        expect(Math.min(...ss), m).toBeLessThan(-0.5);
      }
      const c = montarContextoViga(vitrine, b.id, PT)!;
      const linhasSup = c.linhas.filter((l) => l.face === 'sup' && l.posicao.papel === 'longitudinal');
      expect(linhasSup.every((l) => l.sMin < -0.5), m).toBe(true);
      const arm = b.armadura ?? vitrine.beamTypes![b.typeId]!.armadura ?? [];
      const ext = Math.max(...arm.map((r) => r.inicioAlemApoioM ?? 0));
      expect(ext, m).toBe(0.6);
      expect(Math.min(...linhasSup.map((l) => l.sMin)), m).toBeCloseTo(-ext, 6);
    }
    const v24 = porMarca('V24');
    for (const x of barrasDoElemento(vitrine, v24).filter((q) => q.papel === 'longitudinal' && q.face === 'superior')) {
      expect(Math.min(...x.pontos.map((q) => q[0]))).toBeGreaterThanOrEqual(0);
    }
    // No eixo x=4,95 abaixo de y=22 não há viga alinhada à V24.
    const alinhada = Object.values(vitrine.elements).filter(
      (e): e is Beam => e.id !== v24.id && !!e && isBeam(e) && e.levelId === v24.levelId && Math.abs(e.a.x - 4.95) < 0.15 && Math.abs(e.b.x - 4.95) < 0.15,
    );
    expect(alinhada).toEqual([]);
  });
});

describe('folhas de vigas E-207 a E-218: item 23 (um nome só por prumada)', () => {
  it('o mesmo pilar tem a mesma marca em todos os lances e a planta, o detalhe da viga e o do pilar concordam', () => {
    for (const c of Object.values(vitrine.elements).filter((e): e is Column => !!e && isColumn(e))) {
      const base = Object.values(vitrine.elements).find(
        (o): o is Column => !!o && isColumn(o) && columnElevationSpan(vitrine, o).z0 < columnElevationSpan(vitrine, c).z0 - 0.01 && Math.hypot(o.at.x - c.at.x, o.at.y - c.at.y) < 0.05,
      );
      if (base) expect(c.marca, c.id).toBe(base.marca);
    }
    const nomeDaColuna = new Map<string, string>();
    for (const c of Object.values(vitrine.elements).filter((e): e is Column => !!e && isColumn(e))) {
      nomeDaColuna.set(`${Math.round(c.at.x * 100)}|${Math.round(c.at.y * 100)}`, c.marca!);
    }
    for (const b of Object.values(vitrine.elements).filter((e): e is Beam => !!e && isBeam(e))) {
      const c = montarContextoViga(vitrine, b.id, PT)!;
      for (const a of [...c.apoios, ...c.intermediarios]) {
        if ((a.tipo ?? 'pilar') !== 'pilar') continue;
        const nomes = a.nome.split(',').map((x) => x.trim());
        for (const n of nomes) expect(Object.values(vitrine.elements).some((e) => !!e && isColumn(e) && e.marca === n), `${b.marca} ${n}`).toBe(true);
      }
      if (b.id === 'V-R03') expect(c.apoios.map((a) => a.nome)).toEqual(['P5', 'P9']);
      if (b.id === 'V-R03') expect(c.intermediarios.map((a) => a.nome)).toEqual(['P6', 'P7', 'P8']);
    }
    // A planta de formas usa a mesma marca do detalhe (host da etiqueta é o pilar de baixo, marca P1).
    const tags = (vitrine.planViews ?? []).flatMap((pv) => pv.annotations?.tags ?? []);
    expect(tags.some((t) => t.property === 'mark' && t.hostId === 'P-C01')).toBe(true);
    expect(vitrine.elements['P-C01'] && (vitrine.elements['P-C01'] as Column).marca).toBe('P1');
    expect(vitrine.elements['P-C01-S'] && (vitrine.elements['P-C01-S'] as Column).marca).toBe('P1');
  });

  it('a numeração automática agrupa lances na mesma prumada e não mexe em marcas digitadas', () => {
    const p = createEmptyProject('Prumada');
    p.levels = [
      makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }),
      makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 }),
    ];
    const s = new ProjectStore(p);
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'a0', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P9' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'a1', typeId: 'ct_conc_20x40', levelId: 'lv_1', at: { x: 0, y: 0 }, height: 3 }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'b0', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, height: 3 }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'b1', typeId: 'ct_conc_20x40', levelId: 'lv_1', at: { x: 4, y: 0 }, height: 3 }) });
    const mapa = marcas(s.project);
    expect(mapa.get('a0')).toBe('P9');
    expect(mapa.get('b0')).toBe(mapa.get('b1'));
    expect(mapa.get('b0')).not.toBe('P9');
  });
});

describe('folhas de vigas E-207 a E-218: item 24 (gancho da ponta desenhado na elevação)', () => {
  it('V31, V32 e V33: as peças emendadas com gancho de 15 cm têm perna e o traço vertical do gancho na elevação', () => {
    for (const m of ['V31', 'V32', 'V33']) {
      const b = porMarca(m);
      const c = montarContextoViga(vitrine, b.id, PT)!;
      const comGancho = c.linhas.filter((l) => (l.barraProj.barra.ganchos?.length ?? 0) > 0 && l.posicao.papel === 'longitudinal');
      expect(comGancho.length, m).toBeGreaterThan(0);
      expect(comGancho.every((l) => l.perna0 > 0 || l.perna1 > 0), m).toBe(true);
      const elev = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
      const ganchosDesenhados = elev.lista.strokes.filter((s) => {
        if (s.role !== 'barra' && s.role !== 'barra-interna' && s.role !== 'barra-negativa') return false;
        for (let i = 0; i + 1 < s.pts.length; i++) {
          const a = s.pts[i]!;
          const d = s.pts[i + 1]!;
          if (Math.abs(a.x - d.x) < 1e-9 && Math.abs(Math.abs(a.y - d.y) - 0.15) < 0.005) return true;
        }
        return false;
      });
      expect(ganchosDesenhados.length, m).toBeGreaterThan(0);
      // O detalhe de dobramento continua cotando 15 cm.
      const forma = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.tipo === 'forma');
      expect(forma).toBeDefined();
      expect(forma!.lista.labels.some((l) => l.text === '15')).toBe(true);
    }
  });
});

describe('folhas de vigas E-207 a E-218: itens 17, 22 e 27 (folhas alinhadas à esquerda e ocupadas)', () => {
  it('as vigas ficam em folhas com mais de metade ocupada, sem bloco empurrado ao meio com vazio à esquerda', () => {
    const vigas = Object.values(vitrine.elements).filter((e): e is Beam => !!e && isBeam(e));
    const sheets = (vitrine.sheets ?? []).filter((s) => s.viewports.some((v) => v.view.kind === 'armaduraDetail' && vigas.some((b) => v.view.kind === 'armaduraDetail' && b.id === v.view.elementId)));
    for (const s of sheets) {
      const inner = sheetInnerBox(s);
      const area = s.viewports.reduce((a, v) => a + v.size.w * v.size.h, 0);
      expect(area / ((inner.x1 - inner.x0) * (inner.y1 - inner.y0)), s.number).toBeGreaterThan(0.45);
      const minX = Math.min(...s.viewports.map((v) => v.at.x));
      expect(minX, s.number).toBeLessThanOrEqual(inner.x0 + 0.01);
    }
    for (const m of ['V34', 'V39', 'V42']) {
      const b = porMarca(m);
      const sh = (vitrine.sheets ?? []).find((s) => s.viewports.some((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === b.id && v.view.desenho === 'elevacao'))!;
      const vp = sh.viewports.find((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === b.id && v.view.desenho === 'elevacao')!;
      const inner = sheetInnerBox(sh);
      const y0 = vp.at.y;
      const y1 = vp.at.y + vp.size.h;
      const encostado = sh.viewports.some((o) => {
        if (o.id === vp.id) return false;
        const ox1 = o.at.x + o.size.w;
        return o.at.y < y1 - 0.01 && o.at.y + o.size.h > y0 + 0.01 && ox1 <= vp.at.x + 0.01 && vp.at.x - ox1 <= 16 + 0.01;
      });
      expect(vp.at.x <= inner.x0 + 0.01 || encostado, m).toBe(true);
    }
    // E-209 (Térreo), E-213 (Superior) e a última folha da Cobertura não ficam com metade vazia.
    for (const n of ['E-209', 'E-213', 'E-215', 'E-216', 'E-217']) {
      const s = (vitrine.sheets ?? []).find((x) => x.number === n);
      if (!s) continue;
      const inner = sheetInnerBox(s);
      const area = s.viewports.reduce((a, v) => a + v.size.w * v.size.h, 0);
      expect(area / ((inner.x1 - inner.x0) * (inner.y1 - inner.y0)), n).toBeGreaterThan(0.5);
    }
    expect(viewX('V34').x).toBeLessThan(100);
    expect(viewX('V42').x).toBeLessThan(100);
  });
});
