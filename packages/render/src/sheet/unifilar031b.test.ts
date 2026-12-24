import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type CircuitoEletrico, type Component, type ModuloQuadro, type SheetViewport } from '@hestia/model';
import { tamanhoDoUnifilarMm, unifilarPartsOf } from './unifilar.ts';

function cena(muitos = false): ReturnType<typeof createEmptyProject> {
  const p = createEmptyProject('unifilar-031b');
  const fam = structuredClone(familiaDaBiblioteca('fam_quadro_distribuicao_eletrico')!);
  const tom = structuredClone(familiaDaBiblioteca('fam_tomada_2p_t')!);
  p.componentFamilies = { [fam.id]: fam, [tom.id]: tom };
  p.elements.t1 = { id: 't1', kind: 'component', familyId: tom.id, typeId: null, levelId: 'lv_0', order: 0, x: 2, y: 2, z: 0, rotation: 0, mirrored: false, mark: 't1' } as Component;
  const circuitos: Record<string, CircuitoEletrico> = {};
  const total = muitos ? 12 : 5;
  for (let i = 1; i <= total; i++) {
    const id = `c${i}`;
    circuitos[id] = { id, nome: `C${i}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 1000 }] };
  }
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true },
    { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, capacidadeInterrupcaoKa: 20 },
    { id: 'dr1', tipo: 'DR4P', polos: 4, corrente: 20, curva: 'C', ligado: true, circuitoId: 'c1', circuitosIds: ['c1', 'c2'] },
    { id: 'dr2', tipo: 'DR2P', polos: 2, corrente: 25, curva: 'C', ligado: true, circuitoId: 'c3', circuitosIds: ['c3', 'c4'] },
  ];
  for (let i = 1; i <= total; i++) modulos.push({ id: `m${i}`, tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, circuitoId: `c${i}` });
  p.elements.qd = { id: 'qd', kind: 'component', familyId: fam.id, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD', modulos } as Component;
  p.circuitosEletricos = circuitos;
  p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 2' } };
  return p;
}

const vp = (p: ReturnType<typeof cena>): SheetViewport => ({
  id: 'v', view: { kind: 'unifilar', quadroId: 'qd' }, at: { x: 20, y: 20 },
  size: tamanhoDoUnifilarMm(p, { kind: 'unifilar', quadroId: 'qd' }, 50), scale: 50,
});

describe('item 3: unifilar coerente com a montagem e sem cortes', () => {
  it('cada DR fica no ramo dos circuitos que protege, não em série no barramento', () => {
    const p = cena();
    const partes = unifilarPartsOf(p, vp(p), 'pt');
    const ts = partes.texts.map((t) => t.text);
    expect(ts.filter((t) => t.includes('DR 20 A'))).toHaveLength(1);
    expect(ts.filter((t) => t.includes('DR 25 A'))).toHaveLength(1);
    // Nenhuma caixa de proteção centrada no eixo do barramento (que é a linha vertical longa).
    const barra = partes.paths.find((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.x === s.pts[1]!.x && Math.abs(s.pts[0]!.y - s.pts[1]!.y) > 30);
    const busX = barra!.pts[0]!.x;
    const caixas = partes.paths.filter((s) => s.closed && s.pts.length === 4 && Math.abs(s.pts[0]!.y - s.pts[3]!.y) < 6);
    expect(caixas.some((s) => Math.abs((s.pts[0]!.x + s.pts[1]!.x) / 2 - busX) < 0.3)).toBe(false);
  });

  it('textos dos circuitos não são cortados; quebram em linhas dentro da largura', () => {
    const p = cena();
    (p.circuitosEletricos!.c1 as CircuitoEletrico).nome = 'C1 — tomada da cozinha e área de serviço com nome longo';
    const partes = unifilarPartsOf(p, vp(p), 'pt');
    const ts = partes.texts.map((t) => t.text);
    expect(ts.join(' ')).not.toContain('…');
    expect(ts.join(' ')).toContain('tomada da cozinha e área de serviço');
  });

  it('o rótulo do DPS fica acima da caixa, sem cair sobre o símbolo de terra', () => {
    const p = cena();
    const partes = unifilarPartsOf(p, vp(p), 'pt');
    const dps = partes.texts.find((t) => t.text.startsWith('DPS'))!;
    const yMinTexto = dps.at.y - dps.sizeMm;
    const terras = partes.paths.filter((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.y === s.pts[1]!.y && Math.abs(s.pts[0]!.x - s.pts[1]!.x) > 1 && Math.abs(s.pts[0]!.y - dps.at.y) < 8);
    for (const l of terras) {
      const y = l.pts[0]!.y;
      expect(y < yMinTexto || y > dps.at.y + 0.01).toBe(true);
    }
  });

  it('disjuntores com espaçamento e caixa que cresce com 12 circuitos', () => {
    const p = cena(true);
    const pequeno = tamanhoDoUnifilarMm(cena(false), { kind: 'unifilar', quadroId: 'qd' }, 50);
    const grande = tamanhoDoUnifilarMm(p, { kind: 'unifilar', quadroId: 'qd' }, 50);
    expect(grande.h).toBeGreaterThan(pequeno.h);
    const partes = unifilarPartsOf(p, vp(p), 'pt');
    const barra = partes.paths.find((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.x === s.pts[1]!.x && Math.abs(s.pts[0]!.y - s.pts[1]!.y) > 30)!;
    const busX = barra.pts[0]!.x;
    const disj = partes.paths.filter((s) => s.closed && s.pts.length === 4 && s.pts[0]!.x > busX + 2 && s.pts[0]!.x < busX + 10 && Math.abs(s.pts[0]!.y - s.pts[3]!.y) > 0.5 && Math.abs(s.pts[0]!.y - s.pts[3]!.y) < 8);
    for (let i = 1; i < disj.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = disj[i]!, b = disj[j]!;
        const ay = [a.pts[0]!.y, a.pts[2]!.y].sort((x, y) => x - y);
        const by = [b.pts[0]!.y, b.pts[2]!.y].sort((x, y) => x - y);
        expect(ay[0]! >= by[1]! - 1e-6 || by[0]! >= ay[1]! - 1e-6).toBe(true);
      }
    }
  });
});
