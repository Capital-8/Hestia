import { describe, expect, it } from 'vitest';
import { diagnosticarRede } from '@hestia/engine';
import { createEmptyProject, FAMILIA_ARMARIO, ProjectStore, type Component, type Familia } from '@hestia/model';
import { corrigirAviso, corrigirTudoSeguro, type AmbienteCorrecao } from './corrigirRede.ts';

/* Aplicação da correção guiada (ficha F10): ensaio, um passo de desfazer por correção e o laço do 'Corrigir tudo'. */

const familia: Familia = {
  ...structuredClone(FAMILIA_ARMARIO), id: 't', nome: 't', pecas: [], ferragens: [], conectores: [], planos: [], escolhas: [], tipos: [], tipoPadrao: undefined, corpos: [], parametros: [],
  ligacoes: [
    { id: 'ini', nome: 'ini', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'entrada' },
    { id: 'fim', nome: 'fim', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['1000', '0', '0'], direcao: ['1', '0', '0'], fluxo: 'saida' },
  ],
};
const inst = (id: string, x: number, ligacoes?: Component['ligacoes']): Component => ({ id, kind: 'component', familyId: 't', typeId: null, levelId: 'lv_0', order: 0, x, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', ligacoes });
const par = (a: string, b: string, xb: number, xa = 0): Component[] => [inst(a, xa, { fim: { componenteId: b, ligacaoId: 'ini' } }), inst(b, xb, { ini: { componenteId: a, ligacaoId: 'fim' } })];
const loja = (...els: Component[]): ProjectStore => new ProjectStore({ ...createEmptyProject('t'), componentFamilies: { t: familia }, elements: Object.fromEntries(els.map((c) => [c.id, c])) });
const amb = (s: ProjectStore): AmbienteCorrecao => ({ project: () => s.project, exec: (c) => s.exec(c), transaction: (r, fn) => s.transaction(r, fn) });
const afastadas = (s: ProjectStore): number => diagnosticarRede(s.project).filter((d) => d.codigo === 'conexao_afastada').length;

describe('corrigirAviso', () => {
  it('grava a correção em UM passo de desfazer e devolve a descrição', () => {
    const s = loja(...par('a', 'b', 1.05));
    const antes = s.project;
    const r = corrigirAviso(amb(s), diagnosticarRede(s.project).find((d) => d.codigo === 'conexao_afastada')!);
    expect(r.ok && r.descricao).toMatch(/^Mover/);
    expect(afastadas(s)).toBe(0);
    s.undo();
    expect(s.project).toEqual(antes);
  });

  it('sem correção: devolve o motivo e não grava', () => {
    const s = loja(inst('a', 0));
    const v = s.version;
    const r = corrigirAviso(amb(s), { codigo: 'rede_sem_saida', elementId: 'a', valor: 1 });
    expect(r.ok).toBe(false);
    expect(s.version).toBe(v);
  });
});

describe('corrigirTudoSeguro', () => {
  it('corrige todos os pares afastados, cada um num passo de desfazer, sem aumentar os avisos', () => {
    const s = loja(...par('a', 'b', 1.05), ...par('c', 'd', 6.04, 5), ...par('e', 'f', 9.02, 8));
    const antes = diagnosticarRede(s.project).length;
    const r = corrigirTudoSeguro(amb(s));
    expect(r).toMatchObject({ corrigidos: 3, parou: false, avisosAntes: antes });
    expect(r.avisosDepois).toBeLessThanOrEqual(antes);
    expect(afastadas(s)).toBe(0);
    for (let i = 1; i <= 3; i++) {
      s.undo();
      expect(afastadas(s)).toBe(i);
    }
  });

  it('rede sem nada corrigível: resumo zerado e nada gravado', () => {
    const s = loja(inst('a', 0));
    const v = s.version;
    expect(corrigirTudoSeguro(amb(s))).toMatchObject({ corrigidos: 0, parou: false });
    expect(s.version).toBe(v);
  });

  it('é idempotente: rodar de novo não corrige nada', () => {
    const s = loja(...par('a', 'b', 1.05));
    corrigirTudoSeguro(amb(s));
    expect(corrigirTudoSeguro(amb(s)).corrigidos).toBe(0);
  });
});
