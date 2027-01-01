import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_BASE } from './index.ts';

/*
 * Fita na borda certa: a frente do móvel fica em y = 0. Na chapa em pé de lado (eixo x) essa borda é `o`; na chapa deitada
 * (eixo z), `s`. Com `n`, a lateral levaria a fita na ponta de cima, com a medida da profundidade em vez da altura.
 */

/** Laterais em que a borda à vista é a de cima: caixa de gaveta e baú da cama. */
const BORDA_DE_CIMA = new Set(['fam_gaveta', 'fam_cama_bau']);
/** Móveis refeitos em outro lote, que já trazem a fita certa lá. */
const OUTRO_LOTE = new Set(['fam_mesa_escritorio_gavetas', 'fam_aparador']);

describe('fita de borda na frente do móvel', () => {
  for (const familia of BIBLIOTECA_BASE.filter((f) => !OUTRO_LOTE.has(f.id))) {
    const comFita = familia.pecas.filter((p) => Object.keys(p.fita ?? {}).length > 0 && !/^gav/i.test(p.id));
    const emPe = comFita.filter((p) => p.eixo === 'x' && (p.papel === 'lateral' || p.papel === 'divisoria'));
    const deitadas = comFita.filter((p) => p.eixo === 'z' && (p.papel === 'base' || p.papel === 'topo' || p.papel === 'prateleira'));
    if (emPe.length + deitadas.length === 0) continue;
    it(familia.id, () => {
      if (!BORDA_DE_CIMA.has(familia.id)) expect(emPe.filter((p) => p.fita?.o === undefined).map((p) => p.id)).toEqual([]);
      expect(deitadas.filter((p) => p.fita?.s === undefined).map((p) => p.id)).toEqual([]);
    });
  }
});
