/** B3.1: limites de textura em uma fonte só, com os mesmos valores do contrato e de `sceneBlocos.ts`. */
import { describe, expect, it } from 'vitest';
import {
  TEXTURA_BLOCO_LADO_MAX,
  TEXTURA_BLOCO_LIMITE_BYTES,
  TEXTURA_BLOCOS_ORCAMENTO_BYTES,
  TEXTURA_LADO_MAX,
  TEXTURA_LIMITE_BYTES,
  TEXTURA_ORCAMENTO_BYTES,
  TEXTURA_TIMEOUT_MS,
  custoDecodificadoDeTextura,
} from './limitesTextura.ts';

describe('limitesTextura', () => {
  it('valores literais do MATERIAL-UNICO §3', () => {
    expect(TEXTURA_LIMITE_BYTES).toBe(33554432);
    expect(TEXTURA_LADO_MAX).toBe(8192);
    expect(TEXTURA_ORCAMENTO_BYTES).toBe(268435456);
    expect(TEXTURA_TIMEOUT_MS).toBe(20000);
  });

  it('nomes antigos de sceneBlocos.ts continuam com o mesmo valor', () => {
    expect(TEXTURA_BLOCO_LIMITE_BYTES).toBe(33554432);
    expect(TEXTURA_BLOCO_LADO_MAX).toBe(8192);
    expect(TEXTURA_BLOCOS_ORCAMENTO_BYTES).toBe(268435456);
  });

  it('custo decodificado: ceil(w·h·4·4/3), sem dimensões byteLength × 8', () => {
    expect(custoDecodificadoDeTextura({ width: 2, height: 2, byteLength: 100 })).toBe(22);
    expect(custoDecodificadoDeTextura({ width: 1024, height: 1024, byteLength: 100 })).toBe(5592406);
    expect(custoDecodificadoDeTextura({ byteLength: 1000 })).toBe(8000);
    // Dimensão zero/inválida cai na regra sem dimensão.
    expect(custoDecodificadoDeTextura({ width: 0, height: 1024, byteLength: 1000 })).toBe(8000);
  });
});
