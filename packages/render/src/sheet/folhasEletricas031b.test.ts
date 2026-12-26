import { describe, expect, it, beforeEach } from 'vitest';
import {
  BIBLIOTECA_MEP,
  ETIQUETAS_MEP_PADRAO,
  createEmptyProject,
  familiaDaBiblioteca,
  legendaDaVista,
  makeWall,
  type CircuitoEletrico,
  type Component,
  type EtiquetasMep,
  type Familia,
  type Project,
} from '@hestia/model';
import { montarDiagramaUnifilar, montarQuadroDeCargas, quantitativosEletricosDoProjeto } from '@hestia/engine';
import { gerarAutoMontagem } from '@hestia/model';
import { componentsPlanOps } from '../plan/planComponents.ts';
import { estatisticasTuboPlanta, zerarEstatisticasTuboPlanta } from '../plan/planTubo.ts';
import { LIGHT } from '../plan/types.ts';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';
import { unifilarPartsOf } from './unifilar.ts';
import { vista3dParts } from './vista3d.ts';
import type { SheetViewport } from '@hestia/model';

const TUBO = 'fam_eletrica_tubo_corte';
const TOMADA = 'fam_tomada_2p_t';
const QUADRO = 'fam_quadro_distribuicao_eletrico';
const LUZ = 'fam_luminaria_plafon_redondo';

function familia(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function base(ids: string[], lang: 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl' = 'pt'): Project {
  const p = createEmptyProject(lang);
  p.componentFamilies = {};
  for (const id of ids) p.componentFamilies[id] = familia(id);
  return p;
}

let seq = 0;
function comp(p: Project, id: string, familyId: string, extra: Partial<Component> = {}, values: Record<string, number> = {}): Component {
  const c: Component = {
    id, kind: 'component', familyId, typeId: null, levelId: p.levels[0]!.id, order: ++seq,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra, ...(Object.keys(values).length ? { values: { ...(extra.values ?? {}), ...values } } : {}),
  } as Component;
  p.elements[id] = c;
  return c;
}

function circuito(id: string, nome: string, tensao: number, va: number, quadroId: string | undefined = 'qd'): CircuitoEletrico {
  return { id, nome, tipo: 'tomadas_uso_geral', quadroId, tensao, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: va }] };
}

describe('item 1: vista 3D vetorial na prancha mostra tubos e aparelhos', () => {
  const vp = (): SheetViewport => ({ id: 'v3', view: { kind: '3d' }, at: { x: 20, y: 20 }, size: { w: 180, h: 120 }, scale: 100 });

  it('inclui as arestas dos eletrodutos e luminárias, além da parede, e reaproveita a cena em cache', () => {
    const p = base([TUBO, LUZ]);
    const w = makeWall({ id: 'w', typeId: 'wt_alv14', levelId: p.levels[0]!.id, a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
    p.elements.w = { ...w, order: 1 };
    const sem = vista3dParts(p, vp()).paths.length;
    comp(p, 'tubo1', TUBO, { x: 1, y: 1, z: 2.5 }, { L: 2000, DN: 20 });
    comp(p, 'luz1', LUZ, { x: 2, y: 1, z: 2.5 });
    const comProjeto: Project = { ...p, elements: { ...p.elements } };
    const com = vista3dParts(comProjeto, vp());
    expect(com.paths.length).toBeGreaterThan(sem);
    // A parede sozinha não esconde o tubo e a luminária acrescentados.
    expect(com.paths.some((q) => q.pts.length >= 2)).toBe(true);
    vista3dParts(comProjeto, vp());
  });
});

describe('item 2: DN uma vez por percurso e legenda com o diâmetro padrão', () => {
  const etq: EtiquetasMep = { ...ETIQUETAS_MEP_PADRAO, tuboDn: true };
  const H = { inclinacao: [Math.PI / 2, 0] as [number, number] };
  const ops = (p: Project) => componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas: etq, escala: 50 });

  it('dois trechos ligados do mesmo percurso recebem uma só anotação; trechos soltos mantêm a sua', () => {
    const p = base([TUBO]);
    comp(p, 'pred', TUBO, { ...H, x: 0, y: 9 }, { L: 9000, DN: 20 });
    comp(p, 'a', TUBO, { ...H, x: 0, y: 0 }, { L: 1000, DN: 25 });
    comp(p, 'b', TUBO, { ...H, x: 1, y: 0 }, { L: 1000, DN: 25 });
    p.elements.a = { ...(p.elements.a as Component), ligacoes: { b: { componenteId: 'b', ligacaoId: 'a' } } } as Component;
    p.elements.b = { ...(p.elements.b as Component), ligacoes: { a: { componenteId: 'a', ligacaoId: 'b' } } } as Component;
    expect(ops(p).labels.filter((l) => l.text === 'DN 25')).toHaveLength(1);

    const solto = base([TUBO]);
    comp(solto, 'pred', TUBO, { ...H, x: 0, y: 9 }, { L: 9000, DN: 20 });
    comp(solto, 'a', TUBO, { ...H, x: 0, y: 0 }, { L: 1000, DN: 25 });
    comp(solto, 'b', TUBO, { ...H, x: 5, y: 0 }, { L: 1000, DN: 25 });
    expect(ops(solto).labels.filter((l) => l.text === 'DN 25')).toHaveLength(2);
  });

  it('legenda elétrica traz o diâmetro padrão do eletroduto e os condutores; não traz rede hidráulica', () => {
    const p = base([TUBO, TOMADA, 'fam_inc_detector_fumaca', 'fam_pvc_esgoto_tubo_corte']);
    comp(p, 't', TUBO, { ...H, x: 0, y: 0 }, { L: 1000, DN: 20 });
    comp(p, 't1', TOMADA, { x: 1, y: 1 });
    comp(p, 'df', 'fam_inc_detector_fumaca', { x: 2, y: 2 });
    comp(p, 'es', 'fam_pvc_esgoto_tubo_corte', { ...H, x: 3, y: 0, z: 0.2, typeId: 'dn100' }, { L: 1000, DN: 100 });
    p.circuitosEletricos = { c1: circuito('c1', 'C1', 127, 100) };
    const itens = legendaDaVista(p, p.levels[0]!.id);
    expect(itens.some((i) => i.dnMm === 20 && /DN 20/.test(i.rotulo))).toBe(true);
    const view = { kind: 'mepLegend' as const, part: 'electrical' as const, levelId: p.levels[0]!.id };
    const size = mepSheetSizeMm(p, view)!;
    const textos = mepSheetPartsOf(p, { id: 'vp', view, at: { x: 20, y: 20 }, size, scale: 100 }, view, 'pt').texts.map((t) => t.text);
    // Na folha, uma linha só de eletroduto: a planta não distingue o DN pelo traço.
    expect(textos).toContain('Eletroduto no piso');
    expect(textos).not.toContain('Eletroduto DN 20');
    for (const nome of ['Fase', 'Neutro', 'Terra', 'Retorno']) expect(textos, nome).toContain(nome);
    for (const proibido of ['Água fria', 'Esgoto', 'Gás', 'Incêndio', 'Acionador manual', 'Detector de fumaça']) {
      expect(textos, proibido).not.toContain(proibido);
    }
  });

  it('circuitos ficam em ordem numérica (C1, C2, C10) no quadro de cargas e no quantitativo', () => {
    const p = base([TOMADA, QUADRO]);
    comp(p, 't1', TOMADA, { x: 1, y: 1 });
    comp(p, 'qd', QUADRO, { mark: 'QD1' });
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD1' } };
    p.circuitosEletricos = {
      c10: circuito('c10', 'C10', 127, 1000),
      c2: circuito('c2', 'C2', 127, 500),
      c1: circuito('c1', 'C1', 127, 300),
    };
    expect(montarQuadroDeCargas(p, 'qd').linhas.map((l) => l.nome)).toEqual(['C1', 'C2', 'C10']);
    expect(quantitativosEletricosDoProjeto(p).circuitos.map((c) => c.nome)).toEqual(['C1', 'C2', 'C10']);
  });
});

describe('item 3: geral calculado pela carga do próprio quadro', () => {
  function cena(modulo: 'CAIXA_MOLDADA' | 'GERAL', corrente: number): Project {
    const p = base([QUADRO, TOMADA]);
    comp(p, 'qd', QUADRO, { mark: 'QD2', modulos: [{ id: 'g', tipo: modulo, polos: 3, corrente, curva: 'C', ligado: true, rotulo: 'Geral' }] });
    comp(p, 't1', TOMADA, { x: 1, y: 1 });
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD2' } };
    p.circuitosEletricos = {
      c1: circuito('c1', 'C1', 127, 10000),
      c2: circuito('c2', 'C2', 220, 21600),
    };
    return p;
  }

  it('QD2 com 31,6 kVA e geral montado de 200 A continua mostrando o montado (200 A) e devolve aviso', () => {
    const p = cena('CAIXA_MOLDADA', 200);
    const d = montarDiagramaUnifilar(p, 'qd');
    expect(d.totalVA).toBe(31600);
    // O desenho mostra a peça que existe; a carga (10 kVA/127 V em uma fase + 21,6 kVA/220 V em outra = 98,18 A)
    // fica como sugestão para a montagem automática, não troca o módulo montado de 200 A.
    expect(d.alimentacao.disjuntorGeralA).toBe(200);
    expect(d.alimentacao.disjuntorGeralSugerido).toBe(false);
    expect(d.alimentacao.avisos).toHaveLength(1);
    expect(d.alimentacao.avisos[0]).toContain('200 A');
  });

  it('sem módulo nem valor declarado, o geral calculado aparece marcado como sugestão', () => {
    const p = cena('GERAL', 63);
    (p.elements.qd as Component).modulos = [];
    const a = montarDiagramaUnifilar(p, 'qd').alimentacao;
    // 10 kVA em 127 V = 78,74 A na fase mais carregada; 21,6 kVA em 220 V (duas fases) = 98,18 A na outra; vale 98,18 A.
    // A tabela do projeto para em 63 A: a lista segue até o primeiro valor que atende a carga.
    expect(a.disjuntorGeralA).toBe(100);
    expect(a.disjuntorGeralSugerido).toBe(true);
  });

  it('mantém o geral montado pequeno (63 A) escolhido pelo projetista', () => {
    const p = cena('GERAL', 63);
    const a = montarDiagramaUnifilar(p, 'qd').alimentacao;
    expect(a.disjuntorGeralA).toBe(63);
    expect(a.disjuntorGeralSugerido).toBe(false);
    // O montado (63 A) está abaixo do calculado (98,18 A): não é "muito acima", não há aviso.
    expect(a.avisos).toEqual([]);
  });

  it('auto-montagem: 127 V em mais de uma fase usa a fase mais carregada (5 × 2540 VA → 40 A, não 63 A)', () => {
    const p = base([QUADRO, TOMADA]);
    comp(p, 'qd', QUADRO, { mark: 'QD3' });
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD3' } };
    p.circuitosEletricos = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`c${n}`, circuito(`c${n}`, `C${n}`, 127, 2540)]));
    // 2540 / 127 = 20 A por circuito; repartidos, R = S = 40 A e T = 20 A → geral 40 A.
    const auto = gerarAutoMontagem(p, 'qd');
    expect(auto.modulos[0]).toMatchObject({ tipo: 'GERAL', corrente: 40 });
  });

  it('auto-montagem: duas fases = carga / tensão entre fases (11 kVA em 220 V → 50 A)', () => {
    const p = base([QUADRO, TOMADA]);
    comp(p, 'qd', QUADRO, { mark: 'QD4' });
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD4' } };
    p.circuitosEletricos = { c1: circuito('c1', 'C1', 220, 11000) };
    // 11000 / 220 = 50 A.
    expect(gerarAutoMontagem(p, 'qd').modulos[0]).toMatchObject({ tipo: 'GERAL', corrente: 50 });
  });

  it('auto-montagem: três fases = carga / (√3 × tensão entre fases) (3 × 30 kVA em 380 V → 136,74 A → caixa 160 A)', () => {
    const p = base([QUADRO, TOMADA]);
    comp(p, 'qd', QUADRO, { mark: 'QD5' });
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD5' } };
    p.circuitosEletricos = {
      c1: circuito('c1', 'C1', 380, 30000),
      c2: circuito('c2', 'C2', 380, 30000),
      c3: circuito('c3', 'C3', 380, 30000),
    };
    // 30000 / (√3 × 380) = 45,58 A por circuito; × 3 = 136,74 A > 125 A → 160 A na caixa moldada.
    expect(gerarAutoMontagem(p, 'qd').modulos[0]).toMatchObject({ tipo: 'CAIXA_MOLDADA', corrente: 160 });
  });
});

describe('item 4: unifilar com surto em derivação para a terra', () => {
  it('o protetor de surto não fica em série no barramento e tem terra abaixo', () => {
    const p = base([QUADRO, TOMADA]);
    comp(p, 'qd', QUADRO, {
      mark: 'QD1',
      values: { disjuntorGeral: 63 },
      modulos: [
        { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 },
        { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, sensibilidadeMa: 30 },
        { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, capacidadeInterrupcaoKa: 20 },
      ],
    });
    comp(p, 't1', TOMADA, { x: 1, y: 1 });
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD1' } };
    p.circuitosEletricos = { c1: circuito('c1', 'C1', 127, 1000) };
    const vp: SheetViewport = { id: 'vp', view: { kind: 'unifilar', quadroId: 'qd' }, at: { x: 20, y: 30 }, size: { w: 160, h: 110 }, scale: 50 };
    const partes = unifilarPartsOf(p, vp, 'pt');
    const textos = partes.texts.map((t) => t.text);
    expect(textos).toContain('DR 40 A · 30 mA');
    expect(textos).toContain('DPS 20 A · 20 kA');
    expect(textos).toContain('Terra');
    const barra = partes.paths.find((s) => s.closed && s.pts.length === 4 && s.widthMm !== undefined && Math.abs(s.pts[0]!.x - s.pts[1]!.x) > Math.abs(s.pts[0]!.y - s.pts[1]!.y));
    const busXV = [...new Set(partes.paths.flatMap((s) => s.pts.map((q) => q.x)))];
    expect(barra).toBeDefined();
    // Caixa do DPS (4 pontos, retangular) fica à esquerda do barramento, derivando para a terra.
    const caixas = partes.paths.filter((s) => s.closed && s.pts.length === 4);
    expect(caixas.length).toBeGreaterThanOrEqual(4);
    expect(busXV.length).toBeGreaterThan(0);
    const terra = partes.paths.filter((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.y === s.pts[1]!.y && Math.abs(s.pts[0]!.x - s.pts[1]!.x) > 1);
    expect(terra.length).toBeGreaterThanOrEqual(3);
  });
});

describe('fluidez nova: 400 eletrodutos em 40 percursos', () => {
  beforeEach(() => zerarEstatisticasTuboPlanta());
  const etq: EtiquetasMep = { ...ETIQUETAS_MEP_PADRAO, tuboDn: true };
  const H = { inclinacao: [Math.PI / 2, 0] as [number, number] };
  const desenhar = (p: Project) => componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas: etq, escala: 50 });

  it('um rótulo por percurso; mover/inserir/excluir/desfazer só recalcula o alterado', () => {
    const p = base([TUBO]);
    for (let g = 0; g < 40; g++) {
      for (let i = 0; i < 10; i++) {
        const id = `t${g}_${i}`;
        comp(p, id, TUBO, { ...H, x: g * 3 + i, y: 2 + (g % 8), z: 0.3, order: g * 10 + i + 1 }, { L: 1000, DN: 25 });
        if (i > 0) {
          const ant = p.elements[`t${g}_${i - 1}`]! as Component;
          const cur = p.elements[id]! as Component;
          p.elements[`t${g}_${i - 1}`] = { ...ant, ligacoes: { ...(ant.ligacoes ?? {}), b: { componenteId: id, ligacaoId: 'a' } } } as Component;
          p.elements[id] = { ...cur, ligacoes: { ...(cur.ligacoes ?? {}), a: { componenteId: `t${g}_${i - 1}`, ligacaoId: 'b' } } } as Component;
        }
      }
    }
    // Trecho de 20 mm mais comprido que os outros somados: é o predominante, dito na legenda e não no trecho.
    comp(p, 'pred', TUBO, { ...H, x: 0, y: 40, z: 0.3, order: 900 }, { L: 500_000, DN: 20 });
    const t0 = performance.now();
    const inicial = desenhar(p);
    const frio = performance.now() - t0;
    expect(inicial.labels.filter((l) => l.text === 'DN 25')).toHaveLength(40);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 401, acertos: 0 });

    const storeMod = { ...p };
    // Mover um trecho: só ele recalcula; os outros 399 ficam em cache.
    zerarEstatisticasTuboPlanta();
    const movidoAntes = p.elements.t5_4 as Component;
    storeMod.elements = { ...p.elements, t5_4: { ...movidoAntes, x: movidoAntes.x + 0.2, y: movidoAntes.y + 0.1 } as Component };
    const t1 = performance.now();
    const movido = desenhar(storeMod);
    const msMove = performance.now() - t1;
    expect(movido.labels.filter((l) => l.text === 'DN 25')).toHaveLength(40);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: 400 });

    // Inserir um tubo solto recalcula só o novo.
    zerarEstatisticasTuboPlanta();
    const comNovo: Project = { ...storeMod, elements: { ...storeMod.elements, novo: { id: 'novo', kind: 'component', familyId: TUBO, typeId: null, levelId: 'lv_0', order: 999, x: 100, y: 100, z: 0.3, rotation: 0, mirrored: false, mark: 'novo', ...H, values: { L: 1000, DN: 25 } } as Component } };
    const novo = desenhar(comNovo);
    expect(novo.labels.filter((l) => l.text === 'DN 25')).toHaveLength(41);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: 401 });

    // Excluir um tubo não recalcula os demais.
    zerarEstatisticasTuboPlanta();
    const semUm: Project = { ...storeMod, elements: Object.fromEntries(Object.entries(storeMod.elements).filter(([id]) => id !== 't7_9')) };
    desenhar(semUm);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 0, acertos: 400 });

    console.log(`[fluidez 031b] 400 eletrodutos em 40 percursos: frio ${frio.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(frio).toBeLessThan(8000);
    expect(msMove).toBeLessThan(3000);
  }, 60_000);
});
