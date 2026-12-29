import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ArmaduraBarra } from './armadura.ts';
import { barrasDoElemento, posicoesComBarrasDoElemento } from './tabelaFerros.ts';
import { distanciaSegmentos } from './pilarArranqueReto.ts';
import { noContorno } from './pilarArranqueViga.ts';
import { beamPolygon, findBeamType } from './beam.ts';
import { migrateProject } from './migrate.ts';
import type { Beam, Column, Project } from './types.ts';

type P = [number, number, number];
const bruto = JSON.parse(readFileSync(new URL('../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto.project ?? bruto) as Project;
const vigas = Object.values(vitrine.elements).filter((e): e is Beam => e.kind === 'beam');

const dist = (a: ArmaduraBarra, b: ArmaduraBarra): number => {
  let m = Infinity;
  for (let i = 1; i < a.pontos.length; i++) {
    for (let k = 1; k < b.pontos.length; k++) m = Math.min(m, distanciaSegmentos(a.pontos[i - 1] as P, a.pontos[i] as P, b.pontos[k - 1] as P, b.pontos[k] as P));
  }
  return m - (a.bitolaMm + b.bitolaMm) / 2000;
};
const arranques = (id: string): ArmaduraBarra[] => barrasDoElemento(vitrine, vitrine.elements[id] as Column).filter((b) => b.papel === 'arranque');

describe('arranque em L reto do pilar que nasce em viga (P20 e P21)', () => {
  for (const id of ['P-U01-S', 'P-U02-S']) {
    it(`${id}: seis peças iguais pela geometria, numa posição só`, () => {
      const barras = arranques(id);
      expect(barras).toHaveLength(6);
      const medidas = barras.map((b) => {
        const p = b.pontos as P[];
        const pe = p[0]!;
        const topo = p[p.length - 1]!;
        // Plana e de uma dobra: todo ponto no plano vertical do gancho; o fuste é uma vertical só.
        const L = Math.hypot(pe[0] - topo[0], pe[1] - topo[1]);
        const d = [(pe[0] - topo[0]) / L, (pe[1] - topo[1]) / L];
        for (const q of p) expect(Math.abs((q[0] - topo[0]) * d[1]! - (q[1] - topo[1]) * d[0]!), 'fora do plano').toBeLessThan(1e-9);
        expect(b.ganchos?.map((g) => g.anguloGraus)).toEqual([90]);
        return [L, topo[2] - pe[2], b.comprimentoM];
      });
      for (const m of medidas) m.forEach((v, k) => expect(v).toBeCloseTo(medidas[0]![k]!, 9));
      const pos = posicoesComBarrasDoElemento(vitrine, id).filter((x) => x.posicao.papel === 'arranque');
      expect(pos.map((x) => x.posicao.quantidadeTotal)).toEqual([6]);
    });

    it(`${id}: traspasse, cobrimento e nenhuma colisão com vigas, pilar e outros arranques`, () => {
      const barras = arranques(id);
      const col = vitrine.elements[id] as Column;
      // Traspasse de 50 cm acima da junta (cota 3,05).
      for (const b of barras) expect(b.pontos[b.pontos.length - 1]![2]).toBeGreaterThanOrEqual(3.55 - 1e-9);
      const sob = vigas.filter((v) => ['V-S03', 'V-S04', 'V-S05'].includes(v.id));
      for (const b of barras) {
        const margem = 0.025 + b.bitolaMm / 2000 - 1e-4;
        for (const q of b.pontos.filter((p) => p[2] < 3.0)) {
          for (const [dx, dy] of [[margem, 0], [-margem, 0], [0, margem], [0, -margem]]) {
            expect(vigas.some((v) => noContorno({ x: q[0] + dx!, y: q[1] + dy! }, beamPolygon(v, findBeamType(vitrine, v.typeId)))), `cobrimento ${q}`).toBe(true);
          }
        }
      }
      const outras = [...sob.flatMap((v) => barrasDoElemento(vitrine, v)), ...barrasDoElemento(vitrine, col).filter((b) => b.papel === 'longitudinal')];
      barras.forEach((a, i) => {
        for (const o of outras) expect(dist(a, o), `${o.papel} ${o.bitolaMm}`).toBeGreaterThan(-0.0005);
        for (const o of barras.slice(i + 1)) expect(dist(a, o), 'arranque x arranque ' + JSON.stringify([a.pontos, o.pontos].map((p) => [p[0], p[p.length - 2], p[p.length - 1]]))).toBeGreaterThan(-0.0005);
      });
    });
  }
});
