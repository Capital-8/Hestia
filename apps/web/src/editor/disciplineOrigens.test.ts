import { ProjectStore, createEmptyProject, disciplineOfElement, type Component, type Element } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { criarDisciplina, definirOrigemDaCategoria, linhasDeOrigem, restaurarOrigens, totalDeRemapeamentos } from './disciplineConfig.ts';

/* Tela "Origens" do gerenciador de disciplinas: remapear categorias gráficas e de peça para qualquer disciplina do projeto. */

const comp = (familyId: string): Component =>
  ({ id: 'c1', kind: 'component', familyId, typeId: null, levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '' }) as unknown as Component;

const projeto = (): ProjectStore => {
  const s = new ProjectStore(createEmptyProject('t'));
  criarDisciplina(s, 'Gás');
  return s;
};

describe('linhas de origem', () => {
  it('lista as categorias gráficas e as de peça, cada uma com o padrão e sem remapeamento', () => {
    const { graficas, pecas } = linhasDeOrigem(projeto().project);
    expect(graficas).toHaveLength(26);
    expect(pecas.map((l) => l.id)).toEqual(['extintor', 'hidrante', 'chuveiro', 'detector', 'alarme', 'emergencia', 'placas', 'abrigoGas', 'ventilacaoPermanente', 'suporteExtintor', 'gas']);
    expect(pecas.find((l) => l.id === 'detector')).toMatchObject({ chave: 'peca:detector', padrao: 'eletrico', atual: 'eletrico', remapeada: false });
    expect(pecas.find((l) => l.id === 'extintor')).toMatchObject({ padrao: 'hidrossanitario', remapeada: false });
    expect(graficas.find((l) => l.id === 'wall')).toMatchObject({ padrao: 'arquitetura', remapeada: false });
    expect(graficas.some((l) => l.remapeada) || pecas.some((l) => l.remapeada)).toBe(false);
  });
});

describe('remapear categoria de peça para qualquer disciplina do projeto', () => {
  it('muda a disciplina das peças, mostra como remapeada e desfaz em 1 passo', () => {
    const s = projeto();
    expect(definirOrigemDaCategoria(s, 'peca:gas', 'gas')).toEqual({ ok: true, error: null });
    expect(disciplineOfElement(comp('fam_gas_registro') as Element, s.project)).toBe('gas');
    expect(linhasDeOrigem(s.project).pecas.find((l) => l.id === 'gas')).toMatchObject({ atual: 'gas', remapeada: true });
    s.undo();
    expect(s.project.categoryDiscipline).toBeUndefined();
    expect(disciplineOfElement(comp('fam_gas_registro') as Element, s.project)).toBe('hidrossanitario');
  });

  it('escolher o padrão (sem disciplina) tira o remapeamento', () => {
    const s = projeto();
    definirOrigemDaCategoria(s, 'peca:gas', 'gas');
    expect(definirOrigemDaCategoria(s, 'peca:gas', undefined)).toEqual({ ok: true, error: null });
    expect(s.project.categoryDiscipline).toBeUndefined();
  });

  it('disciplina que não existe e categoria de peça desconhecida são recusadas sem gravar', () => {
    const s = projeto();
    expect(definirOrigemDaCategoria(s, 'peca:gas', 'nao-existe').ok).toBe(false);
    expect(definirOrigemDaCategoria(s, 'peca:inexistente' as never, 'gas').ok).toBe(false);
    expect(s.project.categoryDiscipline).toBeUndefined();
  });
});

describe('voltar tudo ao padrão', () => {
  it('limpa gráficas e de peça num só passo de desfazer, e desfazer devolve os dois', () => {
    const s = projeto();
    definirOrigemDaCategoria(s, 'wall', 'gas');
    definirOrigemDaCategoria(s, 'peca:gas', 'gas');
    expect(totalDeRemapeamentos(s.project)).toBe(2);
    expect(restaurarOrigens(s)).toEqual({ ok: true, error: null });
    expect(s.project.categoryDiscipline).toBeUndefined();
    expect(totalDeRemapeamentos(s.project)).toBe(0);
    s.undo();
    expect(s.project.categoryDiscipline).toEqual({ wall: 'gas', 'peca:gas': 'gas' });
  });

  it('sem remapeamento não grava nada', () => {
    const s = projeto();
    const antes = s.project;
    expect(restaurarOrigens(s)).toEqual({ ok: true, error: null });
    expect(s.project).toBe(antes);
  });
});
