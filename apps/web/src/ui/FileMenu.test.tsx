import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { definirRenderHabilitadoParaTeste } from '../editor/recursos.ts';
import { LinhaComponentesOpcionais } from './FileMenu.tsx';

afterEach(() => definirRenderHabilitadoParaTeste(null));

describe('menu Arquivo: componentes opcionais (só servem ao Render)', () => {
  it('com o Render desligado na versão a entrada não aparece', () => {
    definirRenderHabilitadoParaTeste(false);
    expect(renderToStaticMarkup(<LinhaComponentesOpcionais go={() => undefined} />)).toBe('');
  });

  it('com o Render ligado (0.2.8) a entrada volta', () => {
    definirRenderHabilitadoParaTeste(true);
    expect(renderToStaticMarkup(<LinhaComponentesOpcionais go={() => undefined} />)).toContain('fm-row');
  });
});
