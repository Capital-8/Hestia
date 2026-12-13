import type { PecaResolvida } from '@hestia/engine';
import { malhaDasPecas } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { corDaFace, geometriaDaMalha, ORDEM_FACES } from './logica.ts';
import { malhaDaPeca } from './visualizadorPecas.ts';

/*
 * 0.2.9: o visualizador desenha por face com UV de caixa. A geometria ganha um grupo por face (material próprio) e a
 * cor de cada face vem da aparência da face, caindo para a da peça.
 */

const peca = (extra: Partial<PecaResolvida> = {}): PecaResolvida => ({
  id: 'p', nome: 'P', indice: 1, papel: 'painel', eixo: 'z', vazio: false, origem: [0, 0, 0], tamanho: [0.5, 0.4], espessura: 0.018,
  extensao: [0.5, 0.4, 0.018], contorno: null, material: 'comp_carvalho', fita: null, veio: null, grupo: null, chapa: 'mdf18', usinagens: [], deAninhado: null, ...extra,
});

describe('visualizador: face, cor e UV', () => {
  it('a malha da peça vira geometria com uv e um grupo por face', () => {
    const p = peca();
    const completa = malhaDasPecas([p]).solidas;
    const g = geometriaDaMalha(malhaDaPeca(completa, 0));
    expect(g.getAttribute('uv')?.count).toBe(g.getAttribute('position')?.count ?? -1);
    expect(g.groups.length).toBe(ORDEM_FACES.length);
    expect(g.groups.reduce((s, grupo) => s + grupo.count, 0)).toBe(g.getIndex()?.count ?? 0);
    expect(g.groups.map((grupo) => grupo.materialIndex ?? 0).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    g.dispose();
  });

  it('a cor da face usa a aparência da face e cai para a da peça', () => {
    const p = peca({ faces: { topo: { material: 'comp_nogueira', veio: null, giro: 0 } } });
    const cores = { comp_carvalho: '#c9a176', comp_nogueira: '#5c3c28' };
    expect(corDaFace(p, 'topo', cores)).toBe(0x5c3c28);
    expect(corDaFace(p, 'frente', cores)).toBe(0xc9a176);
  });
});
