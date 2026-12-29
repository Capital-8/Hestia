import { FAMILIA_ARMARIO, problemaDaMalha, type Familia } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { FamiliaEstofadoDialogo } from './FamiliaEstofadoDialogo.tsx';
import {
  PRESETS_ESTOFADO,
  PARAMETROS_ESTOFADO_PADRAO,
  criarEstofadoNoEditor,
  opcoesDeEstofado,
} from './familiaEstofado.ts';
import { selecionarCorpo, useCorpoSel } from './familiaCorpo.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

const familia = (): Familia => ({ ...structuredClone(FAMILIA_ARMARIO), categoria: 'marcenaria' });

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useFamilia.getState().novaFamilia(familia());
  useFamilia.getState().ocultar();
  selecionarCorpo(null);
  useFamilia.getState().set({ dialogo: 'estofado' });
});

describe('estofado: travesseiro e colcha por simulação', () => {
  it('as predefinições trazem travesseiro macio/firme e colcha lisa/dobrada', () => {
    const ids = PRESETS_ESTOFADO.map((p) => p.id);
    for (const id of ['travesseiroMacio', 'travesseiroFirme', 'colchaLisa', 'colchaDobrada']) expect(ids).toContain(id);
    expect(PRESETS_ESTOFADO.find((p) => p.id === 'travesseiroMacio')!.parametros.simulacao).toBe('travesseiro');
    expect(PRESETS_ESTOFADO.find((p) => p.id === 'travesseiroFirme')!.parametros.vincos).toBe(1);
    expect(PRESETS_ESTOFADO.find((p) => p.id === 'colchaLisa')!.parametros.dobraCabeca).toBe(false);
    expect(PRESETS_ESTOFADO.find((p) => p.id === 'colchaDobrada')!.parametros.dobraCabeca).toBe(true);
    expect(PRESETS_ESTOFADO.find((p) => p.id === 'colchaDobrada')!.parametros.quedaCm).toBe(35);
  });

  it('converte semente, limite de triângulos, queda e dobra para as opções do modelo', () => {
    const trav = opcoesDeEstofado({
      ...PARAMETROS_ESTOFADO_PADRAO,
      simulacao: 'travesseiro',
      semente: 11,
      limiteTriangulos: 300,
      vincos: 2,
    });
    expect(trav.simulacao).toBe('travesseiro');
    expect(trav.semente).toBe(11);
    expect(trav.limiteTriangulos).toBe(300);
    expect(trav.vincos).toBe(2);
    expect(trav.dobraCabeca).toBeUndefined();

    const col = opcoesDeEstofado({
      ...PARAMETROS_ESTOFADO_PADRAO,
      simulacao: 'colcha',
      semente: 4,
      limiteTriangulos: 2500,
      quedaCm: 45,
      dobraCabeca: true,
      alturaColchaoMm: 300,
    });
    expect(col.simulacao).toBe('colcha');
    expect(col.quedaM).toBe(0.45);
    expect(col.dobraCabeca).toBe(true);
    expect(col.alturaColchaoM).toBe(0.3);
    expect(col.semente).toBe(4);
    expect(col.limiteTriangulos).toBe(2500);
  });

  it('cria travesseiro e colcha como malha editável comum com material da biblioteca em UM passo de desfazer', () => {
    const trav = PRESETS_ESTOFADO.find((p) => p.id === 'travesseiroMacio')!.parametros;
    expect(criarEstofadoNoEditor(trav, 'Travesseiro macio', 'comp_tecido_algodao')).toBeNull();
    const idTrav = useCorpoSel.getState().id!;
    const corpoTrav = useFamilia.getState().familia().corpos!.find((c) => c.id === idTrav)!;
    expect(corpoTrav.papel).toBe('estofado');
    expect(corpoTrav.material).toBe('comp_tecido_algodao');
    expect(corpoTrav.estofado).toBeUndefined();
    expect(corpoTrav.forma.tipo).toBe('malhaEditavel');
    if (corpoTrav.forma.tipo === 'malhaEditavel') {
      expect(corpoTrav.forma.largura).toBe('650');
      expect(corpoTrav.forma.profundidade).toBe('400');
      expect(corpoTrav.forma.altura).toBe('130');
      expect(problemaDaMalha({ vertices: corpoTrav.forma.vertices, faces: corpoTrav.forma.faces })).toBeNull();
      expect(corpoTrav.forma.faces.reduce((s, f) => s + f.length - 2, 0)).toBeLessThanOrEqual(2000);
    }
    expect(useFamilia.getState().historico.rotuloDesfazer).toBe('Estofado');
    expect(useFamilia.getState().desfazer()).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(0);
    expect(useFamilia.getState().refazer()).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(1);

    const col = PRESETS_ESTOFADO.find((p) => p.id === 'colchaDobrada')!.parametros;
    expect(criarEstofadoNoEditor(col, 'Colcha dobrada', 'comp_tecido_linho')).toBeNull();
    const idCol = useCorpoSel.getState().id!;
    const corpoCol = useFamilia.getState().familia().corpos!.find((c) => c.id === idCol)!;
    expect(corpoCol.forma.tipo).toBe('malhaEditavel');
    if (corpoCol.forma.tipo === 'malhaEditavel') {
      expect(corpoCol.forma.largura).toBe('1420');
      expect(corpoCol.forma.profundidade).toBe('1920');
      expect(corpoCol.forma.altura).toBe('268');
      expect(problemaDaMalha({ vertices: corpoCol.forma.vertices, faces: corpoCol.forma.faces })).toBeNull();
    }
    expect(resolucaoCorrente().erros).toEqual([]);
  });

  it('o painel mostra predefinições e controles da simulação usando só o kit', () => {
    const html = renderToStaticMarkup(createElement(FamiliaEstofadoDialogo));
    for (const texto of ['Travesseiro macio', 'Travesseiro firme', 'Colcha lisa', 'Colcha dobrada', 'Simulação de tecido', 'Semente das dobras', 'Limite de triângulos']) {
      expect(html).toContain(texto);
    }
    const htmlColcha = renderToStaticMarkup(createElement(FamiliaEstofadoDialogo, { presetInicial: 'colchaDobrada' }));
    for (const texto of ['Queda nas laterais (cm)', 'Altura do colchão (mm)', 'Dobra na cabeceira']) expect(htmlColcha).toContain(texto);
    for (const h of [html, htmlColcha]) {
      expect(h).not.toContain('type="number"');
      expect(h).not.toContain('type="checkbox"');
      const selects = [...h.matchAll(/<select\b[^>]*>/g)].map((m) => m[0]);
      expect(selects.every((s) => s.includes('kit-lista'))).toBe(true);
    }
  });

  it('os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'fam_est_preset_travesseiro_macio',
      'fam_est_preset_travesseiro_firme',
      'fam_est_preset_colcha_lisa',
      'fam_est_preset_colcha_dobrada',
      'fam_est_simulacao',
      'fam_est_simulacao_dica',
      'fam_est_semente',
      'fam_est_limite_triangulos',
      'fam_est_queda',
      'fam_est_dobra_cabeca',
      'fam_est_altura_colchao',
      'fam_est_vincos',
      'fam_est_um_vinco',
      'fam_est_dois_vincos',
    ];
    for (const idioma of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[idioma] as unknown as Record<string, string | undefined>;
      for (const chave of chaves) expect(dic[chave]?.trim(), `${idioma}.${chave}`).toBeTruthy();
    }
  });
});
