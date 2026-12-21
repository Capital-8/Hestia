import { describe, expect, it } from 'vitest';
import { detalharBloco, detalharEstaca, detalharLaje, detalharPilar, detalharSapata } from './index.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import type { DesenhoDetalhe, DetalheElemento } from './tipos.ts';

const E = projetoEstrutural();
const EN = { lang: 'en' as const };
const textos = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);
const ids = (d: DetalheElemento): string[] => d.desenhos.map((x) => x.id);
const des = (d: DetalheElemento, id: string): DesenhoDetalhe => d.desenhos.find((x) => x.id === id)!;
const todos = (d: DetalheElemento): string[] => d.desenhos.flatMap(textos);

describe('pilar', () => {
  it('seção 1:20 e vistas H e B 1:35, com título e escala', () => {
    for (const id of E.pilares) {
      const d = detalharPilar(E.project, id, EN);
      expect(ids(d)).toEqual(['secao', 'vista-H', 'vista-B', 'quadro-lances', 'tabela-ferros', 'resumo', 'ganchos']);
      expect(des(d, 'secao').textoEscala).toBe('SCALE 1:20');
      expect(des(d, 'vista-H').textoEscala).toBe('SCALE 1:35');
      expect(textos(des(d, 'vista-H'))).toContain(`${d.marca} VIEW H`);
    }
  });

  it('seção com círculos cheios das barras, legenda por grupo e estribo desdobrado com a chamada da zona', () => {
    const d = detalharPilar(E.project, 'p2', EN);
    const s = des(d, 'secao');
    const t = textos(s);
    expect(t).toContain('30');
    expect(t.some((x) => /^12 N2 ø6\.3 c\/15 C=\d+$/.test(x))).toBe(true);
    // 8 barras de ø12,5 aparecem em grupos pelas fileiras (3 + 2 + 3)
    expect(t.filter((x) => /ø12\.5$/.test(x)).join(' ')).toMatch(/3 ø12\.5/);
    expect(s.lista.fills.filter((f) => f.color === s.lista.fills[0]!.color).length).toBe(1);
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
    expect(textos(des(detalharPilar(E.project, 'p1', { ...EN, marcasIguais: ['P7'] }), 'secao'))).toContain('SECTION P1=P7');
    expect(textos(des(detalharPilar(E.project, 'p3', EN), 'secao')).some((x) => x.startsWith('ø34'))).toBe(true);
  });
});

describe('sapata', () => {
  it('planta e corte A 1:25 mais as formas das barras dobradas', () => {
    const d = detalharSapata(E.project, 's_p1', EN);
    expect(ids(d)).toEqual(expect.arrayContaining(['planta', 'corte-A', 'forma-N1', 'forma-N2', 'forma-N3']));
    expect(des(d, 'planta').textoEscala).toBe('SCALE 1:25');
    expect(textos(des(d, 'planta'))).toEqual(expect.arrayContaining(['150', '120', 'A']));
    const t = textos(des(d, 'corte-A'));
    expect(t.some((x) => /^14 N1 ø8\.0 c\/12 C=\d+$/.test(x))).toBe(true);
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
    expect(textos(des(d, 'planta'))).toContain('B1 2xø30 PLAN');
    expect(todos(d).some((x) => /\(STIRRUPS\)$/.test(x))).toBe(true);
    expect(textos(des(d, 'resumo'))).toContain('TOTAL WEIGHT');
  });

  it('estaca: seção com cobrimento cotado, vista com arrasamento e ponta, FV e FH, volume de concreto', () => {
    const d = detalharEstaca(E.project, 'e2', EN);
    expect(ids(d)).toEqual(['secao', 'vista', 'forma-N2', 'tabela-ferros', 'resumo', 'ganchos']);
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
        if (x.tipo !== 'simbologia' && x.tipo !== 'tabela') expect(textos(x).join(' ')).toContain(x.titulo.split(' ')[0]!);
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
      expect(ids(d).slice(-3)).toEqual(['tabela-ferros', 'resumo', 'ganchos']);
    }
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
