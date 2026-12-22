import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  makeWall,
  ProjectStore,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import {
  caixaLocalDoComponente,
  comandosDoPlano,
  encaixarNaParede,
  facesDasParedes,
  malhaDosCorpos,
  planejarPontoNaParede,
  resolverComponente,
} from '@hestia/engine';
import { buildComponentSolids } from './componentSolids.ts';

/* Defeitos D5–D9 do 3D das peças novas (relatório de escalas): lado interno da parede, interior do hidrante/mangotinho,
   bloco de emergência com materiais próprios e 3 tomadas iguais na parede oeste. */

const PAREDES: ReadonlyArray<readonly [familia: string, tipo: string]> = [
  ['fam_inc_suporte_extintor', 'parede'],
  ['fam_inc_hidrante_abrigo', 'hid_65'],
  ['fam_inc_hidrante_mangotinho', 'mgt25'],
  ['fam_inc_acionador_manual', 'dn20'],
  ['fam_inc_avisador_sonoro', 'dn20'],
  ['fam_inc_central_alarme', 'dn20'],
  ['fam_inc_bloco_emergencia', 'dn20'],
];

function projetoComParede(): { p: Project; levelId: string; faceY: number } {
  const p = createEmptyProject('t');
  const levelId = p.levels[0]!.id;
  p.elements.w1 = { ...makeWall({ id: 'w1', typeId: p.defaults.wallTypeId, levelId, a: { x: 0, y: 0 }, b: { x: 8, y: 0 } }), order: 0 };
  const face = facesDasParedes(p, levelId)[0]!;
  return { p, levelId, faceY: face.a.y };
}

function posicionarNaFaceInterna(p: Project, levelId: string, familyId: string, typeId: string, id: string): Component {
  const familia = familiaDaBiblioteca(familyId) as Familia;
  p.componentFamilies = { ...(p.componentFamilies ?? {}), [familyId]: structuredClone(familia) };
  const base: Component = {
    id, kind: 'component', familyId, typeId, levelId, order: 0,
    x: 4, y: 0.3, z: 0, rotation: 0, mirrored: false, mark: id,
  };
  const caixa = caixaLocalDoComponente(p, base) ?? { min: [0, 0, 0] as [number, number, number], max: [0, 0, 0] as [number, number, number] };
  const face = facesDasParedes(p, levelId)[0]!;
  const enc = encaixarNaParede(
    { x: 4, y: face.a.y + 0.3, rotation: 0, mirrored: false, z: 0 },
    caixa,
    [face],
    2,
    { pontoNaParede: { x: 4, y: face.a.y } },
  );
  if (!enc) throw new Error(`sem encaixe: ${familyId}/${typeId}`);
  // A pose final encostada na face interna (a origem fica deslocada para o lado livre pela profundidade do fundo).
  p.elements[id] = { ...base, ...enc.pose };
  return p.elements[id] as Component;
}

interface Medida3d {
  min: [number, number, number];
  max: [number, number, number];
  triangulos: number;
  materiais: Set<string>;
}

function medir(p: Project, levelId: string, id: string): Medida3d {
  const lotes = buildComponentSolids(p, levelId);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let triangulos = 0;
  const materiais = new Set<string>();
  for (const lote of lotes) {
    for (const faixa of lote.ids) {
      if (faixa.id !== id) continue;
      materiais.add(lote.materialId);
      triangulos += faixa.count / 3;
      for (let i = faixa.start; i < faixa.start + faixa.count; i++) {
        const vi = lote.indices[i]!;
        for (let k = 0; k < 3; k++) {
          const v = lote.positions[vi * 3 + k]!;
          if (v < min[k]!) min[k] = v;
          if (v > max[k]!) max[k] = v;
        }
      }
    }
  }
  return { min, max, triangulos, materiais };
}

describe('3D das peças novas: D5 a D9', () => {
  it('D5/D7: peças de parede inseridas por clique na face interna ficam do lado interno (caixa do 3D fora da parede)', () => {
    for (const [familyId, typeId] of PAREDES) {
      const { p, levelId, faceY } = projetoComParede();
      posicionarNaFaceInterna(p, levelId, familyId, typeId, 'c1');
      const m = medir(p, levelId, 'c1');
      // Face sul em y = +faceY, sala em y > faceY: todo o sólido fica à frente do reboco interno, nunca do lado externo.
      expect(m.min[1], `${familyId}/${typeId}`).toBeGreaterThan(faceY - 1e-6);
      expect(m.min[1], `${familyId}/${typeId}`).toBeLessThanOrEqual(faceY + 1e-6);
      expect(m.max[1], `${familyId}/${typeId}`).toBeGreaterThan(faceY + 0.01);
      expect(m.triangulos, `${familyId}/${typeId}`).toBeGreaterThan(0);
    }
  });

  it('D5/D7: hospedagem de parede (pose sincronizada) encosta a face na parede e mantém todo o 3D na sala', () => {
    for (const [familyId, typeId] of PAREDES) {
      const store = new ProjectStore(createEmptyProject('t'));
      const levelId = store.project.levels[0]!.id;
      store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: store.project.defaults.wallTypeId, levelId, a: { x: 0, y: 0 }, b: { x: 8, y: 0 } }) });
      store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(familyId) as Familia) });
      store.exec({
        type: 'addComponent',
        component: {
          id: 'ch1', kind: 'component', familyId, typeId, levelId, order: 1,
          x: 4, y: 0.3, z: 0, rotation: 0, mirrored: false, mark: 'ch1',
          hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 4, profundidadeMm: 0 },
        } as Component,
      });
      const face = facesDasParedes(store.project, levelId)[0]!;
      const m = medir(store.project, levelId, 'ch1');
      expect(m.min[1], `${familyId}/${typeId}`).toBeGreaterThan(face.a.y - 1e-5);
      expect(m.min[1], `${familyId}/${typeId}`).toBeLessThanOrEqual(face.a.y + 1e-5);
      expect(m.max[1], `${familyId}/${typeId}`).toBeGreaterThan(face.a.y + 0.02);
    }
  });

  it('D5: suporte de extintor de parede tem parede em y = 0 e sala em y < 0 (caixa e corpos acompanham)', () => {
    const { p, levelId } = projetoComParede();
    const c = posicionarNaFaceInterna(p, levelId, 'fam_inc_suporte_extintor', 'parede', 'sup');
    const caixa = caixaLocalDoComponente(p, c)!;
    expect(caixa.max[1]).toBeCloseTo(0, 6);
    expect(caixa.min[1]).toBeCloseTo(-0.25, 6);
    const res = resolverComponente(p, c);
    // Corpos cinza do suporte (chapa, apoio, cinta...) todos dentro da profundidade da família, do lado da sala (y <= 0).
    const caixaCorpos = res.caixaCorpos!;
    expect(caixaCorpos.max[1]).toBeCloseTo(0, 6);
    expect(caixaCorpos.min[1]).toBeLessThan(-0.05);
    expect(caixaCorpos.min[1]).toBeGreaterThanOrEqual(-0.25 - 1e-6);
  });

  it('D6: abrigo e mangotinho têm malhas de interior além da moldura (fundo, porta/visor, carretel, mangueira, registro e esguicho)', () => {
    for (const [familyId, typeId, esperados] of [
      ['fam_inc_hidrante_abrigo', 'hid_65', ['fundo', 'portaFolha', 'visor', 'carretelDisco', 'carretelFundo', 'mangueiraRolo', 'registroAng', 'registroVolante']],
      ['fam_inc_hidrante_mangotinho', 'mgt25', ['fundo', 'portaFolha', 'visor', 'carretelDisco', 'mangueiraRolo', 'esguicho']],
    ] as const) {
      const { p, levelId } = projetoComParede();
      const c = posicionarNaFaceInterna(p, levelId, familyId, typeId, 'h1');
      const res = resolverComponente(p, c);
      expect(res.erros, familyId).toEqual([]);
      const ids = (res.corpos ?? []).map((x) => x.id);
      for (const id of esperados) expect(ids, `${familyId}:${id}`).toContain(id);
      const malha = malhaDosCorpos(res.corpos!);
      const trisPorCorpo = new Map<number, number>();
      for (const indice of malha.solidas.pecaDoTriangulo) trisPorCorpo.set(indice, (trisPorCorpo.get(indice) ?? 0) + 1);
      const indiceDe = (id: string): number => (res.corpos ?? []).findIndex((x) => x.id === id);
      for (const id of esperados) expect(trisPorCorpo.get(indiceDe(id)) ?? 0, `${familyId}:${id}`).toBeGreaterThan(0);
      // Há muito mais que a moldura: o interior soma malhas próprias.
      const total = malha.solidas.indices.length / 3;
      const moldura = trisPorCorpo.get(indiceDe('moldura')) ?? 0;
      expect(total - moldura, familyId).toBeGreaterThan(moldura);
      // Todo o conjunto fica do lado da sala (y <= 0) e há profundidade real de nicho, não uma face coplanar com a parede.
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 1; i < malha.solidas.positions.length; i += 3) {
        const y = malha.solidas.positions[i]!;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      expect(maxY, familyId).toBeLessThanOrEqual(1e-6);
      expect(minY, familyId).toBeLessThan(-0.05);
      const conjunto = new Set<string>(esperados);
      for (const id of ['fundo', 'carretelDisco', 'registroAng', 'registroVolante', 'esguicho', 'mangueiraRolo']) {
        if (!conjunto.has(id)) continue;
        const indice = indiceDe(id);
        let menorY = Infinity;
        let maiorY = -Infinity;
        for (let t = 0; t < malha.solidas.pecaDoTriangulo.length; t++) {
          if (malha.solidas.pecaDoTriangulo[t] !== indice) continue;
          for (let k = 0; k < 3; k++) {
            const vi = malha.solidas.indices[t * 3 + k]!;
            const y = malha.solidas.positions[vi * 3 + 1]!;
            if (y < menorY) menorY = y;
            if (y > maiorY) maiorY = y;
          }
        }
        expect(menorY, `${familyId}:${id}`).toBeLessThan(id === 'fundo' ? -0.001 : -0.02);
        expect(maiorY, `${familyId}:${id}`).toBeLessThanOrEqual(1e-6);
      }
    }
  });

  it('D7: bloco de emergência tem corpo com material próprio (claro + contorno + indicador verde) e relevo fora da parede', () => {
    const { p, levelId, faceY } = projetoComParede();
    posicionarNaFaceInterna(p, levelId, 'fam_inc_bloco_emergencia', 'dn20', 'b1');
    const m = medir(p, levelId, 'b1');
    expect(m.materiais.size).toBeGreaterThanOrEqual(2);
    expect(m.materiais.has('comp_placa_claro_ilum')).toBe(true);
    expect(m.materiais.has('comp_placa_verde')).toBe(true);
    expect(m.materiais.has('comp_placa_preto')).toBe(true);
    expect(m.max[1] - faceY).toBeGreaterThan(0.06); // corpo/carcaça para fora do reboco (P = 60 mm + relevo)
  });

  it('D9: 3 tomadas na parede oeste têm o mesmo número de malhas e a placa à frente do reboco (sem z-fighting)', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    const levelId = store.project.levels[0]!.id;
    store.exec({
      type: 'addWall',
      wall: makeWall({ id: 'w1', typeId: store.project.defaults.wallTypeId, levelId, a: { x: 0, y: 6 }, b: { x: 0, y: 0 } }),
    });
    let sequencia = 0;
    for (const s of [1, 3, 5]) {
      const plano = planejarPontoNaParede(store.project, {
        familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: levelId, posicaoAoLongo: s, agrupar: false, separado: true,
        novoId: (prefixo) => `${prefixo}_${s}_${++sequencia}`,
      });
      expect(plano.ok).toBe(true);
      for (const cmd of comandosDoPlano(plano)) store.exec(cmd);
    }
    const tomadas = Object.values(store.project.elements).filter(
      (e): e is Component => e.kind === 'component' && e.familyId === 'fam_tomada_2p_t',
    );
    expect(tomadas).toHaveLength(3);
    const faceX = facesDasParedes(store.project, levelId)[0]!.a.x;
    const medidas = tomadas.map((t) => medir(store.project, levelId, t.id));
    expect(medidas[0]!.triangulos).toBeGreaterThan(0);
    for (const m of medidas) {
      expect(m.triangulos).toBe(medidas[0]!.triangulos);
      expect(m.materiais.size).toBe(medidas[0]!.materiais.size);
      // Parede oeste em x = faceX, sala em x > faceX: a placa (frente do corpo) fica à frente do reboco.
      expect(m.max[0]).toBeGreaterThan(faceX + 0.001);
    }
    for (const t of tomadas) {
      const res = resolverComponente(store.project, t);
      const espelho = (res.corpos ?? []).find((x) => x.id === 'espelho')!;
      expect(espelho.origem[1]).toBeLessThan(0); // placa 6 mm à frente da face: não é coplanar com o reboco
    }
  });
});
