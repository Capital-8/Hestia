import { describe, expect, it } from 'vitest';
import type { FonteDeLuz } from './fonteDeLuz.ts';
import { corLinearDeKelvin, luzDaInstancia, type ComponenteDeLuz } from './luzParaCena.ts';

/** Instância em repouso na origem; cada teste muda só o que precisa. */
const componente = (mudancas: Partial<ComponenteDeLuz> = {}): ComponenteDeLuz => ({
  id: 'c1',
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  ...mudancas,
});

const familia = (luz?: FonteDeLuz): { luz?: FonteDeLuz } => ({ luz });

const pontual = (fluxoLm = 800): FonteDeLuz => ({
  tipo: 'pontual',
  cor: { modo: 'kelvin', kelvin: 4000 },
  fluxoLm,
  projetaSombra: true,
});

/** Spot de catálogo: feixe interno 20°, externo 40°. */
const spot = (fluxoLm = 800, externo = 40, interno = 20): FonteDeLuz => ({
  tipo: 'spot',
  cor: { modo: 'kelvin', kelvin: 3000 },
  fluxoLm,
  conesGraus: { interno, externo },
  projetaSombra: true,
});

/** Canais do hex `#rrggbb` em 0–255. */
function canais(hex: string): [number, number, number] {
  return [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
}

describe('unidades da conversão (§3)', () => {
  it('pontual: I = Φ/(4π) em cd', () => {
    const luz = luzDaInstancia(componente(), familia(pontual(800)));
    expect(luz).not.toBeNull();
    expect(luz?.kind).toBe('point');
    expect(luz?.unit).toBe('cd');
    expect(luz?.intensity).toBeCloseTo(63.66198, 4);
    expect(luzDaInstancia(componente(), familia(pontual(1200)))?.intensity).toBeCloseTo(95.49297, 4);
  });

  it('spot: I = Φ/(2π(1 − cos(θext/2))) em cd e cones em graus', () => {
    const luz = luzDaInstancia(componente(), familia(spot(800, 40, 20)));
    expect(luz?.kind).toBe('spot');
    expect(luz?.unit).toBe('cd');
    expect(luz?.intensity).toBeCloseTo(2111.25, 2);
    expect(luz?.innerConeDeg).toBe(20);
    expect(luz?.outerConeDeg).toBe(40);
  });

  it('área retângulo: L = Φ/(π·A) em cd/m², medidas em metros', () => {
    const area: FonteDeLuz = {
      tipo: 'area',
      forma: 'retangulo',
      cor: { modo: 'rgb', rgb: '#ffffff' },
      fluxoLm: 1000,
      tamanhoMm: { largura: 600, altura: 600 },
      projetaSombra: false,
    };
    const luz = luzDaInstancia(componente(), familia(area));
    expect(luz?.kind).toBe('area');
    expect(luz?.unit).toBe('cd/m2');
    expect(luz?.intensity).toBeCloseTo(884.1941, 3);
    expect(luz?.width).toBe(0.6);
    expect(luz?.height).toBe(0.6);
  });

  it('área linha: comprimento × 1 cm; área esfera: 4πr²', () => {
    const linha: FonteDeLuz = {
      tipo: 'area',
      forma: 'linha',
      cor: { modo: 'rgb', rgb: '#ffffff' },
      fluxoLm: 1000,
      tamanhoMm: { largura: 1200 },
      projetaSombra: false,
    };
    const luzLinha = luzDaInstancia(componente(), familia(linha));
    expect(luzLinha?.intensity).toBeCloseTo(26525.82, 2);
    expect(luzLinha?.width).toBe(1.2);
    expect(luzLinha?.height).toBe(0.01);

    const esfera: FonteDeLuz = {
      tipo: 'area',
      forma: 'esfera',
      cor: { modo: 'rgb', rgb: '#ffffff' },
      fluxoLm: 1000,
      tamanhoMm: { largura: 200, raio: 100 },
      projetaSombra: false,
    };
    const luzEsfera = luzDaInstancia(componente(), familia(esfera));
    expect(luzEsfera?.intensity).toBeCloseTo(2533.03, 2);
    expect(luzEsfera?.width).toBe(0.2);
    expect(luzEsfera?.height).toBe(0.2);
  });

  it('alcance e sombra vão direto para range e castShadow', () => {
    const luz = luzDaInstancia(componente(), familia({ ...spot(), alcanceM: 5, projetaSombra: false }));
    expect(luz?.range).toBe(5);
    expect(luz?.castShadow).toBe(false);
    expect(luzDaInstancia(componente(), familia(pontual()))?.castShadow).toBe(true);
  });
});

describe('pose da instância', () => {
  it('posição = R(rotação)·espelho·local/1000 + instância', () => {
    const luz = luzDaInstancia(
      componente({ x: 2, y: 3, z: 2.5 }),
      familia({ ...spot(), posicaoLocalMm: { x: 0, y: 0, z: -100 } }),
    );
    expect(luz?.position.x).toBeCloseTo(2, 9);
    expect(luz?.position.y).toBeCloseTo(3, 9);
    expect(luz?.position.z).toBeCloseTo(2.4, 9);
  });

  it('rotação de 90° em Z leva o local (100,0,0) mm para (0, 0.1, 0)', () => {
    const luz = luzDaInstancia(
      componente({ x: 2, y: 3, z: 2.5, rotation: Math.PI / 2 }),
      familia({ ...spot(), posicaoLocalMm: { x: 100, y: 0, z: 0 } }),
    );
    expect(luz?.position.x).toBeCloseTo(2, 9);
    expect(luz?.position.y).toBeCloseTo(3.1, 9);
    expect(luz?.position.z).toBeCloseTo(2.5, 9);
  });

  it('direção padrão é (0,0,−1) e o id é luz-<id do componente>', () => {
    const luz = luzDaInstancia(componente(), familia(spot()));
    expect(luz?.direction).toEqual({ x: 0, y: 0, z: -1 });
    expect(luz?.id).toBe('luz-c1');
  });
});

describe('cor', () => {
  it('6500 K é quase branco; 2700 K tem R > G > B; 10000 K tem B > R', () => {
    const branco = canais(luzDaInstancia(componente(), familia({ ...pontual(), cor: { modo: 'kelvin', kelvin: 6500 } }))!.color);
    expect(Math.max(...branco) - Math.min(...branco)).toBeLessThanOrEqual(20);

    const quente = canais(luzDaInstancia(componente(), familia({ ...pontual(), cor: { modo: 'kelvin', kelvin: 2700 } }))!.color);
    expect(quente[0]).toBeGreaterThan(quente[1]);
    expect(quente[1]).toBeGreaterThan(quente[2]);

    const frio = canais(luzDaInstancia(componente(), familia({ ...pontual(), cor: { modo: 'kelvin', kelvin: 10000 } }))!.color);
    expect(frio[2]).toBeGreaterThan(frio[0]);
  });

  it('rgb é direto e o kelvin tem luminância linear 1 antes do encode sRGB', () => {
    const rgb = luzDaInstancia(componente(), familia({ ...pontual(), cor: { modo: 'rgb', rgb: '#ff8000' } }));
    expect(rgb?.color).toBe('#ff8000');

    for (const kelvin of [2700, 6500, 10000]) {
      const cor = corLinearDeKelvin(kelvin);
      expect(0.2126 * cor.r + 0.7152 * cor.g + 0.0722 * cor.b).toBeCloseTo(1, 2);
    }
  });
});

describe('ausência, invalidade e overrides', () => {
  it('família sem luz ou com luz inválida não gera luz de cena', () => {
    expect(luzDaInstancia(componente(), {})).toBeNull();
    expect(luzDaInstancia(componente(), familia({ ...pontual(), fluxoLm: 0 }))).toBeNull();
    expect(luzDaInstancia(componente(), familia({ ...pontual(), cor: { modo: 'kelvin', kelvin: 500 } }))).toBeNull();
  });

  it('override luz.fluxoLm da instância vira 95,49297 cd', () => {
    const luz = luzDaInstancia(componente({ values: { 'luz.fluxoLm': 1200 } }), familia(pontual(800)));
    expect(luz?.intensity).toBeCloseTo(95.49297, 4);
  });

  it('não muta o componente nem a família', () => {
    const c = componente({ values: { 'luz.fluxoLm': 1200 } });
    const f = familia({ ...spot(), posicaoLocalMm: { x: 0, y: 0, z: -100 } });
    const antesComponente = JSON.stringify(c);
    const antesFamilia = JSON.stringify(f);
    luzDaInstancia(c, f);
    expect(JSON.stringify(c)).toBe(antesComponente);
    expect(JSON.stringify(f)).toBe(antesFamilia);
  });
});

describe('liga/desliga e dimmer da instância (W67)', () => {
  it('desligada (lightOn: false) não gera luz de cena; ausente/ligada gera', () => {
    expect(luzDaInstancia(componente({ lightOn: false }), familia(pontual()))).toBeNull();
    expect(luzDaInstancia(componente({ lightOn: true }), familia(pontual()))).not.toBeNull();
    expect(luzDaInstancia(componente(), familia(pontual()))).not.toBeNull();
  });

  it('dimmer 0,5 reduz a intensidade à metade (800 lm: 63,66198 → 31,83099 cd)', () => {
    const cheia = luzDaInstancia(componente(), familia(pontual(800)));
    const meia = luzDaInstancia(componente({ lightDimmer: 0.5 }), familia(pontual(800)));
    expect(cheia?.intensity).toBeCloseTo(63.66198, 4);
    expect(meia?.intensity).toBeCloseTo(31.83099, 4);
  });

  it('dimmer 0 apaga a intensidade sem mudar a posição; valor fora da faixa é grampeado', () => {
    const zero = luzDaInstancia(componente({ lightDimmer: 0 }), familia(pontual(800)));
    expect(zero?.intensity).toBe(0);
    expect(zero?.position).toEqual({ x: 0, y: 0, z: 0 });
    const acima = luzDaInstancia(componente({ lightDimmer: 1.5 }), familia(pontual(800)));
    expect(acima?.intensity).toBeCloseTo(63.66198, 4);
  });

  it('dimmer multiplica o fluxo sobrescrito pela instância (1200 lm a 0,25 = 23,87324 cd)', () => {
    const luz = luzDaInstancia(componente({ values: { 'luz.fluxoLm': 1200 }, lightDimmer: 0.25 }), familia(pontual(800)));
    expect(luz?.intensity).toBeCloseTo(23.87324, 4);
  });

  it('perfil IES, lampadaVisivel e corDifusor entram aditivos no SceneLight e respeitam dimmer', () => {
    const semNovos = luzDaInstancia(componente(), familia(spot(800, 45, 25)))!;
    expect(semNovos.iesProfile).toBeUndefined();
    expect(semNovos.visibleLamp).toBeUndefined();

    const comNovos = luzDaInstancia(
      componente({
        lightDimmer: 0.5,
        values: {
          'luz.perfil': 'wall_washer',
          'luz.lampadaVisivel': true,
          'luz.corDifusor': '#ffe2a8',
        },
      }),
      familia(spot(800, 45, 25)),
    )!;
    expect(comNovos.iesProfile).toBe('wall_washer');
    expect(comNovos.visibleLamp).toBe(true);
    expect(comNovos.lampRadius).toBeCloseTo(0.035, 4);
    expect(comNovos.diffuserColor).toBe('#ffe2a8');

    const dimmerZero = luzDaInstancia(
      componente({ lightDimmer: 0, values: { 'luz.lampadaVisivel': true } }),
      familia(spot(800, 45, 25)),
    )!;
    expect(dimmerZero.visibleLamp).toBeUndefined();
  });
});
