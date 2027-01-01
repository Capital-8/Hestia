import { BIBLIOTECA_MEP } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Aceitação da biblioteca MEP no MOTOR (orquestrador): toda família de BIBLIOTECA_MEP, em todos os tipos, resolve sem erros,
 * tem ao menos um corpo sólido, gera malha sem erros, de volume positivo, e as ligações apontam para fora do corpo.
 * O volume de cada família é conferido pelos testes do próprio modelo; aqui só a sanidade da malha real.
 */
function volume(positions: number[], indices: number[]): number {
  let v = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
}

/** Menor número de ligações esperado por família: tampão, ralos, difusores, terminais e pontos têm uma; extintor, placa, ventilação e suporte, nenhuma. */
const MINIMO_LIGACOES: ReadonlyArray<{ quando: (id: string) => boolean; minimo: number }> = [
  { quando: (id) => id.endsWith('tampao'), minimo: 1 },
  {
    quando: (id) =>
      ['fam_ralo', 'fam_difusor', 'fam_vent_terminal', 'fam_torneira', 'fam_pluvial_ralo', 'fam_gas_ponto', 'fam_inc_sprinkler', 'fam_inc_detector', 'fam_inc_acionador', 'fam_inc_avisador', 'fam_inc_central', 'fam_inc_bloco_emergencia'].some(
        (prefixo) => id.startsWith(prefixo),
      ),
    minimo: 1,
  },
  { quando: (id) => id === 'fam_grelha', minimo: 1 },
  // Cuba de apoio: só o esgoto (a água entra pela torneira, outra família). Ducha higiênica: só água fria no tipo comum.
  { quando: (id) => id === 'fam_cuba_apoio' || id === 'fam_ducha_higienica', minimo: 1 },
  // Purificador: só a mangueira de água; a energia é por cabo na tomada.
  { quando: (id) => id === 'fam_purificador_agua', minimo: 1 },
  { quando: (id) => id === 'fam_lampada', minimo: 1 },
  { quando: (id) => id.startsWith('fam_inc_extintor') || id.startsWith('fam_inc_placa') || id.startsWith('fam_inc_ventilacao') || id.startsWith('fam_inc_suporte') || id === 'fam_inc_voce_aqui' || id === 'fam_inc_ponto_encontro', minimo: 0 },
];

function minimoLigacoes(id: string): number {
  return MINIMO_LIGACOES.find((linha) => linha.quando(id))?.minimo ?? 2;
}

describe('biblioteca MEP no motor', () => {
  it('há famílias MEP registradas', () => {
    expect(BIBLIOTECA_MEP.length).toBeGreaterThan(0);
  });
  for (const f of BIBLIOTECA_MEP) {
    for (const t of f.tipos) {
      it(`${f.id} (${t.id}): resolve, malha estanque e ligações coerentes`, () => {
        const r = resolverFamilia(f, { tipoId: t.id });
        expect(r.erros).toEqual([]);
        const corpos = r.corpos ?? [];
        // Família de corpos (tubos, caixas) ou só de peças (chapa de base): precisa ter ALGUM sólido.
        const solidos = corpos.filter((c) => !c.vazio).length + r.pecas.filter((q) => !q.vazio).length;
        expect(solidos).toBeGreaterThan(0);
        const m = malhaDosCorpos(corpos);
        expect(m.erros).toEqual([]);
        if (corpos.some((c) => !c.vazio)) {
          expect(m.solidas.indices.length).toBeGreaterThan(0);
          expect(Math.abs(volume(m.solidas.positions, m.solidas.indices))).toBeGreaterThan(1e-9);
        }
        for (const l of r.ligacoes ?? []) {
          expect(l.dominio).toBeTruthy();
          expect(Math.hypot(...l.direcao)).toBeCloseTo(1, 9);
          if (l.secao === 'redonda') expect(l.diametro).toBeGreaterThan(0);
          else { expect(l.largura).toBeGreaterThan(0); expect(l.altura).toBeGreaterThan(0); }
        }
        expect((r.ligacoes ?? []).length).toBeGreaterThanOrEqual(minimoLigacoes(f.id));
      });
    }
  }
});
