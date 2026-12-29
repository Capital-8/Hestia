import { dadosPlacaDoComponente, familiaDaBiblioteca, modoPadraoDaPlaca, ambientePlaca, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { casaDeTresComodos } from '../preventivo/fixturePreventivo.ts';
import { sugerirPlacas } from '../preventivo/placasSugeridas.ts';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';

/*
 * Padrão do modo da face: a placa de SAÍDA e a de acionador nascem com a palavra (`figura_texto`); a seta de rota de fuga, só com a figura.
 * Projeto salvo antes do campo `modo` não muda: sem o campo, a placa desenha `figura`, como antes.
 */

const SAIDA = 'fam_inc_placa_saida';

function projetoComFamilias(): Project {
  const p = structuredClone(casaDeTresComodos().project);
  p.componentFamilies = {
    ...(p.componentFamilies ?? {}),
    [SAIDA]: familiaDaBiblioteca(SAIDA)!,
    fam_inc_placa_seta: familiaDaBiblioteca('fam_inc_placa_seta')!,
  };
  return p;
}

function placaEm(familyId: string, values: Record<string, unknown>): Component {
  return {
    id: 'pl1', kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '',
    values: values as Component['values'],
  } as Component;
}

/** Vértices gerados pelos corpos da placa: mais vértices = mais desenho (a palavra acrescenta o texto). */
function vertices(p: Project, c: Component): number {
  return malhaDosCorpos(resolverComponente(p, c).corpos ?? []).solidas.positions.length;
}

describe('padrão do modo da face das placas', () => {
  it('saída e acionador nascem com figura e texto; seta, extintor e hidrante, só com a figura', () => {
    expect(modoPadraoDaPlaca(familiaDaBiblioteca(SAIDA))).toBe('figura_texto');
    expect(modoPadraoDaPlaca(familiaDaBiblioteca('fam_inc_placa_seta'))).toBe('figura');
    expect(modoPadraoDaPlaca(familiaDaBiblioteca('fam_inc_placa_extintor'))).toBe('figura');
    expect(modoPadraoDaPlaca(familiaDaBiblioteca('fam_inc_placa_hidrante'))).toBe('figura');
    expect(modoPadraoDaPlaca(familiaDaBiblioteca('fam_inc_placa_alarme'))).toBe('figura_texto');
  });

  it('placa de saída recém-sugerida grava figura e texto e desenha a palavra', () => {
    const s = casaDeTresComodos();
    s.exec({ type: 'addOpening', opening: { id: 'saida', kind: 'door', typeId: 'ot_p90', hostId: 'ext_0', offset: 4, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    s.exec({ type: 'addRotaFuga', rota: { id: 'rf1', nivelId: 'lv_0', nome: 'Rota 1', pontos: [[4000, 4000], [0, 4000]], saidaId: 'saida' } });
    const sugestao = sugerirPlacas(s.project, 'rf1').find((x) => x.familiaId === SAIDA)!;
    expect(sugestao.modo).toBe('figura_texto');

    const p = projetoComFamilias();
    const nova = placaEm(SAIDA, { modo: sugestao.modo, conteudo: sugestao.conteudo, L: sugestao.L, A: sugestao.A, montagem: sugestao.montagem, hInst: sugestao.hInstMm });
    const dados = dadosPlacaDoComponente(p, nova)!;
    expect(dados.modo).toBe('figura_texto');
    expect(dados.texto.length).toBeGreaterThan(0);
    const figura = placaEm(SAIDA, { ...nova.values, modo: 'figura' });
    expect(vertices(p, nova)).toBeGreaterThan(vertices(p, figura));
  });

  it('placa de saída antiga, sem o campo modo, desenha como antes (figura)', () => {
    const p = projetoComFamilias();
    const antiga = placaEm(SAIDA, { conteudo: 'saida_direita', L: 300, A: 150, montagem: 'parede', hInst: 1800 });
    const figura = placaEm(SAIDA, { conteudo: 'saida_direita', L: 300, A: 150, montagem: 'parede', hInst: 1800, modo: 'figura' });

    expect(resolverComponente(p, antiga).env.modo).toBe('figura');
    expect(ambientePlaca(familiaDaBiblioteca(SAIDA)!, null, antiga.values as Record<string, never>).modo).toBe('figura');
    expect(dadosPlacaDoComponente(p, antiga)!.modo).toBe('figura');
    expect(dadosPlacaDoComponente(p, antiga)!.texto).toBe(dadosPlacaDoComponente(p, figura)!.texto);
    expect(vertices(p, antiga)).toBe(vertices(p, figura));
  });

  it('o modo gravado na instância vence o padrão, e o do tipo vence o ausente na instância', () => {
    const p = projetoComFamilias();
    const familia = structuredClone(p.componentFamilies![SAIDA]!);
    const tipo = familia.tipos[0]!;
    tipo.valores = { ...tipo.valores, modo: 'texto' };
    p.componentFamilies![SAIDA] = familia;
    expect(resolverComponente(p, placaEm(SAIDA, { conteudo: 'saida_direita' })).env.modo).toBe('texto');
    expect(resolverComponente(p, placaEm(SAIDA, { conteudo: 'saida_direita', modo: 'figura_texto' })).env.modo).toBe('figura_texto');
  });
});
