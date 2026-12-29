import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeRoom, makeWall } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { RoomProperties } from '../RoomProperties.tsx';
import { CamposPisoAntiderrapante } from './CamposPisoAntiderrapante.tsx';

describe('campos do piso antiderrapante nas propriedades', () => {
  it('ambiulo do componente mostra marcação e classe editável como texto', () => {
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(CamposPisoAntiderrapante, { value: 'Classe 3', idPrefix: 'p-test', onChange: () => {} }));
    expect(html).toContain('Piso antiderrapante');
    expect(html).toContain('Classe do piso');
    expect(html).toContain('value="Classe 3"');
    expect(html).toContain('checked=""');
    const sem = renderToStaticMarkup(createElement(CamposPisoAntiderrapante, { value: undefined, idPrefix: 'p-test', onChange: () => {} }));
    expect(sem).not.toContain('Classe do piso');
    expect(sem).not.toContain('checked=""');
  });

  it('aparece nas propriedades do ambiente e do ambiente marcado', () => {
    const p = createEmptyProject('Props');
    const anel = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
    anel.forEach((a, i) => {
      p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: anel[(i + 1) % anel.length]! }), order: i };
    });
    const room = { ...makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 2, y: 1.5 } }), order: 10, pisoAntiderrapante: 'Classe 2' };
    p.elements.r1 = room;
    editor.load(p, 'props.hestia.json');
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(RoomProperties, { rooms: [room] }));
    expect(html).toContain('Preventivo de incêndio');
    expect(html).toContain('Piso antiderrapante');
    expect(html).toContain('Classe do piso');
  });

  it('os textos novos existem nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of ['prv_piso_grupo', 'prv_piso_marcar', 'prv_piso_classe', 'prv_piso_classe_ph', 'prv_piso_dica', 'prv_piso_rotulo', 'prv_piso_unidades']) {
        expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
      }
    }
    expect((I18N.en as Record<string, string>).prv_piso_marcar).toBe('Anti-slip floor');
    expect((I18N.es as Record<string, string>).prv_piso_classe).toBe('Clase del suelo');
  });
});
