import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, ProjectStore, pontoNoMundo, type Component } from '@hestia/model';
import { caixaLocalDoComponente, facesDasParedes, retanguloNoMundo } from '@hestia/engine';
import { useUi } from '../../editor/state.ts';
import { t } from '../../editor/i18n.ts';
import {
  cancelarInsercaoBloco,
  confirmarInsercaoBloco,
  iniciarInsercaoBloco,
  moverInsercaoBloco,
} from './inserirBloco.ts';

/* D8: peça de parede em quina encosta em UMA face (a do lado clicado), recuada meia largura do canto; se o trecho entre
   as quinas for menor que a peça, avisa na barra de status (7 idiomas) e fica no ponto mais próximo válido. */

function cenarioQuina(larguraParede = 4): ProjectStore {
  const store = new ProjectStore(createEmptyProject('quina'));
  const levelId = store.project.levels[0]!.id;
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: store.project.defaults.wallTypeId, levelId, a: { x: 0, y: 0 }, b: { x: larguraParede, y: 0 } }) });
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: store.project.defaults.wallTypeId, levelId, a: { x: larguraParede, y: 0 }, b: { x: larguraParede, y: 3 } }) });
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w3', typeId: store.project.defaults.wallTypeId, levelId, a: { x: 0, y: 0 }, b: { x: 0, y: 3 } }) });
  return store;
}

describe('sirene (avisador sonoro) inserida na quina da parede', () => {
  beforeEach(() => {
    cancelarInsercaoBloco();
    useUi.setState({ view: 'plan', selection: [] });
  });

  it('na quina encosta numa face só, recuada metade da largura do canto (sem entrar na parede vizinha)', () => {
    const store = cenarioQuina();
    const levelId = store.project.levels[0]!.id;
    const faces = facesDasParedes(store.project, levelId);
    const sul = faces[0]!;
    const leste = faces.find((f) => Math.abs(f.a.x - f.b.x) < 1e-9 && f.a.x > 1 && f.a.x < 4) ?? faces[2]!;
    const cantoX = leste.a.x;
    useUi.setState({ levelId, selection: [], view: 'plan' });
    expect(iniciarInsercaoBloco('fam_inc_avisador_sonoro', 'clique', store)).toBe(true);
    const mov = moverInsercaoBloco(
      { x: 3.98, y: sul.a.y + 0.3 },
      { semEncaixe: false, pontoNaParede: { x: 3.98, y: sul.a.y } },
    )!;
    expect(mov.paredeSnap).toBe(0);
    expect(mov.rascunho.rotation).toBeCloseTo(Math.PI, 9);
    const caixa = mov.caixa;
    const largura = caixa.max[0] - caixa.min[0];
    const centro = pontoNoMundo(mov.rascunho, {
      x: (caixa.min[0] + caixa.max[0]) / 2,
      y: (caixa.min[1] + caixa.max[1]) / 2,
      z: 0,
    });
    // Recuo mínimo do canto = metade da largura da sirene.
    expect(cantoX - centro.x).toBeCloseTo(largura / 2, 6);
    // Todo o corpo fica do lado interno da face sul, sem atravessar a parede.
    const cantos = retanguloNoMundo(mov.rascunho, caixa);
    const maxX = Math.max(...cantos.map((c) => c.x));
    expect(maxX).toBeLessThanOrEqual(cantoX + 1e-6);
    const minY = Math.min(...cantos.map((c) => c.y));
    expect(minY).toBeGreaterThanOrEqual(sul.a.y - 1e-6);
    // A face escolhida é a do lado clicado (sul), não a leste.
    expect(mov.paredeSnap).toBe(0);

    // Confirmar mantém o recuo: o vínculo de parede guarda o CENTRO e não desloca a peça meia largura para a quina.
    const id = confirmarInsercaoBloco(false, store);
    expect(id).not.toBeNull();
    const salvo = store.project.elements[id!] as Component;
    expect(salvo.hospedeiro).toMatchObject({ tipo: 'parede', id: 'w1', lado: 'esquerda' });
    const caixaSalva = caixaLocalDoComponente(store.project, salvo)!;
    const centroSalvo = pontoNoMundo(salvo, {
      x: (caixaSalva.min[0] + caixaSalva.max[0]) / 2,
      y: (caixaSalva.min[1] + caixaSalva.max[1]) / 2,
      z: 0,
    });
    expect(cantoX - centroSalvo.x).toBeCloseTo((caixaSalva.max[0] - caixaSalva.min[0]) / 2, 6);
    const cantosSalvos = retanguloNoMundo(salvo, caixaSalva);
    expect(Math.max(...cantosSalvos.map((c) => c.x))).toBeLessThanOrEqual(cantoX + 1e-6);
    expect(Math.min(...cantosSalvos.map((c) => c.y))).toBeGreaterThanOrEqual(sul.a.y - 1e-6);
  });

  it('parede menor que a peça entre quinas: posiciona no ponto mais próximo e avisa nos 7 idiomas', () => {
    const store = cenarioQuina(0.05);
    const levelId = store.project.levels[0]!.id;
    const faces = facesDasParedes(store.project, levelId);
    const sul = faces[0]!;
    useUi.setState({ levelId, selection: [], view: 'plan' });
    expect(iniciarInsercaoBloco('fam_inc_avisador_sonoro', 'clique', store)).toBe(true);
    const mov = moverInsercaoBloco(
      { x: 0.025, y: sul.a.y + 0.3 },
      { semEncaixe: false, pontoNaParede: { x: 0.025, y: sul.a.y } },
    )!;
    expect(mov.paredeSnap).toBe(0);
    // Ponto mais próximo válido: centro do trecho da parede (0,025 m).
    const caixa = mov.caixa;
    const centro = pontoNoMundo(mov.rascunho, {
      x: (caixa.min[0] + caixa.max[0]) / 2,
      y: (caixa.min[1] + caixa.max[1]) / 2,
      z: 0,
    });
    expect(centro.x).toBeCloseTo(0.025, 6);
    const status = useUi.getState().status;
    expect(typeof status).toBe('string');
    expect(status).toBe(`Avisador sonoro: ${t('pt', 'm44_insercao_nao_cabe')}`);
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(t(lang, 'm44_insercao_nao_cabe').length, lang).toBeGreaterThan(10);
    }
    // Ao confirmar, o aviso continua na barra de status e a peça gravada fica no mesmo ponto válido.
    const id = confirmarInsercaoBloco(false, store);
    expect(id).not.toBeNull();
    const salvo = store.project.elements[id!] as Component;
    const caixaSalva = caixaLocalDoComponente(store.project, salvo)!;
    const centroSalvo = pontoNoMundo(salvo, {
      x: (caixaSalva.min[0] + caixaSalva.max[0]) / 2,
      y: (caixaSalva.min[1] + caixaSalva.max[1]) / 2,
      z: 0,
    });
    expect(centroSalvo.x).toBeCloseTo(0.025, 6);
    expect(useUi.getState().status).toContain(t('pt', 'm44_insercao_nao_cabe'));
  });
});
