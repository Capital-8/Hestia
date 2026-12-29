/** Checagem de passagem obrigatória: a sacada privativa da suíte é aceita; varanda em outra situação continua acusada. */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeRoom, makeWall, type Element, type Project } from '@hestia/model';
import { checagensFluxo } from '../../../../../tools/vitrine/lib/fluxos.ts';

const PASSAGEM = 'nenhuma passagem obrigatória indevida (só closet → banho dentro da suíte)';

interface Caso {
  /** Pavimento da suíte e da varanda. */
  nivel: 'lv_0' | 'lv_1';
  nomeDoQuarto: string;
  portasDaVaranda: number;
  /** Lado leste da varanda: parede, ou linha de separação (frente aberta). */
  frenteAberta?: boolean;
  /** Linha de separação entre a varanda e o ambiente ao sul dela. */
  abertaParaAmbiente?: boolean;
  /** Varanda cercada por outros ambientes nos lados sul, leste e norte: nenhum lado dá para fora. */
  interna?: boolean;
}

/** Faixa de três ambientes por pavimento (hall 0–3, quarto 3–7, varanda 7–9), ligados por escada no hall. */
function casa({ nivel, nomeDoQuarto, portasDaVaranda, frenteAberta, abertaParaAmbiente, interna }: Caso): Project {
  const p = createEmptyProject('pt');
  const tipoParede = Object.keys(p.wallTypes)[0]!;
  const tipoPorta = Object.values(p.openingTypes).find((t) => t.kind === 'door' && t.leaves === 1)!.id;
  let ordem = 0;
  const por = (e: Record<string, unknown>): void => {
    p.elements[e.id as string] = { ...e, order: ++ordem } as unknown as Element;
  };
  const porta = (id: string, hostId: string, offset: number): void => por({ kind: 'door', id, hostId, typeId: tipoPorta, offset, mark: id, flipFacing: false, flipHand: false });
  for (const lv of ['lv_0', 'lv_1']) {
    const x = lv === nivel ? [0, 3, 7, 9] : [0, 3];
    const fim = x[x.length - 1]!;
    const parede = (id: string, ax: number, ay: number, bx: number, by: number): void =>
      por(makeWall({ id: `${lv}-${id}`, typeId: tipoParede, levelId: lv, a: { x: ax, y: ay }, b: { x: bx, y: by } }) as unknown as Record<string, unknown>);
    parede('sul', 0, 0, lv === nivel && abertaParaAmbiente ? 7 : fim, 0);
    parede('norte', 0, 4, fim, 4);
    for (const v of x) if (!(v === 9 && frenteAberta)) parede(`x${v}`, v, 0, v, 4);
    const separar = (id: string, a: { x: number; y: number }, b: { x: number; y: number }): void => {
      const l = p.levels.find((n) => n.id === lv)!;
      l.roomSeparators = [...(l.roomSeparators ?? []), { id, a, b }];
    };
    if (lv === nivel && frenteAberta) separar('frente', { x: 9, y: 0 }, { x: 9, y: 4 });
    if (lv === nivel && abertaParaAmbiente) {
      // Jardim de inverno ao sul da varanda, aberto para ela: é uma ligação, não a frente.
      separar('meio', { x: 7, y: 0 }, { x: 9, y: 0 });
      parede('j-sul', 7, -2, 9, -2);
      parede('j-oeste', 7, -2, 7, 0);
      parede('j-leste', 9, -2, 9, 0);
      por(makeRoom({ id: `${lv}-jardim`, levelId: lv, name: 'Escritório', number: '9', point: { x: 8, y: -1 } }) as unknown as Record<string, unknown>);
    }
    const nomes = ['Hall', nomeDoQuarto, 'Varanda'];
    for (let i = 0; i + 1 < x.length; i++) {
      por(makeRoom({ id: `${lv}-r${i}`, levelId: lv, name: nomes[i]!, number: String(i + 1), point: { x: (x[i]! + x[i + 1]!) / 2, y: 2 } }) as unknown as Record<string, unknown>);
    }
  }
  if (interna) {
    const cercar = (nome: string, x0: number, y0: number, x1: number, y1: number): void => {
      const id = `${nivel}-c${nome}`;
      const lados = [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]] as const;
      lados.forEach(([ax, ay, bx, by], i) => por(makeWall({ id: `${id}-${i}`, typeId: tipoParede, levelId: nivel, a: { x: ax, y: ay }, b: { x: bx, y: by } }) as unknown as Record<string, unknown>));
      por(makeRoom({ id, levelId: nivel, name: nome, number: nome, point: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } }) as unknown as Record<string, unknown>);
    };
    cercar('Escritório', 7, -2, 9, 0);
    cercar('Estar', 9, 0, 11, 4);
    cercar('Jantar', 7, 4, 9, 6);
  }
  porta('entrada', 'lv_0-x0', 2);
  porta('quarto', `${nivel}-x3`, 2);
  for (let i = 0; i < portasDaVaranda; i++) porta(`varanda${i}`, `${nivel}-x7`, 1 + 2 * i);
  const espelho = (y: number): object => ({ a: { x: 0.5, y }, b: { x: 1.5, y } });
  por({ kind: 'stair', id: 'esc', levelId: 'lv_0', topLevelId: 'lv_1', components: [{ risers: [espelho(1), espelho(1.3)] }] });
  return p;
}

const passagem = (caso: Caso): { ok: boolean; evidencia: string } => checagensFluxo(casa(caso)).find((c) => c.checagem === PASSAGEM)!;

describe('passagem obrigatória: sacada privativa da suíte', () => {
  it('varanda superior com uma única porta no quarto da suíte é aceita', () => {
    const r = passagem({ nivel: 'lv_1', nomeDoQuarto: 'Suíte 1', portasDaVaranda: 1 });
    expect(r.evidencia).not.toContain('Varanda');
    expect(r.ok).toBe(true);
  });

  it('a frente aberta da varanda (linha de separação para fora) não conta como ligação', () => {
    expect(passagem({ nivel: 'lv_1', nomeDoQuarto: 'Suíte 1', portasDaVaranda: 1, frenteAberta: true }).ok).toBe(true);
  });

  it.each([
    ['varanda aberta para outro ambiente', { nivel: 'lv_1', nomeDoQuarto: 'Suíte 1', portasDaVaranda: 1, abertaParaAmbiente: true }],
    ['varanda interna, sem lado externo', { nivel: 'lv_1', nomeDoQuarto: 'Suíte 1', portasDaVaranda: 1, interna: true }],
    ['varanda térrea', { nivel: 'lv_0', nomeDoQuarto: 'Suíte 1', portasDaVaranda: 1 }],
    ['varanda com duas portas', { nivel: 'lv_1', nomeDoQuarto: 'Suíte 1', portasDaVaranda: 2 }],
    ['quarto que não é suíte', { nivel: 'lv_1', nomeDoQuarto: 'Quarto 2', portasDaVaranda: 1 }],
  ] satisfies Array<[string, Caso]>)('%s continua acusada', (_, caso) => {
    const r = passagem(caso);
    expect(r.ok).toBe(false);
    expect(r.evidencia).toContain(`Varanda só pelo(a) ${caso.nomeDoQuarto}`);
  });
});
