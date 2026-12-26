import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca } from '@hestia/model';
import { conferirDentroDaConstrucao, diagnosticarRede, fiacaoDoProjeto, ligacaoNoMundo, planejarLigacaoDeTodos, resolverComponente } from '@hestia/engine';
import { eletrodutos, montarCenaLaje, type OpcoesDaCena } from './cenaLajeEletrica.testutil.ts';
import { gravarLigacoes } from './ligarQuadro.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';

/* Eletroduto flexível: corre dentro da laje (eixo e raio), com ou sem forro, e desce por dentro da parede. */

const CENAS: [string, OpcoesDaCena][] = [
  ['laje sem forro', {}],
  ['laje com forro', { forro: true }],
  ['cobertura espessa', { estrutura: 0.28, cobertura: 0.065 }],
];

describe.each(CENAS)('eletroduto flexível com %s', (_nome, cena) => {
  it('liga tudo dentro da laje e da parede', () => {
    const { store } = montarCenaLaje(cena);
    const antes = opcoesEletroduto.familiaId;
    opcoesEletroduto.familiaId = 'fam_eletroduto_corrugado_amarelo';
    try {
      const res = gravarLigacoes(store, 'lv_0', planejarLigacaoDeTodos(store.project));
      expect(res.recusados).toEqual([]);
    } finally {
      opcoesEletroduto.familiaId = antes;
    }
    const tubos = eletrodutos(store.project);
    expect(tubos.length).toBeGreaterThan(0);
    for (const c of tubos) {
      expect(c.familyId).toBe('fam_eletroduto_corrugado_amarelo');
      const ligacoes = resolverComponente(store.project, c).ligacoes ?? [];
      const [a, b] = ligacoes.map((l) => ligacaoNoMundo(l, c).posicaoMundo);
      expect(conferirDentroDaConstrucao(store.project, 'lv_0', [{ a: a!, b: b! }], ligacoes[0]!.diametro / 2)).toBeNull();
    }
    expect(fiacaoDoProjeto(store.project).semCaminho).toEqual([]);
    expect(diagnosticarRede(store.project).filter((d) => ['curvatura_fechada', 'conexao_afastada', 'ligacao_incompativel'].includes(d.codigo))).toEqual([]);
  });
});

describe('luminárias de parede e de pé com o flexível', () => {
  it.each([
    ['arandela', 'fam_luz_arandela'],
    ['luminária de pé, pelo piso', 'fam_luz_piso'],
  ])('%s: liga sem passar solto no ar', (_nome, familiaId) => {
    const { store } = montarCenaLaje();
    const familia = structuredClone(familiaDaBiblioteca(familiaId)!);
    // A arandela recebe o eletroduto dentro da parede, atrás do corpo (a da biblioteca tem a entrada no topo: ver o teste abaixo).
    if (familiaId === 'fam_luz_arandela') familia.ligacoes = familia.ligacoes!.map((l) => ({ ...l, posicao: [l.posicao[0], '35', l.posicao[2]] }));
    store.exec({ type: 'upsertFamily', family: familia });
    // A arandela encosta a face de trás na parede do fundo; a luminária de pé fica solta no meio da sala.
    const posicao = familiaId === 'fam_luz_arandela' ? { x: 4.5, y: 3.93, rotation: 0 } : { x: 4, y: 2.5, rotation: 0 };
    store.exec({ type: 'addComponent', component: { id: 'extra', kind: 'component', familyId: familiaId, typeId: null, levelId: 'lv_0', z: 0, mirrored: false, mark: '', ...posicao } });
    store.exec({ type: 'assignPontoCircuito', circuitoId: 'C1', ponto: { componenteId: 'extra', potenciaVA: 60 } });
    const antes = opcoesEletroduto.familiaId;
    opcoesEletroduto.familiaId = 'fam_eletroduto_corrugado_amarelo';
    try {
      expect(gravarLigacoes(store, 'lv_0', planejarLigacaoDeTodos(store.project)).recusados).toEqual([]);
    } finally {
      opcoesEletroduto.familiaId = antes;
    }
    expect(fiacaoDoProjeto(store.project).semCaminho).toEqual([]);
    expect(diagnosticarRede(store.project).filter((d) => d.codigo === 'curvatura_fechada')).toEqual([]);
    for (const c of eletrodutos(store.project)) {
      const ligacoes = resolverComponente(store.project, c).ligacoes ?? [];
      const [a, b] = ligacoes.map((l) => ligacaoNoMundo(l, c).posicaoMundo);
      // Na parede, dentro da laje ou embutido no piso; nunca solto.
      expect(conferirDentroDaConstrucao(store.project, 'lv_0', [{ a: a!, b: b! }], ligacoes[0]!.diametro / 2)).not.toBe('acima_da_laje');
      expect(conferirDentroDaConstrucao(store.project, 'lv_0', [{ a: a!, b: b! }], ligacoes[0]!.diametro / 2)).not.toBe('atravessa_vao');
    }
  });
});

describe('arandela com a entrada sobre o corpo, fora da parede', () => {
  it('é recusada com aviso em vez de sair com o eletroduto à vista', () => {
    const { store } = montarCenaLaje();
    store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_luz_arandela')!) });
    store.exec({ type: 'addComponent', component: { id: 'extra', kind: 'component', familyId: 'fam_luz_arandela', typeId: null, levelId: 'lv_0', x: 4.5, y: 3.93, z: 0, rotation: 0, mirrored: false, mark: '' } });
    store.exec({ type: 'assignPontoCircuito', circuitoId: 'C1', ponto: { componenteId: 'extra', potenciaVA: 60 } });
    const antes = opcoesEletroduto.familiaId;
    opcoesEletroduto.familiaId = 'fam_eletroduto_corrugado_amarelo';
    try {
      expect(gravarLigacoes(store, 'lv_0', planejarLigacaoDeTodos(store.project)).recusados.map((r) => r.codigo)).toEqual(['fora_da_laje']);
    } finally {
      opcoesEletroduto.familiaId = antes;
    }
  });
});
