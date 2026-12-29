import { beforeEach, describe, expect, it } from 'vitest';
import {
  facePlaca,
  facePlacaCacheStats,
  facePlacaPartes,
  limparCacheFacePlaca,
  TETO_CACHE_FACE_PLACA,
} from './placaFace.ts';

const base = {
  conteudo: 'saida_direita' as const,
  modo: 'figura' as const,
  lang: 'pt' as const,
  largura: 300,
  altura: 150,
  tecnologia: 'fotoluminescente' as const,
};

describe('cache da face das placas por parâmetros', () => {
  beforeEach(() => limparCacheFacePlaca());

  it('calcula a face uma vez e reaproveita a mesma referência para a mesma combinação', () => {
    const a = facePlaca(base);
    const b = facePlaca({ ...base });
    expect(a).toBe(b);
    expect(facePlacaCacheStats().calculos).toBe(1);
    expect(facePlacaCacheStats().misses).toBe(1);
    expect(facePlacaCacheStats().hits).toBe(1);
    expect(facePlacaPartes({ ...base }).face).toBe(a);
    expect(facePlacaCacheStats().calculos).toBe(1);
    expect(facePlacaCacheStats().hits).toBe(2);
  });

  it('texto padrão implícito e explícito usam a mesma entrada (planta, corte, DXF, PDF e 3D)', () => {
    const implicita = facePlaca(base);
    const explicita = facePlaca({ ...base, texto: 'SAÍDA' });
    expect(explicita).toBe(implicita);
    expect(facePlacaCacheStats().calculos).toBe(1);
  });

  it('muda o cálculo quando muda um parâmetro que altera o desenho', () => {
    facePlaca(base);
    facePlaca({ ...base, texto: 'SAÍDA 2' });
    facePlaca({ ...base, lang: 'en' });
    facePlaca({ ...base, modo: 'texto' });
    facePlaca({ ...base, tecnologia: 'iluminada' });
    facePlaca({ ...base, largura: 400 });
    facePlaca({ ...base, altura: 200 });
    expect(facePlacaCacheStats().calculos).toBe(7);
  });

  it('o cache é limitado e descarta a entrada menos usada', () => {
    expect(TETO_CACHE_FACE_PLACA).toBe(512);
    for (let i = 0; i < 513; i++) facePlaca({ ...base, modo: 'texto', largura: 100 + i });
    expect(facePlacaCacheStats().calculos).toBe(513);
    expect(facePlacaCacheStats().entradas).toBe(512);
    expect(facePlacaCacheStats().teto).toBe(512);
    // A primeira saiu do cache; a última continua lá.
    facePlaca({ ...base, modo: 'texto', largura: 612 });
    expect(facePlacaCacheStats().calculos).toBe(513);
    facePlaca({ ...base, modo: 'texto', largura: 100 });
    expect(facePlacaCacheStats().calculos).toBe(514);
  });
});
