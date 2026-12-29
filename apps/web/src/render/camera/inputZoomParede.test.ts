import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { FOLGA_DO_ZOOM } from '@hestia/render';
import { EntradaCamera, type AcoesEntradaCamera } from './input.ts';
import type { CenaPick } from './pick.ts';

/** Parede fina perpendicular ao eixo X em x = 0 (face externa em x = 0,10 m, face interna em x = -0,10 m). */
function cenaComParedeEmX(xParede: number): CenaPick {
  const y0 = -10;
  const y1 = 10;
  const z0 = -5;
  const z1 = 10;
  return {
    revision: 1,
    entities: [
      {
        id: 'parede_teste',
        kind: 'wall',
        visible: true,
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        mesh: {
          vertexCount: 4,
          indexCount: 6,
          positions: [xParede, y0, z0, xParede, y1, z0, xParede, y1, z1, xParede, y0, z1],
          indices: [0, 1, 2, 0, 2, 3],
          groups: [{ start: 0, count: 6, materialId: 'mat' }],
          hash: 'parede-x',
        },
      },
    ],
  };
}

function criarEntrada(modo: 'orbit' | 'livre', cameraInicial: SceneCamera, cena: CenaPick): {
  entrada: EntradaCamera;
  camera: () => SceneCamera;
} {
  let atual = cameraInicial;
  const acoes: AcoesEntradaCamera = {
    camera: () => atual,
    modo: () => modo,
    cameraInicial: () => cameraInicial,
    caixa: () => null,
    aoCamera: (nova) => {
      atual = nova;
    },
    aoModo: () => {},
    aoPausar: () => {},
    aoGaleria: () => {},
    aoCapturar: () => {},
    aoAjuda: () => {},
    aoEscapar: () => {},
    cena: () => cena,
  };
  const entrada = new EntradaCamera(acoes, modo, { agora: () => 0 });
  entrada.definirLarguraViewport(1920);
  entrada.definirAlturaViewport(1080);
  return { entrada, camera: () => atual };
}

describe('EntradaCamera.aoRoda — aproximar, atravessar parede e voltar', () => {
  const camBase: SceneCamera = {
    position: { x: 4, y: 0, z: 1.6 },
    target: { x: -4, y: 0, z: 1.6 },
    up: { x: 0, y: 0, z: 1 },
    fovY: (50 * Math.PI) / 180,
    orthoHeight: 0,
    near: 0.1,
    far: 500,
    projection: 'perspective',
  };

  it('modo orbit: consulta BVH, para na FOLGA_DO_ZOOM, atravessa no próximo gesto e volta com deltaY > 0', () => {
    const { entrada, camera } = criarEntrada('orbit', camBase, cenaComParedeEmX(0));
    const roda = (deltaY: number): void => {
      entrada.aoRoda({ deltaY, clientX: 960, clientY: 540 });
    };

    // 1) Aproximação forte para na folga antes da parede em x = 0.
    roda(-100_000);
    expect(camera().position.x).toBeCloseTo(FOLGA_DO_ZOOM, 3);
    expect(camera().position.x).toBeGreaterThan(0);

    // 2) Próximo scroll para frente atravessa a parede (entra no lado negativo de X) e avança o alvo.
    roda(-120);
    expect(camera().position.x).toBeLessThan(0);
    expect(camera().target.x).toBeLessThan(camera().position.x);

    // 3) Scroll para trás volta para o lado de fora (x > posição interna).
    const xDentro = camera().position.x;
    roda(400);
    expect(camera().position.x).toBeGreaterThan(xDentro);
  });

  it('modo livre: aproxima até a folga da parede, atravessa e volta', () => {
    const { entrada, camera } = criarEntrada('livre', camBase, cenaComParedeEmX(0));
    const roda = (deltaY: number): void => {
      entrada.aoRoda({ deltaY, clientX: 960, clientY: 540 });
    };

    roda(-100_000);
    // `passoRoda` (navegação livre) para a 0,25 m da superfície antes de atravessar.
    expect(camera().position.x).toBeCloseTo(0.25, 3);
    expect(camera().position.x).toBeGreaterThan(0);

    roda(-120);
    expect(camera().position.x).toBeLessThan(0);

    const xDentro = camera().position.x;
    roda(400);
    expect(camera().position.x).toBeGreaterThan(xDentro);
  });
});
