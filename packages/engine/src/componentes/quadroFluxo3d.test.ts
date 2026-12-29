import { describe, expect, it } from 'vitest';
import {
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  familiaDaBiblioteca,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { resolverComponente } from './instancia.ts';
import { fluxoDoComponente3d } from './quadroFluxo3d.ts';

const IDS = [ID_QUADRO_ELETRICO, 'fam_tomada_2p_t', 'fam_caixa_4x2', 'fam_eletroduto_rigido'];
const comp = (id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});
function projeto(opcoes: { aberto?: boolean; mostrarFiacao?: boolean; comLigacao?: boolean } = {}): Project {
  const p = createEmptyProject('fluxo-3d');
  p.componentFamilies = Object.fromEntries(IDS.map((id) => [id, structuredClone(familiaDaBiblioteca(id)!) as Familia]));
  const mods: ModuloQuadro[] = [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'C1' }];
  const aberto = opcoes.aberto !== false;
  const qd = comp('qd', ID_QUADRO_ELETRICO, 0, 0, {
    typeId: 'dn20', modulos: mods,
    values: { modulosDIN: 12, mostrarInterior: aberto, anguloPorta: 0, anguloEspelho: 0, ...(opcoes.mostrarFiacao === false ? { mostrarFiacao: false } : {}) },
  });
  const cx = comp('cx', 'fam_caixa_4x2', 3, 0, { typeId: 'dn20' });
  const tom = comp('t1', 'fam_tomada_2p_t', 3, 0, { typeId: 'dn20', z: 2.2, caixaId: 'cx' });
  if (opcoes.comLigacao) {
    const tubo = comp('tub', 'fam_eletroduto_rigido', 1.5, 0, {
      typeId: 'dn20',
      ligacoes: {
        a: { componenteId: 'qd', ligacaoId: 'a' },
        b: { componenteId: 'cx', ligacaoId: 'c' },
      },
    });
    p.elements.tub = tubo;
    p.elements.qd = { ...qd, ligacoes: { a: { componenteId: 'tub', ligacaoId: 'a' } } };
    p.elements.cx = { ...cx, ligacoes: { c: { componenteId: 'tub', ligacaoId: 'b' } } };
  } else {
    p.elements.qd = qd;
    p.elements.cx = cx;
  }
  p.elements.t1 = tom;
  const circuito: CircuitoEletrico = { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 100 }] };
  p.circuitosEletricos = { C1: circuito };
  return p;
}

describe('fluxo dos circuitos no 3D do quadro', () => {
  it('só constrói cabos com o interior aberto e mostrarFiacao ligado', () => {
    const fechado = projeto({ aberto: false });
    const rf = resolverComponente(fechado, fechado.elements.qd as Component);
    expect((rf.corpos ?? []).some((c) => c.id.startsWith('qfluxo_'))).toBe(false);
    const semOpcao = projeto({ mostrarFiacao: false });
    const rs = resolverComponente(semOpcao, semOpcao.elements.qd as Component);
    expect((rs.corpos ?? []).some((c) => c.id.startsWith('qfluxo_'))).toBe(false);
  });

  it('desenha cabo colorido por fase/neutro/terra do borne até a entrada e o trajeto externo existente', () => {
    const p = projeto({ comLigacao: true });
    const r = resolverComponente(p, p.elements.qd as Component);
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    expect(corpos.find((c) => c.id === 'qfluxo_int_C1_fase')?.material).toBe('comp_terminal_fase_vermelho');
    expect(corpos.find((c) => c.id === 'qfluxo_int_C1_neutro')?.material).toBe('comp_fio_neutro_azul_claro');
    expect(corpos.find((c) => c.id === 'qfluxo_int_C1_terra')?.material).toBe('comp_fio_terra_verde_amarelo');
    expect(corpos.some((c) => c.id === 'qfluxo_ext_C1_fase')).toBe(true);
    expect(corpos.some((c) => c.id === 'qfluxo_ext_C1_neutro')).toBe(true);
    expect(corpos.some((c) => c.id === 'qfluxo_ext_C1_terra')).toBe(true);
    const f = fluxoDoComponente3d(p, p.elements.qd as Component);
    expect(f.corpos).toHaveLength(6);
    expect(f.corpos.every((c) => c.forma.tipo === 'malha' && c.detalhe3d?.includes('medio'))).toBe(true);
    expect(f.corpos.every((c) => c.forma.tipo === 'malha' && c.forma.posicoes.length > 0 && c.forma.indices.length > 0)).toBe(true);
  });

  it('sem ligação existente ainda desenha o cabo interno e não inventa o trajeto externo', () => {
    const p = projeto();
    const f = fluxoDoComponente3d(p, p.elements.qd as Component);
    expect(f.corpos.filter((c) => c.id.startsWith('qfluxo_int_C1_'))).toHaveLength(3);
    expect(f.corpos.filter((c) => c.id.startsWith('qfluxo_ext_C1_'))).toHaveLength(0);
  });
});
