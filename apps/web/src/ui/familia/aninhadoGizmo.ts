import type { CaixaMm } from '@hestia/model';
import type { AlvoComponente3D } from '@hestia/render';

/**
 * Alvo do gizmo 3D de um módulo aninhado (D1c). A caixa vem em mm (`CaixaMm`) e vai para o gizmo em metros.
 * O aninhado não tem posição própria: x = y = z = 0, sem giro e sem espelho, pois a caixa já está no sistema da família.
 * Medidas L, A e P não são editáveis aqui (o redimensionamento de aninhado não está especificado).
 */
export function alvoGizmoDoAninhado(caixa: CaixaMm): AlvoComponente3D {
  const [x0, y0, z0] = caixa.min;
  const [x1, y1, z1] = caixa.max;
  return {
    id: caixa.id,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    caixa: {
      min: [x0 / 1000, y0 / 1000, z0 / 1000],
      max: [x1 / 1000, y1 / 1000, z1 / 1000],
    },
    editavelL: false,
    editavelA: false,
    editavelP: false,
    Lmm: x1 - x0,
    Pmm: y1 - y0,
    Amm: z1 - z0,
  };
}
