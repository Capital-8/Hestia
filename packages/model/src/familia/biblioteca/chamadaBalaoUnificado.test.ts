import { describe, expect, it } from 'vitest';
import {
  FONTE_CHAMADA_MM,
  FONTE_CHAMADA_PLACA_MM,
  FONTE_CHAMADA_PREVENTIVO_MM,
  RAIO_CHAMADA_MM,
  RAIO_CHAMADA_PLACA_MM,
  RAIO_CHAMADA_PREVENTIVO_MM,
  ambientePlaca,
  dadosPlacaDesenho,
  desenharChamadaPreventivo,
  desenharPlacaPlanta,
  type Component,
  type DadosPlacaDesenho,
} from '../../index.ts';
import { familiaDaBiblioteca } from './index.ts';

const familia = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
const dados = (values: Record<string, never | string | number> = {}): DadosPlacaDesenho =>
  dadosPlacaDesenho(familia, ambientePlaca(familia, 'p300', values as Record<string, never>), 'pt')!;

function placa(extra: Partial<Component> = {}): Component {
  return { id: 'p', kind: 'component', familyId: familia.id, typeId: 'p300', levelId: 'lv_0', order: 0, x: 5, y: 5, z: 0, rotation: 0, mirrored: false, mark: '', ...extra };
}

function equipamento(extra: Partial<Component> = {}): Component {
  return {
    id: 'e', kind: 'component', familyId: 'fam_inc_extintor_pqs', typeId: 'pqs6', levelId: 'lv_0', order: 0,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'e', ...extra,
  };
}

const pontosDoCirculoDaPlaca = (d: ReturnType<typeof desenharPlacaPlanta>, raioModelo: number): [number, number][] => {
  for (let i = d.fills.length - 1; i >= 0; i--) {
    const anel = d.fills[i]!.anel;
    if (anel.length < 20) continue;
    const ok = anel.every((q) => Math.abs(Math.hypot(q[0] - d.chamada.centro[0], q[1] - d.chamada.centro[1]) - raioModelo) < 1e-6);
    if (ok) return anel;
  }
  throw new Error('círculo da chamada da placa não encontrado');
};

describe('balão numerado único: mesmo raio e mesmo número para equipamentos e placas', () => {
  it('constantes literais: raio 2,5 mm e corpo do número 2,2 mm, com os nomes antigos apontando para o mesmo valor', () => {
    expect(RAIO_CHAMADA_MM).toBe(2.5);
    expect(FONTE_CHAMADA_MM).toBe(2.2);
    expect(RAIO_CHAMADA_PREVENTIVO_MM).toBe(RAIO_CHAMADA_MM);
    expect(RAIO_CHAMADA_PLACA_MM).toBe(RAIO_CHAMADA_MM);
    expect(FONTE_CHAMADA_PREVENTIVO_MM).toBe(FONTE_CHAMADA_MM);
    expect(FONTE_CHAMADA_PLACA_MM).toBe(FONTE_CHAMADA_MM);
  });

  it('equipamento e placa usam o mesmo raio de papel e o mesmo corpo de número em 1:50 e 1:100', () => {
    const papeis: { raioEquip: number; raioPlaca: number; fonteEquip: number; fontePlaca: number }[] = [];
    for (const escala of [50, 100] as const) {
      const eq = desenharChamadaPreventivo(equipamento(), { ancora: [1, 2], escala, numero: 1 });
      const circleEq = eq.fills[0]!.anel;
      const raioEqModelo = Math.max(...circleEq.map((q) => Math.hypot(q[0] - eq.centro[0], q[1] - eq.centro[1])));
      expect(raioEqModelo).toBeCloseTo((2.5 * escala) / 1000, 9);
      expect(eq.raioMm).toBe(2.5);
      const numEq = eq.texts.find((t) => t.texto === '1')!;
      expect(numEq.fonteMm).toBe(2.2);

      const pl = desenharPlacaPlanta(placa(), dados(), { escala, numero: 1 });
      const circlePl = pontosDoCirculoDaPlaca(pl, (2.5 * escala) / 1000);
      const raioPlModelo = Math.max(...circlePl.map((q) => Math.hypot(q[0] - pl.chamada.centro[0], q[1] - pl.chamada.centro[1])));
      expect(raioPlModelo).toBeCloseTo((2.5 * escala) / 1000, 9);
      expect(pl.chamada.raioMm).toBe(2.5);
      const numPl = pl.texts.find((t) => t.texto === '1' && t.centro === true)!;
      expect(numPl.fonteMm).toBe(2.2);

      // Convertidos para mm de papel: iguais entre si e iguais nas duas escalas.
      papeis.push({
        raioEquip: (raioEqModelo * 1000) / escala,
        raioPlaca: (raioPlModelo * 1000) / escala,
        fonteEquip: numEq.fonteMm,
        fontePlaca: numPl.fonteMm,
      });
    }
    for (const p of papeis) {
      expect(p.raioEquip).toBeCloseTo(2.5, 9);
      expect(p.raioPlaca).toBeCloseTo(2.5, 9);
      expect(p.raioEquip).toBeCloseTo(p.raioPlaca, 9);
      expect(p.fonteEquip).toBe(2.2);
      expect(p.fontePlaca).toBe(2.2);
    }
  });

  it('número de dois dígitos cabe dentro do círculo (equipamento e placa, 1:50 e 1:100)', () => {
    for (const escala of [50, 100] as const) {
      for (const numero of [10, 11, 12, 99]) {
        const eq = desenharChamadaPreventivo(equipamento(), { ancora: [1, 2], escala, numero });
        const textoEq = eq.texts[0]!;
        const raioEq = (2.5 * escala) / 1000;
        const meiaLarguraEq = (String(numero).length * 2.2 * 0.62 * escala) / 2000;
        const meiaAlturaEq = (2.2 * 1.15 * escala) / 2000;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const canto = { x: eq.centro[0] + sx * meiaLarguraEq, y: eq.centro[1] + sy * meiaAlturaEq };
          expect(Math.hypot(canto.x - textoEq.at[0], canto.y - textoEq.at[1])).toBeLessThan(raioEq);
        }

        const pl = desenharPlacaPlanta(placa(), dados(), { escala, numero });
        const textoPl = pl.texts.find((t) => t.texto === String(numero) && t.centro === true)!;
        const raioPl = (2.5 * escala) / 1000;
        const meiaLarguraPl = (String(numero).length * 2.2 * 0.62 * escala) / 2000;
        const meiaAlturaPl = (2.2 * 1.15 * escala) / 2000;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const canto = { x: pl.chamada.centro[0] + sx * meiaLarguraPl, y: pl.chamada.centro[1] + sy * meiaAlturaPl };
          expect(Math.hypot(canto.x - textoPl.at[0], canto.y - textoPl.at[1])).toBeLessThan(raioPl);
        }
      }
    }
  });
});
