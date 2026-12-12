import { createEmptyProject, familiaDaBiblioteca, isComponent, makeRoom, makeWall, ProjectStore, type Kit, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { describe, expect, it } from 'vitest';
import { AFASTAMENTO_PAREDE_M, aplicarKit, planejarKit } from './kits.ts';

/*
 * Kits de ambiente (ficha M45), sobre ambientes sintéticos: retângulo 2000 x 2400, em L e 1000 x 1000. O kit de teste é local (não lê os
 * dados da M46) e não contém ponto elétrico. Ids de família da biblioteca MEP.
 */

const KIT_BANHO: Kit = {
  id: 'kit_teste_banho', nome: 'Banheiro de teste', ambiente: 'banho', larguraMinMm: 1500, profundidadeMinMm: 1800,
  itens: [
    { familiaId: 'fam_vaso_sanitario', ancora: 'parede_fundo', deslocamentoMm: [700, 0], rotacaoRelativa: 0 },
    { familiaId: 'fam_lavatorio', ancora: 'parede_lateral', deslocamentoMm: [500, 0], rotacaoRelativa: 0, valoresDeNotas: { hAF: 'altura.aguaLavatorio', hEsg: 'altura.esgotoLavatorio' } },
    { familiaId: 'fam_chuveiro_misturador', ancora: 'canto', deslocamentoMm: [450, 0], rotacaoRelativa: 0, valoresDeNotas: { hInst: 'altura.aguaChuveiro' } },
  ],
};

const ring = (pts: Array<[number, number]>): Vec2[] => pts.map(([x, y]) => ({ x, y }));

function ambiente(pts: Vec2[], ponto: Vec2): ProjectStore {
  const s = new ProjectStore(createEmptyProject('kits'));
  pts.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: pts[(i + 1) % pts.length]!, locationLine: 'finishInterior' }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r', levelId: 'lv_0', name: 'Banho', number: '1', point: ponto }) });
  return s;
}
const retangulo = (w: number, h: number): ProjectStore => ambiente(ring([[0, 0], [0, h], [w, h], [w, 0]]), { x: w / 2, y: h / 2 });
const dentro = (p: Project, w: number, h: number): boolean => Object.values(p.elements).filter(isComponent).every((c) => c.x >= -0.01 && c.x <= w + 0.01 && c.y >= -0.01 && c.y <= h + 0.01);

describe('planejarKit', () => {
  it('é puro: planejar não muda o projeto', () => {
    const s = retangulo(2, 2.4);
    const antes = s.project;
    planejarKit(s.project, KIT_BANHO, 'r');
    expect(s.project).toBe(antes);
  });

  it('retângulo 2000 x 2400: os três aparelhos entram dentro do ambiente, sem aviso de falta de espaço', () => {
    const s = retangulo(2, 2.4);
    const plano = planejarKit(s.project, KIT_BANHO, 'r');
    expect(plano.ok).toBe(true);
    expect(plano.itens.map((i) => i.familiaId)).toEqual(['fam_vaso_sanitario', 'fam_lavatorio', 'fam_chuveiro_misturador']);
    expect(plano.avisos.filter((a) => a.codigo === 'ambiente_pequeno' || a.codigo === 'nao_cabe_tudo')).toEqual([]);
    for (const i of plano.itens) {
      expect(i.x).toBeGreaterThanOrEqual(-0.001);
      expect(i.x).toBeLessThanOrEqual(2.001);
      expect(i.y).toBeGreaterThanOrEqual(-0.001);
      expect(i.y).toBeLessThanOrEqual(2.401);
    }
  });

  it('o vaso fica afastado 20 mm da parede de referência (a mais longa)', () => {
    const s = retangulo(2, 2.4);
    const vaso = planejarKit(s.project, KIT_BANHO, 'r').itens[0]!;
    // premissa atualizada: liberado pelo dono 11/12
    // O FUNDO do vaso (origem + profundidade P, conforme a rotação) fica a 20 mm da parede de referência (e a 700 mm do canto do quadro, ao longo dela).
    const P = 0.68; // profundidade do vaso refeito com medidas reais (premissa atualizada: liberado pelo dono 12/12)
    const fundo = { x: vaso.x - P * Math.sin(vaso.rotation), y: vaso.y + P * Math.cos(vaso.rotation) };
    const distancias = [fundo.x, 2 - fundo.x, fundo.y, 2.4 - fundo.y];
    expect(AFASTAMENTO_PAREDE_M).toBe(0.02);
    expect(distancias.some((d) => Math.abs(d - AFASTAMENTO_PAREDE_M) < 1e-6)).toBe(true);
  });

  it('as alturas vêm das notas e só entram nos parâmetros que a família tem', () => {
    const s = retangulo(2, 2.4);
    s.exec({ type: 'setNotaProjeto', chave: 'altura.aguaChuveiro', valor: 2000 });
    const plano = planejarKit(s.project, KIT_BANHO, 'r');
    const chuveiro = plano.itens.find((i) => i.familiaId === 'fam_chuveiro_misturador')!;
    const temHInst = familiaDaBiblioteca('fam_chuveiro_misturador')!.parametros.some((q) => q.id === 'hInst');
    expect(chuveiro.values).toEqual(temHInst ? { hInst: 2000 } : {});
    const lavatorio = plano.itens.find((i) => i.familiaId === 'fam_lavatorio')!;
    for (const parametro of Object.keys(lavatorio.values)) expect(familiaDaBiblioteca('fam_lavatorio')!.parametros.some((q) => q.id === parametro)).toBe(true);
  });

  it('ambiente 1000 x 1000: avisa que não cabe tudo e coloca só o que cabe', () => {
    const s = retangulo(1, 1);
    const plano = planejarKit(s.project, KIT_BANHO, 'r');
    expect(plano.avisos.some((a) => a.codigo === 'ambiente_pequeno')).toBe(true);
    expect(plano.itens.length).toBeLessThan(KIT_BANHO.itens.length);
  });

  it('ambiente em L: avisa que usa o retângulo envolvente', () => {
    const s = ambiente(ring([[0, 0], [0, 3], [1, 3], [1, 1], [3, 1], [3, 0]]), { x: 0.5, y: 0.5 });
    const plano = planejarKit(s.project, KIT_BANHO, 'r');
    expect(plano.avisos.some((a) => a.codigo === 'ambiente_nao_retangular')).toBe(true);
  });

  it('ambiente inexistente devolve plano vazio com aviso', () => {
    const s = retangulo(2, 2.4);
    const plano = planejarKit(s.project, KIT_BANHO, 'nao_existe');
    expect(plano.ok).toBe(false);
    expect(plano.avisos[0]?.codigo).toBe('ambiente_inexistente');
  });

  it('família de ponto elétrico é ignorada com aviso', () => {
    const s = retangulo(2, 2.4);
    const eletrico: Kit = { ...KIT_BANHO, itens: [{ familiaId: 'fam_tomada_2p_t', ancora: 'parede_fundo', deslocamentoMm: [300, 0], rotacaoRelativa: 0 }, ...KIT_BANHO.itens.slice(0, 1)] };
    const plano = planejarKit(s.project, eletrico, 'r');
    expect(String(familiaDaBiblioteca('fam_tomada_2p_t')?.categoria)).toBe('dispositivo_eletrico');
    expect(plano.avisos.some((a) => a.codigo === 'item_eletrico_ignorado')).toBe(true);
    expect(plano.itens.every((i) => i.familiaId !== 'fam_tomada_2p_t')).toBe(true);
  });

  it('girar o kit (R) muda a pose sem perder itens num ambiente quadrado', () => {
    const s = retangulo(3, 3);
    const a = planejarKit(s.project, KIT_BANHO, 'r');
    const b = planejarKit(s.project, KIT_BANHO, 'r', { giros: 1 });
    expect(b.itens.length).toBe(a.itens.length);
    expect(b.itens[0]!.rotation).not.toBeCloseTo(a.itens[0]!.rotation, 6);
  });
});

describe('aplicarKit', () => {
  it('cria tudo numa transação: um Ctrl+Z remove todos os aparelhos', () => {
    const s = retangulo(2, 2.4);
    const antes = Object.keys(s.project.elements).length;
    const r = aplicarKit(s, KIT_BANHO, 'r');
    expect(r.criados.length).toBe(3);
    expect(Object.keys(s.project.elements).length).toBe(antes + 3);
    expect(dentro(s.project, 2, 2.4)).toBe(true);
    s.undo();
    expect(Object.keys(s.project.elements).length).toBe(antes);
  });

  it('não cria dispositivo elétrico nem luminária', () => {
    const s = retangulo(2, 2.4);
    aplicarKit(s, KIT_BANHO, 'r');
    for (const c of Object.values(s.project.elements).filter(isComponent)) {
      const cat = String((s.project.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId))?.categoria);
      expect(['dispositivo_eletrico', 'luminaria', 'iluminacao']).not.toContain(cat);
    }
  });

  it('ambiente inexistente não grava nada', () => {
    const s = retangulo(2, 2.4);
    const antes = s.project;
    expect(aplicarKit(s, KIT_BANHO, 'nao_existe').criados).toEqual([]);
    expect(s.project).toBe(antes);
  });
});
