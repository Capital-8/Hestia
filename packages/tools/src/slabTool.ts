import { ContornoTool3d } from './contornoTool3d.ts';

/**
 * Laje (Revit: Floor estrutural / ArchiCAD: Slab). Na planta, a faixa abre "Criar/Editar perímetro"; na vista 3D
 * (onda 2), o contorno é desenhado no plano do nível clicado, na cota do deslocamento da barra.
 */
export class SlabTool extends ContornoTool3d {
  readonly id = 'slab';
  readonly label = 'Laje';
  protected readonly alvo = 'slab' as const;
  protected readonly undoLabel = 'Criar laje';
}
