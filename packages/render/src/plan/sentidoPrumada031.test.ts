import { describe, expect, it } from 'vitest';
import { ligacoesDoComponenteNoMundo, resolverComponente, trechoDeTubo } from '@hestia/engine';
import { applyCommand, createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { sentidoDaPrumada } from './planPrumada.ts';

/* O "sobe/desce" vem da rede (ramal × peça), nunca do sentido em que o trecho foi desenhado. */

function cena(dominio: 'agua' | 'esgoto', zPeca: number, zRede: number, invertido: boolean): 'sobe' | 'desce' {
  const p: Project = createEmptyProject('sentido');
  const lv = p.levels[0]!.id;
  const famTubo = dominio === 'agua' ? 'fam_tubo_agua_fria' : 'fam_pvc_esgoto_tubo_corte';
  for (const id of [famTubo, 'fam_lavatorio']) applyCommand(p, { type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(id)!) });
  const f = p.componentFamilies!['fam_lavatorio']!;
  const lav: Component = { id: 'peca', kind: 'component', familyId: f.id, typeId: f.tipoPadrao ?? null, levelId: lv, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'P', values: { ...f.tipos[0]!.valores } };
  const [de, ate] = invertido ? [zRede, zPeca] : [zPeca, zRede];
  const dn = dominio === 'agua' ? 25 : 40;
  const tubo = trechoDeTubo([1, 1, de], [1, 1, ate], p.componentFamilies![famTubo]!, dn, { id: 'vertical', levelId: lv })!;
  const ramal = trechoDeTubo([1, 1, zRede], [3, 1, zRede], p.componentFamilies![famTubo]!, dn, { id: 'ramal', levelId: lv })!;
  const portas = ligacoesDoComponenteNoMundo(resolverComponente(p, tubo), tubo);
  const naPeca = portas.reduce((a, b) => (Math.abs(a.posicaoMundo[2] - zPeca) <= Math.abs(b.posicaoMundo[2] - zPeca) ? a : b));
  const naRede = portas.find((l) => l.id !== naPeca.id)!;
  const porta = ligacoesDoComponenteNoMundo(resolverComponente(p, lav), lav).find((l) => l.dominio === (dominio === 'agua' ? 'agua_fria' : 'esgoto'))!.id;
  p.elements['peca'] = { ...lav, ligacoes: { [porta]: { componenteId: 'vertical', ligacaoId: naPeca.id } } } as Component;
  p.elements['vertical'] = { ...tubo, order: 2, ligacoes: { [naPeca.id]: { componenteId: 'peca', ligacaoId: porta }, [naRede.id]: { componenteId: 'ramal', ligacaoId: 'a' } } } as Component;
  p.elements['ramal'] = { ...ramal, order: 3, ligacoes: { a: { componenteId: 'vertical', ligacaoId: naRede.id } } } as Component;
  return sentidoDaPrumada(p, p.elements['vertical'] as Component);
}

function projetoCom(familias: string[]): Project {
  const p = createEmptyProject('sentido');
  for (const id of familias) applyCommand(p, { type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(id)!) });
  return p;
}

const portasDe = (p: Project, c: Component) => ligacoesDoComponenteNoMundo(resolverComponente(p, c), c);

/** Um só trecho vertical; com `comRamal`, a ponta em `de` está ligada a um ramal e a outra fica solta. */
function solto(famTubo: string, dn: number, de: number, ate: number, invertido: boolean, comRamal = false): 'sobe' | 'desce' {
  const p = projetoCom([famTubo]);
  const lv = p.levels[0]!.id;
  const [a, b] = invertido ? [ate, de] : [de, ate];
  const tubo = trechoDeTubo([1, 1, a], [1, 1, b], p.componentFamilies![famTubo]!, dn, { id: 'vertical', levelId: lv })!;
  p.elements['vertical'] = tubo;
  if (comRamal) {
    const ramal = trechoDeTubo([1, 1, de], [3, 1, de], p.componentFamilies![famTubo]!, dn, { id: 'ramal', levelId: lv })!;
    const noRamal = portasDe(p, tubo).find((l) => Math.abs(l.posicaoMundo[2] - de) < 1e-3)!.id;
    p.elements['vertical'] = { ...tubo, ligacoes: { [noRamal]: { componenteId: 'ramal', ligacaoId: 'a' } } };
    p.elements['ramal'] = { ...ramal, ligacoes: { a: { componenteId: 'vertical', ligacaoId: noRamal } } };
  }
  return sentidoDaPrumada(p, p.elements['vertical'] as Component);
}

/** Trecho vertical entre o aquecedor (em `zAquecedor`) e a ducha (em `zDucha`): um aparelho de cada lado. */
function quente(zAquecedor: number, zDucha: number, invertido: boolean): 'sobe' | 'desce' {
  const p = projetoCom(['fam_tubo_aq', 'fam_aquecedor_gas_passagem', 'fam_ducha_teto']);
  const lv = p.levels[0]!.id;
  const [a, b] = invertido ? [zDucha, zAquecedor] : [zAquecedor, zDucha];
  const tubo = trechoDeTubo([1, 1, a], [1, 1, b], p.componentFamilies!['fam_tubo_aq']!, 22, { id: 'vertical', levelId: lv })!;
  const ligacoes: Record<string, { componenteId: string; ligacaoId: string }> = {};
  for (const [id, familyId, z, fluxo] of [['aq', 'fam_aquecedor_gas_passagem', zAquecedor, 'saida'], ['du', 'fam_ducha_teto', zDucha, 'entrada']] as const) {
    const f = p.componentFamilies![familyId]!;
    const peca: Component = { id, kind: 'component', familyId, typeId: f.tipoPadrao ?? null, levelId: lv, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, values: { ...f.tipos[0]!.valores } };
    const porta = portasDe(p, peca).find((l) => l.dominio === 'agua_quente')!;
    const noTubo = portasDe(p, tubo).find((l) => Math.abs(l.posicaoMundo[2] - z) < 1e-3)!.id;
    expect(porta.fluxo === 'saida').toBe(fluxo === 'saida');
    p.elements[id] = { ...peca, ligacoes: { [porta.id]: { componenteId: 'vertical', ligacaoId: noTubo } } };
    ligacoes[noTubo] = { componenteId: id, ligacaoId: porta.id };
  }
  p.elements['vertical'] = { ...tubo, ligacoes };
  return sentidoDaPrumada(p, p.elements['vertical'] as Component);
}

describe('sentido da prumada', () => {
  it.each([false, true])('pela rede, com o tubo desenhado ao contrário = %s', (invertido) => {
    expect(cena('agua', 0.2, 0.6, invertido), 'vaso abaixo do ramal').toBe('desce');
    expect(cena('agua', 2.1, 0.6, invertido), 'chuveiro acima do ramal').toBe('sobe');
    expect(cena('esgoto', 0.5, -0.35, invertido), 'esgoto do lavatório').toBe('desce');
  });

  it.each([false, true])('com uma ponta solta: esgoto desce, ventilação sobe e a água segue o ponto (tubo ao contrário = %s)', (invertido) => {
    // Sobra do ramal até um ponto sem aparelho: a ponta solta é o ponto. Esgoto desce por gravidade mesmo assim.
    expect(solto('fam_tubo_agua_fria', 25, 0.6, 0.2, invertido, true)).toBe('desce');
    expect(solto('fam_tubo_agua_fria', 25, 0.6, 2.1, invertido, true)).toBe('sobe');
    expect(solto('fam_pvc_esgoto_tubo_corte', 40, -0.35, 0.5, invertido, true)).toBe('desce');
    expect(solto('fam_tubo_vent', 50, -0.35, 2.8, invertido, true)).toBe('sobe');
  });

  it.each([false, true])('trecho sem nenhuma ligação segue o piso do nível (tubo ao contrário = %s)', (invertido) => {
    expect(solto('fam_pvc_esgoto_tubo_corte', 40, 0, 3.6, invertido)).toBe('sobe');
    expect(solto('fam_pvc_esgoto_tubo_corte', 40, -0.6, 0, invertido)).toBe('desce');
  });

  it.each([false, true])('o aquecedor é origem da água quente, não ponto atendido (tubo ao contrário = %s)', (invertido) => {
    expect(quente(1.2, 2.1, invertido)).toBe('sobe');
    expect(quente(1.2, 0.4, invertido)).toBe('desce');
  });
});

