import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, isComponent, type Component, type Familia, type Project } from '@hestia/model';
import { resolverFamilia } from './resolver.ts';

/*
 * Ficha elet-ligacoes-corrige: o motor resolve os pontos novos nos lugares físicos reais das famílias corrigidas e o
 * comando de conexão do projeto enxerga essas ligações (inclusive a placa iluminada, condicional à tecnologia).
 */

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const resolver = (id: string, extra: Parameters<typeof resolverFamilia>[1] = {}) => {
  const f = familia(id);
  const r = resolverFamilia(f, extra);
  expect(r.erros, id).toEqual([]);
  return r;
};

const ligacao = (id: string, ligacaoId: string, extra: Parameters<typeof resolverFamilia>[1] = {}) => {
  const l = (resolver(id, extra).ligacoes ?? []).find((x) => x.id === ligacaoId);
  if (!l) throw new Error(`ligação ausente no motor: ${id}.${ligacaoId}`);
  return l;
};

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`componente ausente: ${id}`);
  return c;
};

describe('ligações corrigidas no motor', () => {
  it('chuveiro elétrico: força e eletroduto ficam na parede e dentro do corpo', () => {
    const forca = ligacao('fam_chuveiro_eletrico', 'forca');
    const eletroduto = ligacao('fam_chuveiro_eletrico', 'eletroduto');
    expect(forca.posicao).toEqual([0.08, 0.3, 2.144]);
    expect(forca.direcao).toEqual([0, 1, 0]);
    expect(eletroduto.posicao).toEqual([0.08, 0.3, 2.156]);
    expect(eletroduto.direcao).toEqual([0, 1, 0]);
  });

  it('disjuntor de entrada: cabos nos bornes frontais superior e inferior, separados dos eletrodutos', () => {
    const extra = { tipoId: 'bi' };
    const topo = ligacao('fam_disjuntor_entrada', 'eletroduto_topo', extra);
    const base = ligacao('fam_disjuntor_entrada', 'eletroduto_base', extra);
    const entrada = ligacao('fam_disjuntor_entrada', 'cabo_entrada', extra);
    const saida = ligacao('fam_disjuntor_entrada', 'cabo_saida', extra);
    expect(topo.posicao).toEqual([0.018, -0.035, 1.183]);
    expect(base.posicao).toEqual([0.018, -0.035, 1.1]);
    expect(entrada.posicao[0]).toBeCloseTo(0.018, 6);
    expect(entrada.posicao[1]).toBe(0);
    expect(entrada.posicao[2]).toBeCloseTo(1.17304, 6);
    expect(entrada.direcao).toEqual([0, 1, 0]);
    expect(saida.posicao[2]).toBeCloseTo(1.10996, 6);
    expect(saida.direcao).toEqual([0, 1, 0]);
  });

  it('haste de aterramento: cabo e eletroduto separados no conector do topo', () => {
    const cabo = ligacao('fam_haste_aterramento', 'cabo');
    const eletroduto = ligacao('fam_haste_aterramento', 'eletroduto');
    expect(cabo.posicao[0]).toBeCloseTo(0.0032, 6);
    expect(cabo.posicao[1]).toBeCloseTo(0.008, 6);
    expect(cabo.posicao[2]).toBeCloseTo(2.4, 6);
    expect(eletroduto.posicao[0]).toBeCloseTo(0.0128, 6);
    expect(eletroduto.posicao[1]).toBeCloseTo(0.008, 6);
    expect(eletroduto.posicao[2]).toBeCloseTo(2.4, 6);
  });

  it('detecção e alarme: as seis famílias têm borne de laço no domínio incêndio', () => {
    for (const id of [
      'fam_inc_detector_fumaca',
      'fam_inc_detector_temperatura',
      'fam_inc_acionador_manual',
      'fam_inc_avisador_sonoro',
      'fam_inc_central_alarme',
      'fam_inc_bloco_emergencia',
    ]) {
      const laco = ligacao(id, 'laco');
      expect(laco.dominio, id).toBe('incendio');
      expect(laco.posicao.every((v) => Number.isFinite(v)), id).toBe(true);
    }
  });

  it('luminária linear e de teto: força e eletroduto não coincidem', () => {
    const linearForca = ligacao('fam_luminaria_linear', 'forca');
    const linearEsq = ligacao('fam_luminaria_linear', 'eletroduto_esq');
    expect(Math.hypot(linearForca.posicao[0] - linearEsq.posicao[0], linearForca.posicao[1] - linearEsq.posicao[1], linearForca.posicao[2] - linearEsq.posicao[2])).toBeGreaterThan(0.01);

    const tetoForca = ligacao('fam_luminaria_teto', 'forca');
    const tetoEletroduto = ligacao('fam_luminaria_teto', 'eletroduto');
    expect(Math.hypot(tetoForca.posicao[0] - tetoEletroduto.posicao[0], tetoForca.posicao[1] - tetoEletroduto.posicao[1], tetoForca.posicao[2] - tetoEletroduto.posicao[2])).toBeGreaterThan(0.01);
  });

  it('grupo iluminação: as oito famílias têm alimentação elétrica no domínio força', () => {
    for (const id of [
      'fam_luz_spot_embutir',
      'fam_luz_plafon',
      'fam_luz_pendente',
      'fam_luz_arandela',
      'fam_luz_piso',
      'fam_luz_painel_led',
      'fam_luz_fita_led',
      'fam_luz_lustre',
    ]) {
      const forca = ligacao(id, 'forca');
      expect(forca.dominio, id).toBe('eletrica_forca');
      const r = resolver(id);
      expect((r.ligacoes ?? []).length, id).toBeGreaterThanOrEqual(2);
    }
  });

  it('quadro de distribuição: entrada e saída de eletroduto resolvidas', () => {
    const entrada = ligacao('fam_quadro_distribuicao', 'eletroduto');
    const saida = ligacao('fam_quadro_distribuicao', 'eletroduto_saida');
    expect([entrada.dominio, entrada.fluxo]).toEqual(['eletroduto', 'entrada']);
    expect([saida.dominio, saida.fluxo]).toEqual(['eletroduto', 'saida']);
    expect(saida.posicao).toEqual([0.2, 0.06, 0.5]);
  });

  it('placas: fotoluminescente é passiva; iluminada resolve alimentação e entrada de eletroduto', () => {
    for (const [id, tipo] of [
      ['fam_inc_placa_saida', 'p300'],
      ['fam_inc_placa_extintor', 'padrao'],
      ['fam_inc_placa_hidrante', 'padrao'],
      ['fam_inc_placa_alarme', 'padrao'],
      ['fam_inc_placa_seta', 'p300'],
    ] as const) {
      const passiva = resolver(id, { tipoId: tipo });
      expect(passiva.ligacoes ?? [], id).toEqual([]);
      const iluminada = resolver(id, { tipoId: tipo, valores: { tecnologia: 'iluminada' } });
      const ids = (iluminada.ligacoes ?? []).map((l) => l.id).sort();
      expect(ids, id).toEqual(['eletroduto', 'forca']);
      expect((iluminada.ligacoes ?? []).every((l) => l.posicao[1] >= -0.001), id).toBe(true);
    }
  });

  it('connectComponents enxerga e grava ligação simétrica nos pontos novos', () => {
    const store = new ProjectStore(createEmptyProject('ligacoes-corrige-motor'));
    const lv = store.project.levels[0]!.id;
    const familias = ['fam_luz_plafon', 'fam_inc_detector_fumaca', 'fam_quadro_distribuicao'] as const;
    for (const id of familias) store.exec({ type: 'upsertFamily', family: structuredClone(familia(id)) });

    const add = (id: string, familyId: string) => {
      const f = familia(familyId);
      store.exec({
        type: 'addComponent',
        component: {
          id, kind: 'component', familyId, typeId: f.tipoPadrao ?? null, levelId: lv, x: 0, y: 0, z: 0,
          rotation: 0, mirrored: false, values: {}, mark: id,
        },
      });
    };
    add('l1', 'fam_luz_plafon');
    add('l2', 'fam_luz_plafon');
    add('d1', 'fam_inc_detector_fumaca');
    add('d2', 'fam_inc_detector_fumaca');
    add('q1', 'fam_quadro_distribuicao');
    add('q2', 'fam_quadro_distribuicao');

    store.exec({ type: 'connectComponents', a: 'l1', ligacaoA: 'forca', b: 'l2', ligacaoB: 'forca' });
    expect(comp(store.project, 'l1').ligacoes?.forca).toMatchObject({ componenteId: 'l2', ligacaoId: 'forca' });
    expect(comp(store.project, 'l2').ligacoes?.forca).toMatchObject({ componenteId: 'l1', ligacaoId: 'forca' });

    store.exec({ type: 'connectComponents', a: 'd1', ligacaoA: 'laco', b: 'd2', ligacaoB: 'laco' });
    expect(comp(store.project, 'd1').ligacoes?.laco).toMatchObject({ componenteId: 'd2', ligacaoId: 'laco' });

    store.exec({ type: 'connectComponents', a: 'q1', ligacaoA: 'eletroduto_saida', b: 'q2', ligacaoB: 'eletroduto' });
    expect(comp(store.project, 'q1').ligacoes?.eletroduto_saida).toMatchObject({ componenteId: 'q2', ligacaoId: 'eletroduto' });
    expect(Object.keys(store.project.sistemasMep ?? {}).length).toBeGreaterThanOrEqual(3);
  });
});
