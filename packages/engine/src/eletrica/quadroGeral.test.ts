import { capacidadeAlimentacaoDoQuadro, correnteGeralDoQuadro, createEmptyProject, escolherGeralAutomatico, familiaDaBiblioteca, gerarAutoMontagem, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { montarDiagramaUnifilar } from './diagramaUnifilar.ts';
import { montarQuadroDeCargas } from './quadroDeCargas.ts';

/* O geral sugerido nunca fica abaixo da corrente mostrada no quadro de cargas; cabo pequeno demais vira aviso. */

const TABELA = [6, 10, 16, 20, 25, 32, 40, 50, 63];

/** Dois quadros, cada um com um circuito de 127 V por potência dada; `secao` é a do cabo de alimentação declarado. */
function cena(potencias: readonly [number[], number[]], secao?: number): Project {
  const p = createEmptyProject('geral');
  const familia = structuredClone(familiaDaBiblioteca('fam_quadro_distribuicao_eletrico')!);
  const tomada = structuredClone(familiaDaBiblioteca('fam_tomada_2p_t')!);
  p.componentFamilies = { [familia.id]: familia, [tomada.id]: tomada };
  p.circuitosEletricos = {};
  p.quadrosEletricos = {};
  for (const [q, vas] of potencias.entries()) {
    const id = `qd${q}`;
    p.elements[id] = {
      id, kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: q, x: q, y: 0, z: 0, rotation: 0, mirrored: false, mark: id,
      ...(secao === undefined ? {} : { ligacoesQuadro: [{ id: `l${q}`, origem: 'entrada_geral', destino: 'borne_entrada_m1', tipo: 'fase', secaoMm2: secao }] }),
    } as Component;
    p.quadrosEletricos[id] = { id, nome: id };
    for (const [i, va] of vas.entries()) {
      const c = `c${q}_${i}`;
      p.elements[`p${c}`] = { id: `p${c}`, kind: 'component', familyId: tomada.id, typeId: null, levelId: 'lv_0', order: 9, x: i, y: 1, z: 0, rotation: 0, mirrored: false, mark: c } as Component;
      p.circuitosEletricos[c] = { id: c, nome: c, tipo: 'tomadas_uso_especifico', quadroId: id, tensao: 127, cor: '#d9480f', pontos: [{ componenteId: `p${c}`, potenciaVA: va }] };
    }
  }
  return p;
}

const corrente = (p: Project, id: string): number =>
  correnteGeralDoQuadro(montarQuadroDeCargas(p, id).linhas.map((l) => ({ tensao: l.tensao, potenciaVA: l.potenciaVA })));

describe('geral do quadro', () => {
  it('nos dois quadros o geral sugerido atende a corrente mostrada, no diagrama e na montagem', () => {
    // 64,4 A no segundo quadro: acima do fim da tabela do projeto (63 A).
    const p = cena([[2000, 1500], [8180]]);
    expect(corrente(p, 'qd1')).toBeGreaterThan(63);
    for (const id of ['qd0', 'qd1']) {
      const geral = montarDiagramaUnifilar(p, id).alimentacao.disjuntorGeralA!;
      expect(geral, id).toBeGreaterThanOrEqual(corrente(p, id));
      expect(gerarAutoMontagem(p, id).modulos[0]!.corrente, id).toBe(geral);
    }
    expect(montarDiagramaUnifilar(p, 'qd1').alimentacao.disjuntorGeralA).toBe(80);
  });

  it('na fronteira: corrente igual ao valor fica nele, um pouco acima sobe', () => {
    expect(escolherGeralAutomatico({}, 63, null, true, TABELA).corrente).toBe(63);
    expect(escolherGeralAutomatico({}, 63.01, null, true, TABELA).corrente).toBe(80);
    expect(escolherGeralAutomatico({}, 57, 57, true, TABELA)).toMatchObject({ corrente: 63, caboInsuficienteA: 57 });
    expect(escolherGeralAutomatico({}, 50, 57, true, TABELA)).toEqual({ tipo: 'GERAL', corrente: 50 });
  });

  it('cabo declarado que não comporta a carga vira aviso, sem baixar o geral', () => {
    const p = cena([[2000], [8180]], 6);
    const cabo = capacidadeAlimentacaoDoQuadro(p, p.elements.qd1 as Component)!;
    expect(cabo).toBeLessThan(corrente(p, 'qd1'));
    const a = montarDiagramaUnifilar(p, 'qd1').alimentacao;
    expect(a.disjuntorGeralA!).toBeGreaterThanOrEqual(corrente(p, 'qd1'));
    expect(a.caboInsuficienteA).toBe(cabo);
    expect(a.avisos.join(' ')).toContain('cabo de alimentação');
    expect(gerarAutoMontagem(p, 'qd1').avisos.join(' ')).toContain('cabo de alimentação');
    expect(montarDiagramaUnifilar(p, 'qd0').alimentacao.caboInsuficienteA).toBeUndefined();
  });
});
