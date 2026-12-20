import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  makeWall,
  type Component,
  type Familia,
  type Wall,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesQuadro } from './ComponentePropriedadesQuadro.tsx';
import { alternarEspelhoDoQuadro, alternarPortaDoQuadro, alternarPortaDoQuadroNoElemento } from './componentPropAcoes.ts';

function projetoCom(valores: Record<string, string | number | boolean> = {}, comParede = false): { familia: Familia; componente: Component } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  const componente: Component = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: valores,
  };
  p.elements.qd = componente;
  if (comParede) p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: -0.2 }, b: { x: 1, y: -0.2 } }), order: 2 } as Wall;
  editor.load(p, 'quadro-porta.hestia.json');
  return { familia, componente };
}

describe('painel Porta e espelho do quadro', () => {
  it('mostra botões de um clique, deslizantes 0–120° e 0–100°, lados e porta transparente via kit', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom();
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
    for (const texto of ['Porta e espelho', 'Abrir porta', 'Abrir espelho', 'Ângulo da porta', 'Ângulo do espelho', 'Lado da dobradiça', 'Dobradiça do espelho', 'Porta transparente', 'Esquerda', 'Direita', 'Lateral', 'Superior']) {
      expect(html, texto).toContain(texto);
    }
    expect(html).toMatch(/type="range"[^>]*min="0"[^>]*max="120"/);
    expect(html).toMatch(/type="range"[^>]*min="0"[^>]*max="100"/);
    expect(html).toContain('class="btn');
    expect(html).toContain('class="kit-secao');
    expect(html).toContain('class="qp-range"');
  });

  it('abrir/fechar porta e espelho muda os valores com desfazer; duplo clique usa a mesma ação', () => {
    useI18n.setState({ lang: 'pt' });
    const { componente } = projetoCom();
    const s = editor.store;
    alternarPortaDoQuadro(s, ['qd']);
    expect((s.project.elements.qd as Component).values).toMatchObject({ anguloPorta: 90 });
    s.undo();
    expect((s.project.elements.qd as Component).values?.anguloPorta).toBeUndefined();
    expect(alternarPortaDoQuadroNoElemento(s, 'qd')).toBe(true);
    expect((s.project.elements.qd as Component).values).toMatchObject({ anguloPorta: 90 });
    expect(alternarPortaDoQuadroNoElemento(s, 'qd')).toBe(true);
    expect((s.project.elements.qd as Component).values).toMatchObject({ anguloPorta: 0 });
    s.undo();
    expect((s.project.elements.qd as Component).values).toMatchObject({ anguloPorta: 90 });

    alternarEspelhoDoQuadro(s, ['qd']);
    expect((s.project.elements.qd as Component).values).toMatchObject({ anguloEspelho: 90 });
    s.undo();
    expect((s.project.elements.qd as Component).values?.anguloEspelho).toBeUndefined();
    expect(alternarPortaDoQuadroNoElemento(s, 'nao_existe')).toBe(false);
    expect(componente.id).toBe('qd');
  });

  it('mostra aviso de colisão no painel quando a porta aberta cruza parede, sem bloquear', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom({ anguloPorta: 90 }, true);
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
    expect(html).toContain('Colisão: a porta aberta cruza uma parede ou o piso');
    expect(html).toContain('role="status"');
    expect(html).toContain('class="kit-aviso aviso"');
  });

  it('os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'qx_grp_porta', 'qx_abrir_porta', 'qx_fechar_porta', 'qx_angulo_porta', 'qx_lado_dobradica', 'qx_lado_esquerda',
      'qx_lado_direita', 'qx_porta_transparente', 'qx_abrir_espelho', 'qx_fechar_espelho', 'qx_angulo_espelho',
      'qx_lado_espelho', 'qx_lado_espelho_lateral', 'qx_lado_espelho_superior', 'qx_dica_espelho', 'qx_colisao_porta',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of chaves) expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
    }
    expect((I18N.en as Record<string, string>).qx_abrir_porta).toBe('Open door');
    expect((I18N.es as Record<string, string>).qx_abrir_porta).toBe('Abrir puerta');
  });
});
