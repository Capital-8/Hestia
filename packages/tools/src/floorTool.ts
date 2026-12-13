import { ContornoTool3d } from './contornoTool3d.ts';

/**
 * Piso (Revit: Floor). Na planta, a faixa abre "Criar/Editar perímetro"; na vista 3D (onda 2), o contorno é desenhado
 * direto no plano do nível clicado, com a espessura do tipo.
 */
export class FloorTool extends ContornoTool3d {
  readonly id = 'floor';
  readonly label = 'Piso';
  protected readonly alvo = 'floor' as const;
  protected readonly undoLabel = 'Criar piso';
}
