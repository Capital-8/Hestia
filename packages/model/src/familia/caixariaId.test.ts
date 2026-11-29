import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria } from './caixaria.ts';

describe('id da caixaria', () => {
  it('sem id, usa fam_caixaria', () => {
    expect(criarFamiliaCaixaria().id).toBe('fam_caixaria');
  });

  it('aceita um id válido', () => {
    expect(criarFamiliaCaixaria({ id: 'fam_caixaria_7' }).id).toBe('fam_caixaria_7');
  });

  it('id inválido cai no padrão', () => {
    expect(criarFamiliaCaixaria({ id: 'Id Inválido!' }).id).toBe('fam_caixaria');
    expect(criarFamiliaCaixaria({ id: '' }).id).toBe('fam_caixaria');
    expect(criarFamiliaCaixaria({ id: 'a'.repeat(65) }).id).toBe('fam_caixaria');
  });
});
