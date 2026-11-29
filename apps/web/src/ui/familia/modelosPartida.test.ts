import { resolverFamilia } from '@hestia/engine';
import { modelosDePartida, validarFamilia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { miniaturaDaFamilia } from './familiaMiniatura.ts';

describe('modelos de partida resolvem no motor', () => {
  it('sem erro de resolução, peças com medida positiva e validação sem erro', () => {
    for (const f of modelosDePartida()) {
      const r = resolverFamilia(f, {});
      expect(r.erros, f.id).toEqual([]);
      expect(r.pecas.length, f.id).toBeGreaterThan(4);
      for (const p of r.pecas) expect(p.extensao.every((e) => e > 0), `${f.id}/${p.id}`).toBe(true);
      expect(validarFamilia(f).filter((x) => x.nivel === 'erro'), f.id).toEqual([]);
    }
  });

  it('a caixa do balcão tem 800 de largura e 850 de altura (pés, corpo e tampo)', () => {
    const r = resolverFamilia(modelosDePartida()[0]!, {});
    const alto = Math.max(...r.pecas.map((p) => p.origem[2]! + p.extensao[2]!));
    const largo = Math.max(...r.pecas.map((p) => p.origem[0]! + p.extensao[0]!)) - Math.min(...r.pecas.map((p) => p.origem[0]!));
    expect(Math.round(alto * 1000)).toBe(850);
    expect(Math.round(largo * 1000)).toBe(800);
  });
});

describe('miniatura da galeria', () => {
  it('cada modelo de partida desenha uma miniatura com retângulos', () => {
    for (const f of modelosDePartida()) {
      const m = miniaturaDaFamilia(f);
      expect(m.retangulos.length, f.id).toBeGreaterThan(3);
    }
  });
});
