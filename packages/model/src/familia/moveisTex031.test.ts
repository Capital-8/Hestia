import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria } from './caixaria.ts';
import {
  definirMapeamentoDaPeca,
  definirMaterialDaFace,
  definirMaterialDaPeca,
  definirMaterialDoCorpo,
  definirMaterialDoGrupo,
  grupoDaPeca,
  gruposDePecas,
  substituirMaterialNaFamilia,
} from './caixariaAcabamento.ts';
import { HistoricoFamilia } from './historico.ts';
import { definirMedidaFinal } from './medidasFinais.ts';
import type { Familia } from './tipos.ts';

/*
 * Ficha de texturas e materiais dos móveis (0.2.9): material por peça/grupo, escala/rotação por peça, troca de material
 * em todas as peças e UM passo de desfazer por troca. Valores literais, sem calcular pelo código testado.
 */

describe('material por peça e por grupo', () => {
  it('aplica por grupo, persiste na sincronização da caixaria e desfaz num passo', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    const grupos = gruposDePecas(f);
    const grupoLaterais = grupos.find((g) => g.pecaIds.includes('cx_latE'))!;
    expect(grupoLaterais.id).toBe('lateral');
    expect(grupoDaPeca(f.pecas.find((p) => p.id === 'cx_latD')!)).toBe('lateral');

    definirMaterialDaPeca(f, 'cx_latD', 'comp_freijo');
    expect(f.pecas.find((p) => p.id === 'cx_latD')?.material).toBe('comp_freijo');
    expect(f.pecas.find((p) => p.id === 'cx_latE')?.material).toBe('corpo');

    const h = new HistoricoFamilia<Familia>(structuredClone(f));
    const antes = structuredClone(h.atual);
    h.exec('Trocar material do grupo', (d) => {
      expect(definirMaterialDoGrupo(d as unknown as Familia, 'lateral', 'comp_branco')).toBeNull();
    });
    const laterais = (h.atual.pecas as Familia['pecas']).filter((p) => grupoDaPeca(p) === 'lateral');
    expect(laterais.map((p) => p.material)).toEqual(['comp_branco', 'comp_branco']);
    expect(h.desfazer()).toBe(true);
    expect(h.atual.pecas).toEqual(antes.pecas);
  });

  it('material por peça e mapeamento sobrevivem a mudar a largura e sincronizar; o desfazer volta tudo', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    definirMaterialDaPeca(f, 'cx_latD', 'comp_freijo');
    expect(definirMaterialDaFace(f, 'cx_latD', 'frente', 'comp_nogueira')).toBeNull();
    expect(definirMapeamentoDaPeca(f, 'cx_latD', { escalaMetros: 0.5, rotacaoGraus: 90 })).toBeNull();
    expect(definirMapeamentoDaPeca(f, 'cx_latE', { rotacaoGraus: 0 })).toBeNull();
    expect(definirMedidaFinal(f, 'L', 1000)).toBeNull();
    const latD = f.pecas.find((p) => p.id === 'cx_latD')!;
    expect(latD.material).toBe('comp_freijo');
    expect(latD.faces?.frente?.material).toBe('comp_nogueira');
    expect(latD.mapeamento).toEqual({ escalaMetros: 0.5, rotacaoGraus: 90 });
    expect(f.pecas.find((p) => p.id === 'cx_latE')?.mapeamento).toEqual({ rotacaoGraus: 0 });

    const h = new HistoricoFamilia<Familia>(structuredClone(f));
    const antes = structuredClone(h.atual);
    h.exec('Trocar material da peça', (d) => {
      expect(definirMaterialDaPeca(d as unknown as Familia, 'cx_latD', 'comp_branco')).toBeNull();
    });
    expect((h.atual.pecas as Familia['pecas']).find((p) => p.id === 'cx_latD')?.material).toBe('comp_branco');
    expect(h.desfazer()).toBe(true);
    expect(h.atual).toEqual(antes);
  });

  it('trocar o material de um tipo atualiza todas as peças, faces e padrões que o usam num único passo', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    definirMaterialDoCorpo(f, 'comp_carvalho');
    definirMaterialDaPeca(f, 'cx_latD', 'comp_carvalho');
    definirMaterialDaFace(f, 'cx_latE', 'frente', 'comp_carvalho');
    const h = new HistoricoFamilia<Familia>(structuredClone(f));
    const antes = structuredClone(h.atual);
    h.exec('Trocar material no móvel', (d) => {
      expect(substituirMaterialNaFamilia(d as unknown as Familia, 'comp_carvalho', 'comp_nogueira')).toBeNull();
    });
    const atual = h.atual;
    expect(atual.caixaria?.materialCorpo).toBe('comp_nogueira');
    expect(atual.pecas.find((p) => p.id === 'cx_latD')?.material).toBe('comp_nogueira');
    expect(atual.pecas.find((p) => p.id === 'cx_latE')?.faces?.frente?.material).toBe('comp_nogueira');
    expect(atual.pecas.find((p) => p.id === 'cx_latE')?.material).toBe('comp_nogueira');
    expect(atual.pecas.find((p) => p.id === 'cx_base')?.material).toBe('comp_nogueira');
    expect(h.desfazer()).toBe(true);
    expect(h.atual).toEqual(antes);
  });
});
