import type { Familia } from '../tipos.ts';
import { comCorposNo3d, MADEIRA, opcao, OPCOES_ESTRUTURA } from './geradoresApoio.ts';
import { pernaQuadrada } from './geradoresFormas.ts';
import { MAD_BASE } from './mesasBases.ts';
import { corposDoTampo, parametroAcabTampo } from './mesasTampo.ts';
import {
  canalDoFundo, DA_FRENTE, DO_CORPO, painel, parametroAcabCorpo, parametroAcabPorta, parametroAcabPuxador, puxadorBarra, type Acabada,
} from './moveisChapa.ts';
import { corposDe, madeira, pecasDe, veioEmPe, type PecaDeMadeira } from './moveisMadeira.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import {
  bloco, chapa, chapaZ, comprimento, derivado, enumerado, ESP_TAMPO, FITA_PVC, fitaDoTampo, MATERIAL_TAMPO, nova, TIPOS_TAMPO,
} from './novosApoio.ts';

/*
 * Mesa de escritório com gaveteiro, montada como na marcenaria. À esquerda, caixa de chapa (laterais, base, travessas de cima e
 * fundo em canal) sobre um quadro de rodapé recuado, com três gavetas completas em corrediça telescópica. À direita, dois pés
 * afunilados com saias, e um painel de fundo que trava os dois lados. Medidas em mm; as internas são estimativas do Hestia.
 */

const M = MAD_BASE;
const DA_GAVETA: Acabada = { corte: 'gavetaChapa', visual: 'comp_branco' };
const FUNDO: Acabada = { corte: 'mat_fundo', visual: 'acabCorpo', chapa: 'mdf6' };
const FUNDO_GAVETA: Acabada = { corte: 'mat_fundo', visual: 'comp_branco', chapa: 'mdf6' };
const RODAPE: Acabada = { corte: 'corpo', visual: 'comp_rodape' };
/** Peça que não aparece com o móvel fechado: quina viva no 3D. */
const OCULTA = { raio: '0', aresta: '0' };
/** Corrediça de 450 mm: a caixa da gaveta tem o mesmo comprimento. */
const CG = '450';
const FRENTE_DO_CORPO = { fita: { o: FITA_PVC }, veio: 'b' as const, emPe: true };
/** Largura interna do gaveteiro. */
const LI = 'gW - 2 * esp';

const lateral = (id: string, nome: string, x: string, face: 'a' | 'b'): PecaDeMadeira =>
  painel(id, nome, 'x', [x, 'yC', 'hR'], ['esp', 'yT - yC', 'hB - hR'], DO_CORPO, {
    papel: 'lateral', ...FRENTE_DO_CORPO, usinagens: canalDoFundo(face, 'yT - 17 - yC', '0', '7', 'hB - hR'),
  });

const caixa: PecaDeMadeira[] = [
  lateral('latGE', 'Lateral externa do gaveteiro', 'xG', 'b'),
  lateral('latGD', 'Lateral interna do gaveteiro', 'xG + gW - esp', 'a'),
  painel('baseG', 'Base do gaveteiro', 'z', ['xG + esp', 'yC', 'hR'], [LI, 'yT - yC', 'esp'], DO_CORPO, {
    papel: 'base', fita: { s: FITA_PVC }, usinagens: canalDoFundo('b', '0', 'yT - 17 - yC', LI, '7'),
  }),
  painel('travGF', 'Travessa de cima, frente', 'z', ['xG + esp', 'yC', 'hB - esp'], [LI, '80', 'esp'], DO_CORPO, { ...OCULTA, papel: 'travessa', fita: { s: FITA_PVC } }),
  painel('travGT', 'Travessa de cima, trás', 'z', ['xG + esp', 'yT - 96', 'hB - esp'], [LI, '80', 'esp'], DO_CORPO, { ...OCULTA, papel: 'travessa' }),
  painel('fundoG', 'Fundo do gaveteiro (corte com mais 7 mm por lado, para o canal)', 'y', ['xG + esp', 'yT - 16', 'hR + esp'], [LI, '6', 'hB - hR - esp'], FUNDO, { ...OCULTA, papel: 'fundo', veio: 'livre', emPe: true }),
  painel('rodapeF', 'Rodapé recuado, frente', 'y', ['xG + 25', 'yC + 40', '0'], ['gW - 50', '18', 'hR'], RODAPE, { papel: 'rodape' }),
  painel('rodapeT', 'Rodapé, trás', 'y', ['xG + 25', 'yT - 48', '0'], ['gW - 50', '18', 'hR'], RODAPE, { papel: 'rodape' }),
  painel('rodapeL', 'Rodapé, lados', 'x', ['i == 1 ? xG + 25 : xG + gW - 43', 'yC + 58', '0'], ['18', 'yT - yC - 106', 'hR'], RODAPE, { papel: 'rodape', repetir: '2' }),
];

/** Gaveta `i` (de baixo para cima): caixa com 13 mm de cada lado para a corrediça e frente sobreposta de 18 mm. */
const Z_CAIXA = 'zF + (i - 1) * (hF + 3) + esp + 12';
const X_CAIXA = 'xG + esp + 13';
const gavetas: PecaDeMadeira[] = [
  painel('frenteG', 'Frente de gaveta', 'y', ['xG + 1.5', 'yF', 'zF + (i - 1) * (hF + 3)'], ['gW - 3', '18', 'hF'], DA_FRENTE, {
    papel: 'frente_gaveta', repetir: '3', fita: { n: FITA_PVC, s: FITA_PVC, l: FITA_PVC, o: FITA_PVC }, raio: '2', aresta: '1.5',
  }),
  painel('gavE', 'Lateral esquerda da gaveta', 'x', [X_CAIXA, 'yF + 18', Z_CAIXA], ['espG', CG, 'hG'], DA_GAVETA, {
    ...OCULTA, papel: 'lateral', repetir: '3', fita: { n: FITA_PVC }, usinagens: canalDoFundo('b', '0', '9', CG, '7'),
  }),
  painel('gavD', 'Lateral direita da gaveta', 'x', [`${X_CAIXA} + lG + espG`, 'yF + 18', Z_CAIXA], ['espG', CG, 'hG'], DA_GAVETA, {
    ...OCULTA, papel: 'lateral', repetir: '3', fita: { n: FITA_PVC }, usinagens: canalDoFundo('a', '0', '9', CG, '7'),
  }),
  painel('gavT', 'Traseira da gaveta', 'y', [`${X_CAIXA} + espG`, `yF + 18 + ${CG} - espG`, `${Z_CAIXA} + 16`], ['lG', 'espG', 'hG - 16'], DA_GAVETA, { ...OCULTA, papel: 'painel', repetir: '3', fita: { n: FITA_PVC } }),
  painel('gavF', 'Fundo da gaveta (corte com mais 7 mm por lado, para o canal)', 'z', [`${X_CAIXA} + espG`, 'yF + 18', `${Z_CAIXA} + 10`], ['lG', CG, '6'], FUNDO_GAVETA, { ...OCULTA, papel: 'fundo', veio: 'livre', repetir: '3' }),
];

const pes = ([['peD1', 'Pé direito frontal', '40'], ['peD2', 'Pé direito traseiro', 'P - 40 - eP']] as const).map(([id, nome, y]): PecaDeMadeira => ({
  peca: bloco(id, nome, 'L - 40 - eP', y, '0', 'eP', 'eP', 'hB', M),
  corpo: veioEmPe(pernaQuadrada(`${id}Corpo`, nome, 'L - 40 - eP / 2', `${y} + eP / 2`, '0', 'eP', 'eP * 0.62', 'hB', M)),
}));
/** Vão livre entre o gaveteiro e os pés. */
const VAO = 'L - 40 - eP - xG - gW';
const fundoDaMesa = madeira('modest', 'Painel de fundo da mesa', 'y', 'xG + gW', 'P - 49 - eP / 2', 'hB * 0.45', VAO, '18', 'hB * 0.55', M, { papel: 'fundo', raio: '2', aresta: '1.5', espiga: { eixo: 'x', mm: 8 } });
/** Painel que trava os dois lados: chapa de 18 mm com fita na borda de baixo, a única à vista. */
const painelDeFundo: PecaDeMadeira = { ...fundoDaMesa, peca: { ...fundoDaMesa.peca, chapa: 'mdf18', fita: { s: FITA_PVC } } };
const quadro: PecaDeMadeira[] = [
  ...pes,
  madeira('saiaF', 'Saia da frente (vão das pernas)', 'y', 'xG + gW', '46', 'hB - 50', VAO, '22', '50', M, { raio: '2', aresta: '1.5', espiga: { eixo: 'x', mm: 3 } }),
  madeira('saiaD', 'Saia lateral direita', 'x', 'L - 68', '40 + eP', 'hB - 80', '22', 'P - 80 - 2 * eP', '80', M, { raio: '2', aresta: '1.5', espiga: { eixo: 'y', mm: 4 } }),
  painelDeFundo,
];

const partes = [...caixa, ...gavetas, ...quadro];
const tampos = TIPOS_TAMPO.map(([t]) => chapaZ(`tampo_${t}`, `Tampo (${t})`, 'tampo', '0', '0', 'hB', 'L', 'P', 'espT', MATERIAL_TAMPO[t]!, {
  quando: `tipoTampo == "${t}"`, ...fitaDoTampo(t), veio: 'a',
}));

const BASE: Familia = nova({
  id: 'fam_mesa_escritorio_gavetas',
  nome: 'Mesa de escritório com gavetas',
  categoria: 'mobiliario',
  descricao: 'Mesa de escritório de 740 mm com gaveteiro de 3 gavetas completas em corrediça telescópica à esquerda, sobre rodapé recuado, e dois pés afunilados com saia à direita, travados por painel de fundo; tampo em madeira, vidro, mármore ou quartzo.',
  parametros: [
    comprimento('L', 'Largura', 1400, 1000, 2000),
    comprimento('A', 'Altura', 740, 700, 780),
    comprimento('P', 'Profundidade', 700, 550, 850),
    comprimento('gW', 'Largura do gaveteiro', 450, 350, 600, 10),
    chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']),
    chapa('gavetaChapa', 'Chapa da caixa das gavetas', 'mdf15', ['mdf15', 'mdf18']),
    enumerado('tipoTampo', 'Tipo de tampo', 'madeira', TIPOS_TAMPO),
    parametroAcabTampo(),
    parametroAcabCorpo(),
    parametroAcabPorta('Acabamento das frentes'),
    opcao(M, 'Acabamento dos pés e saias', MADEIRA, OPCOES_ESTRUTURA),
    parametroAcabPuxador(),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('espG', 'Espessura da caixa das gavetas', 'gavetaChapa.esp'),
    derivado('espT', 'Espessura do tampo', ESP_TAMPO),
    derivado('hB', 'Altura do corpo', 'A - espT'),
    derivado('hR', 'Altura do rodapé', '70'),
    derivado('zF', 'Início da primeira frente', 'hR'),
    derivado('hF', 'Altura de cada frente', '(hB - zF - 3 * 3) / 3'),
    derivado('hG', 'Altura da caixa da gaveta', 'hF - 2 * esp - 24'),
    derivado('lG', 'Largura interna da gaveta', 'gW - 2 * esp - 26 - 2 * espG'),
    derivado('xG', 'Recuo lateral do gaveteiro', '15'),
    derivado('yF', 'Face das frentes', '28'),
    derivado('yC', 'Início do corpo do gaveteiro', 'yF + 20'),
    derivado('yT', 'Fim do corpo do gaveteiro', 'P - 20'),
    derivado('eP', 'Espessura do pé', '50'),
  ],
  pecas: [...tampos, ...pecasDe(partes)],
  corpos: [
    ...corposDoTampo('tampo3d', { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '6' }, ['L / 2', 'P / 2', 'hB']),
    ...corposDe(partes),
    puxadorBarra('x', 'xG + gW / 2', 'yF', 'zF + (i - 1) * (hF + 3) + hF / 2', '3'),
  ],
  ferragens: [
    { id: 'corredica', nome: 'Corrediça telescópica 450', quantidade: '3' },
    { id: 'puxador', nome: 'Puxador 128 mm', quantidade: '3' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '12' },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '32' },
    { id: 'pe', nome: 'Pé regulável', quantidade: '6' },
  ],
  tipos: [
    { id: 'g140', nome: 'Com gavetas 1,40 m (1400 × 700)', valores: { L: 1400, P: 700, gW: 450 } },
    { id: 'g160', nome: 'Com gavetas 1,60 m (1600 × 750)', valores: { L: 1600, P: 750, gW: 450 } },
    { id: 'g120', nome: 'Com gavetas 1,20 m (1200 × 600)', valores: { L: 1200, P: 600, gW: 400 } },
  ],
  tipoPadrao: 'g140',
});

/** Escritório com gaveteiro de 3 gavetas à esquerda e dois pés à direita; o gaveteiro aparece tracejado sob o tampo na planta. */
export const FAMILIA_MESA_ESCRITORIO_GAVETAS: Familia = comCorposNo3d({
  ...BASE,
  simbolos: [simboloPlantaMovel([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], [
    linha('xG + gW', '0', 'xG + gW', 'P', true),
  ])],
});
