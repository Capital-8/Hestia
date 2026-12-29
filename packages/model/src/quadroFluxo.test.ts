import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type ModuloQuadro,
  type Project,
} from './index.ts';
import {
  bornesInferioresComCircuito,
  destaqueDoCircuito,
  destaqueDoDisjuntor,
  diagnosticoFluxoQuadro,
  entradasDeEletrodutoDoQuadro,
  limparCacheFluxoQuadro,
  resolverFluxoDoCircuito,
  resolverFluxoDoQuadro,
} from './quadroFluxo.ts';

const FAMILIAS = [ID_QUADRO_ELETRICO, 'fam_tomada_2p_t', 'fam_caixa_4x2'];
function familias(): Record<string, Familia> {
  return Object.fromEntries(FAMILIAS.map((id) => [id, structuredClone(familiaDaBiblioteca(id)!)]));
}
const comp = (id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});
function circuito(id: string, pontos: string[], extra: Partial<CircuitoEletrico> = {}): CircuitoEletrico {
  return { id, nome: id, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: pontos.map((componenteId) => ({ componenteId, potenciaVA: 100 })), ...extra };
}
function projeto(mods: ModuloQuadro[], pontos: Component[], circuitos: CircuitoEletrico[], extra: Partial<Component> = {}, valores: Component['values'] = {}): Project {
  const p = createEmptyProject('fluxo');
  p.componentFamilies = familias();
  p.elements.qd = comp('qd', ID_QUADRO_ELETRICO, 0, 0, { typeId: 'dn20', modulos: mods, values: valores, ...extra });
  for (const pt of pontos) p.elements[pt.id] = pt;
  p.circuitosEletricos = Object.fromEntries(circuitos.map((c) => [c.id, c]));
  return p;
}

describe('fluxo dos circuitos do quadro', () => {
  it('cada módulo com circuito tem borne inferior nomeado e entrada automática pelo lado do destino', () => {
    limparCacheFluxoQuadro();
    const mods: ModuloQuadro[] = [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'C1' }, { id: 'm2', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'C2' }];
    const p = projeto(mods, [comp('t1', 'fam_tomada_2p_t', 3, 1, { z: 2.2 }), comp('t2', 'fam_tomada_2p_t', 3, 1, { z: -0.5 })], [circuito('C1', ['t1']), circuito('C2', ['t2'])]);
    const bornes = bornesInferioresComCircuito(p, p.elements.qd as Component);
    expect(bornes.map((b) => [b.id, b.circuitoId])).toEqual([['borne_saida_m1', 'C1'], ['borne_saida_m2', 'C2']]);
    const r = resolverFluxoDoQuadro(p, 'qd');
    const c1 = r.porCircuito.get('C1')!;
    const c2 = r.porCircuito.get('C2')!;
    expect(c1.ladoDestino).toBe('topo');
    expect(c1.entrada?.lado).toBe('topo');
    expect(c2.ladoDestino).toBe('base');
    expect(c2.entrada?.lado).toBe('base');
    expect(c1.condutores.map((x) => x.papel)).toEqual(['fase', 'neutro', 'terra']);
    expect(c1.condutores.every((x) => x.pontosLocais.length >= 2)).toBe(true);
    expect(c1.condutores[0]!.material).toBe('comp_terminal_fase_vermelho');
    expect(c1.condutores[1]!.material).toBe('comp_fio_neutro_azul_claro');
    expect(c1.condutores[2]!.material).toBe('comp_fio_terra_verde_amarelo');
  });

  it('aceita entrada manual e avisa quando ela está insuficiente, com o diâmetro necessário', () => {
    limparCacheFluxoQuadro();
    const mods: ModuloQuadro[] = [{ id: 'm1', tipo: '1P', polos: 1, corrente: 50, circuitoId: 'C1' }];
    const p = projeto(mods, [comp('t1', 'fam_tomada_2p_t', 3, 1, { z: 2.2 })], [circuito('C1', ['t1'], { entradaQuadroId: 'a' })]);
    const fluxo = resolverFluxoDoCircuito(p, 'qd', 'C1')!;
    expect(fluxo.entradaId).toBe('a');
    expect(fluxo.entradaManual).toBe(true);
    expect(fluxo.dnNecessario).toBe(25);
    const av = fluxo.avisos.find((x) => x.codigo === 'quadro-fluxo-entrada-insuficiente');
    expect(av).toBeDefined();
    expect(av!.diametroNecessarioMm).toBe(25);
    expect(av!.mensagem).toMatch(/diâmetro necessário: DN 25 mm/);
  });

  it('avisa entrada ocupada quando outra entrada já foi tomada por outro circuito', () => {
    limparCacheFluxoQuadro();
    const mods: ModuloQuadro[] = [
      { id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'C1' },
      { id: 'm2', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'C2' },
    ];
    const p = projeto(mods, [comp('t1', 'fam_tomada_2p_t', 3, 1, { z: 2.2 }), comp('t2', 'fam_tomada_2p_t', 3, 1, { z: 2.2 })], [
      circuito('C1', ['t1']),
      circuito('C2', ['t2'], { entradaQuadroId: 'a' }),
    ]);
    // C1 escolhe a primeira livre; C2 manual na mesma entrada deve avisar que está ocupada.
    const res = resolverFluxoDoQuadro(p, 'qd');
    const c1 = res.porCircuito.get('C1')!;
    const c2 = res.porCircuito.get('C2')!;
    // Ordenação por módulo: C1 pega a; C2 manual em a conflita.
    expect(c1.entradaId).toBeDefined();
    const av = c2.avisos.find((x) => x.codigo === 'quadro-fluxo-entrada-ocupada');
    if (c1.entradaId === 'a') expect(av).toBeDefined();
    else expect(c2.entradaId).toBe('a');
  });

  it('seleção do disjuntor destaca o circuito inteiro e a do circuito destaca o módulo', () => {
    limparCacheFluxoQuadro();
    const mods: ModuloQuadro[] = [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'C1' }];
    const p = projeto(mods, [comp('t1', 'fam_tomada_2p_t', 3, 1, { z: 2.2 })], [circuito('C1', ['t1'])]);
    const d = destaqueDoDisjuntor(p, 'qd', 'm1');
    expect(d.circuitoIds).toEqual(['C1']);
    expect(d.moduloIds).toEqual(['m1']);
    expect(d.idsElementos).toContain('t1');
    const dc = destaqueDoCircuito(p, 'C1');
    expect(dc.moduloIds).toEqual(['m1']);
    expect(dc.idsElementos).toContain('t1');
    expect(dc.quadroId).toBe('qd');
  });

  it('60 circuitos e 500 pontos: cache por circuito só recalcula o circuito alterado', () => {
    limparCacheFluxoQuadro();
    diagnosticoFluxoQuadro.reset();
    const mods: ModuloQuadro[] = Array.from({ length: 60 }, (_, i) => ({ id: `m${i + 1}`, tipo: '1P', polos: 1, corrente: 16, circuitoId: `C${i + 1}` }));
    const pontos: Component[] = Array.from({ length: 500 }, (_, i) => comp(`t${i + 1}`, 'fam_tomada_2p_t', (i % 25) * 0.5, Math.floor(i / 25) * 0.5, { z: i % 2 === 0 ? 2.2 : 0.3 }));
    const circuitos: CircuitoEletrico[] = Array.from({ length: 60 }, (_, i) => {
      const ids: string[] = [];
      for (let k = 0; k < 500; k++) if (k % 60 === i) ids.push(`t${k + 1}`);
      return circuito(`C${i + 1}`, ids);
    });
    const p0 = createEmptyProject('fluxo-60');
    p0.componentFamilies = familias();
    p0.elements.qd = comp('qd', ID_QUADRO_ELETRICO, 0, 0, { typeId: 'dn20', modulos: mods, values: { modulosDIN: 72 } });
    for (const pt of pontos) p0.elements[pt.id] = pt;
    p0.circuitosEletricos = Object.fromEntries(circuitos.map((c) => [c.id, c]));
    const t0 = performance.now();
    const r1 = resolverFluxoDoQuadro(p0, 'qd');
    const ms = performance.now() - t0;
    expect(r1.circuitos).toHaveLength(60);
    expect(diagnosticoFluxoQuadro.calculos).toBe(60);
    console.log(`[fluxo] 60 circuitos/500 pontos: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(8000);
    diagnosticoFluxoQuadro.reset();
    const r2 = resolverFluxoDoQuadro(p0, 'qd');
    expect(r2.circuitos).toHaveLength(60);
    expect(diagnosticoFluxoQuadro.calculos).toBe(0);
    expect(diagnosticoFluxoQuadro.acertos).toBe(60);

    // Mover um ponto do circuito C1 não recalcula os outros 59 circuitos.
    const p1: Project = { ...p0, elements: { ...p0.elements, t1: { ...(p0.elements.t1 as Component), x: 4 } } };
    diagnosticoFluxoQuadro.reset();
    resolverFluxoDoQuadro(p1, 'qd');
    expect(diagnosticoFluxoQuadro.calculos).toBe(1);
    expect(diagnosticoFluxoQuadro.acertos).toBe(59);
    expect(diagnosticoFluxoQuadro.invalidacoes).toBe(1);

    // Mudar o módulo do circuito C2 também recalcula só ele.
    const mods2 = mods.map((m) => (m.id === 'm2' ? { ...m, corrente: 20 } : m));
    const p2: Project = { ...p1, elements: { ...p1.elements, qd: { ...(p1.elements.qd as Component), modulos: mods2 } } };
    diagnosticoFluxoQuadro.reset();
    resolverFluxoDoQuadro(p2, 'qd');
    expect(diagnosticoFluxoQuadro.calculos).toBe(1);
    expect(diagnosticoFluxoQuadro.acertos).toBe(59);
  });

  it('entradas do quadro vêm da família, com DN e lado', () => {
    const p = projeto([], [], []);
    const es = entradasDeEletrodutoDoQuadro(p, p.elements.qd as Component);
    expect(es).toHaveLength(12);
    expect(es.find((e) => e.id === 'a')?.lado).toBe('topo');
    expect(es.find((e) => e.id === 'c')?.lado).toBe('base');
    expect(es.every((e) => e.dn === 20)).toBe(true);
  });
});
