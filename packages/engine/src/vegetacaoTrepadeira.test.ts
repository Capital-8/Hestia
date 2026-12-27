import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeTrepadeira, makeWall, type Trepadeira, type Wall } from '@hestia/model';
import { buildFrame } from './frame.ts';
import { CABINHO_MAXIMO, folhasDaTrepadeira, trepadaDaTrepadeira, vaosDaTrepadeira, type RamoTrepadeira } from './vegetacaoTrepadeira.ts';
import { cruzaVao, redeDeRamos } from './trepadeiraRede.ts';

function parede(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('T'));
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, height: 3 }) });
  s.exec({ type: 'addOpening', opening: { id: 'j', kind: 'window', typeId: 'ot_j120', hostId: 'w', offset: 2.2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  s.exec({ type: 'addOpening', opening: { id: 'p', kind: 'door', typeId: 'ot_p80', hostId: 'w', offset: 5.6, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  return s;
}
const trep = (over: Partial<Trepadeira> = {}): Trepadeira => ({
  ...makeTrepadeira({ id: 't', levelId: 'lv_0', hostId: 'w', especieId: 'clusia', face: 'a', altura: 3, semente: 9, ...over }),
  order: 0,
});

function distanciaAoRamo(p: readonly number[], r: RamoTrepadeira): number {
  const d = [r.b[0] - r.a[0], r.b[1] - r.a[1], r.b[2] - r.a[2]];
  const w = [p[0]! - r.a[0], p[1]! - r.a[1], p[2]! - r.a[2]];
  const k = Math.max(0, Math.min(1, (w[0]! * d[0]! + w[1]! * d[1]! + w[2]! * d[2]!) / (d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2 || 1)));
  return Math.hypot(w[0]! - k * d[0]!, w[1]! - k * d[1]!, w[2]! - k * d[2]!);
}

describe('trepadeira: rede de ramos', () => {
  it('nasce no pé, sobe, divide-se e afina para a ponta', () => {
    const { ramos, base } = trepadaDaTrepadeira(parede().project, trep());
    expect(ramos.length).toBeGreaterThan(200);
    expect(ramos.some((r) => Math.abs(r.a[2] - base) < 1e-6)).toBe(true);
    expect(ramos.filter((r) => r.b[2] > r.a[2]).length).toBeGreaterThan(ramos.length * 0.6);
    for (const r of ramos) expect(r.rb).toBeLessThanOrEqual(r.ra + 1e-9);
    const saidas = new Map<string, number>();
    for (const r of ramos) saidas.set(r.a.join(), (saidas.get(r.a.join()) ?? 0) + 1);
    expect([...saidas.values()].filter((n) => n > 1).length).toBeGreaterThan(20);
    expect(Math.max(...ramos.map((r) => r.ra))).toBeGreaterThan(0.008);
  });

  it('nenhum trecho atravessa porta ou janela com a folga, e chega ao outro lado delas', () => {
    const s = parede();
    for (const semente of [1, 2, 3, 4, 5]) {
      const t = trep({ semente, folgaAberturas: 0.1 });
      const { ramos } = trepadaDaTrepadeira(s.project, t);
      const vaos = vaosDaTrepadeira(s.project, 'w');
      expect(vaos).toHaveLength(2);
      // Parede no eixo x: u = x, z = cota.
      for (const r of ramos) expect(cruzaVao(vaos, r.a[0], r.a[2], r.b[0], r.b[2], 0.099), `semente ${semente}`).toBe(false);
      expect(ramos.some((r) => r.b[0] > 1.6 && r.b[0] < 2.8 && r.b[2] > vaos[0]!.z1)).toBe(true);
    }
  });

  it('vão que corta a parede inteira de alto a baixo deixa os dois lados com caules', () => {
    const vaos = [{ u0: 1.5, u1: 2.5, z0: 0, z1: 3 }];
    const trechos = redeDeRamos({ l0: 0, l1: 4, altura: 3, vaos, semente: 3, passo: 0.13, quadroDaPonta: 0.27 }, 0.1);
    expect(trechos.some((r) => r.u1 < 1.4)).toBe(true);
    expect(trechos.some((r) => r.u0 > 2.6)).toBe(true);
    for (const r of trechos) expect(cruzaVao(vaos, r.u0, r.z0, r.u1, r.z1, 0.099)).toBe(false);
  });

  it('toda folha sai de um ramo por um cabinho curto e fica fora dos vãos', () => {
    const s = parede();
    const { folhas, ramos, altura } = trepadaDaTrepadeira(s.project, trep());
    const vaos = vaosDaTrepadeira(s.project, 'w');
    expect(folhas.length).toBeGreaterThan(500);
    for (const f of folhas) {
      // O pé do cabinho está sobre um ramo (a menos da profundidade do próprio ramo) e o cartão, a um cabinho dele.
      expect(Math.min(...ramos.map((r) => distanciaAoRamo(f.ancora, r)))).toBeLessThan(0.025);
      expect(Math.hypot(f.pos[0] - f.ancora[0], f.pos[2] - f.ancora[2])).toBeLessThanOrEqual(CABINHO_MAXIMO + 1e-6);
      expect(vaos.some((v) => f.pos[0] > v.u0 && f.pos[0] < v.u1 && f.pos[2] > v.z0 && f.pos[2] < v.z1)).toBe(false);
      expect(f.pos[2]).toBeLessThanOrEqual(altura);
    }
  });

  it('mesma semente dá a mesma trepadeira; pedir mais cobertura só acrescenta folhas', () => {
    const a = trepadaDaTrepadeira(parede().project, trep({ cobertura: 0.8 }));
    const b = trepadaDaTrepadeira(parede().project, trep({ cobertura: 0.8 }));
    expect(b).toEqual(a);
    const pouca = trepadaDaTrepadeira(parede().project, trep({ cobertura: 0.3 }));
    expect(a.folhas.slice(0, pouca.folhas.length)).toEqual(pouca.folhas);
    expect(a.ramos.length).toBeGreaterThanOrEqual(pouca.ramos.length);
    expect(trepadaDaTrepadeira(parede().project, trep({ semente: 10 })).folhas[0]!.pos).not.toEqual(a.folhas[0]!.pos);
    const medidas = [0.3, 0.5, 0.8, 1].map((c) => trepadaDaTrepadeira(parede().project, trep({ cobertura: c })).cobertura);
    console.log('cobertura gerada', medidas.map((m) => m.toFixed(3)).join(' '));
    [0.3, 0.5, 0.8, 1].forEach((c, i) => expect(Math.abs(medidas[i]! - c)).toBeLessThanOrEqual(0.1));
  });

  it('a espessura pedida vale para folhas e ramos; editar outro elemento não refaz', () => {
    const s = parede();
    const t = trep({ espessura: 0.12 });
    const antes = folhasDaTrepadeira(s.project, t);
    const w = s.project.elements.w as Wall;
    const face = buildFrame(w, s.project.wallTypes[w.typeId]!)!.sHi;
    for (const f of antes) {
      expect(f.pos[1] - face).toBeGreaterThan(0);
      expect(f.pos[1] - face).toBeLessThanOrEqual(0.12 + 1e-9);
    }
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 9 }, b: { x: 3, y: 9 } }) });
    expect(folhasDaTrepadeira(s.project, t)).toBe(antes);
  });

  it('mudar a cota do nível leva a trepadeira junto com a parede', () => {
    const s = parede();
    const t = trep();
    const antes = trepadaDaTrepadeira(s.project, t);
    const levels = s.project.levels.map((l) => (l.id === 'lv_0' ? { ...l, elevation: l.elevation + 1 } : l));
    const depois = trepadaDaTrepadeira({ ...s.project, levels }, t);
    expect(depois.base).toBeCloseTo(antes.base + 1, 6);
    expect(depois.folhas[0]!.pos[2]).toBeCloseTo(antes.folhas[0]!.pos[2] + 1, 6);
  });

  it('parede curva: folhas e ramos acompanham a face', () => {
    const s = new ProjectStore(createEmptyProject('C'));
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, sag: 1.5, height: 3 }) });
    const { folhas, ramos } = trepadaDaTrepadeira(s.project, trep({ espessura: 0.1 }));
    expect(folhas.length).toBeGreaterThan(300);
    // Centro do arco de corda 6 e flecha 1,5: raio 3,75.
    const centros = [2.25, -2.25].map((cy) => folhas.map((f) => Math.hypot(f.pos[0] - 3, f.pos[1] - cy)));
    const raios = centros.sort((a, b) => Math.max(...a) - Math.min(...a) - (Math.max(...b) - Math.min(...b)))[0]!;
    expect(Math.max(...raios) - Math.min(...raios)).toBeLessThan(0.16);
    expect(ramos.length).toBeGreaterThan(200);
  });
});
