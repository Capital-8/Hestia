import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_BASE } from './index.ts';

/* O tampo de chapa de madeira leva fita nas quatro bordas, que aparecem; o de vidro, mármore ou quartzo não leva nenhuma. */

const DURO = /^mat_(vidro|marmore|quartzo)/;

describe('fita de borda nos tampos das mesas', () => {
  for (const familia of BIBLIOTECA_BASE) {
    const tampos = familia.pecas.filter((p) => /^(tampo|aba)_(madeira|vidro|marmore|quartzo)/.test(p.id) && (p.quando ?? '').includes('tipoTampo =='));
    if (tampos.length === 0) continue;
    it(familia.id, () => {
      for (const p of tampos) {
        const lados = Object.keys(p.fita ?? {}).sort().join('');
        expect(`${p.id} ${lados}`).toBe(`${p.id} ${DURO.test(p.material ?? '') ? '' : 'lnos'}`);
      }
    });
  }
});
