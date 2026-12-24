import { describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, validateProject, type Component, type Familia, type Id, type Project } from '@hestia/model';
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import type { ToolEnv } from './types.ts';

/*
 * Rejulgamento hidrossanitário (julg-hidro-031, RELATORIO-2): G1 (vaso nunca descarrega em ralo nem sobe por gravidade) e
 * G4 (lavatório e tanque ligam às entradas do ralo; a porta pendente diz o motivo). O chuveiro não tem saída de esgoto:
 * a água cai no piso e quem coleta é o ralo do box.
 */

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const CLARO = 1e-4;

function ambiente(store: ProjectStore, levelId: Id): ToolEnv {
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
  } as ToolEnv;
}

function familia(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function aparelho(store: ProjectStore, levelId: Id, id: string, familyId: string, x: number, y: number, values?: Record<string, number>, typeId?: string): Component {
  const f = store.project.componentFamilies![familyId]!;
  const tipo = typeId ?? f.tipoPadrao ?? null;
  const valores = { ...(f.tipos.find((t) => t.id === tipo)?.valores ?? {}), ...(values ?? {}) };
  const c: Component = { id, kind: 'component', familyId, typeId: tipo, levelId, order: 1, x, y, z: 0, rotation: 0, mirrored: false, values: valores as never, mark: id };
  store.exec({ type: 'addComponent', component: c });
  return c;
}

function cenario(comColetor = true): { store: ProjectStore; lv: Id } {
  const store = new ProjectStore(createEmptyProject('reprovados-hidro-031'));
  const lv = store.project.levels[0]!.id;
  for (const id of ['fam_vaso_sanitario', 'fam_lavatorio', 'fam_chuveiro_eletrico', 'fam_pia_cozinha', 'fam_tanque_lavar', 'fam_ralo_sifonado', ESGOTO]) {
    store.exec({ type: 'upsertFamily', family: familia(id) });
  }
  aparelho(store, lv, 'vs1', 'fam_vaso_sanitario', 0.6, 2.728, { L: 360, P: 700, A: 400, hB: 200 }, 'vaso360');
  aparelho(store, lv, 'lav1', 'fam_lavatorio', 1.6, 3.008);
  aparelho(store, lv, 'chu1', 'fam_chuveiro_eletrico', 2.7, 3.108);
  aparelho(store, lv, 'pia1', 'fam_pia_cozinha', 4.0, 2.858);
  aparelho(store, lv, 'tan1', 'fam_tanque_lavar', 5.3, 2.858);
  aparelho(store, lv, 'ralo1', 'fam_ralo_sifonado', 2.3, 2.2, { DN: 50, L: 100, P: 100, A: 300 }, 'dn50');
  if (comColetor) {
    const tubo = trechoDeTubo([0.3, 1.3, -0.35], [7.5, 1.3, -0.35], { id: ESGOTO }, 100, { id: 'coletor', levelId: lv });
    if (!tubo) throw new Error('sem coletor');
    store.exec({ type: 'addComponent', component: tubo });
  }
  return { store, lv };
}

/** Componentes do domínio esgoto alcançados a partir de `inicio` pelas ligações gravadas. */
function alcanca(p: Project, inicio: Id, bloqueia: ReadonlySet<Id> = new Set()): Set<Id> {
  const vistos = new Set<Id>([inicio]);
  const fila: Id[] = [inicio];
  for (let i = 0; i < fila.length; i++) {
    const c = p.elements[fila[i]!];
    if (!isComponent(c)) continue;
    for (const cx of Object.values(c.ligacoes ?? {})) {
      if (vistos.has(cx.componenteId) || bloqueia.has(cx.componenteId)) continue;
      vistos.add(cx.componenteId);
      fila.push(cx.componenteId);
    }
  }
  return vistos;
}

function ligacoesDe(p: Project, id: Id): string[] {
  const c = p.elements[id];
  return isComponent(c) ? Object.keys(c.ligacoes ?? {}) : [];
}

describe('reprovados hidro 031: ligar todas as portas', () => {
  it('G1: o vaso liga ao coletor descendo (nunca ao ralo sifonado, nunca subindo)', () => {
    const { store, lv } = cenario();
    const antes = new Set(Object.keys(store.project.elements));
    const res = ligarTodasAsPortas(ambiente(store, lv), { ids: ['vs1', 'lav1', 'chu1', 'pia1', 'tan1', 'ralo1'] });
    const vaso = res.itens.find((i) => i.componentId === 'vs1' && i.ligacaoId === 'esgoto');
    expect(vaso?.estado, JSON.stringify(res)).toBe('ligada');

    const p = store.project;
    // Removendo o ralo do grafo, o esgoto do vaso continua chegando ao coletor: ele não passa pelo ralo.
    const semRalo = alcanca(p, 'vs1', new Set(['ralo1']));
    expect(semRalo.has('coletor'), 'o esgoto do vaso tem de chegar ao coletor').toBe(true);
    const vizinhosDoRalo = new Set<Id>();
    const ralo = p.elements['ralo1'];
    if (isComponent(ralo)) for (const cx of Object.values(ralo.ligacoes ?? {})) vizinhosDoRalo.add(cx.componenteId);
    expect(vizinhosDoRalo.has('vs1'), 'o vaso não pode ligar direto no ralo sifonado').toBe(false);
    // Só o ramal novo do vaso (até encostar na rede existente): nenhum trecho pode subir acima da cota da origem (0).
    const bloqueiaRede = new Set([...antes].filter((id) => id !== 'vs1'));
    const visitados = new Set<Id>(['vs1']);
    const fila: Id[] = ['vs1'];
    const noRamo: Id[] = [];
    for (let i = 0; i < fila.length; i++) {
      const c = p.elements[fila[i]!];
      if (!isComponent(c)) continue;
      for (const cx of Object.values(c.ligacoes ?? {})) {
        const nid = cx.componenteId;
        if (visitados.has(nid)) continue;
        const nc = p.elements[nid];
        if (!isComponent(nc)) continue;
        const encostaAntigo = Object.values(nc.ligacoes ?? {}).some((v) => bloqueiaRede.has(v.componenteId));
        if (encostaAntigo) continue;
        visitados.add(nid);
        fila.push(nid);
        noRamo.push(nid);
      }
    }
    for (const id of noRamo) {
      if (!isComponent(p.elements[id]) || p.elements[id]!.familyId !== ESGOTO) continue;
      const ext = extremosDoTubo(p, p.elements[id] as Component);
      if (!ext) continue;
      expect(Math.max(ext.a[2], ext.b[2]), `trecho ${id} do vaso não pode subir`).toBeLessThanOrEqual(CLARO);
    }
    // Os aparelhos de esgoto vão às entradas do ralo (lavatório e tanque).
    for (const id of ['lav1', 'tan1']) {
      expect(res.itens.find((i) => i.componentId === id && i.dominio === 'esgoto')?.estado, `${id}: ${JSON.stringify(res.itens)}`).toBe('ligada');
    }
    expect(ligacoesDe(p, 'ralo1').filter((id) => id.startsWith('entrada')).length).toBeGreaterThanOrEqual(2);
    const novos = Object.keys(p.elements).filter((id) => !antes.has(id));
    expect(novos.length).toBeGreaterThan(0);
  });

  it('G1: sem coletor alcançável o vaso fica pendente com aviso e nada sobe até o ralo', () => {
    const { store, lv } = cenario(false);
    const snap = JSON.stringify(store.project);
    const res = ligarTodasAsPortas(ambiente(store, lv), { ids: ['vs1'] });
    const vaso = res.itens.find((i) => i.componentId === 'vs1' && i.ligacaoId === 'esgoto');
    expect(vaso?.estado, JSON.stringify(res)).toBe('pendente');
    expect(vaso?.motivo ?? '').toMatch(/ralo|sifonad|subir|gravidade/i);
    expect(JSON.stringify(store.project)).toBe(snap);
    expect(ligacoesDe(store.project, 'vs1')).toEqual([]);
    expect(ligacoesDe(store.project, 'ralo1')).toEqual([]);
  });

  it('G4: com só o ralo no pavimento, lavatório e tanque vão às entradas e o ralo explica a saída pendente', () => {
    const { store, lv } = cenario(false);
    const res = ligarTodasAsPortas(ambiente(store, lv), { ids: ['lav1', 'tan1', 'ralo1'] });
    for (const id of ['lav1', 'tan1']) {
      expect(res.itens.find((i) => i.componentId === id && i.dominio === 'esgoto')?.estado, `${id}: ${JSON.stringify(res.itens)}`).toBe('ligada');
    }
    const entradas = ligacoesDe(store.project, 'ralo1').filter((id) => id.startsWith('entrada'));
    expect(entradas).toHaveLength(2);
    // Entrada DN 40 do ralo DN 50 ligada com tubo DN 40 não é erro de DN.
    expect(validateProject(store.project).filter((i) => i.severity === 'error')).toEqual([]);
    // Chuveiro não tem porta de esgoto: não conta como pendente nem como ligada.
    const semChuveiro = ligarTodasAsPortas(ambiente(store, lv), { ids: ['chu1'] });
    expect(semChuveiro.itens.filter((i) => i.dominio === 'esgoto')).toEqual([]);
    const raloSaida = res.itens.find((i) => i.componentId === 'ralo1' && i.ligacaoId === 'saida');
    expect(raloSaida?.estado, JSON.stringify(res)).toBe('pendente');
    expect(raloSaida?.motivo).toBeTruthy();
    // A porta pendente nomeia o domínio/bitola, não fica em branco.
    expect(raloSaida?.motivo ?? '').toMatch(/esgoto/i);
  });

  it('G1: "Ligar à rede" apontando o ralo (ou uma caixa sifonada do usuário) também recusa o vaso', () => {
    const { store, lv } = cenario(false);
    const minha = { ...familia('fam_ralo_sifonado'), id: 'fam_usuario_cx', nome: 'Caixa sifonada do banheiro' };
    store.exec({ type: 'upsertFamily', family: minha });
    aparelho(store, lv, 'cx1', 'fam_usuario_cx', 0.6, 2.0, { DN: 50, L: 100, P: 100, A: 300 }, 'dn50');
    for (const destino of ['ralo1', 'cx1']) {
      const res = ligarTodasAsPortas(ambiente(store, lv), { ids: ['vs1'], redeDestinoId: destino });
      const vaso = res.itens.find((i) => i.componentId === 'vs1' && i.ligacaoId === 'esgoto');
      expect(vaso?.estado, JSON.stringify(res)).toBe('pendente');
      expect(vaso?.motivo ?? '').toMatch(/ralo|sifonad/i);
      expect(ligacoesDe(store.project, 'vs1')).toEqual([]);
    }
  });
});
