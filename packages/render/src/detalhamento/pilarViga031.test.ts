import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  makeColumn,
  makeLevel,
  migrateProject,
  posicoesComBarrasDoElemento,
  type ArmaduraDef,
  type Element,
  type Project,
} from '@hestia/model';
import { arranquesDoPilar } from './pilarArranque.ts';
import { coletarBarrasEstruturais } from '../armaduras/coleta.ts';
import { distribuirVistas, type VistaDistribuivel } from './distribuidorVistas.ts';
import { detalharPilar } from './pilar.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto) as Project;
const textos = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);
const des = (d: { desenhos: DesenhoDetalhe[] }, id: string): DesenhoDetalhe => d.desenhos.find((x) => x.id === id)!;

describe('pilar que nasce em viga e estribo da seção (031)', () => {
  it('P20 e P21: arranque igual no 3D, no corte, na tabela e no resumo, com a legenda e a quantidade', () => {
    // Recuados para y=5,1: todas as 6 longitudinais têm espera (4 de 105 cm e 2 de 103 cm, que sobem um diâmetro).
    for (const [id, suporte, quantidade] of [['P-U01-S', 'V13', 6], ['P-U02-S', 'V12', 6]] as const) {
      const col = vitrine.elements[id]!;
      const posicoes = posicoesComBarrasDoElemento(vitrine, id).filter((x) => x.posicao.papel === 'arranque').map((x) => x.posicao);
      expect(posicoes.map((p) => p.quantidadeTotal).sort(), id).toEqual([2, 4]);
      expect(posicoes.every((p) => p.bitolaMm === 12.5), id).toBe(true);
      const arr = arranquesDoPilar(vitrine, col as never, 3.05);
      expect(arr.reduce((n, a) => n + a.barras.length, 0), id).toBe(quantidade);
      // 3D (coleta das armaduras) traz exatamente as mesmas barras do pilar.
      const no3d = coletarBarrasEstruturais(vitrine, { elementos: [id] }).barras.filter((b) => b.barra.papel === 'arranque');
      expect(no3d, `${id} 3D`).toHaveLength(quantidade);
      // Corte/elevação do pilar: barras de arranque, legenda Arranque e o número de barras no apoio.
      const d = detalharPilar(vitrine, id, PT);
      expect(d.avisos, id).not.toContain('sem-arranque');
      const lances = des(d, 'lances');
      expect(lances.lista.strokes.filter((s) => s.role === 'barra-arranque').length, id).toBeGreaterThan(0);
      expect(textos(lances), id).toContain(tx('pt', 'famArranque'));
      expect(textos(lances), id).toContain(`Arranque: ${quantidade} barras`);
      expect(textos(lances), id).toContain(suporte);
      // Tabela de ferros do pilar traz cada posição de arranque com a sua quantidade, e o resumo o peso.
      const tabela = textos(des(d, 'tabela-ferros'));
      for (const p of posicoes) {
        expect(textos(lances).some((t) => t.startsWith(`${p.quantidadeTotal} ${p.posicao} `)), id).toBe(true);
        expect(tabela, id).toContain(p.posicao);
        expect(tabela, id).toContain(String(p.quantidadeTotal));
      }
      expect(textos(des(d, 'resumo')).some((t) => t.includes(tx('pt', 'pesoTotal'))), id).toBe(true);
      expect(textos(des(d, 'resumo')).join(' '), id).toMatch(/12,5/);
    }
  });

  it('o estribo não se repete: fica só o desdobrado junto da seção, com medidas, gancho, quantidade, bitola, espaçamento e comprimento', () => {
    const d = detalharPilar(vitrine, 'P-U01-S', PT);
    const secao = textos(des(d, 'secao-lance-1'));
    const estribo = posicoesComBarrasDoElemento(vitrine, 'P-U01-S').find((x) => x.posicao.papel === 'estribo')!;
    expect(d.desenhos.some((x) => x.id === `forma-${estribo.posicao.posicao}`)).toBe(false);
    expect(secao).toContain('23 N2 ø5,0 c/15 C=112');
    expect(secao).toContain('135°');
    expect(secao).toContain('15');
    expect(secao).toContain('35');

    // Pilar sem estribo na seção (outra posição de estribo que a seção não escolhe) mantém o detalhe solto.
    const p = createEmptyProject('Dois estribos');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    const regras: ArmaduraDef[] = [
      { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' },
      { papel: 'estribo', bitolaMm: 6.3, espacamentoCm: 10, recobrimentoMm: 25, material: 'CA-50' },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 35, material: 'CA-50' },
    ];
    p.columnTypes!['ct_dois'] = { ...p.columnTypes!['ct_conc_20x40']!, id: 'ct_dois', armadura: regras };
    p.elements['c1'] = { ...makeColumn({ id: 'c1', typeId: 'ct_dois', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }), order: 1 } as Element;
    const dd = detalharPilar(p, 'c1', PT);
    const formas = dd.desenhos.filter((x) => /^forma-N/.test(x.id)).map((x) => x.id);
    expect(formas).toEqual(['forma-N1', 'forma-N2']);
  });

  it('a tabela de ferros de cada grupo fica junto dos desenhos do próprio grupo', () => {
    const vistas: VistaDistribuivel[] = [];
    for (const el of ['A', 'B']) {
      vistas.push(
        { id: `${el}-l`, tipo: 'elevacao', elemento: el, w: 150, h: 200, escala: 50, escalavel: false },
        { id: `${el}-h`, tipo: 'corte', elemento: el, w: 100, h: 130, escala: 50, escalavel: false },
        { id: `${el}-t`, tipo: 'tabela', elemento: el, w: 120, h: 50, escala: 100, escalavel: false },
      );
    }
    const r = distribuirVistas(vistas, { formato: 'A1', orientacao: 'landscape', margem: 10, selo: { x: 831 - 120, y: 10, w: 120, h: 44 } }, { blocosCompactos: true, porCantos: true, linhasAlinhadas: true });
    expect(r.folhas).toHaveLength(1);
    expect(r.vistas).toHaveLength(vistas.length);
    for (const el of ['A', 'B']) {
      const grupo = r.vistas.filter((v) => v.elemento === el && v.tipo !== 'tabela');
      const tab = r.vistas.find((v) => v.id === `${el}-t`)!;
      const gx0 = Math.min(...grupo.map((v) => v.x));
      const gx1 = Math.max(...grupo.map((v) => v.x + v.w));
      const gy0 = Math.min(...grupo.map((v) => v.y));
      const gy1 = Math.max(...grupo.map((v) => v.y + v.h));
      const gapX = Math.max(0, Math.max(tab.x - gx1, gx0 - (tab.x + tab.w)));
      const gapY = Math.max(0, Math.max(tab.y - gy1, gy0 - (tab.y + tab.h)));
      expect(Math.hypot(gapX, gapY), `${el} tabela ${JSON.stringify(tab)} grupo ${gx0},${gy0},${gx1},${gy1}`).toBeLessThanOrEqual(8.001);
    }
  });

  it('no modelo, a tabela de ferros de cada grupo de pilares fica junto do próprio grupo', () => {
    for (const s of (vitrine.sheets ?? []).filter((x) => x.name.startsWith('Pilares'))) {
      const detalhes = s.viewports.filter((v) => v.view.kind === 'armaduraDetail');
      for (const tab of detalhes.filter((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'tabela-ferros')) {
        const el = tab.view.kind === 'armaduraDetail' ? tab.view.elementId : undefined;
        if (!el) continue;
        const grupo = detalhes.filter((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === el && v.view.desenho !== 'tabela-ferros' && v.view.desenho !== 'ganchos-gerais');
        if (grupo.length === 0) continue;
        const gx0 = Math.min(...grupo.map((v) => v.at.x));
        const gx1 = Math.max(...grupo.map((v) => v.at.x + v.size.w));
        const gy0 = Math.min(...grupo.map((v) => v.at.y));
        const gy1 = Math.max(...grupo.map((v) => v.at.y + v.size.h));
        const tx0 = tab.at.x;
        const tx1 = tab.at.x + tab.size.w;
        const ty0 = tab.at.y;
        const ty1 = tab.at.y + tab.size.h;
        const dx = Math.max(0, Math.max(tx0 - gx1, gx0 - tx1));
        const dy = Math.max(0, Math.max(ty0 - gy1, gy0 - ty1));
        const justa = Math.hypot(dx, dy);
        expect(justa, `${s.number} ${el} ${dx.toFixed(1)} ${dy.toFixed(1)}`).toBeLessThanOrEqual(16);
      }
    }
  });

  it('pilar de fundação continua igual ao anterior (sem arranque próprio e com o mesmo detalhe)', () => {
    const E = projetoEstrutural();
    const col = E.project.elements['p1']!;
    const barras = posicoesComBarrasDoElemento(E.project, 'p1');
    expect(barras.some((x) => x.posicao.papel === 'arranque')).toBe(false);
    const d = detalharPilar(E.project, 'p1', PT);
    expect(textos(des(d, 'lances'))).not.toContain('Arranque: ');
    expect(arranquesDoPilar(E.project, col as never, 0).reduce((n, a) => n + a.barras.length, 0)).toBe(4);
  });
});
