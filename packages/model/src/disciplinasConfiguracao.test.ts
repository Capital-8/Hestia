import { describe, expect, it } from 'vitest';
import { buildTemplate } from './templates.ts';
import { createEmptyProject } from './defaults.ts';
import { disciplineOfElement } from './discipline.ts';
import { disciplinasDoProjeto } from './disciplineProfile.ts';
import { ProjectStore } from './history.ts';
import { planViewsOf } from './planView.ts';
import { planejarPlantaPreventivo, planejarPlantaDaDisciplina } from './plantaDisciplina.ts';
import { PRESET_PREVENTIVO, acharPlantaIncendio, aplicarPresetPreventivo, comandosDoPresetPreventivo } from './preventivoPreset.ts';
import { chaveDePeca, chaveDePecaDaFamilia, CATEGORIAS_DE_PECA } from './categoriasDePeca.ts';
import { categoriaDoElemento } from './graphics.ts';
import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import type { Component, Element } from './types.ts';

/* Disciplinas por configuração (0.2.9): o preventivo é uma disciplina comum do projeto, e as peças de incêndio vão para ela por dado. */

const comp = (id: string, familyId: string): Component =>
  ({ id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '' }) as unknown as Component;

describe('categorias de peça', () => {
  it('cada família está em uma só categoria e a tubulação de incêndio fica de fora', () => {
    const todas = CATEGORIAS_DE_PECA.flatMap((c) => c.familias);
    expect(new Set(todas).size).toBe(todas.length);
    expect(chaveDePecaDaFamilia('fam_inc_extintor_pqs')).toBe('peca:extintor');
    expect(chaveDePecaDaFamilia('fam_tubo_inc')).toBeUndefined();
    expect(chaveDePecaDaFamilia('fam_inc_joelho90')).toBeUndefined();
  });
});

describe('preset Preventivo como configuração', () => {
  it('sem configuração, a peça de incêndio continua hidrossanitária (projeto antigo abre igual)', () => {
    const p = createEmptyProject('t');
    expect(disciplineOfElement(comp('e1', 'fam_inc_extintor_pqs') as Element, p)).toBe('hidrossanitario');
    expect(disciplineOfElement(comp('d1', 'fam_inc_detector_fumaca') as Element, p)).toBe('eletrico');
    expect(p.disciplines).toBeUndefined();
    expect(p.categoryDiscipline).toBeUndefined();
  });

  it('cria a disciplina (nome, cor) e manda as 10 categorias de incêndio para ela; idempotente', () => {
    const p = createEmptyProject('t');
    expect(aplicarPresetPreventivo(p)).toBe(11);
    expect(disciplinasDoProjeto(p).find((d) => d.id === 'preventivo')).toEqual({ id: 'preventivo', name: 'Preventivo de incêndio', color: PRESET_PREVENTIVO.cor });
    for (const id of PRESET_PREVENTIVO.categoriasDePeca) expect(p.categoryDiscipline?.[chaveDePeca(id)]).toBe('preventivo');
    expect(p.categoryDiscipline?.['peca:gas']).toBeUndefined();
    expect(aplicarPresetPreventivo(p)).toBe(0);
    for (const f of ['fam_inc_extintor_co2', 'fam_inc_hidrante_mangotinho', 'fam_inc_sprinkler_pendente', 'fam_inc_detector_temperatura', 'fam_inc_central_alarme', 'fam_inc_bloco_emergencia', 'fam_inc_placa_saida', 'fam_inc_abrigo_gas', 'fam_inc_ventilacao_permanente', 'fam_inc_suporte_extintor']) {
      expect(disciplineOfElement(comp('x', f) as Element, p), f).toBe('preventivo');
    }
    // A tubulação de incêndio continua na hidráulica; peça de outro tipo não muda.
    expect(disciplineOfElement(comp('t', 'fam_tubo_inc') as Element, p)).toBe('hidrossanitario');
    expect(disciplineOfElement(comp('v', 'fam_vaso_sanitario') as Element, p)).toBe('hidrossanitario');
  });

  it('o usuário renomeia, muda a cor e apaga: apagar devolve as peças à origem e limpa o remapeamento', () => {
    const s = new ProjectStore(createEmptyProject('t'));
    for (const c of comandosDoPresetPreventivo(s.project)) s.exec(c);
    s.exec({ type: 'updateProjectDiscipline', id: 'preventivo', name: 'Incêndio', color: '#000000' });
    expect(disciplinasDoProjeto(s.project).find((d) => d.id === 'preventivo')).toMatchObject({ name: 'Incêndio', color: '#000000' });
    expect(disciplineOfElement(comp('e1', 'fam_inc_extintor_pqs') as Element, s.project)).toBe('preventivo');
    s.exec({ type: 'removeProjectDiscipline', id: 'preventivo' });
    expect(s.project.categoryDiscipline).toBeUndefined();
    expect(s.project.disciplines).toBeUndefined();
    expect(disciplineOfElement(comp('e1', 'fam_inc_extintor_pqs') as Element, s.project)).toBe('hidrossanitario');
  });

  it('remapeamento para disciplina que não existe é ignorado na leitura', () => {
    const p = createEmptyProject('t');
    p.categoryDiscipline = { 'peca:extintor': 'nao-existe' };
    expect(disciplineOfElement(comp('e1', 'fam_inc_extintor_pqs') as Element, p)).toBe('hidrossanitario');
  });

  it('o modelo de projeto casa-disciplinas já traz a disciplina Preventivo configurada', () => {
    const p = buildTemplate('casa-disciplinas');
    expect(disciplinasDoProjeto(p).some((d) => d.id === 'preventivo')).toBe(true);
    expect(p.categoryDiscipline?.['peca:placas']).toBe('preventivo');
  });

  it('nomes da disciplina em cada idioma vêm do dado do preset', () => {
    const nomes = comandosDoPresetPreventivo({}, 'en')[0];
    expect(nomes).toMatchObject({ type: 'addProjectDiscipline', discipline: { id: 'preventivo', name: 'Fire protection' } });
  });
});

describe('planta do preventivo', () => {
  it('projeto sem a disciplina: a ação cria a configuração e a planta da disciplina na mesma transação', () => {
    const s = new ProjectStore(createEmptyProject('t'));
    const nivel = s.project.levels[0]!;
    const plano = planejarPlantaPreventivo(s.project, nivel.id, 'pt', 'pv_prev')!;
    expect(plano.criada).toBe(true);
    expect(plano.antes!.length).toBe(11);
    expect(plano.nome).toBe(`${nivel.name} - Preventivo de incêndio`);
    s.transaction('x', () => {
      for (const c of plano.antes!) s.exec(c);
      for (const plan of plano.novas) s.exec({ type: 'addPlanView', plan });
    });
    const planta = planViewsOf(s.project).find((v) => v.id === 'pv_prev')!;
    expect(planta.discipline).toBe('preventivo');
    expect(planta.sistemas?.['dominio:incendio']).toEqual({ tom: 'normal' });
    expect(acharPlantaIncendio(s.project, nivel.id)?.id).toBe('pv_prev');
    // Repetir reabre, sem duplicar nada.
    const de_novo = planejarPlantaPreventivo(s.project, nivel.id, 'pt', 'outro')!;
    expect(de_novo).toMatchObject({ criada: false, plantaId: 'pv_prev', novas: [] });
    expect(de_novo.antes ?? []).toEqual([]);
    expect(planejarPlantaDaDisciplina(s.project, nivel.id, 'incendio')!.plantaId).toBe('pv_prev');
  });

  it('renomear a disciplina não cria outra planta: a planta do preventivo é achada pela disciplina', () => {
    const s = new ProjectStore(createEmptyProject('t'));
    const nivel = s.project.levels[0]!;
    const plano = planejarPlantaPreventivo(s.project, nivel.id, 'pt', 'pv_prev')!;
    for (const c of plano.antes!) s.exec(c);
    for (const plan of plano.novas) s.exec({ type: 'addPlanView', plan });
    s.exec({ type: 'updateProjectDiscipline', id: 'preventivo', name: 'Incêndio 2' });
    expect(planejarPlantaPreventivo(s.project, nivel.id, 'pt')!).toMatchObject({ criada: false, plantaId: 'pv_prev' });
  });
});

describe('família que aponta para disciplina do projeto', () => {
  const comFamilia = (disciplina: string | undefined, declarar: boolean): ProjectStore => {
    const s = new ProjectStore(createEmptyProject('t'));
    if (declarar) s.exec({ type: 'addProjectDiscipline', discipline: { id: 'gas', name: 'Gás' } });
    s.exec({ type: 'upsertFamily', family: { ...familiaDaBiblioteca('fam_gas_registro')!, ...(disciplina === undefined ? {} : { disciplina }) } });
    return s;
  };

  it('com a disciplina declarada no projeto, a peça é da disciplina do projeto; a categoria gráfica segue a disciplina base', () => {
    const s = comFamilia('gas', true);
    const peca = comp('g1', 'fam_gas_registro') as Element;
    expect(disciplineOfElement(peca, s.project)).toBe('gas');
    expect(categoriaDoElemento(peca as never, s.project)).toBe('plumbingFixture');
  });

  it('disciplina que o projeto não declara (família de outro projeto) recua para a base, sem erro', () => {
    const s = comFamilia('gas', false);
    expect(disciplineOfElement(comp('g1', 'fam_gas_registro') as Element, s.project)).toBe('hidrossanitario');
    expect(categoriaDoElemento(comp('g1', 'fam_gas_registro') as never, s.project)).toBe('plumbingFixture');
  });

  it('a escolha da família vale mais que o remapeamento da categoria de peça', () => {
    const s = comFamilia('gas', true);
    s.exec({ type: 'addProjectDiscipline', discipline: { id: 'outra', name: 'Outra' } });
    s.exec({ type: 'setCategoryDiscipline', category: 'peca:gas', discipline: 'outra' });
    expect(disciplineOfElement(comp('g1', 'fam_gas_registro') as Element, s.project)).toBe('gas');
  });

  it('apagar a disciplina tira a família dela (volta à padrão) e a peça deixa de ser da disciplina apagada', () => {
    const s = comFamilia('gas', true);
    s.exec({ type: 'removeProjectDiscipline', id: 'gas' });
    expect(disciplineOfElement(comp('g1', 'fam_gas_registro') as Element, s.project)).not.toBe('gas');
  });
});
