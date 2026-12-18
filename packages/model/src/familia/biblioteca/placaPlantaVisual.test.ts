import { describe, expect, it } from 'vitest';
import {
  RAIO_CHAMADA_PLACA_MM,
  ambientePlaca,
  dadosPlacaDesenho,
  desenharPlacaPlanta,
  type Component,
  type DadosPlacaDesenho,
} from '../../index.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Correções visuais da placa na planta (defeitos vistos nas capturas de tela): tamanho de símbolo pequeno, encostada na face da parede
 * do lado de leitura (sem cobrir a parede), legível, ao lado do vão quando está sobre uma porta, chamada com traço que não atravessa a
 * placa e círculo proporcional, fixações mínimas.
 */

const familia = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
const dados = (extra: Record<string, never> = {}): DadosPlacaDesenho => dadosPlacaDesenho(familia, ambientePlaca(familia, 'p300', extra), 'pt')!;

/** Placa na face de uma parede: `rot` = direção para onde a frente olha rodada (como o posicionamento grava). */
function placa(rot: number, extra: Partial<Component> = {}): Component {
  return { id: 'p', kind: 'component', familyId: familia.id, typeId: 'p300', levelId: 'lv_0', order: 0, x: 5, y: 5, z: 0, rotation: rot, mirrored: false, mark: '', ...extra };
}

type P = [number, number];
const frente = (rot: number): P => [Math.sin(rot), -Math.cos(rot)];
const ao = (p: P, rot: number): { along: number; out: number } => {
  const f = frente(rot);
  const along = Math.cos(rot) * (p[0] - 5) + Math.sin(rot) * (p[1] - 5);
  return { along, out: (p[0] - 5) * f[0] + (p[1] - 5) * f[1] };
};

const ROTACOES = [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4];

describe('placa na planta: tamanho e posição', () => {
  it('símbolo de papel pequeno: maior lado entre 6 e 9 mm na escala da prancha, nas escalas 1:50, 1:100 e 1:200', () => {
    for (const escala of [50, 100, 200]) {
      const d = desenharPlacaPlanta(placa(0), dados(), { escala, numero: 1 });
      const maior = Math.max(d.larguraModelo, d.alturaModelo) * 1000 / escala;
      expect(maior).toBeGreaterThanOrEqual(6);
      expect(maior).toBeLessThanOrEqual(9);
    }
  });

  it('o tamanho é ajustável pela opção larguraPapelMm', () => {
    const d = desenharPlacaPlanta(placa(0), dados(), { escala: 100, numero: 1, larguraPapelMm: 9 });
    expect(Math.max(d.larguraModelo, d.alturaModelo)).toBeCloseTo(0.9, 9);
  });

  it('encostada na face da parede, do lado de leitura, em qualquer rotação: nunca entra na parede (para trás do plano da placa)', () => {
    for (const rot of ROTACOES) {
      const d = desenharPlacaPlanta(placa(rot), dados(), { escala: 100, numero: 1 });
      const fora = d.caixa.map((q) => ao(q, rot).out);
      expect(Math.min(...fora), `rot ${rot}`).toBeGreaterThan(-1e-9);
      expect(Math.min(...fora), `rot ${rot}`).toBeLessThan(1e-9);
      expect(Math.max(...fora), `rot ${rot}`).toBeCloseTo(d.alturaModelo, 9);
    }
  });

  it('centrada ao longo da parede na posição real da placa quando não há porta', () => {
    for (const rot of ROTACOES) {
      const d = desenharPlacaPlanta(placa(rot), dados(), { escala: 100, numero: 1 });
      const along = d.caixa.map((q) => ao(q, rot).along);
      expect((Math.min(...along) + Math.max(...along)) / 2, `rot ${rot}`).toBeCloseTo(0.15, 9);
    }
  });

  it('o desenho é legível: a direção de leitura da face nunca aponta para a esquerda (nada de cabeça para baixo)', () => {
    for (const rot of ROTACOES) {
      const d = desenharPlacaPlanta(placa(rot), dados(), { escala: 100, numero: 1 });
      const fundo = d.fills[0]!.anel;
      const ux = fundo[1]![0] - fundo[0]![0];
      const uy = fundo[1]![1] - fundo[0]![1];
      expect(ux > 1e-9 || (Math.abs(ux) <= 1e-9 && uy > 0), `rot ${rot}`).toBe(true);
    }
  });

  it('sobre uma porta o símbolo sai do vão (ao lado) e não cobre a folha nem o arco de abertura', () => {
    for (const rot of ROTACOES) {
      const vao = 0.9;
      const d = desenharPlacaPlanta(placa(rot), dados(), { escala: 100, numero: 1, vaoPortaM: vao });
      const along = d.caixa.map((q) => ao(q, rot).along);
      const centroVao = 0.15; // a placa sobre a porta é centrada no vão
      const dentro = along.some((a) => a > centroVao - vao / 2 + 1e-9 && a < centroVao + vao / 2 - 1e-9);
      expect(dentro, `rot ${rot}`).toBe(false);
    }
  });
});

describe('placa na planta: chamada e fixações', () => {
  const dentroDoRetangulo = (d: ReturnType<typeof desenharPlacaPlanta>, rot: number, pt: P): boolean => {
    const a = ao(pt, rot);
    const along = d.caixa.map((q) => ao(q, rot).along);
    const out = d.caixa.map((q) => ao(q, rot).out);
    const e = 1e-6;
    return a.along > Math.min(...along) + e && a.along < Math.max(...along) - e && a.out > Math.min(...out) + e && a.out < Math.max(...out) - e;
  };

  it('o traço da chamada nasce na borda do círculo e termina na BORDA da placa, sem atravessá-la', () => {
    for (const rot of ROTACOES) {
      const d = desenharPlacaPlanta(placa(rot), dados(), { escala: 100, numero: 7 });
      const traco = d.strokes.find((s) => !s.fechado && s.pts.length === 2 && s.cor === '#16181c');
      expect(traco, `rot ${rot}`).toBeDefined();
      const [ini, fim] = traco!.pts as [P, P];
      expect(fim[0]).toBeCloseTo(d.chamada.ancora[0], 9);
      expect(Math.hypot(ini[0] - d.chamada.centro[0], ini[1] - d.chamada.centro[1])).toBeCloseTo((RAIO_CHAMADA_PLACA_MM * 100) / 1000, 9);
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const pt: P = [ini[0] + (fim[0] - ini[0]) * t, ini[1] + (fim[1] - ini[1]) * t];
        expect(dentroDoRetangulo(d, rot, pt), `rot ${rot} t ${t}`).toBe(false);
      }
      // O círculo todo fica fora da placa.
      const circ = d.fills.find((f) => f.cor === '#ffffff')!;
      for (const q of circ.anel) expect(dentroDoRetangulo(d, rot, q), `rot ${rot}`).toBe(false);
    }
  });

  it('chamada arrastada para outro ponto: o traço continua terminando na borda mais próxima', () => {
    const c = placa(0, { chamadaPlaca: { x: 5 + 0.15, y: 5 - 2 } });
    const d = desenharPlacaPlanta(c, dados(), { escala: 100, numero: 2 });
    const traco = d.strokes.find((s) => !s.fechado && s.pts.length === 2)!;
    const [, fim] = traco.pts as [P, P];
    expect(dentroDoRetangulo(d, 0, fim)).toBe(false);
    expect(ao(fim, 0).out).toBeCloseTo(d.alturaModelo, 6);
  });

  it('círculo e número proporcionais: raio de até 2,5 mm e corpo do número menor que o diâmetro', () => {
    const d = desenharPlacaPlanta(placa(0), dados(), { escala: 100, numero: 12 });
    expect(d.chamada.raioMm).toBeLessThanOrEqual(2.5);
    const num = d.texts.find((t) => t.texto === '12')!;
    expect(num.fonteMm).toBeLessThan(2 * d.chamada.raioMm);
  });

  it('pontos de fixação são marcas mínimas (raio de papel até 0,4 mm), nunca bolas grandes', () => {
    const d = desenharPlacaPlanta(placa(0), dados(), { escala: 100, numero: 1 });
    expect(d.fixacoes).toHaveLength(2);
    for (const fx of d.fixacoes) {
      const bolinha = d.fills.find((f) => f.cor === '#16181c' && f.anel.some((q) => Math.hypot(q[0] - fx[0], q[1] - fx[1]) < 0.05))!;
      const raio = Math.max(...bolinha.anel.map((q) => Math.hypot(q[0] - fx[0], q[1] - fx[1])));
      expect((raio * 1000) / 100).toBeLessThanOrEqual(0.4);
    }
  });
});
