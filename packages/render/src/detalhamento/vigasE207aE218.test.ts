import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento,
  beamElevationSpan,
  columnElevationSpan,
  createEmptyProject,
  findBeamType,
  isBeam,
  isColumn,
  isFooting,
  isSlab,
  makeBeam,
  makeColumn,
  makeLevel,
  migrateProject,
  posicoesComBarrasDoElemento,
  ProjectStore,
  projectSheets,
  sheetInnerBox,
  type Beam,
  type Column,
  type Element,
  type Project,
} from '@hestia/model';
import { desenhosDaVista } from './composicaoPrancha.ts';
import { gruposDePecasIguais } from './iguais.ts';
import { marcasDeExibicao as marcas } from './marcas.ts';
import { larguraTextoMm } from './estilo.ts';
import { scheduleTableContent } from '../sheet/scheduleTables.ts';
import { detalharViga } from './viga.ts';
import { montarContextoViga } from './vigaContexto.ts';
import { apoiosDaViga } from './vigaDados.ts';
import type { DesenhoDetalhe } from './tipos.ts';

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
  it('V23=V25 agrupa as duas, V24 fica separada e o apoio mostra os nomes do grupo', () => {
    const g = gruposDePecasIguais(vitrine);
    expect(g.porId.get(porMarca('V23').id)?.ids).toEqual([porMarca('V23').id, porMarca('V25').id]);
    expect(g.porId.get(porMarca('V24').id)?.ids).toEqual([porMarca('V24').id]);
    for (const m of ['V23', 'V25']) {
      const b = porMarca(m);
      const c = montarContextoViga(vitrine, b.id, PT)!;
      expect(c.apoios.some((a) => a.nome === 'P14, P16'), m).toBe(true);
      const elev = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
      expect(textos(elev), m).toContain('P14, P16');
    }
    const v24 = montarContextoViga(vitrine, porMarca('V24').id, PT)!;
    expect(v24.apoios.map((a) => a.nome)).toEqual(['P15']);
    expect(textos(detalharViga(vitrine, porMarca('V24').id, PT).desenhos.find((d) => d.id === 'elevacao')!)).toContain('P15');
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
    for (const n of ['E-208', 'E-212', 'E-214', 'E-215', 'E-216']) {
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

// ------------------------------------------------------------------------------------------------ correções das folhas de vigas
interface CaixaTeste { x0: number; y0: number; x1: number; y1: number }
const caixaDoLabel = (d: DesenhoDetalhe, l: DesenhoDetalhe['lista']['labels'][number]): CaixaTeste => {
  const fontMm = l.papel?.fontMm ?? 2.5;
  const escala = l.papel?.escala ?? d.escala ?? 50;
  const k = escala / 1000;
  const lw = larguraTextoMm(l.text, fontMm) * k;
  const lh = fontMm * 0.8 * k * Math.max(1, l.text.split('\n').length);
  if (Math.abs((l.rotation ?? 0) - 90) < 1e-6) return { x0: l.at.x - lh / 2, x1: l.at.x + lh / 2, y0: l.at.y - lw / 2, y1: l.at.y + lw / 2 };
  const x0 = l.center ? l.at.x - lw / 2 : l.at.x;
  return { x0, x1: x0 + lw, y0: l.at.y, y1: l.at.y + lh };
};
const cruzaCaixa = (a: CaixaTeste, b: CaixaTeste, folga = 0): boolean => a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;
const segCruzaCaixa = (a: { x: number; y: number }, b: { x: number; y: number }, c: CaixaTeste, folga = 0): boolean => {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [pp, qq] of [[-dx, a.x - (c.x0 - folga)], [dx, c.x1 + folga - a.x], [-dy, a.y - (c.y0 - folga)], [dy, c.y1 + folga - a.y]] as const) {
    if (Math.abs(pp) < 1e-12) {
      if (qq < 0) return false;
      continue;
    }
    const t = qq / pp;
    if (pp < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
};

const assinaturaPosicoes = (p: Project, id: string): string[] =>
  posicoesComBarrasDoElemento(p, id)
    .map(({ posicao, barra }) => JSON.stringify({
      posicao: posicao.posicao,
      papel: posicao.papel,
      face: barra?.face ?? null,
      bitola: posicao.bitolaMm,
      quantidade: posicao.quantidade,
      quantidadeTotal: posicao.quantidadeTotal,
      comprimento: posicao.comprimentoUnitarioCm,
      forma: posicao.forma.codigo,
      trechos: posicao.forma.cotasMm,
    }))
    .sort();

const assinaturaBarras = (p: Project, id: string): string[] =>
  barrasDoElemento(p, id)
    .map((b) => JSON.stringify([
      b.papel,
      b.face ?? null,
      b.bitolaMm,
      b.camada ?? 0,
      Number(b.comprimentoM.toFixed(3)),
      (b.ganchos ?? []).map((g) => [g.anguloGraus, Number(g.comprimentoRetoM.toFixed(3)), Number(g.raioDobraM.toFixed(3))]),
    ]))
    .sort();

describe('correções das folhas de vigas: item 1 (peças iguais só com todas as barras iguais)', () => {
  it('em todos os grupos de vigas, pilares, sapatas e lajes dos modelos de exemplo as barras geradas são iguais', () => {
    const dir = new URL('../../../../modelos/', import.meta.url);
    const arquivos = readdirSync(dir).filter((f) => f.endsWith('.hestia.json'));
    expect(arquivos.length).toBeGreaterThanOrEqual(2);
    for (const arquivo of arquivos) {
      const p = migrateProject(JSON.parse(readFileSync(new URL(arquivo, dir), 'utf8'))) as Project;
      const g = gruposDePecasIguais(p);
      for (const grupo of g.lista) {
        if (grupo.ids.length < 2) continue;
        const membros = grupo.ids
          .map((id) => p.elements[id])
          .filter((e): e is Element => !!e && (isBeam(e) || isColumn(e) || isFooting(e) || isSlab(e)));
        if (membros.length < 2) continue;
        const base = membros[0]!;
        const posBase = assinaturaPosicoes(p, base.id);
        const barrasBase = assinaturaBarras(p, base.id);
        for (const outro of membros.slice(1)) {
          expect(assinaturaPosicoes(p, outro.id), `${arquivo} ${grupo.marcas.join('=')}`).toEqual(posBase);
          expect(assinaturaBarras(p, outro.id), `${arquivo} ${grupo.marcas.join('=')} barras geradas`).toEqual(barrasBase);
        }
      }
    }
  });
});

describe('correções das folhas de vigas: item 2 (viga vizinha alinhada)', () => {
  it('V23 e V25 desenham o trecho de V17/V19 com interrupção, nome, cota da entrada e barras/ganchos dentro do concreto com cobrimento', () => {
    for (const [m, vizNome] of [['V23', 'V17'], ['V25', 'V19']] as const) {
      const b = porMarca(m);
      const c = montarContextoViga(vitrine, b.id, PT)!;
      const viz = c.vizinhos.find((v) => v.lado === 'inicio');
      expect(viz, `${m} vizinho ${vizNome}`).toBeDefined();
      expect(viz!.nome, `${m} vizinho`).toBe('V17, V19');
      expect(viz!.lado).toBe('inicio');
      const minS = Math.min(...c.linhas.map((l) => l.sMin));
      expect(minS, m).toBeLessThan(-0.5);
      expect(viz!.deM, `${m} interrupção cobre a ponta`).toBeLessThanOrEqual(minS);
      expect(viz!.ateM, `${m} trecho vizinho chega ao apoio`).toBeGreaterThanOrEqual(-1e-6);
      const elev = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
      expect(textos(elev), m).toContain('V17, V19');
      expect(textos(elev), `${m} cota da entrada`).toContain('45');
      const corConcreto = elev.lista.fills[0]!.color;
      const pontosFill = (f: DesenhoDetalhe['lista']['fills'][number]): { x: number; y: number }[] => f.polygons[0]?.[0] ?? [];
      const temVizinho = elev.lista.fills.some((f) => {
        if (f.color !== corConcreto) return false;
        const pts = pontosFill(f);
        if (pts.length !== 4) return false;
        const xs = pts.map((q) => q.x);
        const ys = pts.map((q) => q.y);
        return Math.min(...xs) <= viz!.deM + 1e-6 && Math.max(...xs) >= viz!.ateM - 1e-6
          && Math.abs(Math.min(...ys) - viz!.fundoM) < 1e-6 && Math.abs(Math.max(...ys) - (viz!.fundoM + viz!.alturaM)) < 1e-6;
      });
      expect(temVizinho, `${m} concreto da viga vizinha`).toBe(true);
      const temInterrupcao = elev.lista.strokes.some((s) => {
        if (s.role !== 'contorno-concreto' || s.pts.length !== 6) return false;
        const xs = s.pts.map((q) => q.x);
        const ys = s.pts.map((q) => q.y);
        return Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - viz!.deM) < 0.01
          && Math.min(...ys) <= viz!.fundoM + 1e-6 && Math.max(...ys) >= viz!.fundoM + viz!.alturaM - 1e-6;
      });
      expect(temInterrupcao, `${m} linha de interrupção`).toBe(true);
      // Topo da viga vizinha igual ao desta, e a barra e o gancho que entram nela ficam dentro do concreto com cobrimento.
      const vizBeam = porMarca(vizNome);
      const spB = beamElevationSpan(vitrine, b, findBeamType(vitrine, b.typeId));
      const spV = beamElevationSpan(vitrine, vizBeam, findBeamType(vitrine, vizBeam.typeId));
      expect(spV.z1, `${m} topo do vizinho`).toBeCloseTo(spB.z1, 6);
      const dx = b.b.x - b.a.x;
      const dy = b.b.y - b.a.y;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      const dxv = vizBeam.b.x - vizBeam.a.x;
      const dyv = vizBeam.b.y - vizBeam.a.y;
      const lenv = Math.hypot(dxv, dyv);
      const uxv = dxv / lenv;
      const uyv = dyv / lenv;
      let conferidos = 0;
      for (const barra of barrasDoElemento(vitrine, b)) {
        if (barra.papel === 'estribo' || barra.papel === 'estriboVertical') continue;
        const cover = (barra.recobrimentoMm ?? 25) / 1000;
        const rad = barra.raioM ?? barra.bitolaMm / 2000;
        const sDe = (pt: readonly [number, number, number]): number => (pt[0] - b.a.x) * ux + (pt[1] - b.a.y) * uy;
        const dentro = (pt: readonly [number, number, number]): void => {
          const x = pt[0] - vizBeam.a.x;
          const y = pt[1] - vizBeam.a.y;
          const along = x * uxv + y * uyv;
          const lateral = Math.abs(-x * uyv + y * uxv);
          const meiaLargura = findBeamType(vitrine, vizBeam.typeId).width / 2;
          expect(along, `${m} ${vizNome} comprimento`).toBeGreaterThanOrEqual(-1e-6);
          expect(along, `${m} ${vizNome} comprimento`).toBeLessThanOrEqual(lenv + 1e-6);
          expect(lateral, `${m} ${vizNome} cobrimento lateral`).toBeLessThanOrEqual(meiaLargura - cover - rad + 1e-6);
          expect(pt[2], `${m} ${vizNome} cobrimento inferior`).toBeGreaterThanOrEqual(spV.z0 + cover + rad - 1e-6);
          expect(pt[2], `${m} ${vizNome} cobrimento superior`).toBeLessThanOrEqual(spV.z1 - cover - rad + 1e-6);
          conferidos++;
        };
        for (let i = 0; i + 1 < barra.pontos.length; i++) {
          const a = barra.pontos[i]!;
          const bb = barra.pontos[i + 1]!;
          const sa = sDe(a);
          const sb = sDe(bb);
          if (sa <= 0 && sb <= 0) {
            dentro(a);
            dentro(bb);
          } else if (sa <= 0 && sb > 0) {
            dentro(a);
            const t = -sa / (sb - sa);
            dentro([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t]);
          } else if (sa > 0 && sb <= 0) {
            const t = -sa / (sb - sa);
            dentro([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t]);
            dentro(bb);
          }
        }
      }
      expect(conferidos, `${m} pontos no vizinho`).toBeGreaterThan(0);
    }
  });
});

describe('correções das folhas de vigas: item 3 (nome dos apoios sem cruzar marcas, cotas ou barras)', () => {
  it('em todas as elevações os nomes dos apoios não cruzam texto nem traço de corte, cota ou barra', () => {
    const vigas = Object.values(vitrine.elements).filter((e): e is Beam => !!e && isBeam(e));
    for (const b of vigas) {
      const c = montarContextoViga(vitrine, b.id, PT)!;
      const nomes = new Set([...c.apoios, ...c.intermediarios].map((a) => a.nome).filter((n) => n.length > 0));
      if (nomes.size === 0) continue;
      const elev = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
      const labels = elev.lista.labels.map((l) => ({ l, c: caixaDoLabel(elev, l) }));
      for (const { l, c: box } of labels) {
        if (!nomes.has(l.text)) continue;
        for (const outro of labels) {
          if (outro.l === l) continue;
          expect(cruzaCaixa(box, outro.c), `${b.marca} ${l.text} × texto ${outro.l.text}`).toBe(false);
        }
        for (const s of elev.lista.strokes) {
          if (s.pts.length < 2) continue;
          const arestas = s.closed ? s.pts.length : s.pts.length - 1;
          for (let i = 0; i < arestas; i++) {
            expect(segCruzaCaixa(s.pts[i]!, s.pts[(i + 1) % s.pts.length]!, box), `${b.marca} ${l.text} × ${s.role}`).toBe(false);
          }
        }
      }
    }
  });
});

describe('correções das folhas de vigas: item 4 (seção real da viga que apoia)', () => {
  it('V21 e V26 desenham retângulo preenchido e contorno fino com largura e altura reais do apoio em viga', () => {
    for (const m of ['V21', 'V26']) {
      const b = porMarca(m);
      const c = montarContextoViga(vitrine, b.id, PT)!;
      const apoiosViga = [...c.apoios, ...c.intermediarios].filter((a) => (a.tipo ?? 'pilar') === 'viga');
      expect(apoiosViga.length, m).toBeGreaterThan(0);
      const elev = detalharViga(vitrine, b.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
      const corConcreto = elev.lista.fills[0]!.color;
      const retangulos = elev.lista.strokes.filter((s) => s.closed && s.role === 'contorno-concreto' && s.pts.length === 4);
      for (const a of apoiosViga) {
        const x0 = a.s - a.larguraM / 2;
        const x1 = a.s + a.larguraM / 2;
        const y0 = a.fundoM ?? 0;
        const y1 = y0 + (a.alturaM ?? c.q.altura);
        const confere = (pts: readonly { x: number; y: number }[]): boolean => {
          const xs = pts.map((q) => q.x);
          const ys = pts.map((q) => q.y);
          return Math.abs(Math.min(...xs) - x0) < 1e-6 && Math.abs(Math.max(...xs) - x1) < 1e-6
            && Math.abs(Math.min(...ys) - y0) < 1e-6 && Math.abs(Math.max(...ys) - y1) < 1e-6;
        };
        const fill = elev.lista.fills.some((f) => f.color === corConcreto && f.polygons[0]?.[0]?.length === 4 && confere(f.polygons[0]![0]!));
        expect(fill, `${m} ${a.nome} preenchimento`).toBe(true);
        expect(retangulos.some((s) => confere(s.pts)), `${m} ${a.nome} contorno`).toBe(true);
      }
      expect(retangulos.length, `${m} retângulos de apoio`).toBe(apoiosViga.length);
    }
  });
});

describe('correções das folhas de vigas: item 5 (cortes só quando a seção muda)', () => {
  it('V19, V23, V24 e V25 têm um corte A só; V17 mantém A, B, C em ordem no desenho e na folha', () => {
    for (const m of ['V19', 'V23', 'V24', 'V25']) {
      const b = porMarca(m);
      const c = montarContextoViga(vitrine, b.id, PT)!;
      expect(c.cortes.map((x) => x.id), m).toEqual(['A']);
      expect(detalharViga(vitrine, b.id, PT).desenhos.filter((d) => /^corte-/.test(d.id)).map((d) => d.id), m).toEqual(['corte-A']);
    }
    const v17 = porMarca('V17');
    const c17 = montarContextoViga(vitrine, v17.id, PT)!;
    expect(c17.cortes.map((x) => x.id)).toEqual(['A', 'B', 'C']);
    expect(detalharViga(vitrine, v17.id, PT).desenhos.filter((d) => /^corte-/.test(d.id)).map((d) => d.id)).toEqual(['corte-A', 'corte-B', 'corte-C']);
    const sheet = projectSheets(vitrine).find((s) => s.viewports.some((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === v17.id && v.view.desenho === 'corte-A'))!;
    const cortes = sheet.viewports
      .filter((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === v17.id && /^corte-/.test(v.view.desenho ?? ''))
      .sort((a, b) => a.at.x - b.at.x);
    expect(cortes.map((v) => (v.view.kind === 'armaduraDetail' ? v.view.desenho : ''))).toEqual(['corte-A', 'corte-B', 'corte-C']);
  });
});

describe('correções das folhas de vigas: item 6 (resumo de aço x tabelas das folhas)', () => {
  const numero = (s: string): number => Number(s.replace(/\./g, '').replace(',', '.'));
  it('em cada pavimento a soma das tabelas de ferros das vigas nas folhas bate com o resumo de aço, por bitola', () => {
    const levels = [...new Set(Object.values(vitrine.elements).filter((e): e is Beam => !!e && isBeam(e)).map((b) => b.levelId))];
    for (const levelId of levels) {
      const vigas = Object.values(vitrine.elements).filter((e): e is Beam => !!e && isBeam(e) && e.levelId === levelId);
      const ids = new Set(vigas.map((b) => b.id));
      const resumo = projectSheets(vitrine)
        .flatMap((s) => s.viewports)
        .map((v) => v.view)
        .find((v): v is Extract<typeof v, { kind: 'scheduleTable' }> => v.kind === 'scheduleTable' && v.table === 'resumoAco' && (v.elementoIds?.length ?? 0) > 0 && v.elementoIds!.every((id) => ids.has(id)));
      expect(resumo, `resumo ${levelId}`).toBeDefined();
      const content = scheduleTableContent(vitrine, resumo!, 'pt');
      const doResumo = new Map<string, { m: number; kg: number }>();
      for (const row of content.rows) {
        const bitola = row.cells[1]?.replace('Ø', '').trim();
        if (!bitola || !row.cells[2] || !row.cells[3] || row.strong) continue;
        doResumo.set(bitola, { m: numero(row.cells[2]), kg: numero(row.cells[3]) });
      }
      expect(doResumo.size, `bitolas ${levelId}`).toBeGreaterThan(0);
      const somas = new Map<string, { m: number; kg: number }>();
      const vistas = new Set<string>();
      for (const sheet of projectSheets(vitrine)) {
        for (const vp of sheet.viewports) {
          const view = vp.view;
          if (view.kind !== 'armaduraDetail' || view.desenho !== 'tabela-ferros' || !view.elementId || !ids.has(view.elementId)) continue;
          const chave = `${sheet.id}:${vp.id}`;
          if (vistas.has(chave)) continue;
          vistas.add(chave);
          const ds = desenhosDaVista(vitrine, view, 'pt');
          const tab = ds.find((d) => d.id === 'tabela-ferros');
          expect(tab, `${levelId} ${view.elementId}`).toBeDefined();
          const labels = tab!.lista.labels;
          const ys = [...new Set(labels.filter((l) => /^TOTAL\s+ø/.test(l.text)).map((l) => +l.at.y.toFixed(4)))];
          for (const y of ys) {
            const linha = labels.filter((l) => Math.abs(l.at.y - y) < 1e-4).sort((a, b) => a.at.x - b.at.x);
            const rot = linha.find((l) => /^TOTAL\s+ø/.test(l.text))!;
            const bitola = rot.text.replace(/^TOTAL\s+/, '').replace('ø', '').trim();
            const nums = linha.map((l) => l.text).filter((t) => /^\d+(?:[.,]\d+)?$/.test(t)).map(numero);
            expect(nums.length, `${view.elementId} ${bitola}`).toBeGreaterThanOrEqual(2);
            const atual = somas.get(bitola) ?? { m: 0, kg: 0 };
            atual.m += nums[0]!;
            atual.kg += nums[1]!;
            somas.set(bitola, atual);
          }
        }
      }
      expect(vistas.size, `tabelas ${levelId}`).toBeGreaterThan(0);
      expect([...somas.keys()].sort(), `bitolas ${levelId}`).toEqual([...doResumo.keys()].sort());
      for (const [bitola, esperado] of doResumo) {
        const soma = somas.get(bitola)!;
        expect(Math.abs(soma.m - esperado.m), `${levelId} Ø${bitola} m`).toBeLessThanOrEqual(0.06);
        expect(Math.abs(soma.kg - esperado.kg), `${levelId} Ø${bitola} kg`).toBeLessThanOrEqual(0.06);
      }
    }
  });
});
