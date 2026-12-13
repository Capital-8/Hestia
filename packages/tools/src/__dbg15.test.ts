import { describe, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, ProjectStore } from '@hestia/model';
import { avaliarEncontro, posicionarConexao, resolverFamilia } from '@hestia/engine';
import { matrizDoComponente } from '@hestia/model';

describe('dbg15', () => {
  it('encontro diagonal', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    for (const id of ['fam_krona_eletrica_tubo_corte', 'fam_krona_eletrica_curva90', 'fam_krona_eletrica_luva', 'fam_krona_eletrica_reducao']) {
      const f = familiaDaBiblioteca(id); if (f) store.exec({ type: 'upsertFamily', family: structuredClone(f) });
    }
    const regras = { tubo: 'fam_krona_eletrica_tubo_corte', curva90: 'fam_krona_eletrica_curva90', curva45: '', te: '', juncao45: '', luva: 'fam_krona_eletrica_luva', reducao: '', tampao: '' };
    const diag = { a: [0.4, 0.067, 1.91] as [number, number, number], b: [0.033, 0.032, 1.91] as [number, number, number], dn: 20 };
    const vert = { a: [0.033, 0.032, 1.91] as [number, number, number], b: [0.033, 0.032, 1.75] as [number, number, number], dn: 20 };
    const r = avaliarEncontro(diag, 'b', vert, 'a', regras, store.project.componentFamilies);
    console.log('aviso', r.aviso, 'conexao', JSON.stringify(r.conexao));
    if (r.conexao) {
      const fam = store.project.componentFamilies![r.conexao.familiaId]!;
      const pos = posicionarConexao(fam, diag.b, r.conexao);
      console.log('pos', JSON.stringify(pos));
      if (pos) {
        const comp = { x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false };
        console.log('matriz', matrizDoComponente(comp));
        const res = resolverFamilia(fam, { valores: { ...pos.values } });
        for (const l of res.ligacoes ?? []) {
          const m = matrizDoComponente(comp);
          const px = m[0]! * l.posicao[0]! + m[4]! * l.posicao[1]! + m[8]! * l.posicao[2]! + m[12]!;
          const py = m[1]! * l.posicao[0]! + m[5]! * l.posicao[1]! + m[9]! * l.posicao[2]! + m[13]!;
          const pz = m[2]! * l.posicao[0]! + m[6]! * l.posicao[1]! + m[10]! * l.posicao[2]! + m[14]!;
          const dx = m[0]! * l.direcao[0]! + m[4]! * l.direcao[1]! + m[8]! * l.direcao[2]!;
          const dy = m[1]! * l.direcao[0]! + m[5]! * l.direcao[1]! + m[9]! * l.direcao[2]!;
          const dz = m[2]! * l.direcao[0]! + m[6]! * l.direcao[1]! + m[10]! * l.direcao[2]!;
          console.log('porta', l.id, 'localpos', l.posicao, 'pos', [px, py, pz].map((v) => +v.toFixed(4)), 'dir', [dx, dy, dz].map((v) => +v.toFixed(3)));
        }
      }
    }
  });
});
