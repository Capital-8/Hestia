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

describe('estofado: capitonê', () => {
  it('as predefinições trazem cabeceira capitonê e assento com botões', () => {
    const cab = PRESETS_ESTOFADO.find((p) => p.id === 'cabeceiraCapitone')!.parametros;
    expect(cab.capitone).toBe(true);
    expect(cab.capitoneFace).toBe('frente');
    expect(cab.capitonePadrao).toBe('losango');
    expect(cab.capitoneBotoes).toBe(true);
    const assento = PRESETS_ESTOFADO.find((p) => p.id === 'assentoCapitone')!.parametros;
    expect(assento.capitone).toBe(true);
    expect(assento.capitoneFace).toBe('topo');
    expect(assento.capitoneLinhas).toBe(2);
    expect(assento.capitoneColunas).toBe(3);
  });

  it('converte os controles de capitonê para metros nas opções do modelo', () => {
    const p: ParametrosEstofado = {
      ...PARAMETROS_ESTOFADO_PADRAO,
      capitone: true,
      capitoneFace: 'frente',
      capitonePadrao: 'losango',
      capitoneLinhas: 4,
      capitoneColunas: 5,
      capitoneMargemMm: 80,
      capitonePuxaoMm: 25,
      capitoneRaioMm: 90,
      capitoneBotoes: true,
      capitoneBotaoMaterial: 'comp_tecido_couro',
    };
    const o = opcoesDeEstofado(p);
    expect(o.capitone).toBe(true);
    expect(o.capitoneFace).toBe('frente');
    expect(o.capitonePadrao).toBe('losango');
    expect(o.capitoneLinhas).toBe(4);
    expect(o.capitoneColunas).toBe(5);
    expect(o.capitoneMargemM).toBe(0.08);
    expect(o.capitonePuxaoM).toBe(0.025);
    expect(o.capitoneRaioM).toBe(0.09);
    expect(o.capitoneBotoes).toBe(true);
    expect(o.capitoneBotaoMaterial).toBe('comp_tecido_couro');
    const desligado = opcoesDeEstofado({ ...PARAMETROS_ESTOFADO_PADRAO, capitone: false });
    expect(desligado.capitone).toBeUndefined();
  });

  it('cria o capitonê com material próprio e em UM passo de desfazer', () => {
    const p: ParametrosEstofado = {
      ...PARAMETROS_ESTOFADO_PADRAO,
      capitone: true,
      capitoneLinhas: 2,
      capitoneColunas: 2,
      capitoneMargemMm: 150,
      capitonePuxaoMm: 20,
      capitoneRaioMm: 120,
      capitoneBotoes: true,
      capitoneBotaoMaterial: 'comp_tecido_couro',
    };
    expect(criarEstofadoNoEditor(p, 'Assento capitonê', 'comp_tecido_algodao')).toBeNull();
    const id = useCorpoSel.getState().id!;
    const corpo = useFamilia.getState().familia().corpos!.find((c) => c.id === id)!;
    expect(corpo.forma.tipo).toBe('malhaEditavel');
    if (corpo.forma.tipo === 'malhaEditavel') {
      expect(problemaDaMalha({ vertices: corpo.forma.vertices, faces: corpo.forma.faces, ...(corpo.forma.vincos !== undefined ? { vincos: corpo.forma.vincos } : {}), ...(corpo.forma.materiais !== undefined ? { materiais: corpo.forma.materiais } : {}) })).toBeNull();
      expect(corpo.forma.faces.length).toBeGreaterThan(2 * 12 * 12 + 4 * 12);
      expect(corpo.forma.materiais).toBeDefined();
      expect(corpo.forma.materiais!.includes('comp_tecido_couro')).toBe(true);
    }
    expect(useFamilia.getState().historico.rotuloDesfazer).toBe('Estofado');
    expect(useFamilia.getState().desfazer()).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(0);
    expect(useFamilia.getState().refazer()).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(1);
  });

  it('o painel mostra a seção de capitonê e as novas predefinições usando só o kit', () => {
    const html = renderToStaticMarkup(createElement(FamiliaEstofadoDialogo));
    for (const texto of ['Capitonê', 'Cabeceira capitonê', 'Assento com botões']) expect(html).toContain(texto);
    expect(html).not.toContain('type="number"');
    expect(html).not.toContain('type="checkbox"');
    const selects = [...html.matchAll(/<select\b[^>]*>/g)].map((m) => m[0]);
    expect(selects.every((s) => s.includes('kit-lista'))).toBe(true);
  });

  it('os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'fam_est_preset_cabeceira_capitone',
      'fam_est_preset_assento_capitone',
      'fam_est_capitone',
      'fam_est_capitone_dica',
      'fam_est_capitone_face',
      'fam_est_capitone_topo',
      'fam_est_capitone_frente',
      'fam_est_capitone_padrao',
      'fam_est_capitone_alinhado',
      'fam_est_capitone_losango',
      'fam_est_capitone_linhas',
      'fam_est_capitone_colunas',
      'fam_est_capitone_margem',
      'fam_est_capitone_puxao',
      'fam_est_capitone_raio',
      'fam_est_capitone_botoes',
      'fam_est_capitone_botoes_dica',
      'fam_est_capitone_botao_material',
    ];
    for (const idioma of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[idioma] as unknown as Record<string, string | undefined>;
      for (const chave of chaves) expect(dic[chave]?.trim(), `${idioma}.${chave}`).toBeTruthy();
    }
  });
});
