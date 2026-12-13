import { ContornoTool3d } from './contornoTool3d.ts';

/**
 * Forro (Revit: Ceiling). Na planta, a faixa abre "Criar/Editar perímetro" (com "Por ambiente"); na vista 3D (onda 2),
 * o contorno é desenhado no plano do nível clicado, na cota do forro (pé-direito da barra).
 */
export class CeilingTool extends ContornoTool3d {
  readonly id = 'ceiling';
  readonly label = 'Forro';
  protected readonly alvo = 'ceiling' as const;
  protected readonly undoLabel = 'Criar forro';
}
