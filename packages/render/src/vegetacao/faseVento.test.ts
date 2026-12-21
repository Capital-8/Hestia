import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makePlanta } from '@hestia/model';
import { conteudoDeVegetacao } from './cenaVegetacao.ts';

const cena = (): { id: string; fase: number }[] => {
  const s = new ProjectStore(createEmptyProject('Vento por planta'));
  for (let i = 0; i < 40; i += 1) {
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: `p${i}`, levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: i * 7, y: 0 }, altura: 8, copa: 6 }) });
  }
  return conteudoDeVegetacao(s.project)
    .entities.filter((e) => e.kind === 'vegetation')
    .map((e) => ({ id: String(e.id), fase: Number(/\|w=([\d.]+)/.exec(String(e.name ?? ''))?.[1]) }));
};

describe('vento por planta', () => {
  it('plantas da mesma espécie não balançam em sincronia', () => {
    const fases = cena().map((e) => e.fase);
    expect(fases).toHaveLength(40);
    expect(new Set(fases).size).toBeGreaterThan(35);
    // Espalhadas pelo ciclo, não amontoadas num trecho.
    for (let q = 0; q < 4; q += 1) expect(fases.filter((f) => f >= q / 4 && f < (q + 1) / 4).length).toBeGreaterThan(3);
  });

  it('a mesma planta mantém o mesmo movimento a cada reconstrução da cena', () => {
    expect(cena()).toEqual(cena());
  });
});
