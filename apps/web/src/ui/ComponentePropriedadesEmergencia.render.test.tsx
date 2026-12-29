import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesEmergencia } from './ComponentePropriedadesEmergencia.tsx';
import { aplicarValorDeParametro } from './componentPropAcoes.ts';

const bloco = (): Familia => structuredClone(familiaDaBiblioteca('fam_inc_bloco_emergencia') as Familia);

function projetoCom(valores: Record<string, string | number | boolean>): { familia: Familia; componente: Component } {
  const p = createEmptyProject('pt');
  const familia = bloco();
  p.componentFamilies = { [familia.id]: familia };
  const componente: Component = {
    id: 'b1', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: valores,
  };
  p.elements.b1 = componente;
  editor.load(p, 'bloco.hestia.json');
  return { familia, componente };
}

describe('painel da iluminação de emergência', () => {
  it('mostra nível de iluminação, potência, altura e o liga/desliga da anotação', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom({ nivelIluminacao: 30, potencia: 8, hInst: 2300, mostrarAnotacao: true });
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesEmergencia, { familia, components: [componente] }));
    for (const rotulo of ['Iluminação de emergência', 'Nível de iluminação (lx)', 'Potência da anotação (W)', 'Altura da anotação (m)', 'Mostrar anotação na planta']) {
      expect(html).toContain(rotulo);
    }
    expect(html).toContain('checked=""');
  });

  it('os textos do painel existem nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of ['prv_emerg_grp', 'prv_emerg_nivel', 'prv_emerg_potencia', 'prv_emerg_altura', 'prv_emerg_mostrar']) {
        expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
      }
    }
    expect((I18N.en as Record<string, string>).prv_emerg_grp).toBe('Emergency lighting');
    expect((I18N.es as Record<string, string>).prv_emerg_grp).toBe('Iluminación de emergencia');
  });

  it('editar nível, potência e altura grava na instância e desfaz em um passo', () => {
    const { familia } = projetoCom({});
    const s = editor.store;
    const id = s.project.elements.b1 ? 'b1' : '';
    expect(s.project.componentFamilies?.[familia.id]?.parametros.find((p) => p.id === 'nivelIluminacao')?.padrao).toBe(5);
    expect(aplicarValorDeParametro(s, [id], 'nivelIluminacao', 30)).toEqual({ ok: true });
    expect(aplicarValorDeParametro(s, [id], 'potencia', 8)).toEqual({ ok: true });
    expect(aplicarValorDeParametro(s, [id], 'hInst', 2300)).toEqual({ ok: true });
    expect((s.project.elements[id] as Component).values).toMatchObject({ nivelIluminacao: 30, potencia: 8, hInst: 2300 });
    s.undo();
    expect((s.project.elements[id] as Component).values).toEqual({ nivelIluminacao: 30, potencia: 8 });
    s.undo();
    s.undo();
    expect((s.project.elements[id] as Component).values).toEqual({});
  });
});
