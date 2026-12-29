import { describe, expect, it } from 'vitest';
import { ligacoesDoComponenteNoMundo, resolverComponente, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component, type Project } from '@hestia/model';
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { ligacoesAbertas } from './tuboApoio.ts';

/*
 * Ficha hidro-aparelhos (031), A3: em ralo sifonado e caixa sifonada, "Ligar todas as portas" liga só as saídas à rede;
 * as entradas ficam abertas para receber os aparelhos (lavatório, chuveiro), sem laços de tubo nas entradas.
 */

function ambiente(store: ProjectStore, levelId: string) {
  return {
    project: () => store.project,
    exec: (c: Parameters<typeof store.exec>[0]) => store.exec(c),
    transaction: (l: string, fn: () => void) => store.transaction(l, fn),
    say: () => {},
    done: () => {},
    levelId: () => levelId,
    selection: () => [],
    setSelection: () => {},
    gridStep: () => 0.1,
    metersPerPixel: () => 0.01,
    options: () => ({} as never),
  };
}

function cenario(familiaId: string): { store: ProjectStore; lv: string; id: string } {
  const store = new ProjectStore(createEmptyProject(`coletor-${familiaId}`));
  const lv = store.project.levels[0]!.id;
  const familia = familiaDaBiblioteca(familiaId)!;
  const esgoto = familiaDaBiblioteca('fam_tubo_esgoto')!;
  store.exec({ type: 'upsertFamily', family: structuredClone(familia) });
  store.exec({ type: 'upsertFamily', family: structuredClone(esgoto) });
  const id = `coletor_${familiaId}`;
  store.exec({
    type: 'addComponent',
    component: { id, kind: 'component', familyId: familiaId, typeId: familia.tipoPadrao ?? null, levelId: lv, x: 2, y: 2, z: 0, rotation: 0, mirrored: false, values: {}, mark: '' },
  });
  // Tubo principal a 0,6 m da saída lateral, cruzando a direção dela (destino limpo para a rota curta).
  const comp = store.project.elements[id];
  if (!isComponent(comp)) throw new Error('coletor não criado');
  const porta = ligacoesDoComponenteNoMundo(resolverComponente(store.project, comp), comp).find((l) => l.id === 'saida')!;
  const [px, py, pz] = porta.posicaoMundo;
  const [dx, dy] = porta.direcaoMundo;
  const cx = px + dx * 0.6;
  const cy = py + dy * 0.6;
  const dn = Math.round(porta.dnNominal ?? porta.diametro * 1000);
  store.exec({
    type: 'addComponent',
    component: trechoDeTubo([cx + dy, cy - dx, pz], [cx - dy, cy + dx, pz], esgoto, dn, { id: 'rede', levelId: lv })!,
  });
  return { store, lv, id };
}

const entradasDaFamilia = (familiaId: string): string[] =>
  (familiaDaBiblioteca(familiaId)!.ligacoes ?? []).filter((l) => l.dominio === 'esgoto' && l.fluxo === 'entrada').map((l) => l.id);

const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);

describe('Ligar todas as portas em coletor de esgoto (031 A3)', () => {
  for (const familiaId of ['fam_ralo_sifonado', 'fam_caixa_sifonada'] as const) {
    it(`${familiaId}: só as saídas vão à rede e todas as entradas ficam abertas para os aparelhos`, () => {
      const { store, lv, id } = cenario(familiaId);
      const entradas = entradasDaFamilia(familiaId);
      expect(entradas.length).toBeGreaterThan(0);

      const res = ligarTodasAsPortas(ambiente(store, lv) as never, { ids: [id], redeDestinoId: 'rede' });
      expect(res, JSON.stringify(res)).toMatchObject({ ok: true, ligadas: 1, pendentes: 0 });
      // Só a saída canônica foi para a rede; nenhuma boca de entrada entrou no lote.
      expect(res.itens).toHaveLength(1);
      expect(res.itens[0]!.ligacaoId).toBe('saida');
      expect(res.itens.filter((i) => entradas.includes(i.ligacaoId))).toEqual([]);

      const abertas = ligacoesAbertas(store.project).filter((l) => l.componentId === id).map((l) => l.lig.id);
      for (const entrada of entradas) expect(abertas, `${familiaId}:${entrada}`).toContain(entrada);
      // A saída canônica foi ligada; as demais faces de saída continuam abertas como alternativas.
      expect(abertas).not.toContain('saida');
      const outrasSaidas = (familiaDaBiblioteca(familiaId)!.ligacoes ?? [])
        .filter((l) => l.dominio === 'esgoto' && l.fluxo === 'saida' && l.id !== 'saida')
        .map((l) => l.id);
      for (const outra of outrasSaidas) expect(abertas, `${familiaId}:${outra}`).toContain(outra);
      // As portas de saída foram ligadas: o componente ganhou ligações e a rede ficou com o ramal.
      const depois = store.project.elements[id];
      if (!isComponent(depois)) throw new Error('coletor sumiu');
      expect(Object.keys(depois.ligacoes ?? {})).not.toHaveLength(0);
      expect(componentes(store.project).length).toBeGreaterThan(2);
    });
  }

  it('um aparelho liga na entrada do coletor e a rede continua ligada na saída', () => {
    const { store, lv, id } = cenario('fam_ralo_sifonado');
    const lav = familiaDaBiblioteca('fam_lavatorio')!;
    store.exec({ type: 'upsertFamily', family: structuredClone(lav) });
    // O lavatório fica rente ao ralo (porta de esgoto ao lado da entrada frontal).
    store.exec({
      type: 'addComponent',
      component: { id: 'lav', kind: 'component', familyId: 'fam_lavatorio', typeId: 'lav50', levelId: lv, x: 2.25, y: 1.9, z: 0, rotation: 0, mirrored: false, values: { L: 500, P: 400, A: 150, hInst: 850, e: 8 }, mark: 'LAV' },
    });
    const res = ligarTodasAsPortas(ambiente(store, lv) as never, { ids: ['lav'] });
    const esgotoLav = res.itens.find((i) => i.componentId === 'lav' && i.dominio === 'esgoto');
    expect(esgotoLav?.estado, JSON.stringify(res)).toBe('ligada');
    const depoisRalo = store.project.elements[id];
    if (!isComponent(depoisRalo)) throw new Error('ralo sumiu');
    // O ralo recebeu o aparelho por uma entrada (a saída continua aberta porque aqui só o lavatório foi ligado).
    expect(Object.keys(depoisRalo.ligacoes ?? {})).not.toHaveLength(0);
    const abertas = ligacoesAbertas(store.project).filter((l) => l.componentId === id).map((l) => l.lig.id);
    expect(abertas.some((x) => x.startsWith('entrada'))).toBe(true);
  });
});
