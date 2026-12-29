import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPASS, RING, floorToPx } from './viewcube-ring.ts';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const DEG = Math.PI / 180;
/** Palco do ViewCube e folga mínima (px) entre o glifo do rótulo e a borda do desenho; literais. */
const STAGE_PX = 168;
const HALF = STAGE_PX / 2;
const FOLGA_MIN = 12;
/** Meia extensão do glifo de 12 px com o halo de 2,4 px, em qualquer rotação no anel. */
const GLIFO_MEIO = 8;

function regra(seletor: string): string {
  const i = css.indexOf(`${seletor} {`);
  if (i < 0) throw new Error(`regra não encontrada: ${seletor}`);
  return css.slice(i, css.indexOf('}', i));
}

/*
 * Rótulos do anel de bússola (L de leste em pt-BR; E nas demais línguas) dentro do desenho: o palco tem 168 px, com
 * folga para o glifo não encostar/cortar na borda direita em nenhuma orientação, inclusive na planta (topo).
 */
describe('rótulo do anel de bússola dentro do palco', () => {
  it('o palco, o contêiner e o anel usam 168 px e não cortam o que passa da caixa do cubo', () => {
    expect(regra('.viewcube')).toContain(`width: ${STAGE_PX}px`);
    expect(regra('.viewcube')).toContain('overflow: visible');
    const stage = regra('.vc-stage');
    expect(stage).toContain(`width: ${STAGE_PX}px`);
    expect(stage).toContain(`height: ${STAGE_PX}px`);
    expect(stage).toContain('overflow: visible');
    expect(regra('.vc-ring')).toContain(`width: ${STAGE_PX}px`);
    expect(regra('.vc-ring')).toContain(`height: ${STAGE_PX}px`);
    const fonte = readFileSync(new URL('./ViewCubeRing.tsx', import.meta.url), 'utf8');
    expect(fonte).toContain('viewBox="-84 -84 168 168"');
  });

  it('em qualquer azimute/elevação o rótulo de leste fica a pelo menos 12 px da borda do desenho', () => {
    const leste = COMPASS.find((c) => c.key === 'L')!;
    let pior = Infinity;
    for (let az = -180; az < 180; az += 15) {
      for (const el of [-1.2, -0.3, 0, 0.5, 1.0, Math.PI / 2 - 0.02]) {
        const [px, py] = floorToPx(az * DEG, el, RING.letter * Math.cos(leste.angle), RING.letter * Math.sin(leste.angle));
        const folga = Math.min(HALF - (Math.abs(px) + GLIFO_MEIO), HALF - (Math.abs(py) + GLIFO_MEIO));
        pior = Math.min(pior, folga);
      }
    }
    expect(pior).toBeGreaterThanOrEqual(FOLGA_MIN);
  });
});
