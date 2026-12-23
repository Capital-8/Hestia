import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { criarMedicaoDiferida } from './medicaoDiferida.ts';

const quadros = new Map<number, FrameRequestCallback>();
let sequencia = 0;

function instalarQuadros(): void {
  sequencia = 0;
  quadros.clear();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => {
    const id = ++sequencia;
    quadros.set(id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => { quadros.delete(id); });
}

function rodarQuadros(): void {
  const pendentes = [...quadros.values()];
  quadros.clear();
  for (const cb of pendentes) cb(0);
}

afterEach(() => vi.unstubAllGlobals());

describe('criarMedicaoDiferida: medição de ResizeObserver fora do callback', () => {
  it('agendar não mede na hora, coalesce pedidos no mesmo quadro e mede uma vez no próximo', () => {
    instalarQuadros();
    let medidas = 0;
    const m = criarMedicaoDiferida(() => { medidas += 1; });
    m.agendar();
    m.agendar();
    expect(medidas).toBe(0);
    expect(quadros.size).toBe(1);
    rodarQuadros();
    expect(medidas).toBe(1);
    m.agendar();
    expect(medidas).toBe(1);
    rodarQuadros();
    expect(medidas).toBe(2);
  });

  it('cancelar descarta o quadro pendente (desmonte não mede elemento sumido)', () => {
    instalarQuadros();
    let medidas = 0;
    const m = criarMedicaoDiferida(() => { medidas += 1; });
    m.agendar();
    m.cancelar();
    expect(quadros.size).toBe(0);
    rodarQuadros();
    expect(medidas).toBe(0);
    m.cancelar();
  });

  it('sem requestAnimationFrame no ambiente mede na hora', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    let medidas = 0;
    const m = criarMedicaoDiferida(() => { medidas += 1; });
    m.agendar();
    expect(medidas).toBe(1);
  });

  it('o FitRow usa a medição diferida no ResizeObserver (não muda a máscara dentro do callback)', () => {
    const fonte = readFileSync(new URL('./FitRow.tsx', import.meta.url), 'utf8');
    expect(fonte).toMatch(/new ResizeObserver\(\(\) => medicao\.agendar\(\)\)/);
    expect(fonte).not.toMatch(/new ResizeObserver\([^)]*setMask/);
  });
});
