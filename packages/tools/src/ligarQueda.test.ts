import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, type Component } from '@hestia/model';
import { comQuedaPrimeiro, sobeContraOFluxo } from './ligarQueda.ts';
import { planejarLigacao, type AlternativaLigacao } from './ligarRota.ts';
import { makeEnv } from './testEnv.ts';
import { ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';

/** Vaso no piso e caixa sifonada na cota `z` (−0,60 m: tampa no nível do piso, como na obra). */
function cena(z: number) {
  const { store } = makeEnv();
  for (const [id, familyId, x, y, cota] of [['vaso', 'fam_vaso_sanitario', 1, 4.3, 0], ['caixa', 'fam_caixa_sifonada', 1.9, 3.3, z]] as const) {
    const f = familiaDaBiblioteca(familyId)!;
    store.exec({ type: 'upsertFamily', family: structuredClone(f) });
    const t = f.tipos.find((q) => q.id === f.tipoPadrao) ?? f.tipos[0]!;
    store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId, typeId: t.id, levelId: 'lv_0', order: 0, x, y, z: cota, rotation: 0, mirrored: false, values: { ...t.valores }, mark: id } as Component });
  }
  const p = store.project;
  const porta = (componentId: string, ligacaoId: string): LigacaoAberta => ligacoesAbertas(p).find((l) => l.componentId === componentId && l.lig.id === ligacaoId)!;
  const origem = porta('vaso', 'esgoto');
  const alvo = porta('caixa', 'entrada_tras');
  return { p, origem, alvo, alternativas: planejarLigacao(p, origem, { tipo: 'porta', alvo }) };
}

describe('queda do esgoto na ligação', () => {
  it('caixa apoiada sobre o piso: a entrada fica acima da saída e todo caminho avisa', () => {
    const { p, origem, alvo, alternativas } = cena(0);
    expect(alternativas.length).toBeGreaterThan(0);
    expect(alternativas.every((a) => sobeContraOFluxo(p, origem, alvo, a))).toBe(true);
  });

  it('caixa enterrada: a alternativa escolhida desce até ela, sem descer mais e voltar a subir', () => {
    const { p, origem, alvo, alternativas } = cena(-0.6);
    const [escolhida] = comQuedaPrimeiro(p, origem, alvo, [...alternativas].reverse());
    expect(sobeContraOFluxo(p, origem, alvo, escolhida!)).toBe(false);
    for (const f of escolhida!.fantasmas) expect(f.b[2]).toBeLessThanOrEqual(f.a[2] + 0.005);
  });

  it('água fria não recebe o aviso, mesmo com o destino mais alto', () => {
    const { p, origem, alvo } = cena(0);
    const agua = (l: LigacaoAberta): LigacaoAberta => ({ ...l, lig: { ...l.lig, dominio: 'agua_fria' } });
    const sobe = { fantasmas: [{ dn: 25, a: [0, 0, 0], b: [1, 0, 1] }] } as unknown as AlternativaLigacao;
    expect(sobeContraOFluxo(p, agua(origem), agua(alvo), sobe)).toBe(false);
    expect(sobeContraOFluxo(p, origem, alvo, sobe)).toBe(true);
  });
});
