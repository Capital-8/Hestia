import { describe, expect, it } from 'vitest';
import { distribuicao, resumirFase, textoDoResumo } from './resumo.ts';
import type { Amostra } from './medidor.ts';
import { TEXTOS_MEDICAO } from './textos.ts';

const amostra = (total: number, desenho: number): Amostra => ({
  origem: 0, fim: total, total, envio: 1, transporte: 2, espera: 3, desenho, publica: 4, exibicao: 5,
  nivel: 1, escala: 67, largura: 1280, altura: 720,
});

describe('estatísticas do roteiro', () => {
  it('mediana, p95 e pior por posição mais próxima, ignorando etapa não separada', () => {
    const v = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(distribuicao(v)).toEqual({ n: 100, mediana: 50.5, p95: 95, pior: 100 });
    expect(distribuicao([7, Number.NaN, 3, 5])).toEqual({ n: 3, mediana: 5, p95: 7, pior: 7 });
    expect(distribuicao([])).toEqual({ n: 0, mediana: Number.NaN, p95: Number.NaN, pior: Number.NaN });
  });

  it('resume a fase com quadros por segundo, resolução e nível usado', () => {
    const fonte = { amostrasEntre: () => [amostra(40, 10), amostra(60, 30)], quadrosEntre: () => 250 };
    const f = resumirFase(fonte, 0, 10_000);
    expect(f.qps).toBe(25);
    expect(f.total.mediana).toBe(50);
    expect(f.etapas.desenho.mediana).toBe(20);
    expect([f.resolucoes, f.niveis, f.escalas]).toEqual([['1280×720'], [1], [67]]);
    const texto = textoDoResumo(TEXTOS_MEDICAO.pt, { girar: f, andar: f }, 'balanced');
    expect(texto).toContain('Girar a câmera (2 amostras)');
    expect(texto).toContain('Andar (2 amostras)');
    expect(texto).toContain('balanced · nível de economia 1 · escala interna 67 %');
  });
});
