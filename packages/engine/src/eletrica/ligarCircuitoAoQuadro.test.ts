import { createEmptyProject, familiaDaBiblioteca, makeLevel, type CircuitoEletrico, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { interruptoresSemLigacao } from './comandos.ts';
import { planejarLigacaoDeTodos, planejarLigacaoDoCircuito, resumoDaLigacao } from './ligarCircuitoAoQuadro.ts';

/*
 * Ligar circuito ao quadro (ficha M54): o plano é puro (não altera o projeto), compartilha a rede física entre circuitos e aponta
 * o que não tem caminho. Cena: quadro `qd` em (0, 0); caixas `cx1` em (5, 0) e `cx2` em (10, 0), cada uma com uma tomada dentro.
 */

const IDS = ['fam_quadro_distribuicao_eletrico', 'fam_eletroduto_rigido', 'fam_caixa_4x4', 'fam_tomada_2p_t'];
const FAMILIAS: Familia[] = IDS.map((id) => structuredClone(familiaDaBiblioteca(id)!));

const comp = (id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x, y, z: 1, rotation: 0, mirrored: false, mark: id, ...extra,
});

function circuito(id: string, pontos: string[], extra: Partial<CircuitoEletrico> = {}): CircuitoEletrico {
  return { id, nome: id, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: pontos.map((componenteId) => ({ componenteId, potenciaVA: 100 })), ...extra };
}

function projeto(elementos: Component[], circuitos: CircuitoEletrico[], extra: Partial<Project> = {}): Project {
  return {
    ...createEmptyProject('t'),
    componentFamilies: Object.fromEntries(FAMILIAS.map((f) => [f.id, f])),
    elements: Object.fromEntries(elementos.map((e) => [e.id, e])),
    circuitosEletricos: Object.fromEntries(circuitos.map((c) => [c.id, c])),
    ...extra,
  };
}

const qd = comp('qd', 'fam_quadro_distribuicao_eletrico', 0, 0);
const cx1 = comp('cx1', 'fam_caixa_4x4', 5, 0);
const cx2 = comp('cx2', 'fam_caixa_4x4', 10, 0);
const tom1 = comp('tom1', 'fam_tomada_2p_t', 5, 0, { caixaId: 'cx1' });
const tom2 = comp('tom2', 'fam_tomada_2p_t', 10, 0, { caixaId: 'cx2' });

describe('M54: planejar a ligação de um circuito', () => {
  it('o ponto dentro de uma caixa gera um trecho da caixa ao quadro; o projeto não muda', () => {
    const p = projeto([qd, cx1, tom1], [circuito('C1', ['tom1'])]);
    const antes = JSON.stringify(p);
    const plano = planejarLigacaoDoCircuito(p, 'C1');
    expect(plano.rotas).toHaveLength(1);
    expect(plano.rotas[0]).toMatchObject({ circuitoId: 'C1' });
    expect(plano.rotas[0]!.de.componentId).toBe('cx1');
    expect(plano.rotas[0]!.para.componentId).toBe('qd');
    expect(plano.rotas[0]!.distanciaM).toBeGreaterThan(4);
    expect(plano.semLigacao).toEqual([]);
    expect(JSON.stringify(p)).toBe(antes);
  });

  it('DN do alimentador e cota da laje vêm das notas', () => {
    const p0 = projeto([qd, cx1, tom1], [circuito('C1', ['tom1'])]);
    const p = { ...p0, levels: [p0.levels[0]!] }; // o projeto vazio já tem um pavimento acima
    const plano = planejarLigacaoDoCircuito(p, 'C1');
    expect(plano.cotaM).toBeCloseTo(p.levels[0]!.elevation + p.defaults.wallHeight - 0.1, 6);
    expect(plano.dn).toBe(20);
    const q = { ...p, levels: [...p.levels, makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })], notasProjeto: { 'eletroduto.descontoLaje': { valor: 200 } } };
    expect(planejarLigacaoDoCircuito(q, 'C1').cotaM).toBeCloseTo(2.8, 6);
  });

  it('o ponto que já alcança o quadro por eletroduto não ganha trecho', () => {
    const t1 = comp('t1', 'fam_eletroduto_rigido', 2, 0, { typeId: 'dn20', values: { L: 3000 }, ligacoes: { a: { componenteId: 'qd', ligacaoId: 'a' }, b: { componenteId: 'cx1', ligacaoId: 'a' } } });
    const qdL = { ...qd, ligacoes: { a: { componenteId: 't1', ligacaoId: 'a' } } };
    const cx1L = { ...cx1, ligacoes: { a: { componenteId: 't1', ligacaoId: 'b' } } };
    const p = projeto([qdL, cx1L, tom1, t1], [circuito('C1', ['tom1'])]);
    const plano = planejarLigacaoDoCircuito(p, 'C1');
    expect(plano.rotas).toEqual([]);
    expect(plano.jaLigados).toEqual(['tom1']);
    expect(resumoDaLigacao(p, plano)).toBe('C1: já ligado');
  });

  it('sem quadro, o ponto fica sem ligação com o motivo', () => {
    const p = projeto([cx1, tom1], [circuito('C1', ['tom1'], { quadroId: undefined })]);
    const plano = planejarLigacaoDoCircuito(p, 'C1');
    expect(plano.semLigacao).toEqual([{ circuitoId: 'C1', componenteId: 'tom1', motivo: 'sem_quadro' }]);
    expect(resumoDaLigacao(p, plano)).toBe('C1: sem caminho (sem quadro)');
  });

  it('ponto em outro pavimento fica sem ligação', () => {
    const p = projeto([qd, { ...cx1, levelId: 'lv_1' }, { ...tom1, levelId: 'lv_1' }], [circuito('C1', ['tom1'])], {});
    const plano = planejarLigacaoDoCircuito(p, 'C1');
    expect(plano.semLigacao[0]?.motivo).toBe('nivel_diferente');
    expect(plano.rotas).toEqual([]);
  });

  it('circuito inexistente lança', () => {
    expect(() => planejarLigacaoDoCircuito(projeto([qd], []), 'nada')).toThrow(/inexistente/);
  });

  it('nada é planejado sem a ação: projeto sem circuitos devolve lista vazia', () => {
    expect(planejarLigacaoDeTodos(projeto([qd, cx1, tom1], []))).toEqual([]);
  });
});

describe('M54: ligar todos compartilha o caminho', () => {
  it('o segundo circuito parte para a caixa já ligada, e não para o quadro', () => {
    const p = projeto([qd, cx1, cx2, tom1, tom2], [circuito('C1', ['tom1']), circuito('C2', ['tom2'])]);
    const planos = planejarLigacaoDeTodos(p);
    expect(planos.map((x) => x.circuitoId)).toEqual(['C1', 'C2']);
    expect(planos[0]!.rotas[0]!.para.componentId).toBe('qd');
    expect(planos[1]!.rotas).toHaveLength(1);
    expect(planos[1]!.rotas[0]!.de.componentId).toBe('cx2');
    expect(planos[1]!.rotas[0]!.para.componentId).toBe('cx1');
  });

  it('dois circuitos com pontos na mesma caixa geram um só trecho', () => {
    const tom3 = comp('tom3', 'fam_tomada_2p_t', 5, 0, { caixaId: 'cx1' });
    const p = projeto([qd, cx1, tom1, tom3], [circuito('C1', ['tom1']), circuito('C2', ['tom3'])]);
    const planos = planejarLigacaoDeTodos(p);
    expect(planos.reduce((n, x) => n + x.rotas.length, 0)).toBe(1);
    expect(planos[1]!.jaLigados).toEqual(['tom3']);
  });

  it('a mesma porta do quadro não é usada duas vezes', () => {
    const cx3 = comp('cx3', 'fam_caixa_4x4', 0, 6);
    const tom3 = comp('tom3', 'fam_tomada_2p_t', 0, 6, { caixaId: 'cx3' });
    const p = projeto([qd, cx1, cx3, tom1, tom3], [circuito('C1', ['tom1']), circuito('C2', ['tom3'])]);
    const usadas = planejarLigacaoDeTodos(p).flatMap((x) => x.rotas.map((r) => `${r.para.componentId}.${r.para.ligacaoId}`));
    expect(new Set(usadas).size).toBe(usadas.length);
  });
});

describe('interruptor das luminárias e eletrodutos paralelos', () => {
  const cx3 = comp('cx3', 'fam_caixa_4x4', 3, 2);
  const lamp = comp('luz', 'fam_tomada_2p_t', 5, 0, { caixaId: 'cx1' });
  const chave = comp('chave', 'fam_tomada_2p_t', 3, 2, { caixaId: 'cx3' });
  const comando = { k1: { id: 'k1', interruptorId: 'chave', luminariaIds: ['luz'], tipo: 'simples' as const } };

  it('o interruptor das luminárias do circuito ganha trecho e, antes dele, é apontado como solto', () => {
    const p = projeto([qd, cx1, cx3, lamp, chave], [circuito('C1', ['luz'])], { comandosEletricos: comando });
    expect(interruptoresSemLigacao(p)).toEqual([{ codigo: 'interruptor_sem_eletroduto', elementId: 'chave' }]);
    const plano = planejarLigacaoDoCircuito(p, 'C1');
    expect(plano.rotas.map((r) => r.de.componentId).sort()).toEqual(['cx1', 'cx3']);
  });

  it('circuito de outro grupo ganha a própria rede a partir do quadro, sem repetir porta', () => {
    const elementos = [qd, cx1, cx2, tom1, tom2];
    const p = projeto(elementos, [circuito('C1', ['tom1']), circuito('C2', ['tom2'])]);
    expect(planejarLigacaoDeTodos(p)[1]!.rotas[0]!.para.componentId).toBe('cx1');
    const [a, b] = planejarLigacaoDeTodos(p, { grupoDoCircuito: (id) => id });
    expect(b!.rotas[0]!.para.componentId).toBe('qd');
    expect(b!.rotas[0]!.para.ligacaoId).not.toBe(a!.rotas[0]!.para.ligacaoId);
  });
});
