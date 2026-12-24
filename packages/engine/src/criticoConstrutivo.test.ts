import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, migrateProject, PERFIL_PADRAO, type Component, type GuardaCorpo, type HospedeiroManual, type Opening, type Project, type Wall } from '@hestia/model';
import { analisarProjetoResolvido, criarCacheConstrutivo, type OpcoesCritico } from './index.ts';

const vitrine = (): Project => migrateProject(JSON.parse(readFileSync(new URL('../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8')));
const opcoes = (): OpcoesCritico => ({ construtivo: true, cacheConstrutivo: criarCacheConstrutivo() });

const construtivos = (p: Project, lang: 'pt' | 'en' = 'pt') =>
  analisarProjetoResolvido(p, PERFIL_PADRAO, lang, opcoes()).problemas.filter((x) => x.familia === 'construtivo');

const temGrave = (p: Project, regraId: string): boolean => construtivos(p).some((x) => x.regraId === regraId && x.nivel === 'grave');

describe('regras construtivas integradas ao crítico', () => {
  it('a casa vitrine passa sem nenhum achado construtivo (e sem grave)', () => {
    const p = vitrine();
    expect(construtivos(p)).toEqual([]);
    expect(construtivos(p, 'en')).toEqual([]);
  });

  it('parede flutuando/sem apoio e laje/piso não cobrindo a pegada são graves', () => {
    const semBase = vitrine();
    for (const [id, e] of Object.entries(semBase.elements)) {
      if ((e.kind === 'slab' || e.kind === 'floor') && e.levelId === 'lv_0') delete semBase.elements[id];
    }
    expect(temGrave(semBase, 'constr.piso_pegada')).toBe(true);
    expect(temGrave(semBase, 'constr.parede_apoio')).toBe(true);
  });

  it('parede do superior sobre vão sem laje é grave', () => {
    const p = vitrine();
    const modelo = p.elements['T-N1'] as Wall;
    p.elements['W-VAO'] = { ...structuredClone(modelo), id: 'W-VAO', levelId: 'lv_1', a: { x: 100, y: 100 }, b: { x: 103, y: 100 } };
    expect(temGrave(p, 'constr.parede_superior_vao')).toBe(true);
  });

  it('guarda-corpo solto é grave', () => {
    const p = vitrine();
    const gc = p.elements['GC-VARANDA'] as GuardaCorpo & { hospedeiro: HospedeiroManual };
    gc.hospedeiro.caminho = gc.hospedeiro.caminho.map((q) => ({ ...q, y: q.y + 100 }));
    expect(temGrave(p, 'constr.guarda_corpo')).toBe(true);
  });

  it('abertura colidindo é grave', () => {
    const p = vitrine();
    const a = p.elements['AB-4'] as Opening;
    const b = p.elements['AB-5'] as Opening;
    b.offset = a.offset;
    expect(temGrave(p, 'constr.abertura_colisao')).toBe(true);
  });

  it('porta externa abrindo para dentro é grave', () => {
    const p = vitrine();
    const porta = p.elements['AB-10'] as Opening;
    porta.flipFacing = true;
    expect(temGrave(p, 'constr.porta_externa')).toBe(true);
  });

  it('elemento sem apoio real (componente flutuando) é grave', () => {
    const p = vitrine();
    const comp = p.elements['MV-1'] as Component;
    comp.x += 100;
    expect(temGrave(p, 'constr.apoio_componentes')).toBe(true);
  });

  it('tomada na parede e caixa de teto não são "flutuando"; tomada solta no meio do nada é', () => {
    const p = vitrine();
    const w = p.elements['T-N1'] as Wall;
    const meio = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
    const peca = (id: string, familyId: string, x: number, y: number, z: number): void => {
      p.componentFamilies = { ...p.componentFamilies, [familyId]: familiaDaBiblioteca(familyId)! };
      p.elements[id] = { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 9000, x, y, z, rotation: 0, mirrored: false, mark: id };
    };
    const acusados = (): string => JSON.stringify(construtivos(p).filter((x) => x.regraId === 'constr.apoio_componentes'));
    peca('CM-TOMADA', 'fam_tomada_2p_t', meio.x, meio.y, 1.04);
    peca('CM-CAIXA', 'fam_caixa_octogonal', meio.x + 100, meio.y, 2.95);
    expect(acusados()).not.toContain('CM-TOMADA');
    expect(acusados()).not.toContain('CM-CAIXA');
    peca('CM-SOLTA', 'fam_tomada_2p_t', meio.x + 100, meio.y, 1.04);
    expect(acusados()).toContain('CM-SOLTA');
  });

  it('a segunda análise do mesmo projeto usa o cache por assinatura sem recalcular níveis', () => {
    const p = vitrine();
    const cache = criarCacheConstrutivo();
    const antes = analisarProjetoResolvido(p, PERFIL_PADRAO, undefined, { construtivo: true, cacheConstrutivo: cache });
    expect(antes.problemas.filter((x) => x.familia === 'construtivo')).toEqual([]);
    const recalcs1 = { ...cache.contagem.recalculosNivel };
    expect(Object.keys(recalcs1).length).toBeGreaterThan(0);
    expect(cache.contagem.recalculosProjeto).toBe(1);

    const pClone = structuredClone(p);
    const depois = analisarProjetoResolvido(pClone, PERFIL_PADRAO, undefined, { construtivo: true, cacheConstrutivo: cache });
    expect(depois.problemas.filter((x) => x.familia === 'construtivo')).toEqual([]);
    expect(cache.contagem.recalculosProjeto).toBe(1);
    expect(cache.contagem.recalculosNivel).toEqual(recalcs1);
  });

  it('mover uma parede de um pavimento recalcula só aquele pavimento (assinatura por pavimento)', () => {
    const p = vitrine();
    const cache = criarCacheConstrutivo();
    analisarProjetoResolvido(p, PERFIL_PADRAO, undefined, { construtivo: true, cacheConstrutivo: cache });
    const antes = { ...cache.contagem.recalculosNivel };
    const p2 = structuredClone(p);
    const parede = Object.values(p2.elements).find((e): e is Wall => e.kind === 'wall' && e.levelId === 'lv_0')!;
    // muda o comprimento (não a posição do eixo): mantém a casa válida e altera só o pavimento térreo
    parede.b = { x: parede.a.x + (parede.b.x - parede.a.x) * 0.99, y: parede.a.y + (parede.b.y - parede.a.y) * 0.99 };
    analisarProjetoResolvido(p2, PERFIL_PADRAO, undefined, { construtivo: true, cacheConstrutivo: cache });

    expect(cache.contagem.recalculosNivel.lv_0).toBe((antes.lv_0 ?? 0) + 1);
    for (const lv of ['lv_1', 'lv_2', 'lv_3']) {
      expect(cache.contagem.recalculosNivel[lv], lv).toBe(antes[lv] ?? 0);
    }
  });
});
