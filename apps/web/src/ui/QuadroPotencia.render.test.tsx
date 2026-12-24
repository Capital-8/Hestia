import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  type Component,
  type Familia,
  type ModuloQuadro,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { JanelaMontarQuadro } from './quadroJanela/JanelaMontarQuadro.tsx';
import { PainelSelecionado } from './quadroJanela/PainelSelecionado.tsx';
import { montarEsquema } from './quadroJanela/esquema.ts';

/*
 * Painel "Montagem" com o catálogo ampliado (ficha elet-disjuntores-potencia): ícone/nome dos itens novos, corrente
 * em lista fechada, curva, capacidade de interrupção editável, campos da caixa moldada, sinalizador/borne coloridos,
 * regra da auto-montagem visível e símbolo 2D. Só kit, sem estilo solto, textos nos sete idiomas.
 */

const MODULOS: ModuloQuadro[] = [
  { id: 'cc', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 160, curva: 'C', capacidadeInterrupcaoKa: 36, tamanhoCarcaca: 'media', posicaoPotenciaMm: { x: 450, z: 20 }, ligado: true },
  { id: 's', tipo: 'SINALIZADOR', polos: 1, corrente: 2, curva: 'C', cor: 'amarelo', ligado: true },
  { id: 'b', tipo: 'BORNE_PASSAGEM', polos: 1, corrente: 32, curva: 'C', cor: 'terra', ligado: true },
];

function projetoCom(): { familia: Familia; componente: Component } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  const componente: Component = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: 24, L: 600, A: 500, mostrarInterior: true, anguloEspelho: 90 }, modulos: MODULOS,
  };
  p.elements.qd = componente;
  editor.load(p, 'quadro-potencia.hestia.json');
  return { familia, componente };
}

describe('janela Montar quadro com peças de potência', () => {
  it('mostra itens novos, campos editáveis, desenho por tipo e regra desativável sem estilo solto', () => {
    useI18n.setState({ lang: 'pt' });
    const { componente } = projetoCom();
    const projeto = editor.store.project;
    const nada = (): void => undefined;
    const janela = renderToStaticMarkup(createElement(JanelaMontarQuadro, { quadroId: 'qd', onFechar: nada, etapaInicial: 'protecoes' }));
    const campos = MODULOS.map((m) => renderToStaticMarkup(createElement(PainelSelecionado, {
      store: editor.store, projeto, componente, esquema: montarEsquema(projeto, componente), selecao: { tipo: 'modulo' as const, id: m.id },
      dimensionamento: {}, onSelecionar: nada, onErro: nada,
    }))).join('');
    const html = janela + campos;
    for (const texto of [
      'Disjuntor 4P', 'Disjuntor 1P+N', 'Disjuntor de trilho alto', 'Caixa moldada', 'Guarda-motor',
      'Fusível 10x38', 'Fusível 14x51', 'Medidor de energia', 'Temporizador', 'Sinaleiro',
      'Voltímetro', 'Amperímetro', 'Relé falta de fase', 'Borne de passagem',
      'Capacidade de interrupção (kA)', 'Tamanho da carcaça', 'Dimensões da caixa moldada (mm)',
      'Posição de potência na placa de montagem (mm)', 'Usar caixa moldada como geral acima de 125 A',
      'data-tipo="CAIXA_MOLDADA"', 'data-tipo="SINALIZADOR"', 'data-tipo="BORNE_PASSAGEM"', 'qmj-lente-amarelo',
    ]) {
      expect(html, texto).toContain(texto);
    }
    expect(html).not.toContain('style="');
  });

  it('os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'qx_cat_disjuntor_4p', 'qx_cat_disjuntor_1p_n', 'qx_cat_disjuntor_din_alto', 'qx_cat_caixa_moldada', 'qx_cat_guarda_motor',
      'qx_cat_fusivel_10x38', 'qx_cat_fusivel_14x51', 'qx_cat_medidor_energia', 'qx_cat_temporizador', 'qx_cat_sinaleiro',
      'qx_cat_voltimetro', 'qx_cat_amperimetro', 'qx_cat_rele_falta_fase', 'qx_cat_borne_passagem',
      'qx_tipo_1P_N', 'qx_tipo_4P', 'qx_tipo_DIN_ALTO', 'qx_tipo_CAIXA_MOLDADA', 'qx_tipo_GUARDA_MOTOR', 'qx_tipo_FUSIVEL',
      'qx_tipo_MEDIDOR', 'qx_tipo_TEMPORIZADOR', 'qx_tipo_SINALIZADOR', 'qx_tipo_VOLTIMETRO', 'qx_tipo_AMPERIMETRO',
      'qx_tipo_RELE_FALTA_FASE', 'qx_tipo_BORNE_PASSAGEM',
      'qx_capacidade_interrupcao', 'qx_cor', 'qx_cor_verde', 'qx_cor_amarelo', 'qx_cor_vermelho',
      'qx_funcao_borne', 'qx_funcao_fase', 'qx_funcao_neutro', 'qx_funcao_terra', 'qx_funcao_comando',
      'qx_tamanho_carcaca', 'qx_carcaca_pequena', 'qx_carcaca_media', 'qx_carcaca_grande',
      'qx_dimensoes_potencia', 'qx_largura_mm', 'qx_altura_mm', 'qx_profundidade_mm',
      'qx_posicao_potencia', 'qx_pos_x', 'qx_pos_z', 'qx_fusivel', 'qx_fusivel_10x38', 'qx_fusivel_14x51',
      'qx_regra_caixa_moldada', 'qx_potencia_dica', 'qx_auto_caixa_moldada', 'qx_sem_posicao_potencia',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of chaves) expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
    }
  });
});
