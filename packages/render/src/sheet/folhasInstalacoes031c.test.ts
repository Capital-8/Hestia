import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIBLIOTECA_MEP, createEmptyProject, familiaDaBiblioteca, migrateProject, type CircuitoEletrico, type Component, type Familia, type ModuloQuadro, type Project, type SheetViewport } from '@hestia/model';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';
import { tamanhoDoUnifilarMm, unifilarPartsOf } from './unifilar.ts';
import { tabelaDimensionamentoHidraulicoPartsOf } from './dimensionamentoHidraulico.ts';
import { t } from '../i18n.ts';

const L0 = 'lv_0';
const fam = (id: string): Familia => {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};
const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: L0, order: 1, x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});

interface CenaQd2 {
  p: Project;
  view: Extract<SheetViewport['view'], { kind: 'unifilar' }>;
  vp: (scale?: number) => SheetViewport;
}

function cenaQd2(modulosExtra: ModuloQuadro[] = [], total = 12): CenaQd2 {
  const p = createEmptyProject('qd2');
  const qd = fam('fam_quadro_distribuicao_eletrico');
  const tom = fam('fam_tomada_2p_t');
  p.componentFamilies = { [qd.id]: qd, [tom.id]: tom };
  p.elements.t1 = comp('t1', tom.id, { x: 2, y: 2 });
  const circuitos: Record<string, CircuitoEletrico> = {};
  for (let i = 1; i <= total; i++) {
    const id = `c${i}`;
    circuitos[id] = { id, nome: `C${i}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 900 }] };
  }
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true },
    { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, capacidadeInterrupcaoKa: 20 },
    ...modulosExtra,
    ...Array.from({ length: total }, (_, i): ModuloQuadro => ({ id: `m${i + 1}`, tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, circuitoId: `c${i + 1}` })),
  ];
  p.elements.qd = comp('qd', qd.id, { mark: 'QD2', modulos }) as Component;
  p.circuitosEletricos = circuitos;
  p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 2' } };
  const view = { kind: 'unifilar' as const, quadroId: 'qd' };
  return {
    p,
    view,
    vp: (scale = 50): SheetViewport => ({ id: 'v', view, at: { x: 20, y: 20 }, size: tamanhoDoUnifilarMm(p, view, scale), scale }),
  };
}

function cenaQd2ComDr() {
  const drs: ModuloQuadro[] = [
    { id: 'dr1', tipo: 'DR4P', polos: 4, corrente: 20, curva: 'C', ligado: true, circuitoId: 'c1', circuitosIds: ['c1', 'c3'], sensibilidadeMa: 30 },
    { id: 'dr2', tipo: 'DR2P', polos: 2, corrente: 25, curva: 'C', ligado: true, circuitoId: 'c2', circuitosIds: ['c2', 'c4'], sensibilidadeMa: 30 },
    { id: 'dr3', tipo: 'DR2P', polos: 2, corrente: 32, curva: 'C', ligado: true, circuitoId: 'c5', circuitosIds: ['c5'], sensibilidadeMa: 10 },
  ];
  return cenaQd2(drs, 12);
}

function retaFechada(p: { pts: Array<{ x: number; y: number }>; closed: boolean }): boolean {
  return p.closed && p.pts.length === 4;
}

function cruzaInterior(a: { x: number; y: number }, b: { x: number; y: number }, box: { x0: number; y0: number; x1: number; y1: number }): boolean {
  // Segmento aberto contra a caixa (recorte de Liang-Barsky numa caixa encolhida para ignorar encostar na borda).
  const eps = 0.08;
  const x0 = box.x0 + eps;
  const x1 = box.x1 - eps;
  const y0 = box.y0 + eps;
  const y1 = box.y1 - eps;
  if (x1 <= x0 || y1 <= y0) return false;
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, a.x - x0) && clip(dx, x1 - a.x) && clip(-dy, a.y - y0) && clip(dy, y1 - a.y) && t0 < t1;
}

describe('item 1: um módulo DR desenhado uma única vez, com sub-barra do grupo', () => {
  it('QD2 com 3 DRs tem 3 caixas de DR e 3 rótulos próprios, nunca 9', () => {
    const { p, vp } = cenaQd2ComDr();
    const partes = unifilarPartsOf(p, vp(), 'pt');
    const barra = partes.paths.find((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.x === s.pts[1]!.x && Math.abs(s.pts[0]!.y - s.pts[1]!.y) > 30);
    expect(barra).toBeDefined();
    const busX = barra!.pts[0]!.x;
    const caixasDr = partes.paths.filter((s) => {
      if (!retaFechada(s)) return false;
      const xs = s.pts.map((q) => q.x);
      const ys = s.pts.map((q) => q.y);
      const x0 = Math.min(...xs);
      const x1 = Math.max(...xs);
      return x0 > busX + 0.5 && x0 < busX + 15 && x1 - x0 < 12 && Math.max(...ys) - Math.min(...ys) < 6;
    });
    expect(caixasDr).toHaveLength(3);
    const rotulosDr = partes.texts.filter((x) => /^DR\s/.test(x.text));
    expect(rotulosDr.map((x) => x.text).sort()).toEqual(['DR 20 A · 30 mA', 'DR 25 A · 30 mA', 'DR 32 A · 10 mA'].sort());
    // Os circuitos do mesmo DR ficam juntos, mesmo com a ordem original intercalada.
    const circuitos = partes.texts
      .filter((x) => /^C\d+ — /.test(x.text))
      .sort((a, b) => b.at.y - a.at.y)
      .map((x) => `C${/^C(\d+)/.exec(x.text)![1]!}`);
    expect(circuitos.indexOf('C1')).toBeLessThan(circuitos.indexOf('C3'));
    expect(circuitos.indexOf('C3')).toBe(circuitos.indexOf('C1') + 1);
    expect(circuitos.indexOf('C2')).toBeLessThan(circuitos.indexOf('C4'));
    expect(circuitos.indexOf('C4')).toBe(circuitos.indexOf('C2') + 1);
  });

  it('circuitos sem DR saem direto do barramento; DR geral sem circuitos fica único antes de todos', () => {
    const comDrGeral = cenaQd2([{ id: 'drg', tipo: 'DR4P', polos: 4, corrente: 40, curva: 'C', ligado: true, sensibilidadeMa: 30 }], 4);
    const partes = unifilarPartsOf(comDrGeral.p, comDrGeral.vp(), 'pt');
    const barra = partes.paths.find((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.x === s.pts[1]!.x && Math.abs(s.pts[0]!.y - s.pts[1]!.y) > 30)!;
    const busX = barra.pts[0]!.x;
    const caixasDr = partes.paths.filter((s) => {
      if (!retaFechada(s)) return false;
      const xs = s.pts.map((q) => q.x);
      return Math.min(...xs) > busX + 0.5 && Math.min(...xs) < busX + 15;
    });
    expect(caixasDr).toHaveLength(1);
    const rot = partes.texts.filter((x) => x.text.startsWith('DR 40 A'));
    expect(rot).toHaveLength(1);
    const primeiroCircuito = partes.texts.filter((x) => /^C\d+ — /.test(x.text)).sort((a, b) => b.at.y - a.at.y)[0]!;
    expect(rot[0]!.at.y).toBeGreaterThan(primeiroCircuito.at.y);

    const semDr = cenaQd2([], 4);
    const ps = unifilarPartsOf(semDr.p, semDr.vp(), 'pt');
    const barraS = ps.paths.find((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.x === s.pts[1]!.x && Math.abs(s.pts[0]!.y - s.pts[1]!.y) > 30)!;
    const busXS = barraS.pts[0]!.x;
    const linhaC1 = ps.paths.find((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.y === s.pts[1]!.y && Math.abs(s.pts[0]!.x - busXS) < 1e-6 && s.pts[1]!.x > busXS + 5);
    expect(linhaC1).toBeDefined();
  });
});

describe('item 2: forma do unifilar, DPS encostado, texto mínimo e largura usada', () => {
  it('barramento não atravessa o geral; nenhuma linha atravessa a caixa do DR', () => {
    const { p, vp } = cenaQd2ComDr();
    const partes = unifilarPartsOf(p, vp(), 'pt');
    const barra = partes.paths.find((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.x === s.pts[1]!.x && Math.abs(s.pts[0]!.y - s.pts[1]!.y) > 30)!;
    const busX = barra.pts[0]!.x;
    const caixas = partes.paths.filter(retaFechada).map((s) => {
      const xs = s.pts.map((q) => q.x);
      const ys = s.pts.map((q) => q.y);
      return { path: s, box: { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } };
    });
    const geral = caixas.find((c) => c.box.x0 < busX && c.box.x1 > busX && c.box.x1 - c.box.x0 > 6)!;
    expect(geral).toBeDefined();
    for (const s of partes.paths) {
      if (s === geral.path || s === barra) continue;
      if (s.widthMm <= 1) continue; // linhas finas do desenho; o barramento é o traço grosso vertical
      for (let i = 0; i + 1 < s.pts.length; i++) {
        expect(cruzaInterior(s.pts[i]!, s.pts[i + 1]!, geral.box), `traço largo cruza o geral`).toBe(false);
      }
    }
    // O barramento grosso (segmentos da vertical) não pode entrar na caixa do geral.
    for (const s of partes.paths) {
      if (!(s.widthMm > 1 && !s.closed && s.pts.length === 2 && Math.abs(s.pts[0]!.x - s.pts[1]!.x) < 1e-6)) continue;
      expect(cruzaInterior(s.pts[0]!, s.pts[1]!, geral.box)).toBe(false);
    }
    const drs = caixas.filter((c) => c.box.x0 > busX + 0.5 && c.box.x0 < busX + 15 && c.box.x1 - c.box.x0 < 12 && c.box.y1 - c.box.y0 < 6);
    expect(drs).toHaveLength(3);
    for (const dr of drs) {
      for (const s of partes.paths) {
        if (s === dr.path) continue;
        // O contato oblíquo do próprio símbolo fica dentro da caixa; o resto não pode atravessar.
        const dentro = s.pts.every((q) => q.x >= dr.box.x0 - 0.05 && q.x <= dr.box.x1 + 0.05 && q.y >= dr.box.y0 - 0.05 && q.y <= dr.box.y1 + 0.05);
        if (dentro) continue;
        for (let i = 0; i + 1 < s.pts.length; i++) {
          expect(cruzaInterior(s.pts[i]!, s.pts[i + 1]!, dr.box), `traço cruza a caixa do DR`).toBe(false);
        }
      }
    }
  });

  it('rótulo DPS encostado na caixa, texto no mínimo 1,8 mm e largura livre usada', () => {
    const { p, view, vp } = cenaQd2ComDr();
    const partes = unifilarPartsOf(p, vp(), 'pt');
    const barra = partes.paths.find((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.x === s.pts[1]!.x && Math.abs(s.pts[0]!.y - s.pts[1]!.y) > 30)!;
    const busX = barra.pts[0]!.x;
    const dps = partes.texts.find((x) => x.text.startsWith('DPS'))!;
    const caixaDps = partes.paths.filter(retaFechada).map((s) => {
      const xs = s.pts.map((q) => q.x);
      const ys = s.pts.map((q) => q.y);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    }).find((b) => b.x1 < busX && b.x1 - b.x0 > 5)!;
    expect(caixaDps).toBeDefined();
    const gap = dps.at.y - caixaDps.y1;
    expect(gap).toBeGreaterThanOrEqual(-0.05);
    expect(gap).toBeLessThanOrEqual(2.6);

    for (const t of partes.texts) expect(t.sizeMm, t.text).toBeGreaterThanOrEqual(1.8 - 1e-9);
    // Também na caixa antiga e pequena (160 × 110 mm) a letra nunca fica ilegível.
    const antiga: SheetViewport = { id: 'old', view, at: { x: 20, y: 20 }, size: { w: 160, h: 110 }, scale: 50 };
    for (const t of unifilarPartsOf(p, antiga, 'pt').texts) expect(t.sizeMm, t.text).toBeGreaterThanOrEqual(1.8 - 1e-9);
    // A altura necessária cresce com circuitos + DRs e a folha usa a largura livre à direita.
    expect(vp().size.h).toBeGreaterThan(110);
    const x0 = partes.texts.find((x) => /^C\d+ — /.test(x.text))!.at.x;
    const largura = vp().size.w - 10;
    let maxRight = 0;
    for (const t of partes.texts) {
      if (!/^C\d+ — /.test(t.text)) continue;
      maxRight = Math.max(maxRight, t.at.x + t.text.length * 0.56 * t.sizeMm);
    }
    expect(maxRight - actualLeft(partes)).toBeGreaterThan(largura * 0.72);
    expect(x0).toBeGreaterThan(20);
  });
});

function actualLeft(partes: ReturnType<typeof unifilarPartsOf>): number {
  return Math.min(...partes.texts.map((t) => t.at.x));
}

describe('item 3: tabela não corta linhas e todas as tabelas de instalações cabem', () => {
  it('quantitativos elétricos com muitos circuitos: nenhuma linha se perde, sem "…"', () => {
    const p = createEmptyProject('tabela');
    p.componentFamilies = { fam_tomada_2p_t: fam('fam_tomada_2p_t') };
    p.elements.t1 = comp('t1', 'fam_tomada_2p_t');
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD' } };
    const circuitos: Record<string, CircuitoEletrico> = {};
    for (let i = 1; i <= 45; i++) circuitos[`c${i}`] = { id: `c${i}`, nome: `C${i}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 1000 }] };
    p.circuitosEletricos = circuitos;
    const view = { kind: 'mepTable' as const, table: 'eletrico' as const };
    const size = mepSheetSizeMm(p, view, 'pt')!;
    const novo = mepSheetPartsOf(p, { id: 'vp', view, at: { x: 20, y: 20 }, size, scale: 100 }, view, 'pt');
    const textosNovo = novo.texts.map((x) => x.text);
    for (let i = 1; i <= 45; i++) expect(textosNovo, `C${i}`).toContain(`C${i}`);
    expect(textosNovo).not.toContain('…');
    // Caixa antiga pequena (a gravada nas folhas): ainda assim nenhuma linha se perde.
    const antigo = mepSheetPartsOf(p, { id: 'vp', view, at: { x: 20, y: 20 }, size: { w: 210, h: 120 }, scale: 100 }, view, 'pt');
    const textosAntigo = antigo.texts.map((x) => x.text);
    for (let i = 1; i <= 45; i++) expect(textosAntigo, `C${i}`).toContain(`C${i}`);
    expect(textosAntigo).not.toContain('…');
    expect(antigo.texts.every((x) => x.sizeMm >= 1.05)).toBe(true);
  });

  it('quadro de cargas e tabela hidráulica também não perdem linhas; dimensionamento não fatia', () => {
    const p = createEmptyProject('tabela2');
    p.componentFamilies = { fam_tomada_2p_t: fam('fam_tomada_2p_t') };
    p.elements.t1 = comp('t1', 'fam_tomada_2p_t');
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD' } };
    const circuitos: Record<string, CircuitoEletrico> = {};
    for (let i = 1; i <= 35; i++) circuitos[`c${i}`] = { id: `c${i}`, nome: `C${i}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 1000 }] };
    p.circuitosEletricos = circuitos;
    for (const view of [
      { kind: 'loadSchedule' as const, quadroId: 'qd' },
      { kind: 'mepTable' as const, table: 'hidraulico' as const },
    ]) {
      const size = mepSheetSizeMm(p, view, 'pt')!;
      const partes = mepSheetPartsOf(p, { id: 'vp', view, at: { x: 20, y: 20 }, size: { w: size.w, h: 100 }, scale: 100 }, view, 'pt');
      expect(partes.texts.some((x) => x.text === '…')).toBe(false);
      expect(partes.texts.every((x) => x.sizeMm >= 1.8)).toBe(true);
    }
    // O dimensionamento hidráulico não usa mais slice(0, maxLinhas).
    const partesHidro = tabelaDimensionamentoHidraulicoPartsOf(createEmptyProject('vazio'), { id: 'vp', view: { kind: 'tabelaDimensionamentoHidraulico' }, at: { x: 0, y: 0 }, size: { w: 180, h: 130 }, scale: 1 }, 'pt');
    expect(partesHidro.texts.some((x) => x.text === '…')).toBe(false);
  });
});

function cenaLegenda(): Project {
  const ids = ['fam_luz_arandela', 'fam_interruptor_simples', 'fam_luz_plafon', 'fam_luz_pendente', 'fam_luz_piso', 'fam_luz_painel_led', 'fam_luz_spot_embutir', 'fam_tomada_2p_t'];
  const p = createEmptyProject('legenda');
  p.componentFamilies = {};
  for (const id of ids) p.componentFamilies[id] = fam(id);
  ids.forEach((id, i) => {
    p.elements[`e${i}`] = comp(`e${i}`, id, { x: i, y: 1, z: id === 'fam_interruptor_simples' ? 0 : 0.3 });
  });
  // Eletroduto no teto/parede com DN 20: a legenda traz só o tipo de linha.
  p.componentFamilies.fam_eletrica_tubo_corte = fam('fam_eletrica_tubo_corte');
  p.elements.tubo = comp('tubo', 'fam_eletrica_tubo_corte', { x: 0, y: 0, z: 0.3, values: { L: 1000, DN: 20 } });
  p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', quadroId: undefined, tensao: 127, cor: '#d9480f', pontos: [] } };
  return p;
}

function assinaturaLinhas(partes: ReturnType<typeof mepSheetPartsOf>, caixa: { x: number; y: number; w: number; h: number }): string {
  const y0 = caixa.y;
  const y1 = caixa.y + caixa.h;
  const x0 = caixa.x;
  const x1 = caixa.x + caixa.w;
  const paths = partes.paths
    .filter((s) => s.pts.every((q) => q.x >= x0 - 0.05 && q.x <= x1 + 0.05 && q.y >= y0 - 0.05 && q.y <= y1 + 0.05))
    .filter((s) => !(s.closed && s.pts.length === 4 && Math.abs(Math.max(...s.pts.map((q) => q.x)) - Math.min(...s.pts.map((q) => q.x)) - caixa.w) < 0.05))
    .map((s) => ({
      closed: s.closed,
      widthMm: s.widthMm,
      color: s.color,
      dash: s.dashMm ?? null,
      pts: s.pts.map((q) => [Math.round((q.x - caixa.x) * 1000) / 1000, Math.round((q.y - caixa.y) * 1000) / 1000]),
    }));
  const fills = partes.fills
    .filter((f) => f.polygons.every((poly) => poly.every((ring) => ring.every((q) => q.x >= x0 - 0.05 && q.x <= x1 + 0.05 && q.y >= y0 - 0.05 && q.y <= y1 + 0.05))))
    .map((f) => ({ color: f.color, polygons: f.polygons.map((poly) => poly.map((ring) => ring.map((q) => [Math.round((q.x - caixa.x) * 1000) / 1000, Math.round((q.y - caixa.y) * 1000) / 1000]))) }));
  return JSON.stringify({ paths, fills });
}

describe('item 4: legenda sem desenho repetido e arandela própria', () => {
  it('arandela, condutores e eletrodutos têm desenhos distintos; nenhum par de itens é idêntico', () => {
    const p = cenaLegenda();
    const view = { kind: 'mepLegend' as const, levelId: L0 };
    const size = mepSheetSizeMm(p, view, 'pt')!;
    const partes = mepSheetPartsOf(p, { id: 'vp', view, at: { x: 20, y: 20 }, size, scale: 100 }, view, 'pt');
    const rotulo = (texto: string) => partes.texts.find((x) => x.text === texto);
    const caixaDe = (texto: string) => {
      const rot = rotulo(texto);
      if (!rot) throw new Error(`rótulo ausente: ${texto}`);
      // A caixa é a desenhada na linha do rótulo (o rótulo não fica sempre à mesma altura dentro dela).
      const q = partes.paths.find((s) => {
        const xs = s.pts.map((v) => v.x);
        const ys = s.pts.map((v) => v.y);
        return s.closed && s.pts.length === 4 && Math.abs(Math.max(...xs) - Math.min(...xs) - 18) < 0.01 && Math.min(...ys) <= rot.at.y && Math.max(...ys) >= rot.at.y;
      });
      if (!q) throw new Error(`caixa ausente: ${texto}`);
      return { x: Math.min(...q.pts.map((v) => v.x)), y: Math.min(...q.pts.map((v) => v.y)), w: 18, h: 5.4 };
    };
    const sig = (texto: string): string => assinaturaLinhas(partes, caixaDe(texto));
    expect(sig('Arandela de parede (com luz)')).not.toBe(sig('Interruptor simples'));
    expect(sig('Neutro')).not.toBe(sig('Retorno'));
    expect(rotulo('Eletroduto DN 20')).toBeUndefined();

    // Todas as caixas de símbolo da legenda (18 × 5,4 mm): nenhum par com o mesmo desenho.
    const caixas = partes.paths
      .filter((s) => s.closed && s.pts.length === 4)
      .map((s) => {
        const xs = s.pts.map((q) => q.x);
        const ys = s.pts.map((q) => q.y);
        return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      })
      .filter((c) => Math.abs(c.w - 18) < 0.01 && Math.abs(c.h - 5.4) < 0.01);
    expect(caixas.length).toBeGreaterThan(8);
    const assinaturas = caixas.map((c) => assinaturaLinhas(partes, c));
    const vistos = new Map<string, number>();
    assinaturas.forEach((a, i) => {
      const anterior = vistos.get(a);
      expect(anterior === undefined, `itens ${anterior} e ${i} da legenda têm o mesmo desenho`).toBe(true);
      vistos.set(a, i);
    });
  });
});

describe('item 4: legenda do modelo real também sem desenho repetido', () => {
  const modelo = join(process.env.HOME ?? '', 'hestia-tools/julg-eletrica-031/ferr2/com-folhas.hestia.json');
  it.skipIf(!existsSync(modelo))('nenhum par de itens elétricos do modelo elétrico tem o mesmo desenho', () => {
    const p = migrateProject(JSON.parse(readFileSync(modelo, 'utf8'))) as Project;
    const view = { kind: 'mepLegend' as const, part: 'electrical' as const };
    const size = mepSheetSizeMm(p, view, 'pt')!;
    const partes = mepSheetPartsOf(p, { id: 'vp', view, at: { x: 20, y: 20 }, size, scale: 100 }, view, 'pt');
    const caixas = partes.paths
      .filter((s) => s.closed && s.pts.length === 4)
      .map((s) => {
        const xs = s.pts.map((q) => q.x);
        const ys = s.pts.map((q) => q.y);
        return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      })
      .filter((c) => Math.abs(c.w - 18) < 0.01 && Math.abs(c.h - 5.4) < 0.01);
    const assinaturas = caixas.map((c) => assinaturaLinhas(partes, c));
    const vistos = new Map<string, number>();
    assinaturas.forEach((a, i) => {
      const anterior = vistos.get(a);
      expect(anterior === undefined, `itens ${anterior} e ${i} do modelo têm o mesmo desenho`).toBe(true);
      vistos.set(a, i);
    });
  }, 120_000);
});

describe('item 5: textos das tabelas de instalações nos sete idiomas', () => {
  const langs = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
  it('"Barras compradas e sobra" e rodapés traduzidos nos sete idiomas', () => {
    for (const lang of langs) {
      expect(t(lang, 'rn_hidro_barras_sobra').length).toBeGreaterThan(3);
      expect(t(lang, 'rn_sheet_mep_check').length).toBeGreaterThan(3);
      expect(t(lang, 'rn_hidro_conferir').length).toBeGreaterThan(3);
      if (lang !== 'pt') {
        expect(t(lang, 'rn_hidro_barras_sobra')).not.toBe('Barras compradas e sobra');
        expect(t(lang, 'rn_sheet_mep_check')).not.toBe(t('pt', 'rn_sheet_mep_check'));
        expect(t(lang, 'rn_hidro_conferir')).not.toBe(t('pt', 'rn_hidro_conferir'));
      }
    }
    const p = createEmptyProject('i18n');
    const viewE = { kind: 'mepTable' as const, table: 'eletrico' as const };
    const viewH = { kind: 'tabelaDimensionamentoHidraulico' as const };
    for (const lang of langs) {
      const partesE = mepSheetPartsOf(p, { id: 'v', view: viewE, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, viewE, lang)!, scale: 100 }, viewE, lang);
      expect(partesE.texts.map((x) => x.text)).toContain(t(lang, 'rn_sheet_mep_check'));
      const partesH = tabelaDimensionamentoHidraulicoPartsOf(p, { id: 'v', view: viewH, at: { x: 20, y: 20 }, size: { w: 180, h: 130 }, scale: 1 }, lang);
      expect(partesH.texts.map((x) => x.text)).toContain(t(lang, 'rn_hidro_conferir'));
    }
  });
});
