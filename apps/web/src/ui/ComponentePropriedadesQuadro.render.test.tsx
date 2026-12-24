import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, ID_QUADRO_ELETRICO, type Component, type Familia, type ModuloQuadro } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesQuadro } from './ComponentePropriedadesQuadro.tsx';
import { aplicarValorDeParametro } from './componentPropAcoes.ts';

const MODULOS: ModuloQuadro[] = [
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'c1' },
  { id: 'm2', tipo: 'DR2P', polos: 2, corrente: 40 },
];

function projetoCom(valores: Record<string, string | number | boolean> = {}, modulos: ModuloQuadro[] = []): { familia: Familia; componente: Component } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  const componente: Component = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: valores, modulos,
  };
  p.elements.qd = componente;
  editor.load(p, 'quadro.hestia.json');
  return { familia, componente };
}

describe('painel Montagem interna do quadro', () => {
  it('mostra só o básico: nome, pendências, o botão da janela e a porta', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom({ mostrarInterior: true, modulosDIN: 12 }, MODULOS);
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
    for (const texto of ['Montagem interna', 'Nome', 'QD 1', 'Montar quadro', 'A resolver', 'Ver ligações']) {
      expect(html, texto).toContain(texto);
    }
    for (const fora of ['Adicionar módulo', 'Catálogo de módulos', 'Barramentos', 'data-vista-montagem']) {
      expect(html, fora).not.toContain(fora);
    }
    expect(html).toContain('class="btn');
    expect(html).toContain('class="kit-secao');
  });

  it('os textos do painel existem nos sete idiomas', () => {
    const chaves = [
      'qx_grp_montagem', 'qx_vazio', 'qx_modulo', 'qx_tipo', 'qx_polos', 'qx_corrente', 'qx_circuito',
      'qx_circuito_nenhum', 'qx_adicionar', 'qx_remover', 'qx_subir', 'qx_descer', 'qx_uma_instancia',
      'qx_undo_add', 'qx_undo_remove', 'qx_undo_move', 'qx_dica', 'qx_resumo',
      'qx_tipo_1P', 'qx_tipo_2P', 'qx_tipo_3P', 'qx_tipo_DR2P', 'qx_tipo_DR4P', 'qx_tipo_DPS', 'qx_tipo_GERAL',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of chaves) expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
    }
    expect((I18N.en as Record<string, string>).qx_grp_montagem).toBe('Internal assembly');
    expect((I18N.es as Record<string, string>).qx_grp_montagem).toBe('Montaje interno');
  });

  it('trocar módulos DIN ou montagem grava L/A/P e posições típicos em um passo, sem apagar medida editada', () => {
    const { familia } = projetoCom();
    const s = editor.store;
    expect(aplicarValorDeParametro(s, ['qd'], 'modulosDIN', 24)).toEqual({ ok: true });
    expect((s.project.elements.qd as Component).values).toMatchObject({ modulosDIN: 24, L: 346, A: 436, P: 108, posicoes: 24 });
    s.undo();
    expect((s.project.elements.qd as Component).values).toEqual({});

    expect(aplicarValorDeParametro(s, ['qd'], 'montagem', 'sobrepor')).toEqual({ ok: true });
    expect((s.project.elements.qd as Component).values).toMatchObject({ montagem: 'sobrepor', L: 346, A: 286, P: 100 });
    s.undo();

    // Medida editada à mão continua valendo quando se troca a montagem.
    s.exec({ type: 'updateComponent', id: 'qd', patch: { values: { L: 700 } } });
    expect(aplicarValorDeParametro(s, ['qd'], 'montagem', 'sobrepor')).toEqual({ ok: true });
    expect((s.project.elements.qd as Component).values).toMatchObject({ montagem: 'sobrepor', L: 700, P: 100 });
    expect(familia.id).toBe(ID_QUADRO_ELETRICO);
  });
});
