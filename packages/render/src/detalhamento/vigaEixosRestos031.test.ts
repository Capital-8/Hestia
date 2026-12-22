import { createEmptyProject, makeBeam, makeColumn, makeLevel, type ArmaduraDef, type BeamType, type Element } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { chamadaDaPosicao } from './chamadas.ts';
import { textoTrecho } from './estilo.ts';
import { centroForaDosEixos } from './vigaElevacao.ts';
import { detalharViga } from './viga.ts';
import { montarContextoViga } from './vigaContexto.ts';
import { projetoDeTeste } from './projetoTeste.helper.ts';

function vigaComApoioCentral() {
  const p = createEmptyProject('Viga com apoio central');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  const regras: ArmaduraDef[] = [
    { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, ganchoInicio: 90, ganchoFim: 90 },
    { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
    { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
  ];
  p.beamTypes!['bt_c'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_c', armadura: regras } as BeamType;
  const el: Record<string, Element> = {};
  let ordem = 1;
  const add = (e: object): void => {
    const x = e as { id: string };
    el[x.id] = { ...(e as Element), order: ordem++ } as Element;
  };
  for (const [id, x, marca] of [['c0', 0, 'P1'], ['c3', 3, 'P3'], ['c6', 6, 'P4']] as const) {
    add(makeColumn({ id, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, height: 3, marca }));
  }
  add(makeBeam({ id: 'v1', typeId: 'bt_c', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, zOffset: 3, marca: 'V1', estrutural: true }));
  p.elements = el;
  return p;
}

describe('centroForaDosEixos: chamada e medida saem de cima do eixo do apoio', () => {
  it('posição literal do texto mais perto do meio sem cruzar o eixo', () => {
    expect(centroForaDosEixos(3, 1, 0, 10, [0, 5, 10])).toBe(3);
    expect(centroForaDosEixos(5, 0.5, 0, 10, [0, 5, 10])).toBe(4.5);
    expect(centroForaDosEixos(5, 1, 0, 10, [0, 5, 10])).toBe(4);
    // Sem espaço livre dos dois lados, fica o próprio meio.
    expect(centroForaDosEixos(5, 6, 0, 10, [0, 5, 10])).toBe(5);
  });

  it('na elevação, chamada e medida de barra saem com folga de 1,5 mm do eixo P3 (x = 3 m)', () => {
    const p = vigaComApoioCentral();
    const c = montarContextoViga(p, 'v1', { lang: 'en', perfil: 'cor' })!;
    const elev = detalharViga(p, 'v1', { lang: 'en', perfil: 'cor' }).desenhos.find((d) => d.id === 'elevacao')!;
    const eixos = [...c.apoios, ...c.intermediarios].map((a) => a.s);
    expect(eixos).toContain(3);
    const noMeio = c.linhas.filter((l) => Math.abs((l.sMin + l.sMax) / 2 - 3) < 0.05);
    expect(noMeio.length).toBeGreaterThan(0);
    const chamadas = new Set(noMeio.map((l) => chamadaDaPosicao(l.posicao, 'en', l.quantidade)));
    const medidas = new Set(noMeio.flatMap((l) => (l.cotas ? [textoTrecho(l.cotas.reto, 'en')] : [])));
    expect(medidas.size).toBeGreaterThan(0);
    const daChamada = elev.lista.labels.filter((l) => chamadas.has(l.text));
    const daMedida = elev.lista.labels.filter((l) => medidas.has(l.text));
    expect(daChamada.length).toBeGreaterThan(0);
    expect(daMedida.length).toBeGreaterThan(0);
    // A folga é literal: meia largura estimada (3,4 mm × 0,56 por caractere, 1:50) + 1,5 mm da margem.
    const mmParaM = 50 / 1000;
    for (const l of [...daChamada, ...daMedida]) {
      const meia = (l.text.length * 3.4 * 0.56 * mmParaM) / 2;
      for (const s of eixos) {
        expect(Math.abs(l.at.x - s) - meia, `${l.text} × eixo ${s}`).toBeGreaterThanOrEqual(1.5 * mmParaM - 1e-9);
      }
    }
  });
});

describe('detalhe do estribo: cota do gancho repetida lado a lado', () => {
  it('o N4 (estribo 15x40) escreve o comprimento "7" do gancho uma só vez', () => {
    const det = detalharViga(projetoDeTeste(), 'v1', { lang: 'en' });
    const forma = det.desenhos.find((d) => d.id === 'forma-N4')!;
    expect(forma).toBeDefined();
    expect(forma.lista.labels.filter((l) => l.text === '7')).toHaveLength(1);
  });
});
