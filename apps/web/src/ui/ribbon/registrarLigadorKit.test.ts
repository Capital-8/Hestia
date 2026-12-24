import { trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeRoom, makeWall, ProjectStore, type Kit } from '@hestia/model';
import { afterEach, describe, expect, it } from 'vitest';
import { aplicarKitNoAmbiente, definirLigadorDeRede, temLigadorDeRede } from './kitAmbiente.ts';
import { registrarLigadorDeRedePadrao } from './registrarLigadorKit.ts';

/*
 * Ficha M45: registro padrão do ligador de rede via M13 (`ligarTodasAsPortas`).
 */

const KIT: Kit = {
  id: 'kit_m45_ligar',
  nome: 'Kit M45 de teste',
  ambiente: 'banho',
  larguraMinMm: 1500,
  profundidadeMinMm: 1800,
  itens: [
    { familiaId: 'fam_vaso_sanitario', ancora: 'parede_fundo', deslocamentoMm: [700, 0], rotacaoRelativa: 0 },
    { familiaId: 'fam_lavatorio', ancora: 'parede_lateral', deslocamentoMm: [500, 0], rotacaoRelativa: 0 },
  ],
};

function lojaComRede() {
  const s = new ProjectStore(createEmptyProject('m45-ligador'));
  const lv = s.project.levels[0]!.id;
  const fEsg = familiaDaBiblioteca('fam_tubo_esgoto')!;
  const fAf = familiaDaBiblioteca('fam_tubo_agua_fria')!;
  for (const f of [fEsg, fAf]) s.exec({ type: 'upsertFamily', family: structuredClone(f) });
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 2.4 }, { x: 2.2, y: 2.4 }, { x: 2.2, y: 0 }];
  pts.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: lv, a, b: pts[(i + 1) % 4]!, locationLine: 'finishInterior' }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: lv, name: 'Banho', number: '1', point: { x: 1.1, y: 1.2 } }) });
  // O coletor de esgoto corre sob o piso: por gravidade, o aparelho nunca sobe até a rede.
  s.exec({ type: 'addComponent', component: trechoDeTubo([0.2, 0.2, -0.35], [2.0, 0.2, -0.35], fEsg, 100, { id: 'rede_esg', levelId: lv })! });
  s.exec({ type: 'addComponent', component: trechoDeTubo([0.2, 0.2, 0.6], [2.0, 0.2, 0.6], fAf, 25, { id: 'rede_af', levelId: lv })! });
  return s;
}

afterEach(() => definirLigadorDeRede(null));

describe('M45: ligador padrão de rede no kit de ambiente', () => {
  it('registrarLigadorDeRedePadrao habilita temLigadorDeRede e conecta aparelhos do kit à rede existente via M13', () => {
    expect(temLigadorDeRede()).toBe(false);
    registrarLigadorDeRedePadrao();
    expect(temLigadorDeRede()).toBe(true);

    const s = lojaComRede();
    const tubosAntes = Object.values(s.project.elements).filter((e) => isComponent(e) && /tubo/.test(e.familyId)).length;
    const r = aplicarKitNoAmbiente(s, KIT, 'r1', {}, true);
    expect(r.criados).toHaveLength(2);

    const tubosDepois = Object.values(s.project.elements).filter((e) => isComponent(e) && /tubo/.test(e.familyId)).length;
    expect(tubosDepois).toBeGreaterThan(tubosAntes);
    const vaso = s.project.elements[r.criados[0]!];
    expect(isComponent(vaso) && Object.keys(vaso.ligacoes ?? {}).length).toBeGreaterThanOrEqual(1);
  });
});

