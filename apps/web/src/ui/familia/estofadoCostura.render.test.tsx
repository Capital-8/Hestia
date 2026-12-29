import { FAMILIA_ARMARIO, problemaDaMalha, type Familia } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { FamiliaEstofadoDialogo } from './FamiliaEstofadoDialogo.tsx';
import { PRESETS_ESTOFADO, criarEstofadoNoEditor, opcoesDeEstofado, PARAMETROS_ESTOFADO_PADRAO, type ParametrosEstofado } from './familiaEstofado.ts';
import { selecionarCorpo, useCorpoSel } from './familiaCorpo.ts';
import { useFamilia } from './familiaStore.ts';

const familia = (): Familia => ({ ...structuredClone(FAMILIA_ARMARIO), categoria: 'marcenaria' });

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useFamilia.getState().novaFamilia(familia());
  useFamilia.getState().ocultar();
  selecionarCorpo(null);
  useFamilia.getState().set({ dialogo: 'estofado' });
});

describe('estofado: presets e painel de acabamentos de costura', () => {
  it('colchão tem gomos e almofada de encosto tem vivo nas predefinições', () => {
    const colchao = PRESETS_ESTOFADO.find((p) => p.id === 'colchao')!.parametros;
    expect(colchao.gomosLargura).toBe(3);
    expect(colchao.gomosProfundidadeMm).toBe(8);
    const encosto = PRESETS_ESTOFADO.find((p) => p.id === 'encosto')!.parametros;
    expect(encosto.vivo).toBe(true);
    expect(encosto.gomosLargura).toBe(3);
    const travesseiro = PRESETS_ESTOFADO.find((p) => p.id === 'travesseiro')!.parametros;
    expect(travesseiro.vivo).toBe(true);
  });

  it('converte os acabamentos para metros nas opções do modelo', () => {
    const p: ParametrosEstofado = {
      ...PARAMETROS_ESTOFADO_PADRAO,
      vivo: true,
      vivoDiametroMm: 8,
      vivoMaterial: 'comp_tecido_couro',
      costuraRebaixada: true,
      costuraRebaixadaMm: 4,
      gomosComprimento: 3,
      gomosLargura: 2,
      gomosProfundidadeMm: 7,
      pesponto: true,
      pespontoPassoMm: 12,
      pespontoMaterial: 'comp_tecido_linho',
    };
    const o = opcoesDeEstofado(p);
    expect(o.vivo).toBe(true);
    expect(o.vivoDiametroM).toBe(0.008);
    expect(o.vivoMaterial).toBe('comp_tecido_couro');
    expect(o.costuraRebaixadaM).toBe(0.004);
    expect(o.gomosComprimento).toBe(3);
    expect(o.gomosLargura).toBe(2);
    expect(o.gomosProfundidadeM).toBe(0.007);
    expect(o.pesponto).toBe(true);
    expect(o.pespontoPassoM).toBe(0.012);
    expect(o.pespontoMaterial).toBe('comp_tecido_linho');
  });

  it('cria o estofado com acabamentos e materiais próprios em UM passo de desfazer', () => {
    const p: ParametrosEstofado = {
      ...PARAMETROS_ESTOFADO_PADRAO,
      vivo: true,
      vivoDiametroMm: 8,
      vivoMaterial: 'comp_tecido_couro',
      gomosLargura: 3,
      gomosProfundidadeMm: 8,
      pesponto: true,
      pespontoPassoMm: 15,
      pespontoMaterial: 'comp_tecido_linho',
    };
    expect(criarEstofadoNoEditor(p, 'Almofada costurada', 'comp_tecido_algodao')).toBeNull();
    const id = useCorpoSel.getState().id!;
    const corpo = useFamilia.getState().familia().corpos!.find((c) => c.id === id)!;
    expect(corpo.forma.tipo).toBe('malhaEditavel');
    if (corpo.forma.tipo === 'malhaEditavel') {
      expect(problemaDaMalha({ vertices: corpo.forma.vertices, faces: corpo.forma.faces, ...(corpo.forma.vincos !== undefined ? { vincos: corpo.forma.vincos } : {}), ...(corpo.forma.materiais !== undefined ? { materiais: corpo.forma.materiais } : {}) })).toBeNull();
      expect(corpo.forma.materiais).toBeDefined();
      expect(corpo.forma.materiais!.includes('comp_tecido_couro')).toBe(true);
      expect(corpo.forma.materiais!.includes('comp_tecido_linho')).toBe(true);
      expect(corpo.forma.faces.length).toBeGreaterThan(2 * 12 * 12 + 4 * 12);
    }
    expect(useFamilia.getState().historico.rotuloDesfazer).toBe('Estofado');
    expect(useFamilia.getState().desfazer()).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(0);
    expect(useFamilia.getState().refazer()).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(1);
  });

  it('o painel mostra os controles dos acabamentos de costura usando só o kit', () => {
    const html = renderToStaticMarkup(createElement(FamiliaEstofadoDialogo));
    for (const texto of [
      'Acabamentos de costura',
      'Vivo (cordão)',
      'Costura rebaixada',
      'Gomos no comprimento',
      'Gomos na largura',
      'Profundidade dos gomos (mm)',
      'Pesponto',
    ]) {
      expect(html).toContain(texto);
    }
    expect(html).not.toContain('type="number"');
    expect(html).not.toContain('type="checkbox"');
    const selects = [...html.matchAll(/<select\b[^>]*>/g)].map((m) => m[0]);
    expect(selects.every((s) => s.includes('kit-lista'))).toBe(true);
  });

  it('os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'fam_est_acabamentos',
      'fam_est_ligado',
      'fam_est_desligado',
      'fam_est_vivo',
      'fam_est_vivo_dica',
      'fam_est_vivo_diametro',
      'fam_est_vivo_material',
      'fam_est_segue_corpo',
      'fam_est_costura_rebaixada',
      'fam_est_costura_rebaixada_dica',
      'fam_est_costura_rebaixada_profundidade',
      'fam_est_gomos_comprimento',
      'fam_est_gomos_largura',
      'fam_est_gomos_dica',
      'fam_est_gomos_profundidade',
      'fam_est_pesponto',
      'fam_est_pesponto_dica',
      'fam_est_pesponto_passo',
      'fam_est_pesponto_material',
    ];
    for (const idioma of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[idioma] as unknown as Record<string, string | undefined>;
      for (const chave of chaves) {
        expect(dic[chave]?.trim(), `${idioma}.${chave}`).toBeTruthy();
      }
    }
  });
});
