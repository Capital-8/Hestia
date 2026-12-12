import { describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, isComponent, type Familia } from '@hestia/model';
import { extremosDoTubo } from '@hestia/tools';
import { ligacaoPuxavel } from './ligacao3dSelecao.ts';

/*
 * T-traço: a seta da ponta livre de um trecho de tubo no 3D inicia a polilinha. O painel de propriedades continua sem
 * a alça do trecho (comportamento antigo), então a permissão é explícita.
 */

const FAMILIA = 'fam_krona_soldavel_tubo_corte';

function projetoComTubo() {
  const store = new ProjectStore(createEmptyProject('t'));
  const fam = structuredClone(familiaDaBiblioteca(FAMILIA) as Familia);
  store.exec({ type: 'upsertFamily', family: fam });
  const c = trechoDeTubo([0, 0, 0], [2, 0, 0], fam, 50, { id: 'tubo1', levelId: 'lv_0' });
  store.exec({ type: 'addComponent', component: c! });
  return store;
}

function ponta(store: ProjectStore): string {
  const tubo = store.project.elements['tubo1'];
  if (!isComponent(tubo)) throw new Error('tubo de teste ausente');
  return extremosDoTubo(store.project, tubo)!.idB;
}

describe('seta de continuação do tubo no 3D', () => {
  it('a ponta livre do trecho só é puxável no 3D quando a continuação é permitida', () => {
    const store = projetoComTubo();
    const idB = ponta(store);
    expect(ligacaoPuxavel(store.project, ['tubo1'], 'tubo1', idB)).toBe(false);
    expect(ligacaoPuxavel(store.project, ['tubo1'], 'tubo1', idB, true)).toBe(true);
  });

  it('sem o trecho selecionado a seta não inicia o traçado', () => {
    const store = projetoComTubo();
    expect(ligacaoPuxavel(store.project, [], 'tubo1', ponta(store), true)).toBe(false);
  });
});
