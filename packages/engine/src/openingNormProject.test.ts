import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Opening, type Project } from '@hestia/model';
import { openingNormProjectIssues } from './openingNormProject.ts';

interface Caso {
  ambiente: string;
  largura?: number;
  /** Uso declarado no projeto; ausente = não declarado. */
  uso?: 'residencial' | 'publico';
  /** Outros ambientes do projeto, só pelo nome. */
  outros?: readonly string[];
}

/** Um ambiente fechado de 3 x 3 m com uma porta na parede de baixo. */
function projeto({ ambiente, largura = 0.7, uso, outros = [] }: Caso): Project {
  const base = createEmptyProject();
  base.openingTypes.ot_teste = { ...base.openingTypes.ot_p90!, id: 'ot_teste', width: largura };
  if (uso) {
    base.perfisNorma = { pn_casa: { id: 'pn_casa', name: 'Casa', pais: 'XX', limites: {}, fontes: {}, verificado: false, uso } };
    base.settings.normaGuardaCorpoId = 'pn_casa';
  }
  const s = new ProjectStore(base);
  const cantos = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }];
  cantos.forEach((a, i) => {
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a, b: cantos[(i + 1) % 4]! }) });
  });
  s.exec({ type: 'addRoom', room: { id: 'r1', kind: 'room', levelId: 'lv_0', name: ambiente, number: '1', point: { x: 1.5, y: 1.5 } } });
  // Ambientes fora do circuito: valem só para dizer o que o projeto tem.
  outros.forEach((name, i) => {
    s.exec({ type: 'addRoom', room: { id: `ro${i}`, kind: 'room', levelId: 'lv_0', name, number: `${i + 2}`, point: { x: 10 + i, y: 10 } } });
  });
  const porta: Opening = { id: 'o1', kind: 'door', typeId: 'ot_teste', hostId: 'w0', offset: 1.5, flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
  s.exec({ type: 'addOpening', opening: porta });
  return s.project;
}

const avisos = (c: Caso): string[] => openingNormProjectIssues(projeto(c)).map((i) => i.message);

const MIN_GERAL = 'o mínimo usado é 0,8 x 2,1 m';
const DICA = 'Se for residência, declare o uso do projeto.';
const CASA = ['Quarto 1 (Suíte)', 'Sala e Cozinha'];

describe('mínimo de largura da porta conforme o ambiente e o uso', () => {
  it('uso residencial declarado, banheiro de 0,70 m: sem aviso', () => {
    expect(avisos({ ambiente: 'Banheiro Suíte', uso: 'residencial' })).toEqual([]);
  });
  it('banheiro residencial de 0,65 m: aviso, sem a dica', () => {
    const [aviso] = avisos({ ambiente: 'Banheiro', largura: 0.65, uso: 'residencial' });
    expect(aviso).toContain('o mínimo usado é 0,7 x 2,1 m');
    expect(aviso).not.toContain(DICA);
  });
  it('sem uso declarado, com quarto e cozinha: sem aviso', () => {
    expect(avisos({ ambiente: 'Banheiro', outros: CASA })).toEqual([]);
    expect(avisos({ ambiente: 'Banheiro', outros: ['Suíte', 'Cozinha'] })).toEqual([]);
  });
  it('sem uso declarado, só quartos: aviso com a dica', () => {
    const [aviso] = avisos({ ambiente: 'Banheiro', outros: ['Quarto 1', 'Quarto 2'] });
    expect(aviso).toContain(MIN_GERAL);
    expect(aviso).toContain(DICA);
  });
  it('outro uso declarado, mesmo com quarto e cozinha: aviso sem a dica', () => {
    const [aviso] = avisos({ ambiente: 'Banheiro', uso: 'publico', outros: CASA });
    expect(aviso).toContain(MIN_GERAL);
    expect(aviso).not.toContain(DICA);
  });
  it('banheiro acessível de 0,70 m: aviso, mesmo em residência', () => {
    expect(avisos({ ambiente: 'Banheiro acessível', uso: 'residencial' })[0]).toContain(MIN_GERAL);
    expect(avisos({ ambiente: 'Banheiro acessível', outros: CASA })[0]).not.toContain(DICA);
  });
  it('quarto de 0,70 m: aviso', () => {
    expect(avisos({ ambiente: 'Quarto', outros: ['Cozinha'] })[0]).toContain(MIN_GERAL);
  });
  it('a mensagem e a dica saem no idioma pedido', () => {
    expect(openingNormProjectIssues(projeto({ ambiente: 'Banheiro' }), 'en')[0]!.message).toContain('the minimum used is 0.8 x 2.1 m. If this is a home, declare the project use.');
  });
});
