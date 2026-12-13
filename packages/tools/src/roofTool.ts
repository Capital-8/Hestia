import { ContornoTool3d } from './contornoTool3d.ts';

/**
 * Telhado (id `roof` do registro). Na planta, a faixa abre "Criar/Editar perímetro"; na vista 3D (onda 2), o contorno
 * é desenhado no topo das paredes do nível clicado (ou na cota da barra), com a inclinação e o beiral da planta.
 */
export class RoofTool extends ContornoTool3d {
  readonly id = 'roof';
  readonly label = 'Telhado';
  protected readonly alvo = 'roof' as const;
  protected readonly undoLabel = 'Criar telhado';
}
