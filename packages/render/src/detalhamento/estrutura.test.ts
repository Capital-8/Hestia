import { describe, expect, it } from 'vitest';
import { detalharBloco, detalharEstaca, detalharLaje, detalharPilar, detalharSapata } from './index.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { arranquesDoPilar } from './pilarArranque.ts';
import type { DesenhoDetalhe, DetalheElemento } from './tipos.ts';

const E = projetoEstrutural();
const EN = { lang: 'en' as const };
const textos = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);
const ids = (d: DetalheElemento): string[] => d.desenhos.map((x) => x.id);
const des = (d: DetalheElemento, id: string): DesenhoDetalhe => d.desenhos.find((x) => x.id === id)!;
const todos = (d: DetalheElemento): string[] => d.desenhos.flatMap(textos);

describe('pilar', () => {
  it('o arranque aparece na elevação da armadura do lance e nas vistas H e B (todas as barras), na cor Arranque', () => {
    let testados = 0;
    for (const id of E.pilares) {
      const col = E.project.elements[id] as never as Parameters<typeof arranquesDoPilar>[1];
      const n = arranquesDoPilar(E.project, col, 0).reduce((s, a) => s + a.barras.length, 0);
      if (n === 0) continue;
      testados++;
      const d = detalharPilar(E.project, id, EN);
      for (const v of ['vista-H', 'vista-B']) {
        expect(des(d, v).lista.strokes.filter((x) => x.role === 'barra-arranque').length, `${id} ${v}`).toBeGreaterThan(0);
      }
      expect(des(d, 'lances').lista.strokes.filter((x) => x.role === 'barra-arranque').length, `${id} lances`).toBeGreaterThan(0);
    }
    expect(testados).toBeGreaterThan(0);
  });

  it('detalhamento do lance: título do lance, seção, vistas H e B 1:35 e tabelas, tudo posicionado em composição', () => {
    for (const id of E.pilares) {
      const d = detalharPilar(E.project, id, EN);
      expect(ids(d)).toEqual(expect.arrayContaining(['lances', 'secao-lance-1', 'vista-H', 'vista-B', 'tabela-ferros', 'resumo', 'ganchos']));
      // um detalhe de dobramento por posição, junto da tabela de ferros; o estribo já sai desdobrado na seção.
      expect(ids(d)).toContain('forma-N1');
      expect(ids(d)).not.toContain('forma-N2');
      expect(des(d, 'secao-lance-1').textoEscala).toMatch(/^SCALE 1:(10|15|20)$/);
      expect(des(d, 'vista-H').textoEscala).toBe('SCALE 1:35');
      expect(textos(des(d, 'vista-H'))).toContain(`${d.marca} VIEW H`);
      expect(textos(des(d, 'lances'))).toContain(`${d.marca} - Story 1`);
      expect(d.composicao).toBeTruthy();
      expect(d.desenhos.every((x) => x.posicao !== undefined)).toBe(true);
    }
  });

  it('seção com um símbolo por barra dentro do estribo, legenda por grupo e estribo desdobrado com a quantidade total da posição', () => {
    const d = detalharPilar(E.project, 'p2', EN);
    const s = des(d, 'secao-lance-1');
    const t = textos(s);
    expect(t).toContain('30');
    expect(t.some((x) => /^25 N2 ø6\.3 C=\d+$/.test(x))).toBe(true);
    expect(t.filter((x) => /ø12\.5$/.test(x)).join(' ')).toMatch(/3 N1 ø12\.5|ø12\.5/);
    // Cada barra é um único polígono cheio (sem anel em volta): o concreto é o 1º preenchimento, os demais são as barras.
    const estribo = s.lista.strokes.find((x) => x.role === 'estribo-corte')!;
    const xs = estribo.pts.map((q) => q.x);
    const ys = estribo.pts.map((q) => q.y);
    const dentroDoEstribo = (f: (typeof s.lista.fills)[number]): boolean => {
      const pts = f.polygons[0]![0]!;
      const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length;
      const cy = pts.reduce((a, q) => a + q.y, 0) / pts.length;
      return cx > Math.min(...xs) && cx < Math.max(...xs) && cy > Math.min(...ys) && cy < Math.max(...ys);
    };
    const barras = s.lista.fills.slice(1).filter((f) => f.color === s.lista.fills[1]!.color && dentroDoEstribo(f));
    expect(barras.length).toBe(8);
    // Nenhum símbolo atravessa o estribo: a distância do centro de cada barra ao contorno do estribo cobre o raio do símbolo.
    for (const b of barras) {
      const pts = b.polygons[0]![0]!;
      const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length;
      const cy = pts.reduce((a, q) => a + q.y, 0) / pts.length;
      const r = Math.max(...pts.map((q) => Math.hypot(q.x - cx, q.y - cy)));
      let dist = Infinity;
      for (let k = 0; k + 1 < estribo.pts.length; k++) {
        const a = estribo.pts[k]!;
        const bb = estribo.pts[k + 1]!;
        const l2 = (bb.x - a.x) ** 2 + (bb.y - a.y) ** 2;
        const u = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((cx - a.x) * (bb.x - a.x) + (cy - a.y) * (bb.y - a.y)) / l2));
        dist = Math.min(dist, Math.hypot(cx - (a.x + (bb.x - a.x) * u), cy - (a.y + (bb.y - a.y) * u)));
      }
      expect(dist).toBeGreaterThan(r);
    }
  });

  it('vista com zonas de estribo 6/12/7 e níveis nomeados pelo projeto', () => {
    const d = detalharPilar(E.project, 'p2', EN);
    const t = textos(des(d, 'vista-H'));
    expect(t.some((x) => /^6 N2 ø6\.3 c\/10 /.test(x))).toBe(true);
    expect(t.some((x) => /^12 N2 ø6\.3 c\/15 /.test(x))).toBe(true);
    expect(t).toContain('Térreo');
    expect(t).toContain('1o Pavimento');
    expect(t).toContain('300');
  });

  it('pilar iguais entram no título e pilar redondo ganha estribo circular', () => {
    expect(textos(des(detalharPilar(E.project, 'p1', { ...EN, marcasIguais: ['P7'] }), 'lances'))).toContain('P1=P7 - Story 1');
    expect(textos(des(detalharPilar(E.project, 'p3', EN), 'secao-lance-1')).some((x) => x.startsWith('ø35'))).toBe(true);
  });
});

describe('sapata', () => {
  it('planta e corte A 1:25 mais as formas das barras dobradas', () => {
    const d = detalharSapata(E.project, 's_p1', EN);
    // Pilar P1 usa N1 e N2: a sapata dele começa em N3 (numeração única do conjunto).
    expect(ids(d)).toEqual(expect.arrayContaining(['planta', 'corte-A', 'forma-N3', 'forma-N4', 'forma-N5']));
    expect(des(d, 'planta').textoEscala).toBe('SCALE 1:25');
    expect(textos(des(d, 'planta'))).toEqual(expect.arrayContaining(['150', '120', 'A']));
    const t = textos(des(d, 'corte-A'));
    expect(t.some((x) => /^14 N3 ø8\.0 c\/12 C=\d+$/.test(x))).toBe(true);
    expect(t).toEqual(expect.arrayContaining(['50', '-50', '-100']));
  });

  it('sapata piramidal tem o talude no perfil (6 vértices) e o topo na planta', () => {
    const d = detalharSapata(E.project, 's_p3', EN);
    const anel = des(d, 'corte-A').lista.strokes.find((s) => s.role === 'contorno-concreto' && s.closed && s.pts.length === 6);
    expect(anel).toBeTruthy();
  });
});

describe('bloco e estaca', () => {
  it('bloco: planta com estacas, cortes A-A e B-B, formas e resumo de aço', () => {
    const d = detalharBloco(E.project, 'b1', EN);
    expect(ids(d)).toEqual(expect.arrayContaining(['planta', 'corte-A', 'corte-B', 'resumo']));
    expect(textos(des(d, 'planta'))).toContain('B1 2xø30');
    // O nome da camada faz parte do mesmo título ("PLANTA - ARRANQUE"), com um só sublinhado.
    expect(textos(des(d, 'planta'))).toContain('PLAN - Stirrup');
    expect(todos(d).some((x) => /\(STIRRUPS\)$/.test(x))).toBe(true);
    expect(textos(des(d, 'resumo'))).toContain('TOTAL WEIGHT');
  });

  it('estaca: seção com cobrimento cotado, vista com arrasamento e ponta, FV e FH, volume de concreto', () => {
    const d = detalharEstaca(E.project, 'e2', EN);
    expect(ids(d)).toEqual(['secao', 'vista', 'forma-N1', 'forma-N2', 'tabela-ferros', 'resumo', 'ganchos']);
    const t = textos(des(d, 'vista'));
    expect(t.some((x) => x.startsWith('CUT-OFF LEVEL'))).toBe(true);
    expect(t.some((x) => x.startsWith('TIP'))).toBe(true);
    expect(t.some((x) => /^VB: 6 N1 /.test(x))).toBe(true);
    expect(t.some((x) => /^HB: /.test(x))).toBe(true);
    expect(t).toContain('600');
    expect(textos(des(d, 'resumo')).some((x) => /^CONCRETE VOLUME = 0\.42/.test(x))).toBe(true);
  });
});

describe('laje', () => {
  it('uma planta por face e direção, corte com malha em pontos, formas e resumo', () => {
    const d = detalharLaje(E.project, 'l1', EN);
    expect(ids(d)).toEqual(expect.arrayContaining(['planta-positiva-x', 'planta-positiva-y', 'planta-negativa-x', 'planta-negativa-y', 'corte-A', 'corte-B', 'resumo']));
    expect(textos(des(d, 'planta-positiva-x'))).toEqual(expect.arrayContaining(['L1', 'h=12']));
    expect(des(d, 'planta-positiva-x').textoEscala).toBe('SCALE 1:50');
    const corte = des(d, 'corte-A');
    expect(corte.lista.fills.length).toBeGreaterThan(5);
  });
});

describe('regras comuns', () => {
  const todosOsDetalhes = (): DetalheElemento[] => [
    ...E.pilares.map((i) => detalharPilar(E.project, i, EN)),
    ...E.sapatas.map((i) => detalharSapata(E.project, i, EN)),
    ...E.blocos.map((i) => detalharBloco(E.project, i, EN)),
    ...E.estacas.map((i) => detalharEstaca(E.project, i, EN)),
    ...E.lajes.map((i) => detalharLaje(E.project, i, EN)),
  ];

  it('nenhum desenho tem hachura e todos têm título impresso', () => {
    for (const d of todosOsDetalhes()) {
      expect(d.desenhos.length).toBeGreaterThan(0);
      for (const x of d.desenhos) {
        expect(x.lista.strokes.every((s) => s.role !== undefined)).toBe(true);
        expect(JSON.stringify(x.lista).toLowerCase()).not.toContain('hatch');
        expect(x.caixa.maxX).toBeGreaterThan(x.caixa.minX);
        if (x.tipo !== 'simbologia' && x.tipo !== 'tabela') expect(x.titulo.length).toBeGreaterThan(0);
      }
    }
  });

  it('é determinístico e reutiliza o resultado pelo cache', () => {
    for (const fn of [detalharPilar, detalharSapata, detalharBloco, detalharEstaca, detalharLaje]) {
      const id = fn === detalharPilar ? 'p1' : fn === detalharSapata ? 's_p1' : fn === detalharBloco ? 'b1' : fn === detalharEstaca ? 'e1' : 'l1';
      const a = fn(E.project, id, EN);
      expect(fn(E.project, id, EN)).toBe(a);
      expect(JSON.stringify(fn(E.project, id, { ...EN, perfil: 'cor' }).desenhos[0]!.lista)).not.toBe(JSON.stringify(a.desenhos[0]!.lista));
    }
  });

  it('id de outro tipo ou sem armadura não gera desenho', () => {
    expect(detalharPilar(E.project, 's_p1').desenhos).toEqual([]);
    expect(detalharSapata(E.project, 'p1').avisos).toContain('nao-e-sapata');
    expect(detalharLaje(E.project, 'nao-existe').desenhos).toEqual([]);
  });

  it('textos nos 7 idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const d = detalharPilar(E.project, 'p1', { lang });
      expect(textos(des(d, 'vista-H')).some((x) => x.includes(d.marca))).toBe(true);
    }
    expect(textos(des(detalharPilar(E.project, 'p1', { lang: 'de' }), 'vista-H'))[0]).toBeTruthy();
  });
});

describe('tema 9: tabela de ferros e tabela de pesos por elemento', () => {
  it('traz posição, bitola, quantidade, comprimentos e linhas TOTAL por bitola, e o acréscimo no cabeçalho dos pesos', () => {
    const d = detalharPilar(E.project, 'p2', { ...EN, perdaPct: 10 });
    const tf = textos(des(d, 'tabela-ferros'));
    expect(tf).toEqual(expect.arrayContaining(['REBAR SCHEDULE', 'POS', 'N1', 'N2', 'TOTAL ø6.3']));
    const tp = textos(des(d, 'resumo'));
    expect(tp).toContain('WEIGHT + 10 % (kg)');
    expect(tp).toContain('TOTAL WEIGHT');
  });
  it('todos os elementos estruturais armados terminam com as duas tabelas', () => {
    for (const d of [detalharSapata(E.project, 's_p1', EN), detalharBloco(E.project, 'b1', EN), detalharEstaca(E.project, 'e1', EN), detalharLaje(E.project, 'l1', EN)]) {
      expect(ids(d).filter((i) => !i.endsWith('-estacas')).slice(-3)).toEqual(['tabela-ferros', 'resumo', 'ganchos']);
    }
    // Bloco com gaiola nas estacas: quadros próprios das estacas, depois dos do bloco.
    expect(ids(detalharBloco(E.project, 'b1', EN)).slice(-5)).toEqual(['tabela-ferros', 'resumo', 'tabela-ferros-estacas', 'resumo-estacas', 'ganchos']);
  });
});

describe('laje: continuidade sobre o apoio e planta geral com vizinhas', () => {
  it('mostra a laje, a viga de apoio, a vizinha e a barra negativa, com a planta geral das lajes ao redor', () => {
    const d = detalharLaje(E.project, 'l1', EN);
    const cont = textos(des(d, 'continuidade'));
    expect(cont).toEqual(expect.arrayContaining(['SLAB L1', 'SLAB L2', 'Beam V1', 'beam axis', 'FRONT VIEW']));
    expect(cont.some((x) => /^28 N3 /.test(x))).toBe(true);
    const geral = textos(des(d, 'planta-geral'));
    expect(geral).toEqual(expect.arrayContaining(['L1', 'L2', 'V1']));
  });
});
