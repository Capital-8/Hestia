import { pointInRing } from '@hestia/geom';
import {
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  makeWall,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps, estatisticasChamadaPreventivaPlanta, zerarEstatisticasChamadaPreventivaPlanta } from './planComponents.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { posicionarEtiquetasMep, type EtiquetaMep } from './planEtiquetasMep.ts';
import { planPartsOf } from '../sheet/viewports.ts';
import { LIGHT, type FillOp, type LabelOp, type StrokeOp } from './types.ts';

interface CenaItem {
  familiaId: string;
  tipoId: string | null;
  env?: Record<string, number>;
}

function familiaDe(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

let ordem = 0;
function cena(item: CenaItem): { p: Project; c: Component } {
  const p = createEmptyProject('esc-pos');
  const f = familiaDe(item.familiaId);
  p.componentFamilies = { [f.id]: f };
  const c: Component = {
    id: 'c1', kind: 'component', familyId: item.familiaId, typeId: item.tipoId,
    levelId: p.levels[0]!.id, order: ++ordem, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
    ...(item.env ? { values: item.env } : {}),
  };
  p.elements[c.id] = c;
  return { p, c };
}

const ops = (p: Project, escala: number) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, {
    escala,
    conjuntoSimbolos: conjuntoPadraoDoPrograma(),
  });

function caixaEmPapel(strokes: readonly StrokeOp[], escala: number): { largura: number; altura: number } {
  const pts = strokes.flatMap((s) => s.pts);
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return {
    largura: ((Math.max(...xs) - Math.min(...xs)) * 1000) / escala,
    altura: ((Math.max(...ys) - Math.min(...ys)) * 1000) / escala,
  };
}

describe('D5: peças citadas com o mesmo mm de papel em 1:50 e 1:100', () => {
  const PECAS = [
    { nome: 'extintor', familiaId: 'fam_inc_extintor_pqs', tipoId: 'pqs6', larguraMm: 4.6, alturaMm: 4.6 },
    { nome: 'hidrante', familiaId: 'fam_inc_hidrante_abrigo', tipoId: 'hid_65', larguraMm: 12, alturaMm: 3.4 },
    { nome: 'mangotinho', familiaId: 'fam_inc_hidrante_mangotinho', tipoId: 'mgt25', larguraMm: 10, alturaMm: 5 },
    { nome: 'recalque', familiaId: 'fam_inc_hidrante_recalque', tipoId: 'rec65', larguraMm: 8, alturaMm: 6 },
    { nome: 'dados', familiaId: 'fam_ponto_dados', tipoId: null, larguraMm: 2.72, alturaMm: 3.24 },
    { nome: 'telefone', familiaId: 'fam_ponto_telefone', tipoId: null, larguraMm: 2.8, alturaMm: 3.2 },
  ] as const;

  for (const peca of PECAS) {
    it(`${peca.nome}: ${peca.larguraMm} × ${peca.alturaMm} mm de papel nas duas escalas`, () => {
      const { p, c } = cena({ familiaId: peca.familiaId, tipoId: peca.tipoId });
      const conjunto = conjuntoPadraoDoPrograma();
      const em50 = caixaEmPapel(simbolosDePlanta(p, c, '#111', 'medium', '#fff', 50, conjunto).strokes, 50);
      const em100 = caixaEmPapel(simbolosDePlanta(p, c, '#111', 'medium', '#fff', 100, conjunto).strokes, 100);
      expect(em50.largura).toBeCloseTo(peca.larguraMm, 3);
      expect(em50.altura).toBeCloseTo(peca.alturaMm, 3);
      expect(em100.largura).toBeCloseTo(peca.larguraMm, 3);
      expect(em100.altura).toBeCloseTo(peca.alturaMm, 3);
      expect(em50.largura).toBeCloseTo(em100.largura, 6);
      expect(em50.altura).toBeCloseTo(em100.altura, 6);
    });
  }
});

describe('D3: texto de símbolo >= 1,4 mm de papel, dentro do contorno e na cor de tinta', () => {
  const SIMBOLOS = [
    { familiaId: 'fam_inc_extintor_pqs', tipoId: 'pqs6', sigla: 'PQS' },
    { familiaId: 'fam_inc_extintor_co2', tipoId: 'co2_4', sigla: 'CO2' },
    { familiaId: 'fam_inc_extintor_agua', tipoId: 'agua10', sigla: 'AP' },
    { familiaId: 'fam_inc_hidrante_abrigo', tipoId: 'hid_65', sigla: 'H' },
    { familiaId: 'fam_inc_hidrante_mangotinho', tipoId: 'mgt25', sigla: 'M' },
    { familiaId: 'fam_inc_hidrante_recalque', tipoId: 'rec65', sigla: 'RR' },
    { familiaId: 'fam_inc_detector_fumaca', tipoId: null, sigla: 'DF' },
    { familiaId: 'fam_inc_detector_temperatura', tipoId: null, sigla: 'DT' },
    { familiaId: 'fam_inc_acionador_manual', tipoId: null, sigla: 'AM' },
    { familiaId: 'fam_inc_avisador_sonoro', tipoId: null, sigla: 'AV' },
    { familiaId: 'fam_inc_central_alarme', tipoId: null, sigla: 'CA' },
    { familiaId: 'fam_inc_bloco_emergencia', tipoId: null, sigla: 'BE' },
    { familiaId: 'fam_inc_suporte_extintor', tipoId: 'parede', sigla: 'SE' },
  ] as const;

  for (const simbolo of SIMBOLOS) {
    it(`${simbolo.sigla}: >= 1,4 mm de papel e dentro do contorno em 1:50 e 1:100`, () => {
      const { p } = cena({ familiaId: simbolo.familiaId, tipoId: simbolo.tipoId });
      const fontes: number[] = [];
      for (const escala of [50, 100]) {
        const r = ops(p, escala);
        const rotulo = r.labels.find((l) => l.text === simbolo.sigla)!;
        expect(rotulo, simbolo.sigla).toBeDefined();
        expect(rotulo.papel?.fontMm, `${simbolo.sigla}: corpo`).toBeGreaterThanOrEqual(1.4 - 1e-9);
        expect(rotulo.papel?.fontMm, `${simbolo.sigla}: teto`).toBeLessThanOrEqual(2.01);
        expect(rotulo.color, `${simbolo.sigla}: cor de tinta`).toBe(LIGHT.ink);
        fontes.push(rotulo.papel!.fontMm!);

        const anel = r.strokes.find((s) => s.closed && s.pts.length >= 3)!.pts;
        const alturaModelo = (rotulo.papel!.fontMm! * escala) / 1000;
        const larguraModelo = (simbolo.sigla.length * 0.6 * rotulo.papel!.fontMm! * escala) / 1000;
        const meiaL = larguraModelo / 2;
        const meiaA = alturaModelo / 2;
        const cantos = [
          { x: rotulo.at.x - meiaL, y: rotulo.at.y - meiaA },
          { x: rotulo.at.x + meiaL, y: rotulo.at.y - meiaA },
          { x: rotulo.at.x + meiaL, y: rotulo.at.y + meiaA },
          { x: rotulo.at.x - meiaL, y: rotulo.at.y + meiaA },
        ];
        for (const canto of cantos) expect(pointInRing(canto, anel), `${simbolo.sigla}: canto fora do contorno`).toBe(true);
      }
      expect(fontes[0]).toBeCloseTo(fontes[1]!, 6);
    });
  }

  it('a cor dos textos dos símbolos é a tinta do desenho, não o cinza claro', () => {
    expect(LIGHT.ink).not.toBe(LIGHT.inkSoft);
    const { p } = cena({ familiaId: 'fam_inc_avisador_sonoro', tipoId: null });
    const r = ops(p, 50);
    const rotulo = r.labels.find((l) => l.text === 'AV')!;
    expect(rotulo.color).toBe('#16181c');
    expect(rotulo.color).not.toBe('#7a828c');
  });
});

describe('D6: linha de chamada termina na borda do texto e não atravessa o retângulo', () => {
  function caixaDoTexto(l: LabelOp) {
    const pp = l.papel!;
    const fontMm = pp.fontMm!;
    const escala = pp.escala;
    const m = pp.desvio ? (pp.desvio.mm * escala) / 1000 : 0;
    const base = { x: l.at.x + (pp.desvio?.ux ?? 0) * m, y: l.at.y - (pp.desvio?.uy ?? 0) * m };
    const hw = (l.text.length * fontMm * 0.6 * escala) / 2000;
    const hh = (fontMm * 1.2 * escala) / 2000;
    const t = ((l.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    // O texto é desenhado com a linha de base em `base`: a caixa visível sobe meia altura pela normal.
    const centro = { x: base.x - sin * hh, y: base.y + cos * hh };
    return { centro, hw, hh, cos, sin };
  }

  function pontoNaCaixa(l: LabelOp, p: { x: number; y: number }) {
    const c = caixaDoTexto(l);
    const dx = p.x - c.centro.x;
    const dy = p.y - c.centro.y;
    return { lx: c.cos * dx + c.sin * dy, ly: -c.sin * dx + c.cos * dy, ...c };
  }

  for (const escala of [50, 100] as const) {
    for (const rotation of [0, 30]) {
      it(`escala 1:${escala}, rotação ${rotation}°: a linha para na borda mais próxima`, () => {
        const comprido = rotation === 0;
        const baixo = comprido ? '100 VA · h=1,20' : 'A';
        const alto = comprido ? 'C1' : 'B';
        const mk = (text: string, prioridade: number): EtiquetaMep => ({
          label: { at: { x: 2, y: 2 }, text, center: true, rotation, papel: { escala, fontMm: 2.5 } },
          prioridade,
        });
        const out = posicionarEtiquetasMep([mk(baixo, 2), mk(alto, 3)]);
        expect(out.leaders).toHaveLength(1);
        const linha = out.leaders[0]!;
        expect(linha.from).toEqual({ x: 2, y: 2 });
        const deslocada = out.labels.find((l) => l.text === baixo)!;
        const localTo = pontoNaCaixa(deslocada, linha.to);
        // O fim da linha está na borda do retângulo do texto.
        const naBorda =
          Math.abs(Math.abs(localTo.lx) - localTo.hw) < 1e-6 || Math.abs(Math.abs(localTo.ly) - localTo.hh) < 1e-6;
        expect(naBorda, 'fim da linha deve estar na borda do texto').toBe(true);
        // Nenhum ponto do segmento (fora o extremo final) entra no interior do retângulo.
        for (let i = 0; i < 1000; i++) {
          const t = i / 1000;
          const q = { x: linha.from.x + (linha.to.x - linha.from.x) * t, y: linha.from.y + (linha.to.y - linha.from.y) * t };
          const local = pontoNaCaixa(deslocada, q);
          const dentro = Math.abs(local.lx) < local.hw - 1e-9 && Math.abs(local.ly) < local.hh - 1e-9;
          expect(dentro, `ponto ${i}/1000 dentro do texto`).toBe(false);
        }
      });
    }
  }
});

describe('D4: balões afastados dos símbolos e anotação dentro do quadro da vista', () => {
  it('em 1:100 o balão que cairia sobre o símbolo DF é deslocado', () => {
    const p = createEmptyProject('baloes');
    const fExt = familiaDe('fam_inc_extintor_pqs');
    const fDf = familiaDe('fam_inc_detector_fumaca');
    p.componentFamilies = { [fExt.id]: fExt, [fDf.id]: fDf };
    p.elements.ext = {
      id: 'ext', kind: 'component', familyId: fExt.id, typeId: 'pqs6', levelId: 'lv_0', order: 1,
      x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'ext',
    };
    p.elements.df = {
      id: 'df', kind: 'component', familyId: fDf.id, typeId: null, levelId: 'lv_0', order: 2,
      x: 1.02, y: 0.62, z: 0, rotation: 0, mirrored: false, mark: 'df',
    };
    const r = olhar(p);
    const numero = r.labels.find((l) => l.text === '1')!;
    const raio = (3 * 100) / 1000;
    const cx = numero.at.x;
    const cy = numero.at.y;
    const balao = { minX: cx - raio, minY: cy - raio, maxX: cx + raio, maxY: cy + raio };
    const simboloDf = { minX: 1.07 - 0.12, minY: 0.67 - 0.12, maxX: 1.07 + 0.12, maxY: 0.67 + 0.12 };
    const sobrepoe = balao.minX < simboloDf.maxX && balao.maxX > simboloDf.minX && balao.minY < simboloDf.maxY && balao.maxY > simboloDf.minY;
    expect(sobrepoe, 'o balão não pode cobrir o símbolo do detector').toBe(false);
  });

  it('na prancha a anotação NI/P/H fica inteira dentro do quadro da vista', () => {
    const p = createEmptyProject('anotacao');
    const f = familiaDe('fam_inc_bloco_emergencia');
    p.componentFamilies = { [f.id]: f };
    const anel = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 0, y: 6 }];
    anel.forEach((a, i) => {
      const b = anel[(i + 1) % anel.length]!;
      p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i + 1 } as never;
    });
    p.elements.bloco = {
      id: 'bloco', kind: 'component', familyId: f.id, typeId: 'dn20', levelId: 'lv_0', order: 10,
      x: 6.8, y: 3, z: 0, rotation: 0, mirrored: false, mark: 'bloco',
    };
    p.planViews = [{ id: 'pv_anot', levelId: 'lv_0', discipline: 'anotacao', name: 'Anotação' }];
    const vp = { id: 'vp', view: { kind: 'plan' as const, levelId: 'lv_0', planId: 'pv_anot' }, at: { x: 20, y: 20 }, size: { w: 120, h: 90 }, scale: 50 };
    const partes = planPartsOf(p, 'lv_0', vp, 'pt', 'pv_anot');
    const anotacao = partes.texts.find((t) => t.text.startsWith('NI:'))!;
    expect(anotacao).toBeDefined();
    const w = anotacao.text.length * anotacao.sizeMm * 0.62;
    const h = anotacao.sizeMm;
    const x0 = anotacao.center ? anotacao.at.x - w / 2 : anotacao.at.x;
    const x1 = x0 + w;
    const y0 = anotacao.center ? anotacao.at.y - h / 2 : anotacao.at.y;
    const y1 = y0 + h;
    expect(x0).toBeGreaterThanOrEqual(vp.at.x);
    expect(x1).toBeLessThanOrEqual(vp.at.x + vp.size.w);
    expect(y0).toBeGreaterThanOrEqual(vp.at.y);
    expect(y1).toBeLessThanOrEqual(vp.at.y + vp.size.h);
  });
});

function olhar(p: Project): { fills: FillOp[]; strokes: StrokeOp[]; labels: LabelOp[] } {
  return componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, {
    escala: 100,
    conjuntoSimbolos: conjuntoPadraoDoPrograma(),
  });
}

describe('fluidez dos símbolos e chamadas novos da ficha', () => {
  it('300 componentes: desenhar de novo, mover ou inserir um não recalcula os outros; teto folgado', () => {
    const p = createEmptyProject('fluidez-esc-pos');
    const familias: Record<string, Familia> = {};
    const ids = ['fam_inc_extintor_pqs', 'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho', 'fam_ponto_dados', 'fam_ponto_telefone'];
    for (const id of ids) familias[id] = familiaDe(id);
    p.componentFamilies = familias;
    for (let i = 0; i < 300; i++) {
      const familiaId = ids[i % ids.length]!;
      p.elements[`c${i}`] = {
        id: `c${i}`, kind: 'component', familyId: familiaId, typeId: familiaId === 'fam_inc_hidrante_abrigo' ? 'hid_65' : familiaId === 'fam_inc_hidrante_mangotinho' ? 'mgt25' : familiaId === 'fam_inc_extintor_pqs' ? 'pqs6' : null,
        levelId: 'lv_0', order: i + 1, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
      };
    }
    const s = new ProjectStore(p);
    const desenhar = () => componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 50, conjuntoSimbolos: conjuntoPadraoDoPrograma() });
    zerarEstatisticasChamadaPreventivaPlanta();
    const t0 = performance.now();
    desenhar();
    const msInicial = performance.now() - t0;
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(180);

    zerarEstatisticasChamadaPreventivaPlanta();
    const tQuente = performance.now();
    for (let i = 0; i < 10; i++) desenhar();
    const msQuente = performance.now() - tQuente;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 0, acertos: 1800 });

    const antes = new Map(Array.from({ length: 300 }, (_, i) => [`c${i}`, s.project.elements[`c${i}`] as Component]));
    zerarEstatisticasChamadaPreventivaPlanta();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    desenhar();
    const msMove = performance.now() - tMove;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 1, acertos: 179 });
    for (let i = 1; i < 300; i++) expect(s.project.elements[`c${i}`]).toBe(antes.get(`c${i}`));

    zerarEstatisticasChamadaPreventivaPlanta();
    const tInserir = performance.now();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: 'fam_inc_extintor_pqs', typeId: 'pqs6', levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      },
    });
    desenhar();
    const msInserir = performance.now() - tInserir;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 1, acertos: 180 });

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] esc-pos 300 pontos: inicial ${msInicial.toFixed(1)} ms, 10 quadros ${msQuente.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, inserir ${msInserir.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(8000);
    expect(msQuente).toBeLessThan(800);
    expect(msMove).toBeLessThan(5000);
    expect(msInserir).toBeLessThan(5000);
  }, 60_000);
});
