/**
 * Composição de rato e teclado no modo livre (W44): olhar e andar no mesmo quadro, uma pose por
 * quadro, inversão imediata, soltar o botão sem parar o andar, blur limpa as teclas e auto-repeat
 * do SO é estado (nunca pulso).
 *
 * Literais: olhar 10 px = 0,03 rad; W a 3 m/s por 16 ms anda 0,048 m. No 1º quadro a pose é
 * (0,048·sen 0,03; −5 + 0,048·cos 0,03) = (0,001439784010; −4,952021598380).
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { EntradaCamera, type AcoesEntradaCamera, type EventoTecla } from './input.ts';

const CAMERA: SceneCamera = {
  projection: 'perspective',
  position: { x: 0, y: -5, z: 2 },
  target: { x: 0, y: 0, z: 2 },
  up: { x: 0, y: 0, z: 1 },
  fovY: 0.8,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

function tecla(key: string, extra: Partial<EventoTecla> = {}): EventoTecla {
  return {
    key,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    stopImmediatePropagation: () => undefined,
    ...extra,
  };
}

function montar() {
  let camera = CAMERA;
  const poses: SceneCamera[] = [];
  let atividades = 0;
  const acoes: AcoesEntradaCamera = {
    camera: () => camera,
    modo: () => 'livre',
    cameraInicial: () => CAMERA,
    caixa: () => null,
    cena: () => null,
    aoCamera: (nova) => {
      camera = nova;
      poses.push(nova);
    },
    aoModo: () => undefined,
    aoPausar: () => undefined,
    aoGaleria: () => undefined,
    aoCapturar: () => undefined,
    aoAjuda: () => undefined,
    aoEscapar: () => undefined,
    aoAtividade: () => {
      atividades += 1;
    },
  };
  const entrada = new EntradaCamera(acoes, 'livre', { agora: () => 0 });
  entrada.definirFoco(true);
  return { entrada, camera: () => camera, poses, atividades: () => atividades };
}

const azimute = (camera: SceneCamera): number =>
  Math.atan2(camera.target.y - camera.position.y, camera.target.x - camera.position.x);

describe('rato + teclado no mesmo quadro', () => {
  it('segurar W e arrastar 30 quadros avança e gira em todos, com 1 pose por quadro', () => {
    const a = montar();
    a.entrada.aoKeyDown(tecla('w'));
    a.entrada.aoPonteiroDown({ button: 0, clientX: 960, clientY: 540 });

    let anteriorX = a.camera().position.x;
    let anteriorY = a.camera().position.y;
    for (let quadro = 1; quadro <= 30; quadro += 1) {
      const posesAntes = a.poses.length;
      const atividadesAntes = a.atividades();
      a.entrada.aoPonteiroMove({ button: 0, clientX: 960 + 10 * quadro, clientY: 540 });
      expect(a.atividades()).toBe(atividadesAntes + 1); // o rAF é acordado pelo ponteiro
      expect(a.entrada.aoQuadro(16)).toBe(true);

      const camera = a.camera();
      expect(a.poses.length - posesAntes).toBe(1); // exatamente 1 pose publicada
      expect(camera.position.x).toBeGreaterThan(anteriorX);
      expect(camera.position.y).toBeGreaterThan(anteriorY);
      expect(azimute(camera)).toBeCloseTo(Math.PI / 2 - 0.03 * quadro, 10);
      anteriorX = camera.position.x;
      anteriorY = camera.position.y;
    }
    expect(a.camera().position.x).toBeCloseTo(0.624178489113, 9);
    expect(a.camera().position.y).toBeCloseTo(-3.755852305997, 9);
    expect(azimute(a.camera())).toBeCloseTo(Math.PI / 2 - 0.9, 10);
  });

  it('trocar W por S no meio inverte o sentido no quadro seguinte', () => {
    const a = montar();
    a.entrada.aoKeyDown(tecla('w'));
    a.entrada.aoPonteiroDown({ button: 0, clientX: 960, clientY: 540 });
    a.entrada.aoPonteiroMove({ button: 0, clientX: 970, clientY: 540 });
    a.entrada.aoQuadro(16);
    expect(a.camera().position.x).toBeCloseTo(0.001439784010, 9);
    expect(a.camera().position.y).toBeCloseTo(-4.952021598380, 9);

    a.entrada.aoKeyUp(tecla('w'));
    a.entrada.aoKeyDown(tecla('s'));
    a.entrada.aoPonteiroMove({ button: 0, clientX: 980, clientY: 540 });
    a.entrada.aoQuadro(16);
    // 2º quadro: olhar até π/2 − 0,06 e andar 0,048 m para trás.
    expect(a.camera().position.x).toBeCloseTo(-0.001438488301, 9);
    expect(a.camera().position.y).toBeCloseTo(-4.999935224297, 9);
    expect(azimute(a.camera())).toBeCloseTo(Math.PI / 2 - 0.06, 10);
  });

  it('soltar o botão do mouse com W pressionado continua andando', () => {
    const a = montar();
    a.entrada.aoKeyDown(tecla('w'));
    a.entrada.aoPonteiroDown({ button: 0, clientX: 960, clientY: 540 });
    a.entrada.aoPonteiroMove({ button: 0, clientX: 970, clientY: 540 });
    a.entrada.aoQuadro(16);
    a.entrada.aoPonteiroUp();
    const solto = a.camera();
    const posesAntes = a.poses.length;

    expect(a.entrada.aoQuadro(16)).toBe(true);
    expect(a.poses.length - posesAntes).toBe(1);
    // A inércia do olhar só gira; a posição andou porque o W continua no Set.
    expect(a.camera().position.x).not.toBe(solto.position.x);
    expect(a.camera().position.y).not.toBe(solto.position.y);
    const distancia = Math.hypot(
      a.camera().position.x - solto.position.x,
      a.camera().position.y - solto.position.y,
    );
    expect(distancia).toBeGreaterThan(0.04);
  });

  it('soltar com delta pendente entrega tudo numa pose só, no quadro seguinte', () => {
    const a = montar();
    a.entrada.aoPonteiroDown({ button: 0, clientX: 960, clientY: 540 });
    a.entrada.aoPonteiroMove({ button: 0, clientX: 1060, clientY: 540 });
    a.entrada.aoPonteiroUp();
    expect(a.poses).toHaveLength(0); // o pointerup não publica pose extra
    a.entrada.aoQuadro(16);
    expect(a.poses).toHaveLength(1);
    expect(azimute(a.camera())).toBeCloseTo(Math.PI / 2 - 0.3, 10);
  });
});

describe('foco e auto-repeat', () => {
  it('blur zera as teclas: o quadro seguinte não move nem publica pose', () => {
    const a = montar();
    a.entrada.aoKeyDown(tecla('w'));
    a.entrada.aoPonteiroDown({ button: 0, clientX: 960, clientY: 540 });
    a.entrada.aoPonteiroMove({ button: 0, clientX: 970, clientY: 540 });
    a.entrada.aoQuadro(16);
    const antes = a.camera();
    const posesAntes = a.poses.length;

    a.entrada.definirFoco(false);
    expect(a.entrada.temFoco()).toBe(false);
    expect(a.entrada.aoKeyDown(tecla('w'))).toBe(false);
    expect(a.entrada.aoQuadro(16)).toBe(false);
    expect(a.camera()).toEqual(antes);
    expect(a.poses.length).toBe(posesAntes);
  });

  it('keydown repetido do SO não alterna caminhada (estado, não pulso)', () => {
    const a = montar();
    a.entrada.aoKeyDown(tecla(' '));
    expect(a.entrada.modo()).toBe('caminhada');
    a.entrada.aoKeyDown(tecla(' ', { repeat: true }));
    a.entrada.aoKeyDown(tecla(' ', { repeat: true }));
    expect(a.entrada.modo()).toBe('caminhada');
  });

  it('o auto-repeat de uma tecla de andar mantém o estado no Set', () => {
    const a = montar();
    a.entrada.aoKeyDown(tecla('w', { repeat: true }));
    a.entrada.aoQuadro(16);
    expect(a.camera().position.y).toBeGreaterThan(CAMERA.position.y);
    expect(a.camera().position.y).toBeCloseTo(-4.952, 9);
  });
});
