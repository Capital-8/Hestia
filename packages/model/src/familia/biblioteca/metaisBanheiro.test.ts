import { describe, expect, it } from 'vitest';
import { definicaoMaterialUnico } from '../../catalogoMateriaisUnico.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';
import { METAIS_BANHEIRO } from './metaisBanheiro.ts';

/* Metais de banheiro avulsos: validação, água na parede (y = P, +y) com DN e sistema da biblioteca, materiais e classe IFC. */
describe.each(METAIS_BANHEIRO.map((f) => [f.id, f] as const))('%s', (_id, f) => {
  it('valida sem erro nem aviso, está na biblioteca e troca o 3D pelos corpos', () => {
    expect(validarFamilia(f)).toEqual([]);
    expect(familiaDaBiblioteca(f.id)).toBe(f);
    expect(f.corposSubstituemPecas3d).toBe(true);
    expect(f.hospedagem).toBe('parede');
    expect(f.categoria).toBe('loucas');
  });

  it('entradas de água na parede com DN e sistema do tubo que chega nelas', () => {
    expect(f.ligacoes!.length).toBeGreaterThan(0);
    for (const l of f.ligacoes!) {
      expect(l.posicao[1]).toBe('P');
      expect(l.direcao).toEqual(['0', '1', '0']);
      expect([l.secao, l.fluxo]).toEqual(['redonda', 'entrada']);
      expect([l.id, l.dominio, l.sistema, l.diametro]).toEqual(l.id === 'agua_fria' ? ['agua_fria', 'agua_fria', 'Água fria', '20'] : ['agua_quente', 'agua_quente', 'Água quente', '22']);
    }
  });

  it('usa só materiais do catálogo ou o parâmetro de acabamento, e ids de corpo únicos', () => {
    for (const c of f.corpos!) expect(c.material === 'acab' || definicaoMaterialUnico(c.material!) !== undefined, `${c.id}: ${c.material}`).toBe(true);
    expect(new Set(f.corpos!.map((c) => c.id)).size).toBe(f.corpos!.length);
  });
});
