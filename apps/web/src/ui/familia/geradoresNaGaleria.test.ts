import { GERADORES_CORTINA, GERADORES_MOVEIS } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { modelosDoTipo } from './criadorMoveis.ts';

describe('geradores no diálogo "Novo componente"', () => {
  const todas = [...GERADORES_MOVEIS, ...GERADORES_CORTINA];
  it('cada tipo do criador (sofá, poltrona, cama, colchão, travesseiro, cadeira, banqueta, mesa) lista o seu gerador', () => {
    for (const [tipo, id] of [['sofa', 'fam_gerador_sofa'], ['poltrona', 'fam_gerador_poltrona'], ['cama', 'fam_gerador_cama'], ['colchao', 'fam_gerador_colchao'],
      ['travesseiro', 'fam_gerador_travesseiro'], ['cadeira', 'fam_gerador_cadeira'], ['banqueta', 'fam_gerador_banqueta'], ['mesa', 'fam_gerador_mesa']] as const) {
      expect(modelosDoTipo(tipo, todas).map((f) => f.id)).toContain(id);
    }
  });
});
