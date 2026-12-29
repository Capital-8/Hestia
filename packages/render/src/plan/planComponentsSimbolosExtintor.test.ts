import { pointInRing, type Vec2 } from '@hestia/geom';
import { applyCommand as aplicar, BIBLIOTECA_MEP, createEmptyProject, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/*
 * S3 (recaptura): o piso de legibilidade do papel (2 mm em 1:50/1:100) não pode estourar o contorno do símbolo. O
 * extintor tem círculo de diâmetro D (137/165/200 mm) e a sigla no centro; antes do ajuste, a letra saía com 100 mm
 * (1:50) e 200 mm (1:100) de modelo, muito além do círculo. Este teste fixa o resultado: a caixa do texto cabe no
 * contorno do próprio símbolo.
 */

/** Diâmetro (mm) do primeiro tipo de cada extintor (literal da tabela da ficha M90). */
const D: Readonly<Record<string, number>> = { fam_inc_extintor_pqs: 137, fam_inc_extintor_co2: 165, fam_inc_extintor_agua: 200 };

/** Largura média de um caractere em relação à altura do texto (a mesma caixa conservadora do desenho). */
const LARGURA_CARACTERE = 0.6;

const ESCALAS = [50, 100] as const;

/** Projeto com um componente da família em (1, 2), nível único. */
function cena(familiaId: string): Project {
  const familia = BIBLIOTECA_MEP.find((f) => f.id === familiaId);
  if (!familia) throw new Error(`família ausente: ${familiaId}`);
  const p = createEmptyProject('t');
  aplicar(p, { type: 'upsertFamily', family: structuredClone(familia) });
  p.elements.c1 = {
    id: 'c1',
    kind: 'component',
    familyId: familia.id,
    typeId: familia.tipoPadrao ?? familia.tipos[0]?.id ?? null,
    levelId: p.levels[0]!.id,
    order: 1,
    x: 1,
    y: 2,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: 'c1',
  };
  return p;
}

/** Cantos da caixa do texto em relação ao seu centro (m de modelo), com a largura conservadora por caractere. */
function cantosDoRotulo(texto: string, alturaMm: number): Vec2[] {
  const meiaLargura = (texto.length * LARGURA_CARACTERE * alturaMm) / 2000;
  const meiaAltura = alturaMm / 2000;
  return [
    { x: -meiaLargura, y: -meiaAltura },
    { x: meiaLargura, y: -meiaAltura },
    { x: meiaLargura, y: meiaAltura },
    { x: -meiaLargura, y: meiaAltura },
  ];
}

/** Altura do texto em mm de MODELO: o `papel` guarda mm de papel na escala da vista. */
function alturaDoTextoMm(fontMm: number | undefined, escala: number | undefined): number {
  return (fontMm ?? 0) * (escala ?? 1);
}

describe('símbolo 2D do extintor (S3): o texto cabe no círculo', () => {
  for (const [familiaId, d] of Object.entries(D)) {
    for (const escala of ESCALAS) {
      it(`${familiaId} em 1:${escala}: caixa da sigla dentro do contorno circular de Ø${d} mm`, () => {
        const p = cena(familiaId);
        const r = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'coarse', false, { escala });
        // A chamada numerada do preventivo entra como rótulo numérico; o texto do símbolo é o rótulo não numérico.
        const doSimbolo = r.labels.filter((l) => !/^\d+$/.test(l.text));
        expect(doSimbolo).toHaveLength(1);
        const rotulo = doSimbolo[0]!;
        const alturaMm = alturaDoTextoMm(rotulo.papel?.fontMm, rotulo.papel?.escala);

        // O centro do símbolo é o centro do círculo: (1, 2) + raio.
        const centro = { x: 1 + d / 2000, y: 2 + d / 2000 };
        expect(rotulo.at.x).toBeCloseTo(centro.x, 9);
        expect(rotulo.at.y).toBeCloseTo(centro.y, 9);

        // Nenhum canto da caixa do texto pode sair do círculo de raio D/2.
        for (const canto of cantosDoRotulo(rotulo.text, alturaMm)) {
          expect(Math.hypot(canto.x, canto.y)).toBeLessThanOrEqual(d / 2000 + 1e-9);
        }
        // Sanidade: o texto existe e tem corpo positivo.
        expect(rotulo.text.length).toBeGreaterThan(0);
        expect(alturaMm).toBeGreaterThan(0);
      });
    }
  }
});

describe('símbolo 2D com texto (S3): a caixa cabe no contorno desenhado', () => {
  const ALVOS = [
    'fam_inc_extintor_pqs',
    'fam_inc_extintor_co2',
    'fam_inc_extintor_agua',
    'fam_inc_hidrante_abrigo',
    'fam_inc_detector_fumaca',
    'fam_inc_bloco_emergencia',
  ] as const;

  for (const familiaId of ALVOS) {
    it(`${familiaId} em 1:100: cada canto do texto fica dentro de um contorno fechado`, () => {
      const p = cena(familiaId);
      const r = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'coarse', false, { escala: 100 });
      const aneis = r.strokes.filter((s) => s.closed && s.pts.length >= 3).map((s) => s.pts);
      expect(aneis.length).toBeGreaterThan(0);
      expect(r.labels.length).toBeGreaterThan(0);
      for (const rotulo of r.labels.filter((l) => !/^\d+$/.test(l.text) && !/^NI:/.test(l.text))) {
        const alturaMm = alturaDoTextoMm(rotulo.papel?.fontMm, rotulo.papel?.escala);
        const cantos = cantosDoRotulo(rotulo.text, alturaMm).map((c) => ({ x: rotulo.at.x + c.x, y: rotulo.at.y + c.y }));
        const dentro = aneis.some((anel) => cantos.every((c) => pointInRing(c, anel)));
        expect(dentro, `${familiaId}: "${rotulo.text}" saiu do contorno`).toBe(true);
      }
    });
  }
});
