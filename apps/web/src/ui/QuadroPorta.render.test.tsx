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
import { alternarPortaDoQuadro, alternarPortaDoQuadroNoElemento } from './componentPropAcoes.ts';
import { cameraDeFrenteDoQuadro, verLigacoesDoQuadro } from './quadroVerLigacoes.ts';
import { consumirCameraPendente } from '../editor/vista3dAoVivo.ts';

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

describe('painel Porta do quadro', () => {
  it('mostra botões de um clique, deslizante 0–120°, lado e porta transparente via kit, sem espelho', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom();
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
    for (const texto of ['Abrir porta', 'Ver ligações', 'Ângulo da porta', 'Lado da dobradiça', 'Porta transparente', 'Esquerda', 'Direita']) {
      expect(html, texto).toContain(texto);
    }
    expect(html).toMatch(/type="range"[^>]*min="0"[^>]*max="120"/);
    expect(html).not.toMatch(/espelho/i);
    expect(html).toContain('class="btn');
    expect(html).toContain('class="kit-secao');
    expect(html).toContain('class="qp-range"');
  });

  it('abrir/fechar a porta muda os valores com desfazer; duplo clique usa a mesma ação', () => {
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

    expect(alternarPortaDoQuadroNoElemento(s, 'nao_existe')).toBe(false);
    expect(componente.id).toBe('qd');
  });

  it('"Ver ligações" abre a porta até o fim num passo do desfazer e pede a câmera de frente em ortogonal', () => {
    useI18n.setState({ lang: 'pt' });
    projetoCom();
    const s = editor.store;
    verLigacoesDoQuadro(s, 'qd');
    expect((s.project.elements.qd as Component).values).toMatchObject({ mostrarInterior: true, anguloPorta: 120 });
    const camera = cameraDeFrenteDoQuadro(s.project, 'qd')!;
    expect(camera).toMatchObject({ azimuth: -Math.PI / 2, elevation: 0, ortho: true });
    expect(camera.target.x).toBeCloseTo(0.173, 6);
    expect(camera.target.z).toBeCloseTo(1.5, 6);
    expect(consumirCameraPendente()).toEqual(camera);
    s.undo();
    expect((s.project.elements.qd as Component).values?.anguloPorta).toBeUndefined();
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
      'qx_lado_direita', 'qx_porta_transparente', 'qx_ver_ligacoes', 'qx_colisao_porta',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of chaves) expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
    }
    expect((I18N.en as Record<string, string>).qx_abrir_porta).toBe('Open door');
    expect((I18N.es as Record<string, string>).qx_abrir_porta).toBe('Abrir puerta');
  });
});
