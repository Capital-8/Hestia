import { describe, expect, it } from 'vitest';
import type { Project } from '@hestia/model';
import { FERRAMENTAS_SO_CORTINA, temParedeCortina } from './paredeCortina.ts';

/** Projeto mínimo: um tipo de parede (cortina ou comum) e uma parede desse tipo. */
function projeto(family: 'curtain' | 'basic', comParede = true): Project {
  const elements = comParede ? { w1: { kind: 'wall', typeId: 'wt' } } : {};
  const wallTypes = { wt: family === 'curtain' ? { family, curtain: {} } : { family } };
  return { elements, wallTypes } as unknown as Project;
}

describe('parede cortina no projeto (desabilita as ferramentas de cortina na faixa)', () => {
  it('com uma parede cortina, as ferramentas de cortina valem', () => {
    expect(temParedeCortina(projeto('curtain'))).toBe(true);
  });

  it('só com paredes comuns, não há cortina', () => {
    expect(temParedeCortina(projeto('basic'))).toBe(false);
  });

  it('sem nenhuma parede, não há cortina', () => {
    expect(temParedeCortina(projeto('curtain', false))).toBe(false);
  });

  it('cobre porta, janela e linha de grade na cortina', () => {
    expect([...FERRAMENTAS_SO_CORTINA].sort()).toEqual(['curtainDoor', 'curtainGridLine', 'curtainWindow']);
  });
});
