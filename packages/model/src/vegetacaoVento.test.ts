import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { ProjectStore } from './history.ts';
import { migrateProject } from './migrate.ts';
import { LIMITES_VEGETACAO, SCHEMA_VERSION, VENTO_PADRAO, ventoDoProjeto, ventoIssue } from './index.ts';
import type { Project } from './types.ts';

describe('vento da vegetação: padrões, limites e arquivo antigo', () => {
  it('arquivo antigo sem vento abre igual e ventoDoProjeto devolve todos os padrões', () => {
    const p = createEmptyProject('Antigo');
    delete (p as { vento?: unknown }).vento;
    const lido = migrateProject(JSON.parse(JSON.stringify(p)) as unknown);
    expect(SCHEMA_VERSION).toBe(37);
    expect(lido.vento).toBeUndefined();
    const v = ventoDoProjeto(lido);
    expect(v).toEqual({
      ativo: true,
      velocidadeKmh: 12,
      direcaoGraus: 20,
      seguirSol: false,
      rajadas: 0.3,
      animarNaCaptura: false,
      periodoLacoSegundos: 0,
      desfoqueDeMovimento: true,
      previaAoVivo: false,
    });
    expect(VENTO_PADRAO.rajadas).toBe(0.3);
    expect(VENTO_PADRAO.desfoqueDeMovimento).toBe(true);
  });

  it('vento legado só com os quatro campos mantém os novos no padrão', () => {
    const p: Pick<Project, 'vento'> = {
      vento: { ativo: false, velocidadeKmh: 40, direcaoGraus: 90, seguirSol: true },
    };
    expect(ventoDoProjeto(p)).toEqual({
      ativo: false,
      velocidadeKmh: 40,
      direcaoGraus: 90,
      seguirSol: true,
      rajadas: 0.3,
      animarNaCaptura: false,
      periodoLacoSegundos: 0,
      desfoqueDeMovimento: true,
      previaAoVivo: false,
    });
  });

  it('limites: rajadas de 0 a 1, período >= 0, booleans e velocidade de 0 a 120', () => {
    const base = { ativo: true, velocidadeKmh: 12, direcaoGraus: 20, seguirSol: false };
    expect(ventoIssue({ ...base, rajadas: 0, periodoLacoSegundos: 0, animarNaCaptura: false, desfoqueDeMovimento: true, previaAoVivo: false })).toBeNull();
    expect(ventoIssue({ ...base, rajadas: 1, periodoLacoSegundos: 12.5 })).toBeNull();
    expect(ventoIssue({ ...base, rajadas: -0.01 })).not.toBeNull();
    expect(ventoIssue({ ...base, rajadas: 1.01 })).not.toBeNull();
    expect(ventoIssue({ ...base, rajadas: Number.NaN })).not.toBeNull();
    expect(ventoIssue({ ...base, periodoLacoSegundos: -0.1 })).not.toBeNull();
    expect(ventoIssue({ ...base, periodoLacoSegundos: Number.POSITIVE_INFINITY })).not.toBeNull();
    expect(ventoIssue({ ...base, previaAoVivo: 'sim' as unknown as boolean })).not.toBeNull();
    expect(LIMITES_VEGETACAO.ventoRajadasMax).toBe(1);
    expect(LIMITES_VEGETACAO.ventoPeriodoLacoMin).toBe(0);
  });

  it('comando setVento valida, grava os campos novos, desfaz e refaz com rótulo no histórico', () => {
    const s = new ProjectStore(createEmptyProject('Vento'));
    delete (s.project as { vento?: unknown }).vento;
    s.exec({
      type: 'setVento',
      vento: { rajadas: 0.75, animarNaCaptura: true, periodoLacoSegundos: 8, desfoqueDeMovimento: false, previaAoVivo: true },
    });
    expect(s.undoLabel).toBe('Alterar vento');
    expect(s.project.vento).toMatchObject({
      rajadas: 0.75,
      animarNaCaptura: true,
      periodoLacoSegundos: 8,
      desfoqueDeMovimento: false,
      previaAoVivo: true,
    });
    s.undo();
    expect(s.project.vento).toBeUndefined();
    expect(s.canRedo).toBe(true);
    s.redo();
    expect(ventoDoProjeto(s.project)).toMatchObject({ rajadas: 0.75, animarNaCaptura: true, periodoLacoSegundos: 8, desfoqueDeMovimento: false, previaAoVivo: true });
    expect(() => s.exec({ type: 'setVento', vento: { rajadas: 2 } })).toThrow();
    expect(() => s.exec({ type: 'setVento', vento: { periodoLacoSegundos: -1 } })).toThrow();
  });
});
