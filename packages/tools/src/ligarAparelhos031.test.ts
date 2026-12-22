import { describe, expect, it } from 'vitest';
import { diagnosticarRede, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Project } from '@hestia/model';
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { ligacoesAbertas } from './tuboApoio.ts';

/*
 * Ficha hidro-aparelhos (031): "Ligar todas as portas" liga o vaso e os demais aparelhos a um tubo próximo compatível,
 * criando o ramal com as peças (tê, joelhos, redução, trechos). Painel da conferência: vaso a 0,6 m de um tubo de esgoto
 * DN 50, sem tubo de água fria → esgoto ligado, água pendente com o motivo certo (e não "a família do tubo não tem DN 20").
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

function projetoComVaso(): { store: ProjectStore; lv: string } {
  const store = new ProjectStore(createEmptyProject('hidro-aparelhos-031'));
  const lv = store.project.levels[0]!.id;
  const fVaso = familiaDaBiblioteca('fam_vaso_sanitario')!;
  const fEsg = familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!;
  const fAf = familiaDaBiblioteca('fam_pvc_soldavel_tubo_corte')!;
  for (const f of [fVaso, fEsg, fAf]) store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  store.exec({
    type: 'addComponent',
    component: { id: 'vs1', kind: 'component', familyId: 'fam_vaso_sanitario', typeId: 'vaso360', levelId: lv, x: 6, y: -5.6, z: 0, rotation: 0, mirrored: false, values: { L: 360, P: 700, A: 400, hB: 200 }, mark: 'VS-1' },
  });
  return { store, lv };
}

const errosDeRede = (p: Project): string[] =>
  diagnosticarRede(p)
    .filter((d) => ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo))
    .map((d) => `${d.codigo}:${d.motivo ?? ''}`);

describe('Ligar todas as portas: aparelhos sanitários (031)', () => {
  it('liga o vaso ao tubo de esgoto próximo (DN 50) criando o ramal com peças, e explica a água fria pendente', () => {
    const { store, lv } = projetoComVaso();
    const fEsg = familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!;
    store.exec({ type: 'addComponent', component: trechoDeTubo([5, -5, 0], [7, -5, 0], fEsg, 50, { id: 'rede_esg', levelId: lv })! });
    const antes = new Set(Object.keys(store.project.elements));
    const snapAntes = JSON.stringify(store.project);

    const res = ligarTodasAsPortas(ambiente(store, lv) as never, { ids: ['vs1'] });

    expect(res, JSON.stringify(res)).toMatchObject({ ligadas: 1, pendentes: 1 });
    const esgoto = res.itens.find((i) => i.dominio === 'esgoto')!;
    const agua = res.itens.find((i) => i.dominio === 'agua_fria')!;
    expect(esgoto.estado, JSON.stringify(esgoto)).toBe('ligada');
    expect(agua.estado).toBe('pendente');
    expect(String(agua.motivo)).toContain('agua_fria');
    expect(String(agua.motivo)).not.toContain('não tem as duas pontas');

    // Porta de esgoto do vaso fechada e ramal novo com as peças do tipo (tê, curvas e trechos).
    const abertasVaso = ligacoesAbertas(store.project).filter((l) => l.componentId === 'vs1' && l.lig.dominio === 'esgoto');
    expect(abertasVaso).toEqual([]);
    const novos = Object.values(store.project.elements).filter(isComponent).filter((c) => !antes.has(c.id));
    const familiasNovas = new Set(novos.map((c) => c.familyId));
    expect(familiasNovas.has('fam_pvc_esgoto_te')).toBe(true);
    expect(novos.some((c) => /joelho|reducao/i.test(c.familyId))).toBe(true);
    expect(novos.filter((c) => c.familyId === 'fam_pvc_esgoto_tubo_corte').length).toBeGreaterThanOrEqual(2);
    expect(errosDeRede(store.project)).toEqual([]);

    store.undo();
    expect(JSON.stringify(store.project)).toBe(snapAntes);
  });

  it('com os dois sistemas liga esgoto e água fria do vaso a um tubo próximo de cada sistema, sem pendências', () => {
    const { store, lv } = projetoComVaso();
    const fEsg = familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!;
    const fAf = familiaDaBiblioteca('fam_pvc_soldavel_tubo_corte')!;
    store.exec({ type: 'addComponent', component: trechoDeTubo([5, -5, 0], [7, -5, 0], fEsg, 50, { id: 'rede_esg', levelId: lv })! });
    // Ponto de água do vaso em (6.054; -4.9; 0.2); tubo de água fria próximo, cruzando a planta do ramal de esgoto.
    store.exec({ type: 'addComponent', component: trechoDeTubo([5, -4.7, 0.2], [7, -4.7, 0.2], fAf, 25, { id: 'rede_af', levelId: lv })! });

    const res = ligarTodasAsPortas(ambiente(store, lv) as never, { ids: ['vs1'] });

    expect(res, JSON.stringify(res)).toMatchObject({ ligadas: 2, pendentes: 0 });
    expect(res.itens.every((i) => i.estado === 'ligada')).toBe(true);
    const abertas = ligacoesAbertas(store.project).filter((l) => l.componentId === 'vs1');
    expect(abertas).toEqual([]);
    const familias = new Set(Object.values(store.project.elements).filter(isComponent).map((c) => c.familyId));
    expect(familias.has('fam_pvc_esgoto_te')).toBe(true);
    expect([...familias].some((id) => /soldavel_(te|joelho|luva)/i.test(id))).toBe(true);
    expect(errosDeRede(store.project)).toEqual([]);
    const dominios = new Set(Object.values(store.project.sistemasMep ?? {}).map((s) => s.dominio));
    expect(dominios.has('esgoto')).toBe(true);
    expect(dominios.has('agua_fria')).toBe(true);
  });

  it('leva o lavatório e o chuveiro com misturador aos tubos próximos de cada sistema', () => {
    const lv = 'lv_0';
    const fLav = familiaDaBiblioteca('fam_lavatorio')!;
    const fChu = familiaDaBiblioteca('fam_chuveiro_misturador')!;
    const fEsg = familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!;
    const fAf = familiaDaBiblioteca('fam_pvc_soldavel_tubo_corte')!;
    const fPrAf = familiaDaBiblioteca('fam_prumada_af')!;
    const fPrAq = familiaDaBiblioteca('fam_prumada_aq')!;

    // Lavatório (esgoto DN 40 e água fria DN 20) perto de tubos de esgoto DN 50 e de água fria DN 25.
    const lavStore = new ProjectStore(createEmptyProject('hidro-aparelhos-031-lav'));
    for (const f of [fLav, fEsg, fAf]) lavStore.exec({ type: 'upsertFamily', family: structuredClone(f) });
    lavStore.exec({
      type: 'addComponent',
      component: { id: 'lav', kind: 'component', familyId: fLav.id, typeId: fLav.tipoPadrao ?? null, levelId: lv, x: 2, y: 1.2, z: 0, rotation: 0, mirrored: false, values: { L: 500, P: 400, A: 150, hInst: 850, e: 8 }, mark: 'LAV' },
    });
    lavStore.exec({ type: 'addComponent', component: trechoDeTubo([1, 1.7, 0], [4, 1.7, 0], fEsg, 50, { id: 'rede_esg', levelId: lv })! });
    lavStore.exec({ type: 'addComponent', component: trechoDeTubo([1, 1.8, 0.6], [4, 1.8, 0.6], fAf, 25, { id: 'rede_af', levelId: lv })! });
    const resLav = ligarTodasAsPortas(ambiente(lavStore, lv) as never, { ids: ['lav'] });
    expect(resLav, JSON.stringify(resLav)).toMatchObject({ ligadas: 2, pendentes: 0 });
    expect(ligacoesAbertas(lavStore.project).filter((l) => l.componentId === 'lav')).toEqual([]);
    expect(errosDeRede(lavStore.project)).toEqual([]);

    // Chuveiro com misturador (água fria DN 20 e água quente DN 22) nas prumadas do mesmo sistema.
    const chuStore = new ProjectStore(createEmptyProject('hidro-aparelhos-031-chu'));
    for (const f of [fChu, fPrAf, fPrAq]) chuStore.exec({ type: 'upsertFamily', family: structuredClone(f) });
    chuStore.exec({
      type: 'addComponent',
      component: { id: 'chu', kind: 'component', familyId: fChu.id, typeId: fChu.tipoPadrao ?? null, levelId: lv, x: 1.95, y: 0.75, z: 0, rotation: Math.PI, mirrored: false, values: { L: 160, P: 300, A: 30, hInst: 2100 }, mark: 'CHU' },
    });
    const pr = (familyId: string, typeId: string, x: number, y: number, id: string): void => {
      chuStore.exec({ type: 'addComponent', component: { id: `pr_${id}`, kind: 'component', familyId, typeId, levelId: lv, x, y, z: 0, rotation: 0, mirrored: false, values: { DN: Number(typeId.replace('dn', '')), L: Number(typeId.replace('dn', '')), P: Number(typeId.replace('dn', '')), A: 1000 }, mark: '' } });
    };
    pr('fam_prumada_af', 'dn25', 1.77, 0.6, 'af');
    pr('fam_prumada_aq', 'dn22', 2.1, 0.5, 'aq');
    const resChu = ligarTodasAsPortas(ambiente(chuStore, lv) as never, { ids: ['chu'] });
    expect(resChu, JSON.stringify(resChu)).toMatchObject({ ligadas: 2, pendentes: 0 });
    expect(ligacoesAbertas(chuStore.project).filter((l) => l.componentId === 'chu')).toEqual([]);
    expect(errosDeRede(chuStore.project)).toEqual([]);
  });

  it('quando não há tubo do sistema, fica pendente com o motivo do domínio pedido', () => {
    const { store, lv } = projetoComVaso();
    const fAf = familiaDaBiblioteca('fam_pvc_soldavel_tubo_corte')!;
    // Só há tubo de água fria perto: o esgoto não pode ser ligado a ele nem acusar família sem pinos de DN 20.
    store.exec({ type: 'addComponent', component: trechoDeTubo([5, -4.7, 0.2], [7, -4.7, 0.2], fAf, 25, { id: 'rede_af', levelId: lv })! });
    const res = ligarTodasAsPortas(ambiente(store, lv) as never, { ids: ['vs1'] });
    expect(res, JSON.stringify(res)).toMatchObject({ ligadas: 1, pendentes: 1 });
    const esg = res.itens.find((i) => i.dominio === 'esgoto')!;
    expect(esg.estado).toBe('pendente');
    expect(String(esg.motivo)).toContain('esgoto');
    expect(String(esg.motivo)).not.toContain('fundir sistemas');
    expect(errosDeRede(store.project)).toEqual([]);
  });
});
