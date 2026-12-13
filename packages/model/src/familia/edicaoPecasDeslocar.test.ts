import { describe, expect, it } from 'vitest';
import { DESLOCAMENTO_COPIA_MM, duplicarPeca } from './edicao.ts';
import { FAMILIA_ARMARIO } from './exemplos.ts';
import type { Familia } from './tipos.ts';

const nova = (): Familia => structuredClone(FAMILIA_ARMARIO);

describe('duplicar peça com deslocamento', () => {
  it('a cópia nasce deslocada em X (fórmula relativa), com id e nome novos; a original não muda', () => {
    const f = nova();
    const antes = JSON.stringify(f.pecas.find((p) => p.id === 'latE'));
    expect(duplicarPeca(f, 'latE', { deslocamentoMm: DESLOCAMENTO_COPIA_MM })).toBeNull();
    const i = f.pecas.findIndex((p) => p.id === 'latE');
    const copia = f.pecas[i + 1]!;
    expect(copia.id).toBe('latE_2');
    expect(copia.nome).toBe('Lateral esquerda (cópia)');
    expect(copia.origem[0]).toBe('(0) + 50');
    expect(copia.origem[1]).toBe('0');
    expect(copia.origem[2]).toBe('montagem == "laterais_sobre_base" ? zBase : rodape');
    expect(JSON.stringify(f.pecas.find((p) => p.id === 'latE'))).toBe(antes);
  });

  it('sem a opção, a cópia mantém a origem (comportamento antigo)', () => {
    const f = nova();
    expect(duplicarPeca(f, 'latE')).toBeNull();
    const i = f.pecas.findIndex((p) => p.id === 'latE');
    expect(f.pecas[i + 1]!.origem).toEqual(f.pecas[i]!.origem);
  });

  it('deslocamento negativo também produz fórmula válida', () => {
    const f = nova();
    expect(duplicarPeca(f, 'latE', { deslocamentoMm: -30 })).toBeNull();
    const copia = f.pecas[f.pecas.findIndex((p) => p.id === 'latE') + 1]!;
    expect(copia.origem[0]).toBe('(0) - 30');
  });
});
