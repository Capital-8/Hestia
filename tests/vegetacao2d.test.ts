import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gerarEspecie, PILOTO } from '../tools/vegetacao2d/gerador.mts';

describe('gerador do desenho 2D da vegetação', () => {
  it('gerar de novo dá exatamente o arquivo do repositório', () => {
    for (const id of PILOTO) {
      const salvo = readFileSync(join(import.meta.dirname, '../packages/render/src/vegetacao/desenho2d/dados', `${id}.json`), 'utf8');
      expect(gerarEspecie(id).texto, id).toBe(salvo);
    }
  }, 300_000);
});
