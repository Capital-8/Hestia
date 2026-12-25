import { ot } from './catalogoAberturasBase.ts';
import { openingName, type Lang } from './i18n.ts';
import type { OpeningShape } from './openingShape.ts';
import type { OpeningLeaves, OpeningType, PlanSymbol } from './openingTypes.ts';

/**
 * Tipos de catálogo com forma de vão (docs/estudo-esquadrias/34, §5): arco pleno, abatido, ogival, círculo (óculo) e empena,
 * em porta e em janela. Só entram as formas que as fontes do estudo sustentam (docs/estudo-esquadrias/20 §3.1 e §6, coleta 13
 * §3 e os estilos usuais: Romanesque = `round`, Victorian = `segmental` com flecha w/6, Arched casement = `segmental`
 * com flecha w/4, Gothic = `pointed` equilátero, Round window = `circle` com altura = largura; empena com flecha w/4).
 *
 * AS DIMENSÕES SÃO ILUSTRATIVAS. Nenhuma fonte coletada (13, 15) dá medida de porta ou janela em arco, ogival, óculo ou empena
 * (doc 20 §6: "Dimensões padrão de arco ou círculo: nenhuma fonte"). Os valores seguem medidas usuais de predefinição (porta
 * 0,90 x 2,10; janela 1,20 x 1,50 com peitoril 0,90, doc 20 §1.1 e §2.1), que são predefinição de software, não norma. Todo tipo
 * daqui leva "Dimensão ilustrativa" no campo de nota (`description`), que aparece no painel "Quadro e dados".
 *
 * Ferradura NÃO entra no catálogo: as fontes (20, 13, 15) não a tratam como tipo de esquadria; existe no modelo e no diálogo
 * (doc 32), e o usuário a cria a partir de qualquer tipo. O trapézio entra só na ficha de catálogo J1 (oitão), sem fonte de
 * medida. Códigos: P-86 a P-88, P-98, P-99, J-60 a J-64 e J-80 a J-86.
 *
 * Medida do VÃO (sem `nominalRef`), como as janelas e os portões: a forma é dimensionada pela largura e pela altura do tipo
 * (`openingShapeOf` lê `width` e `height` do tipo, não a folha). Por isso as portas daqui não usam a referência na folha.
 */

const NOTA = 'Dimensão ilustrativa';

/** Raiz de 3 sobre 2: flecha do ogival equilátero, `w · √3 / 2`, arredondada a 1 cm. */
const equilatero = (w: number): number => Math.round(w * 0.866 * 100) / 100;

function porta(id: string, code: string, name: string, width: number, height: number, shape: OpeningShape, fonte: string): OpeningType {
  return ot({ id, kind: 'door', name, code, width, height, sill: 0, leaves: 1, plan: 'swing', description: `${NOTA}. ${fonte}`, shape });
}

function janela(id: string, code: string, name: string, width: number, height: number, sill: number, leaves: OpeningLeaves, plan: PlanSymbol, shape: OpeningShape, fonte: string): OpeningType {
  return ot({ id, kind: 'window', name, code, width, height, sill, leaves, plan, description: `${NOTA}. ${fonte}`, shape }, 'mat_aluminio');
}

const CATALOGO_FORMAS_PT: OpeningType[] = [
  porta('ot_parcop_90x210', 'P-86', 'Porta em arco pleno 90 x 210', 0.9, 2.1, { kind: 'round', width: 0.9, height: 2.1 }, 'Forma: arco pleno.'),
  porta('ot_parcoab_90x210', 'P-87', 'Porta em arco abatido 90 x 210', 0.9, 2.1, { kind: 'segmental', width: 0.9, height: 2.1, rise: 0.15 }, 'Forma: arco abatido, flecha w/6.'),
  porta('ot_pogival_90x210', 'P-88', 'Porta em arco ogival 90 x 210', 0.9, 2.1, { kind: 'pointed', width: 0.9, height: 2.1, rise: equilatero(0.9) }, 'Forma: ogival equilátero, flecha w·√3/2.'),
  // Portas altas em arco (P-98 e P-99), madeira: 2,40 m de vão, sem `nominalRef`.
  porta('ot_parcop_90x240', 'P-98', 'Porta em arco pleno 90 x 240', 0.9, 2.4, { kind: 'round', width: 0.9, height: 2.4 }, 'Forma: arco pleno.'),
  porta('ot_parcoab_120x240', 'P-99', 'Porta em arco abatido 120 x 240', 1.2, 2.4, { kind: 'segmental', width: 1.2, height: 2.4, rise: 0.2 }, 'Forma: arco abatido, flecha w/6.'),
  janela('ot_jarcop_120x150', 'J-60', 'Janela em arco pleno 120 x 150', 1.2, 1.5, 0.9, 1, 'fixed', { kind: 'round', width: 1.2, height: 1.5 }, 'Forma: arco pleno.'),
  janela('ot_jarcoab_120x150', 'J-61', 'Janela em arco abatido 120 x 150 (2 folhas)', 1.2, 1.5, 0.9, 2, 'hinged', { kind: 'segmental', width: 1.2, height: 1.5, rise: 0.3 }, 'Forma: arco abatido, flecha w/4.'),
  janela('ot_jogival_80x150', 'J-62', 'Janela em arco ogival 80 x 150', 0.8, 1.5, 0.9, 1, 'fixed', { kind: 'pointed', width: 0.8, height: 1.5, rise: equilatero(0.8) }, 'Forma: ogival equilátero, flecha w·√3/2.'),
  janela('ot_joculo_80x80', 'J-63', 'Janela circular (óculo) 80 x 80', 0.8, 0.8, 1.1, 1, 'fixed', { kind: 'circle', width: 0.8, height: 0.8 }, 'Forma: círculo, altura igual à largura.'),
  janela('ot_jempena_100x100', 'J-64', 'Janela em empena 100 x 100', 1.0, 1.0, 1.0, 1, 'fixed', { kind: 'gable', width: 1.0, height: 1.0, rise: 0.25 }, 'Forma: empena, flecha w/4.'),
  // Óculos de 60 e 90 cm e meia-lua de 120 x 60 (J-80 a J-82).
  janela('ot_joculo_60x60', 'J-80', 'Janela circular (óculo) 60 x 60', 0.6, 0.6, 1.1, 1, 'fixed', { kind: 'circle', width: 0.6, height: 0.6 }, 'Forma: círculo, altura igual à largura.'),
  janela('ot_joculo_90x90', 'J-81', 'Janela circular (óculo) 90 x 90', 0.9, 0.9, 1.1, 1, 'fixed', { kind: 'circle', width: 0.9, height: 0.9 }, 'Forma: círculo, altura igual à largura.'),
  janela('ot_jmeialua_120x60', 'J-82', 'Janela em meia-lua 120 x 60', 1.2, 0.6, 1.5, 1, 'fixed', { kind: 'round', width: 1.2, height: 0.6 }, 'Forma: meia-lua, arco pleno com altura igual à metade da largura.'),
  // Arco pleno, ogival, trapézio de oitão e empena (J-83 a J-86).
  janela('ot_jarcop_100x180', 'J-83', 'Janela em arco pleno 100 x 180', 1.0, 1.8, 0.9, 1, 'fixed', { kind: 'round', width: 1.0, height: 1.8 }, 'Forma: arco pleno.'),
  janela('ot_jogival_80x200', 'J-84', 'Janela em arco ogival 80 x 200', 0.8, 2.0, 0.7, 1, 'fixed', { kind: 'pointed', width: 0.8, height: 2.0, rise: equilatero(0.8) }, 'Forma: ogival equilátero, flecha w·√3/2.'),
  janela('ot_jtrapezio_200x100', 'J-85', 'Janela em trapézio 200 x 100', 2.0, 1.0, 1.5, 1, 'fixed', { kind: 'trapezoid', width: 2.0, height: 1.0, topWidth: 0.6 }, 'Forma: trapézio simétrico, topo 60 cm (docs/estudo-esquadrias/32).'),
  janela('ot_jempena_150x120', 'J-86', 'Janela em empena 150 x 120', 1.5, 1.2, 1.5, 1, 'fixed', { kind: 'gable', width: 1.5, height: 1.2, rise: 0.375 }, 'Forma: empena, flecha w/4.'),
];

/** Catálogo de tipos com forma de vão no idioma pedido (nomes são gerados na criação). */
export function catalogoFormas(lang: Lang = 'pt'): OpeningType[] {
  return CATALOGO_FORMAS_PT.map((x) => ({ ...x, name: openingName(x.name, lang), ...(x.shape ? { shape: { ...x.shape } } : {}) }));
}
