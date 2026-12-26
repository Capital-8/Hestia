import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makePlanta, type Planta } from '@hestia/model';
import { previewCommands } from '../../actions/preview.ts';
import { planDxf, sectionDxf } from '../../editor/dxfExport.ts';
import { PlantaProperties, estadoDaCaixaOcultar } from './VegetacaoProperties.tsx';

// "Ocultar o que está atrás": painel, DXF e o lote de comandos que o assistente e os suplementos aplicam.

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Ocultar'));
  const planta = (id: string, x: number, altura: number, y: number): void => s.exec({ type: 'addPlanta', planta: makePlanta({ id, levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x, y }, altura, copa: 4 }) });
  // a mais alta cobre a outra em planta; em vista, ela está à frente
  planta('baixa', 0, 5, 2);
  planta('alta', 1, 7, 0);
  s.exec({ type: 'addView', view: { id: 'fach', name: 'Fachada', kind: 'elevation', a: { x: -6, y: -8 }, b: { x: 8, y: -8 }, depth: 20 } });
  return s;
}
const marcar = (s: ProjectStore, v: boolean): void => s.exec({ type: 'updatePlanta', id: 'alta', patch: { ocultaAtras: v } });
const plantas = (s: ProjectStore): Planta[] => Object.values(s.project.elements).filter((e): e is Planta => e.kind === 'planta');

describe('ocultar o que está atrás', () => {
  it('painel: caixa marcada por padrão, desmarcada quando false e em estado misto na seleção múltipla', () => {
    const s = cena();
    const caixa = (): string => {
      const html = renderToStaticMarkup(createElement(PlantaProperties, { plantas: plantas(s) }));
      expect(html).toContain('Ocultar o que está atrás');
      return /<label class="check"[^>]*>\s*<input[^>]*>/.exec(html)![0];
    };
    expect(caixa()).toContain('checked');
    marcar(s, false);
    expect(caixa()).not.toContain('checked=""');
    expect(estadoDaCaixaOcultar(plantas(s))).toEqual({ checked: false, mixed: true });
    s.exec({ type: 'updatePlanta', id: 'baixa', patch: { ocultaAtras: false } });
    expect(caixa()).not.toContain('checked=""');
    expect(estadoDaCaixaOcultar(plantas(s))).toEqual({ checked: false, mixed: false });
  });

  for (const [nome, dxf] of [['planta', (s: ProjectStore) => planDxf(s.project, 'lv_0')], ['elevação', (s: ProjectStore) => sectionDxf(s.project, 'fach')]] as const) {
    it(`DXF da ${nome}: desmarcada, a árvore de trás sai inteira; marcada de novo, o arquivo é o mesmo`, () => {
      const s = cena();
      const antes = dxf(s)!;
      marcar(s, false);
      const solta = dxf(s)!;
      expect(solta.length).toBeGreaterThan(antes.length);
      marcar(s, true);
      expect(dxf(s)!.length).toBe(antes.length);
      expect(dxf(s)).toBe(antes);
    });
  }

  it('o lote de comandos do assistente e dos suplementos alcança a opção e recusa o que não é booleano', () => {
    const s = cena();
    const lote = (valor: unknown) => previewCommands(s, [{ type: 'updatePlanta', id: 'alta', patch: { ocultaAtras: valor } }]);
    expect(lote(false)).toMatchObject({ ok: true, changed: 1 });
    expect(lote('nao').ok).toBe(false);
  });
});
