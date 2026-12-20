import { createEmptyProject, familiaDaBiblioteca, makeLevel, ProjectStore, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { cotaHorizontal, dnDoEletroduto, planejarCaixasDePassagem, planejarReconexaoDosEletrodutos, tipoIdDoDn } from './eletrodutoFacil.ts';

/*
 * Eletroduto fácil (ficha M55): DN pelas pontas, cota da laje menos o desconto e caixas de passagem pelos limites das notas
 * (15000 mm de trecho reto, 3 curvas entre caixas).
 */

const IDS = ['fam_quadro_distribuicao_eletrico', 'fam_tomada_2p_t', 'fam_caixa_4x4'];
const FAMILIAS: Familia[] = IDS.map((id) => structuredClone(familiaDaBiblioteca(id)!));
const comp = (id: string, familyId: string): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id,
});

function projeto(extra: Partial<Project> = {}): Project {
  return {
    ...createEmptyProject('t'),
    componentFamilies: Object.fromEntries(FAMILIAS.map((f) => [f.id, f])),
    ...extra,
  };
}
const p0 = projeto();
const pt = (x: number, y: number) => ({ x, y });

describe('M55: DN do eletroduto', () => {
  it('entre dispositivo e caixa vale o DN leve; com o quadro, o alimentador', () => {
    expect(dnDoEletroduto(p0, comp('t', 'fam_tomada_2p_t'), comp('c', 'fam_caixa_4x4'))).toBe(20);
    expect(dnDoEletroduto(p0, comp('t', 'fam_tomada_2p_t'), comp('q', 'fam_quadro_distribuicao_eletrico'))).toBe(40);
    expect(dnDoEletroduto(p0, comp('q', 'fam_quadro_distribuicao_eletrico'), undefined)).toBe(40);
    expect(dnDoEletroduto(p0, undefined, undefined)).toBe(20);
  });

  it('as notas mandam nos dois DN', () => {
    const p = projeto({ notasProjeto: { 'dn.eletroduto.leve': { valor: 25 }, 'dn.eletroduto.alimentador': { valor: 50 } } });
    expect(dnDoEletroduto(p, comp('t', 'fam_tomada_2p_t'), comp('c', 'fam_caixa_4x4'))).toBe(25);
    expect(dnDoEletroduto(p, comp('t', 'fam_tomada_2p_t'), comp('q', 'fam_quadro_distribuicao_eletrico'))).toBe(50);
  });

  it('tipoIdDoDn segue a convenção dn20', () => {
    expect(tipoIdDoDn(20)).toBe('dn20');
  });
});

describe('M55: cota horizontal', () => {
  it('sem pavimento acima: piso + pé-direito padrão menos o desconto da laje', () => {
    const base = projeto();
    const p = { ...base, levels: [base.levels[0]!] }; // o projeto vazio já tem um pavimento acima
    const lv = p.levels[0]!;
    expect(cotaHorizontal(p, lv.id)).toBeCloseTo(lv.elevation + p.defaults.wallHeight - 0.1, 6);
  });

  it('com pavimento acima: a cota dele menos o desconto, que a nota muda', () => {
    const base = projeto();
    const p = { ...base, levels: [base.levels[0]!, makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3.2 })] };
    expect(cotaHorizontal(p, p.levels[0]!.id)).toBeCloseTo(3.1, 6);
    const q = { ...p, notasProjeto: { 'eletroduto.descontoLaje': { valor: 150 } } };
    expect(cotaHorizontal(q, p.levels[0]!.id)).toBeCloseTo(3.05, 6);
  });

  it('nível inexistente lança', () => {
    expect(() => cotaHorizontal(p0, 'nada')).toThrow(/inexistente/);
  });
});

describe('M55: caixas de passagem', () => {
  it('trecho reto de 17 m: desligado só avisa; ligado põe 1 caixa no meio', () => {
    const trecho = { pontos: [pt(0, 0), pt(17, 0)] };
    const off = planejarCaixasDePassagem(p0, trecho);
    expect(off.caixas).toEqual([]);
    expect(off.avisos).toEqual([{ codigo: 'trecho_sem_caixa_longo', valor: 17000, limite: 15000 }]);
    const on = planejarCaixasDePassagem(p0, trecho, true);
    expect(on.avisos).toEqual([]);
    expect(on.caixas).toHaveLength(1);
    expect(on.caixas[0]).toMatchObject({ motivo: 'comprimento', distanciaMm: 8500 });
    expect(on.caixas[0]!.at.x).toBeCloseTo(8.5, 6);
  });

  it('trecho de 31 m pede 2 caixas por igual', () => {
    const on = planejarCaixasDePassagem(p0, { pontos: [pt(0, 0), pt(0, 31)] }, true);
    expect(on.caixas.map((c) => Math.round(c.distanciaMm))).toEqual([10333, 20667]);
  });

  it('trecho dentro do limite não cria nem avisa', () => {
    const t = { pontos: [pt(0, 0), pt(10, 0), pt(10, 5)] };
    expect(planejarCaixasDePassagem(p0, t, true)).toEqual({ caixas: [], avisos: [] });
    expect(planejarCaixasDePassagem(p0, t)).toEqual({ caixas: [], avisos: [] });
  });

  it('4 curvas: avisa desligado; ligado, a caixa entra no vértice da 4ª curva', () => {
    const zig = { pontos: [pt(0, 0), pt(1, 0), pt(1, 1), pt(2, 1), pt(2, 2), pt(3, 2)] };
    const off = planejarCaixasDePassagem(p0, zig);
    expect(off.avisos).toEqual([{ codigo: 'curvas_entre_caixas', valor: 4, limite: 3 }]);
    const on = planejarCaixasDePassagem(p0, zig, true);
    expect(on.caixas).toHaveLength(1);
    expect(on.caixas[0]).toMatchObject({ motivo: 'curvas', at: { x: 2, y: 2 } });
  });

  it('3 curvas ficam no limite e as notas mudam os limites', () => {
    const tres = { pontos: [pt(0, 0), pt(1, 0), pt(1, 1), pt(2, 1), pt(2, 2)] };
    expect(planejarCaixasDePassagem(p0, tres, true).caixas).toEqual([]);
    const p = projeto({ notasProjeto: { 'eletroduto.maxCurvasEntreCaixas': { valor: 2 }, 'eletroduto.maxTrechoSemCaixa': { valor: 500 } } });
    expect(planejarCaixasDePassagem(p, tres).avisos.map((a) => a.codigo)).toEqual(['trecho_sem_caixa_longo', 'curvas_entre_caixas']);
  });

  it('traçado vazio ou de um ponto não quebra', () => {
    expect(planejarCaixasDePassagem(p0, { pontos: [] })).toEqual({ caixas: [], avisos: [] });
    expect(planejarCaixasDePassagem(p0, { pontos: [pt(0, 0)] }, true)).toEqual({ caixas: [], avisos: [] });
  });
});

describe('M51/M55: troca da caixa com eletrodutos ligados', () => {
  const CAIXA_4X2 = structuredClone(familiaDaBiblioteca('fam_caixa_4x2')!);
  const CAIXA_4X4 = structuredClone(familiaDaBiblioteca('fam_caixa_4x4')!);
  const ELETRODUTO = structuredClone(familiaDaBiblioteca('fam_eletroduto_rigido')!);

  function projetoDeCaixa(elementos: Component[]): Project {
    return {
      ...createEmptyProject('t'),
      componentFamilies: Object.fromEntries([CAIXA_4X2, CAIXA_4X4, ELETRODUTO].map((f) => [f.id, structuredClone(f)])),
      elements: Object.fromEntries(elementos.map((e) => [e.id, e])),
    };
  }

  /** Caixa na face esquerda de uma parede ao longo de X: rotação π, face em y = 0,07, portas em x = origem e x = origem − L. */
  function caixa(id: string, familiaId: string, x: number, z: number, L: number, A: number, ligacoes?: Component['ligacoes']): Component {
    return {
      id, kind: 'component', familyId: familiaId, typeId: 'dn20', levelId: 'lv_0', order: 0,
      x, y: 0.07, z, rotation: Math.PI, mirrored: false, values: { L, A, hInst: 0 }, mark: id, ...(ligacoes ? { ligacoes } : {}),
    };
  }

  /** Eletroduto horizontal ao longo de X, da ponta A em `x0` até a ponta B em `x1`; válido para x1 > x0 e x1 < x0. */
  function eletroduto(id: string, x0: number, x1: number, y: number, z: number, ligacoes?: Component['ligacoes']): Component {
    return {
      id, kind: 'component', familyId: 'fam_eletroduto_rigido', typeId: 'dn20', levelId: 'lv_0', order: 0,
      x: x0, y, z, rotation: x1 >= x0 ? 0 : Math.PI, inclinacao: [Math.PI / 2, 0], mirrored: false,
      values: { L: Math.abs(x1 - x0) * 1000, DN: 20 }, mark: id, ...(ligacoes ? { ligacoes } : {}),
    };
  }

  it('4x2 vira 4x4: a ponta da direita vai para a porta nova (x 1,05 → 1,13) e o resto do trecho fica parado', () => {
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50, { a: { componenteId: 'e1', ligacaoId: 'a' } });
    const e1 = eletroduto('e1', 1.05, 2.05, 0.045, 0.3, { a: { componenteId: 'cx', ligacaoId: 'a' } });
    const nova = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual, e1]), { atual, nova, familia: CAIXA_4X4 });
    expect(r.ok).toBe(true);
    expect(r.patches).toHaveLength(1);
    expect(r.patches[0]!.id).toBe('e1');
    expect(r.patches[0]!.patch.x).toBeCloseTo(1.13, 9);
    expect(r.patches[0]!.patch.y).toBeCloseTo(0.045, 9);
    expect(r.patches[0]!.patch.z).toBeCloseTo(0.3, 9);
    expect(r.patches[0]!.patch.values?.L).toBeCloseTo(920, 6);
  });

  it('4x4 volta a 4x2: a porta da direita recua (x 1,13 → 1,05) e o trecho acompanha', () => {
    const atual = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100, { a: { componenteId: 'e1', ligacaoId: 'a' } });
    const e1 = eletroduto('e1', 1.13, 2.13, 0.045, 0.3, { a: { componenteId: 'cx', ligacaoId: 'a' } });
    const nova = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual, e1]), { atual, nova, familia: CAIXA_4X2 });
    expect(r.ok).toBe(true);
    expect(r.patches[0]!.patch.x).toBeCloseTo(1.05, 9);
    expect(r.patches[0]!.patch.values?.L).toBeCloseTo(1080, 6);
  });

  it('duas pontas ligadas: só a porta que anda muda; a outra mantém o comprimento', () => {
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50, {
      a: { componenteId: 'eDireita', ligacaoId: 'a' },
      b: { componenteId: 'eEsquerda', ligacaoId: 'a' },
    });
    const eDireita = eletroduto('eDireita', 1.05, 2.05, 0.045, 0.3, { a: { componenteId: 'cx', ligacaoId: 'a' } });
    const eEsquerda = eletroduto('eEsquerda', 0.95, -0.05, 0.045, 0.3, { a: { componenteId: 'cx', ligacaoId: 'b' } });
    const nova = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual, eDireita, eEsquerda]), { atual, nova, familia: CAIXA_4X4 });
    expect(r.ok).toBe(true);
    expect(r.patches.map((x) => x.id).sort()).toEqual(['eDireita', 'eEsquerda']);
    const direita = r.patches.find((x) => x.id === 'eDireita')!.patch;
    const esquerda = r.patches.find((x) => x.id === 'eEsquerda')!.patch;
    expect(direita.x).toBeCloseTo(1.13, 9);
    expect(direita.values?.L).toBeCloseTo(920, 6);
    expect(esquerda.x).toBeCloseTo(0.95, 9);
    expect(esquerda.values?.L).toBeCloseTo(1000, 6);
  });

  it('sem eletroduto ligado não há nada a religar', () => {
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50);
    const nova = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100);
    expect(planejarReconexaoDosEletrodutos(projetoDeCaixa([atual]), { atual, nova, familia: CAIXA_4X4 })).toEqual({ ok: true, patches: [], avisos: [] });
  });

  it('eletroduto que não existe no projeto recusa a troca', () => {
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50, { a: { componenteId: 'sumiu', ligacaoId: 'a' } });
    const nova = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual]), { atual, nova, familia: CAIXA_4X4 });
    expect(r.ok).toBe(false);
    expect(r.motivo).toMatch(/não existe/);
  });

  it('caixa nova sem a entrada de mesma direção recusa a troca', () => {
    const semDireita: Familia = { ...structuredClone(CAIXA_4X4), id: 'fam_caixa_4x4_sem_direita', ligacoes: CAIXA_4X4.ligacoes!.filter((l) => l.id === 'b') };
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50, { a: { componenteId: 'e1', ligacaoId: 'a' } });
    const e1 = eletroduto('e1', 1.05, 2.05, 0.045, 0.3, { a: { componenteId: 'cx', ligacaoId: 'a' } });
    const nova = caixa('cx', semDireita.id, 1.13, 0.25, 180, 100);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual, e1]), { atual, nova, familia: semDireita });
    expect(r.ok).toBe(false);
    expect(r.motivo).toMatch(/mesma direção/);
  });

  it('vizinho que não é trecho reto de eletroduto recusa a troca', () => {
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50, { a: { componenteId: 'outra', ligacaoId: 'a' } });
    const outra = caixa('outra', 'fam_caixa_4x4', 2.05, 0.25, 100, 100, { a: { componenteId: 'cx', ligacaoId: 'a' } });
    const nova = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual, outra]), { atual, nova, familia: CAIXA_4X4 });
    expect(r.ok).toBe(false);
    expect(r.motivo).toMatch(/trecho reto/);
  });

  it('conexão gravada só na caixa: completa a outra ponta e religa', () => {
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50, { a: { componenteId: 'e1', ligacaoId: 'a' } });
    const e1 = eletroduto('e1', 1.05, 2.05, 0.045, 0.3);
    const nova = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual, e1]), { atual, nova, familia: CAIXA_4X4 });
    expect(r.ok).toBe(true);
    expect(r.patches[0]!.patch.ligacoes?.a).toEqual({ componenteId: 'cx', ligacaoId: 'a' });
    expect(r.patches[0]!.patch.values?.L).toBeCloseTo(920, 6);
  });

  it('o patch do eletroduto passa pela validação de conexões do modelo', () => {
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50, { a: { componenteId: 'e1', ligacaoId: 'a' } });
    const e1 = eletroduto('e1', 1.05, 2.05, 0.045, 0.3);
    const nova = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual, e1]), { atual, nova, familia: CAIXA_4X4 });
    const s = new ProjectStore(projetoDeCaixa([atual, e1]));
    expect(() => s.exec({ type: 'updateComponent', id: 'e1', patch: r.patches[0]!.patch })).not.toThrow();
    expect((s.project.elements.e1 as Component).ligacoes?.a).toEqual({ componenteId: 'cx', ligacaoId: 'a' });
  });

  it('trecho que ficaria de costas para a porta recusa a troca', () => {
    const atual = caixa('cx', 'fam_caixa_4x2', 1.05, 0.275, 100, 50, { a: { componenteId: 'e1', ligacaoId: 'a' } });
    const e1 = eletroduto('e1', 1.05, 1.1, 0.045, 0.3, { a: { componenteId: 'cx', ligacaoId: 'a' } });
    const nova = caixa('cx', 'fam_caixa_4x4', 1.13, 0.25, 180, 100);
    const r = planejarReconexaoDosEletrodutos(projetoDeCaixa([atual, e1]), { atual, nova, familia: CAIXA_4X4 });
    expect(r.ok).toBe(false);
    expect(r.motivo).toMatch(/costas/);
  });
});
