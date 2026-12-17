import { aplicarKit, ligacaoNoMundo, planejarKit, posicaoDaPontaNaBolsa, posicionarConexao, resolverComponente, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, KITS, makeRoom, makeWall, ProjectStore, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { trocarDnDaPeca } from './trocaPecaAplicar.ts';
import type { AmbienteTroca } from './trocaBitolaAplicar.ts';

/*
 * Desempenho das três ações da vistoria hidro 029 (G6): aplicar kit, "Ligar todas as portas" e trocar o DN de uma peça
 * respondem em menos de 300 ms. Aquece a resolução das famílias (primeira chamada compila/JIT) e mede a MENOR de três
 * execuções em projetos novos, como nos outros testes de tempo do repositório.
 */

const LIMITE_MS = 300;

function ambienteDeTool(store: ProjectStore) {
  return {
    project: () => store.project,
    exec: (c: Parameters<typeof store.exec>[0]) => store.exec(c),
    transaction: (l: string, fn: () => void) => store.transaction(l, fn),
    say: () => {},
    done: () => {},
    levelId: () => 'lv_0',
    selection: () => [],
    setSelection: () => {},
    gridStep: () => 0.1,
    metersPerPixel: () => 0.01,
    options: () => ({} as never),
  };
}

function casaLimpa(id: string): ProjectStore {
  const store = new ProjectStore(createEmptyProject(id));
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 2.4 }, { x: 2.4, y: 2.4 }, { x: 2.4, y: 0 }];
  pts.forEach((a, i) =>
    store.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: pts[(i + 1) % 4]!, locationLine: 'finishInterior' }) }),
  );
  store.exec({ type: 'addRoom', room: makeRoom({ id: 'r', levelId: 'lv_0', name: 'Banho', number: '1', point: { x: 1.2, y: 1.2 } }) });
  return store;
}

function prumada(store: ProjectStore, familyId: string, typeId: string, x: number, y: number, id: string): void {
  const fam = familiaDaBiblioteca(familyId)!;
  store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  const tipo = fam.tipos.find((t) => t.id === typeId);
  store.exec({
    type: 'addComponent',
    component: { id: `pr_${id}`, kind: 'component', familyId, typeId, levelId: 'lv_0', x, y, z: 0, rotation: 0, mirrored: false, values: { ...(tipo?.valores ?? {}) }, mark: '' },
  });
}

function aparelho(store: ProjectStore, familiaId: string, x: number, y: number): void {
  const fam = familiaDaBiblioteca(familiaId)!;
  const tipo = fam.tipos.find((t) => t.id === fam.tipoPadrao)!;
  store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  store.exec({
    type: 'addComponent',
    component: { id: `ap_${familiaId}`, kind: 'component', familyId: familiaId, typeId: fam.tipoPadrao ?? null, levelId: 'lv_0', x, y, z: 0, rotation: Math.PI, mirrored: false, values: { ...tipo.valores }, mark: '' },
  });
}

/** Banheiro de 2,4 × 2,4 com os três aparelhos do kit e uma prumada de água fria para cada (o caso medido na vistoria). */
function banheiroComTresAparelhos(id: string): ProjectStore {
  const store = casaLimpa(id);
  prumada(store, 'fam_prumada_af', 'dn25', 0.7, 0.6, 'vaso');
  prumada(store, 'fam_prumada_af', 'dn25', 0.8, 1, 'lav');
  prumada(store, 'fam_prumada_af', 'dn25', 1.77, 0.6, 'chu');
  aparelho(store, 'fam_vaso_sanitario', 1.06, 0.72);
  aparelho(store, 'fam_lavatorio', 0.42, 0.9);
  aparelho(store, 'fam_chuveiro_misturador', 1.95, 0.75);
  return store;
}

const menorMs = (vezes: number, fn: () => void): number => {
  let menor = Infinity;
  for (let i = 0; i < vezes; i++) {
    const t = performance.now();
    fn();
    menor = Math.min(menor, performance.now() - t);
  }
  return menor;
};

describe('desempenho das ações da vistoria (menos de 300 ms)', () => {
  it('aplicar o kit do banheiro social', () => {
    const kit = KITS.find((k) => k.id === 'kit_banho_social')!;
    // Aquecimento: primeira resolução das famílias e do planejamento.
    aplicarKit(casaLimpa('aquecimento-kit'), kit, 'r');
    const ms = menorMs(3, () => {
      const store = casaLimpa('desempenho-kit');
      planejarKit(store.project, kit, 'r');
      aplicarKit(store, kit, 'r');
    });
    console.log(`aplicar kit: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(LIMITE_MS);
  }, 120_000);

  it('Ligar todas as portas dos três aparelhos', () => {
    ligarTodasAsPortas(ambienteDeTool(banheiroComTresAparelhos('aquecimento-ligar')) as never, {});
    let ligadas = 0;
    const ms = menorMs(3, () => {
      const store = banheiroComTresAparelhos('desempenho-ligar');
      const r = ligarTodasAsPortas(ambienteDeTool(store) as never, {});
      ligadas = r.ligadas;
    });
    console.log(`ligar todas: ${ms.toFixed(1)} ms`);
    expect(ligadas).toBe(3);
    expect(ms).toBeLessThan(LIMITE_MS);
  }, 120_000);

  it('trocar o DN de uma peça em linha (registro com os dois tubos)', () => {
    const montar = (id: string): { store: ProjectStore; env: AmbienteTroca } => {
      const store = new ProjectStore(createEmptyProject(id));
      const fReg = familiaDaBiblioteca('fam_agua_fria_registro_gaveta')!;
      const fTubo = familiaDaBiblioteca('fam_pvc_soldavel_tubo_corte')!;
      for (const f of [fReg, fTubo]) store.exec({ type: 'upsertFamily', family: structuredClone(f) });
      const centro: [number, number, number] = [2, 1, 1];
      const dirA: [number, number, number] = [-1, 0, 0];
      const dirB: [number, number, number] = [1, 0, 0];
      const pos = posicionarConexao(fReg, centro, { tipo: 'luva', familiaId: fReg.id, direcoes: [dirA, dirB], diametros: [20, 20] })!;
      store.exec({
        type: 'addComponent',
        component: { id: 'reg', kind: 'component', familyId: fReg.id, typeId: null, levelId: 'lv_0', x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, mark: 'REG-1', values: pos.values },
      });
      const peca = store.project.elements.reg as Component;
      const portas = (resolverComponente(store.project, peca).ligacoes ?? []).map((l) => ligacaoNoMundo(l, peca));
      const alvo = (porta: string): [number, number, number] => {
        const p = portas.find((l) => l.id === porta)!;
        return p.encaixe?.tipo === 'bolsa' && p.encaixe.profundidade > 0 ? posicaoDaPontaNaBolsa(p) : p.posicaoMundo;
      };
      const tA = trechoDeTubo([0, 1, 1], alvo(pos.ligacoes[0]!), fTubo, 20, { id: 't0', levelId: 'lv_0' })!;
      const tB = trechoDeTubo(alvo(pos.ligacoes[1]!), [4, 1, 1], fTubo, 20, { id: 't1', levelId: 'lv_0' })!;
      store.exec({ type: 'addComponent', component: { ...tA, typeId: null } });
      store.exec({ type: 'addComponent', component: { ...tB, typeId: null } });
      store.exec({ type: 'connectComponents', a: 'reg', ligacaoA: pos.ligacoes[0]!, b: 't0', ligacaoB: fTubo.ligacoes![1]!.id });
      store.exec({ type: 'connectComponents', a: 'reg', ligacaoA: pos.ligacoes[1]!, b: 't1', ligacaoB: fTubo.ligacoes![0]!.id });
      return { store, env: { project: () => store.project, exec: (c) => store.exec(c), transaction: (l, fn) => store.transaction(l, fn) } };
    };
    const aquecimento = montar('aquecimento-dn');
    expect(trocarDnDaPeca(aquecimento.env, 'reg', 25).ok).toBe(true);
    let ok = false;
    const ms = menorMs(3, () => {
      const { env } = montar('desempenho-dn');
      ok = trocarDnDaPeca(env, 'reg', 25).ok;
    });
    console.log(`trocar DN: ${ms.toFixed(1)} ms`);
    expect(ok).toBe(true);
    expect(ms).toBeLessThan(LIMITE_MS);
  }, 120_000);
});
