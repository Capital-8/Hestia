import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import type { SectionLine } from './sectionGeom.ts';
import { chavesDoCorte, SecaoIncremental } from './sectionIncremental.ts';

const LINHA = { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, depth: 3 } as SectionLine;

describe('cache incremental do corte e o estado do kernel', () => {
  it('a chave muda com o estado do kernel (um corte sem kernel não é reaproveitado depois)', () => {
    const p = createEmptyProject();
    const ids = p.levels.map((l) => l.id);
    expect(ids.length).toBeGreaterThan(0);
    const pendente = chavesDoCorte(p, LINHA, 'pendente');
    const pronto = chavesDoCorte(p, LINHA, 'pronto');
    for (const id of ids) expect(pendente.get(id)).not.toBe(pronto.get(id));
  });

  it('ao mudar o estado do kernel, o pavimento é recalculado mesmo com o conteúdo igual', () => {
    const p = createEmptyProject();
    const ids = p.levels.map((l) => l.id);
    const inc = new SecaoIncremental();
    inc.calcular(p, LINHA, ids, 'pendente');
    expect(inc.recalculados).toBe(ids.length);
    inc.calcular(p, LINHA, ids, 'pendente');
    expect(inc.recalculados).toBe(0);
    inc.calcular(p, LINHA, ids, 'pronto');
    expect(inc.recalculados).toBe(ids.length);
  });
});
