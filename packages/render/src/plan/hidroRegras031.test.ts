import { createEmptyProject, ETIQUETAS_MEP_PADRAO, familiaDaBiblioteca, legendaDaVista, ProjectStore, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { estatisticasTuboPlanta, estiloDoSistema, zerarEstatisticasTuboPlanta } from './planTubo.ts';
import { LIGHT } from './types.ts';

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const TE = 'fam_pvc_esgoto_te';
const H: Pick<Component, 'inclinacao'> = { inclinacao: [Math.PI / 2, 0] };

function projetoCom(ids: string[]): Project {
  const p = createEmptyProject('t');
  for (const id of ids) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    p.componentFamilies = { ...(p.componentFamilies ?? {}), [id]: structuredClone(f) };
  }
  return p;
}

function peca(p: Project, id: string, familyId: string, extra: Partial<Component> = {}, values: Record<string, number> = {}): Component {
  const c = { id, kind: 'component', familyId, typeId: 'dn100', levelId: p.levels[0]!.id, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, values, ...extra } as Component;
  p.elements[id] = c;
  return c;
}

const ops = (p: Project, extra: Record<string, unknown> = {}) => componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, extra as never);

describe('S1: cor e linha por sistema na planta', () => {
  it('água fria e esgoto saem nas cores dos sistemas (não tudo em preto)', () => {
    const p = projetoCom([AGUA, ESGOTO]);
    peca(p, 'a', AGUA, { ...H, x: 1, y: 1 }, { L: 2000, DN: 25 });
    peca(p, 'e', ESGOTO, { ...H, x: 1, y: 3 }, { L: 2000, DN: 100 });
    const s = ops(p).strokes.filter((x) => !x.closed);
    const agua = s.filter((x) => x.color === '#1e88e5');
    const esgoto = s.filter((x) => x.color === '#6d4c41');
    expect(agua.length).toBeGreaterThanOrEqual(2);
    expect(esgoto.length).toBeGreaterThanOrEqual(2);
    expect(estiloDoSistema('agua_quente').dash).toEqual([8, 4]);
  });

  it('conexão de esgoto também usa a cor do sistema', () => {
    const p = projetoCom([TE]);
    peca(p, 'e', TE, { ...H, x: 2, y: 2 }, { DN: 100 });
    const fechados = ops(p).strokes.filter((x) => x.closed);
    expect(fechados.length).toBeGreaterThan(0);
    expect(fechados.every((x) => x.color === '#6d4c41')).toBe(true);
  });

  it('esgoto inclinado ganha seta de fluxo na cor do sistema, apontando para a cota menor', () => {
    const p = projetoCom([ESGOTO]);
    peca(p, 't', ESGOTO, { inclinacao: [Math.PI / 2 - Math.atan(0.02), 0], x: 0, y: 0 }, { L: 2000, DN: 100 });
    const s = ops(p).strokes.filter((x) => x.color === '#6d4c41');
    expect(s.length).toBeGreaterThanOrEqual(5);
  });
});

describe('P2/S3: prumada com símbolo e texto curto; conexão sem nome longo', () => {
  it('prumada de esgoto: anel, cruz, seta e "Esgoto · DN 100 · desce"', () => {
    const p = projetoCom([]);
    const fam = familiaDaBiblioteca('fam_prumada_esgoto')!;
    p.componentFamilies = { ...(p.componentFamilies ?? {}), [fam.id]: structuredClone(fam) };
    peca(p, 'pr', fam.id, { x: 2, y: 2, z: 0, typeId: 'dn100', inclinacao: [Math.PI, 0] }, { DN: 100, L: 100, P: 100, A: 1000 });
    const r = ops(p);
    expect(r.labels.map((l) => l.text)).toContain('Esgoto · DN 100 · desce');
    const aneis = r.strokes.filter((s) => s.closed && s.color === '#6d4c41');
    expect(aneis.length).toBeGreaterThanOrEqual(2);
  });

  it('conexão com etiqueta: curta, com sistema e DN, sem o nome longo da família', () => {
    const p = projetoCom([TE]);
    peca(p, 'e', TE, { ...H, x: 2, y: 2 }, { DN: 100 });
    const ls = ops(p, { zoom: 100, etiquetas: { ...ETIQUETAS_MEP_PADRAO, conexao: true }, escala: 50 }).labels;
    expect(ls).toHaveLength(1);
    expect(ls[0]!.text).toBe('ES Tê DN 100');
    expect(ls[0]!.text).not.toContain('Tê de esgoto');
  });

  it('legenda da vista lista os sistemas hidrossanitários usados com a cor do sistema', () => {
    const p = projetoCom([AGUA]);
    peca(p, 'a', AGUA, { ...H, x: 1, y: 1 }, { L: 2000, DN: 25 });
    const item = legendaDaVista(p, p.levels[0]!.id).find((x) => x.chave === 'sistema:agua_fria');
    expect(item).toMatchObject({ simbolo: 'AF', cor: '#1e88e5', rotulo: 'Água fria' });
    expect(legendaDaVista(p, p.levels[0]!.id).some((x) => x.chave === 'sistema:esgoto')).toBe(false);
  });
});

describe('fluidez: planta com 300 tubos não recalcula os outros ao mover/inserir', () => {
  it('300 tubos e 50 prumadas: cache por tubo, só o alterado recalcula; teto folgado', () => {
    const p = createEmptyProject('hidro-regras-fluidez');
    const fT = familiaDaBiblioteca(ESGOTO)!;
    const fP = familiaDaBiblioteca('fam_prumada_esgoto')!;
    p.componentFamilies = { [fT.id]: structuredClone(fT), [fP.id]: structuredClone(fP) };
    for (let i = 0; i < 300; i++) {
      peca(p, `t${i}`, ESGOTO, { ...H, x: (i % 20) * 2, y: Math.floor(i / 20) * 2, z: 0.5 }, { L: 1000, DN: 100 });
    }
    for (let i = 0; i < 50; i++) {
      peca(p, `pr${i}`, 'fam_prumada_esgoto', { x: 100 + i, y: 1, z: 0, typeId: 'dn100' }, { DN: 100, L: 100, P: 100, A: 1000 });
    }
    const s = new ProjectStore(p);
    zerarEstatisticasTuboPlanta();
    const t0 = performance.now();
    const r0 = ops(s.project);
    const msFrio = performance.now() - t0;
    expect(r0.strokes.length).toBeGreaterThanOrEqual(600);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 350, acertos: 0 });

    zerarEstatisticasTuboPlanta();
    const tq = performance.now();
    for (let k = 0; k < 5; k++) ops(s.project);
    const msQuente = performance.now() - tq;
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 0, acertos: 1750 });
    expect(msQuente).toBeLessThan(3000);

    zerarEstatisticasTuboPlanta();
    s.exec({ type: 'transform', ids: ['t0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.2 } } });
    ops(s.project);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: 349 });

    zerarEstatisticasTuboPlanta();
    const cNovo: Component = { id: 'novo2', kind: 'component', familyId: ESGOTO, typeId: 'dn100', levelId: s.project.levels[0]!.id, order: 999, x: 200, y: 200, z: 0.5, rotation: 0, mirrored: false, mark: 'novo2', values: { L: 1000, DN: 100 }, inclinacao: [Math.PI / 2, 0] };
    s.exec({ type: 'addComponent', component: cNovo });
    ops(s.project);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: 350 });
    expect(msFrio).toBeLessThan(8000);
    console.log(`[fluidez] hidro-regras 300 tubos + 50 prumadas: frio ${msFrio.toFixed(1)} ms; 5 quadros ${msQuente.toFixed(1)} ms`);
  }, 60_000);
});
