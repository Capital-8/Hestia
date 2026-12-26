/** Seletor de tipo de rampa e de escada: miniatura só com o desenho e a rampa com a família própria. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { TypeThumb } from './TypePreview.tsx';
import { rampOptions, stairOptions } from './typeOptions.ts';
import { familyName } from './typeFamilies.ts';

const projeto = createEmptyProject();

describe('seletor de tipo de rampa e escada', () => {
  it.each(['sm', 'lg'] as const)('a miniatura (%s) é um desenho, sem abas, botões nem legenda', (size) => {
    for (const option of [...rampOptions(projeto, 'pt'), ...stairOptions(projeto, 'pt')]) {
      const html = renderToStaticMarkup(createElement(TypeThumb, { subject: option.subject, size }));
      expect(html).toContain('<svg');
      expect(html).not.toMatch(/<button|role="tab|<p[ >]|<text/);
    }
  });

  it('a família da rampa é Rampa e a da escada continua Escada', () => {
    expect([...new Set(rampOptions(projeto, 'pt').map((o) => o.family))]).toEqual(['Rampa']);
    expect([...new Set(stairOptions(projeto, 'pt').map((o) => o.family))]).toEqual(['Escada']);
    expect((['en', 'es', 'de', 'fr', 'it', 'pl'] as const).map((l) => familyName('ramp', l))).toEqual(['Ramp', 'Rampa', 'Rampe', 'Rampe', 'Rampa', 'Pochylnia']);
  });
});
