import { describe, expect, it } from 'vitest';
import { ACABAMENTOS_MOVEIS, MAPA_ACABAMENTOS, MATERIAL_MOVEL_PADRAO, OPCOES_MATERIAL_MOVEL, ehAcabamentoDeMovel } from './acabamentos.ts';

/* 0.2.9: seletor de material do corpo de um móvel oferece madeira, MDF/laca, tecido, metal e vidro. */

describe('materiais de móvel para o corpo', () => {
  it('a lista cobre os cinco grupos de móvel, com ids conhecidos do catálogo', () => {
    const grupos = new Set(OPCOES_MATERIAL_MOVEL.map((o) => o.grupo));
    for (const g of ['madeira', 'laca', 'tecido', 'metal', 'vidro'] as const) expect(grupos.has(g), g).toBe(true);
    for (const o of OPCOES_MATERIAL_MOVEL) {
      expect(MAPA_ACABAMENTOS[o.apelido], o.apelido).toBeDefined();
      expect(ehAcabamentoDeMovel(o.apelido), o.apelido).toBe(true);
    }
  });

  it('o catálogo tem um tecido com cor e o material padrão do corpo de móvel é madeira', () => {
    const tecido = MAPA_ACABAMENTOS['comp_tecido_linho'];
    expect(tecido?.grupo).toBe('tecido');
    expect(tecido?.cor).toMatch(/^#[0-9a-f]{6}$/);
    expect(MATERIAL_MOVEL_PADRAO).toBe('comp_carvalho');
    expect(MAPA_ACABAMENTOS[MATERIAL_MOVEL_PADRAO]?.grupo).toBe('madeira');
  });

  it('não reusa a lista de instalações (PVC, cobre, aço) no móvel', () => {
    const ids = OPCOES_MATERIAL_MOVEL.map((o) => o.apelido);
    expect(ids).not.toContain('mat_pvc_branco');
    expect(ids).not.toContain('mat_cobre');
    expect(ACABAMENTOS_MOVEIS.length).toBeGreaterThanOrEqual(ids.length);
  });
});
