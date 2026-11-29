import { applyCommand as aplicar, CATALOGO_PADRAO, createEmptyProject, FAMILIA_ARMARIO, type Command, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { orcamentoDoProjeto } from './orcamento.ts';
import { listaDoComponente, multiplicarLinhas, planoDeChapas } from './planoChapas.ts';
import { listaCorteCsv } from './planoChapasExport.ts';

const aplicarCopia = (p: Project, c: Command): Project => { const q = structuredClone(p); aplicar(q, c); return q; };

const projetoBase = (): Project => aplicarCopia(createEmptyProject('t'), { type: 'upsertFamily', family: structuredClone(FAMILIA_ARMARIO) });

const add = (p: Project, id: string, extra: Partial<Component> = {}): Project =>
  aplicarCopia(p, {
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: p.levels[0]!.id,
      x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: 'M', ...extra,
    },
  });

const soma = (linhas: ReadonlyArray<{ quantidade: number }>): number => linhas.reduce((s, l) => s + l.quantidade, 0);

describe('lista de corte do projeto e do móvel', () => {
  it('um móvel isolado: a lista de uma unidade; três unidades somam o projeto', () => {
    let p = projetoBase();
    p = add(p, 'c1');
    p = add(p, 'c2', { x: 2 });
    p = add(p, 'c3', { x: 3 });
    const orc = orcamentoDoProjeto(p);
    const uma = listaDoComponente(p, 'c1');
    expect(uma.length).toBeGreaterThan(0);
    expect(soma(multiplicarLinhas(uma, 3))).toBe(orc.resumo.totalPecas);
    expect(soma(uma) * 3).toBe(orc.resumo.totalPecas);
  });

  it('id que não existe ou que não é móvel: lista vazia', () => {
    const p = add(projetoBase(), 'c1');
    expect(listaDoComponente(p, 'nao-existe')).toEqual([]);
    expect(listaDoComponente(projetoBase(), 'c1')).toEqual([]);
  });

  it('o plano do projeto coloca todas as peças que têm chapa do catálogo (ou as conta fora do plano)', () => {
    let p = projetoBase();
    p = add(p, 'c1');
    p = add(p, 'c2', { x: 2 });
    const orc = orcamentoDoProjeto(p);
    const plano = planoDeChapas(orc.linhas, p.catalog ?? CATALOGO_PADRAO);
    expect(plano.totalChapas).toBeGreaterThanOrEqual(1);
    expect(plano.pecasColocadas + plano.pecasForaDoPlano + soma(plano.semChapa)).toBe(orc.resumo.totalPecas);
    expect(plano.aproveitamento).toBeGreaterThan(0);
    expect(plano.aproveitamento).toBeLessThanOrEqual(1);
  });

  it('o CSV da lista de corte do projeto tem uma linha por grupo mais o cabeçalho', () => {
    const p = add(projetoBase(), 'c1');
    const orc = orcamentoDoProjeto(p);
    const csv = listaCorteCsv(orc.linhas, p.catalog ?? CATALOGO_PADRAO).split('\n');
    expect(csv).toHaveLength(orc.linhas.length + 1);
    expect(csv[0]).toContain('Chapa;Material;Qtd');
  });
});
