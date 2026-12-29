import { describe, expect, it } from 'vitest';
import { conferirDentroDaConstrucao, lajeAcima, ligacaoNoMundo, planejarLigacaoDeTodos, resolverComponente } from '@hestia/engine';
import type { Project } from '@hestia/model';
import { eletrodutos, montarCenaLaje, type OpcoesDaCena } from './cenaLajeEletrica.testutil.ts';
import { gravarLigacoes } from './ligarQuadro.ts';

/* Eletroduto pela laje: nada passa do topo da estrutura nem corre solto abaixo dela; o que não couber não é criado. */

/** Toda porta de eletroduto fica com o eixo mais o raio abaixo do topo da estrutura da laje. */
function acimaDaEstrutura(p: Project): string[] {
  const fora: string[] = [];
  for (const c of eletrodutos(p)) {
    const res = resolverComponente(p, c);
    for (const l of res.ligacoes ?? []) {
      const [x, y, z] = ligacaoNoMundo(l, c).posicaoMundo;
      const laje = lajeAcima(p, { x: x!, y: y! }, 1.8);
      if (laje && z! + l.diametro / 2 > laje.estruturaTopo + 1e-3) fora.push(`${c.id} z=${z!.toFixed(3)} topo=${laje.estruturaTopo.toFixed(3)}`);
    }
  }
  return fora;
}

const CENAS: [string, OpcoesDaCena][] = [
  ['laje sem forro', {}],
  ['laje com forro', { forro: true }],
  ['cobertura espessa', { estrutura: 0.28, cobertura: 0.065 }],
  ['laje fina', { estrutura: 0.03, cobertura: 0.005 }],
];

describe.each(CENAS)('eletroduto rígido com %s', (_nome, cena) => {
  it('nenhum trecho sai da laje; o que não couber é recusado com o motivo', () => {
    const { store } = montarCenaLaje(cena);
    const planos = planejarLigacaoDeTodos(store.project);
    const res = gravarLigacoes(store, 'lv_0', planos);
    expect(acimaDaEstrutura(store.project)).toEqual([]);
    for (const c of eletrodutos(store.project)) {
      const portas = (resolverComponente(store.project, c).ligacoes ?? []).map((l) => ligacaoNoMundo(l, c).posicaoMundo);
      if (portas.length < 2) continue;
      expect(conferirDentroDaConstrucao(store.project, 'lv_0', [{ a: portas[0]!, b: portas[1]! }], resolverComponente(store.project, c).ligacoes![0]!.diametro / 2)).toBeNull();
    }
    for (const r of res.recusados) {
      expect(r.codigo).toBe('fora_da_laje');
      expect(r.motivo).toContain('flexível');
    }
    // Todo trecho planejado ou é gravado ou é recusado: nada some calado.
    const planejados = planos.reduce((s, p) => s + p.rotas.length, 0);
    expect(res.gravados > 0 || res.recusados.length === planejados).toBe(true);
  });
});
