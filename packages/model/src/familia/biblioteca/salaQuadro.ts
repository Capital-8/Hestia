import type { Familia, Parametro } from '../tipos.ts';
import type { Ponto2 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { comForma } from './eletroFormas.ts';
import { calc, contar, medida, opcao, simNao } from './geradoresApoio.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, nova } from './novosApoio.ts';
import { corposArte } from './salaQuadroArtes.ts';
import { corposMoldura, corposPendurador, corposRecheio, corposTela, MOLDURADO, PAREDE } from './salaQuadroCorpos.ts';

/*
 * Quadro de parede, comprado pronto. Fichas comerciais: moldura de MDF 30 × 40 com vidro e passe-partout (324 × 400 mm por fora,
 * janela 210 × 297) e 50 × 70 (janela 390 × 490); quadro 70 × 50 com moldura de madeira, vidro e pendurador, 20 mm de
 * profundidade; trio de 310 × 410 mm com 40 mm entre eles (980 × 410 no conjunto); tela 90 × 60 em chassi de madeira numa canaleta
 * de 30 mm. Centro a 1,60 m do piso, recomendação corrente de decoração. Larguras de régua, rebaixo, espessuras internas e pendurador são
 * estimativas de ofício.
 *
 * A PAREDE fica em y = 0 e o quadro à frente dela, de y = -P a 0, como na arandela: o encaixe na parede encosta a origem da
 * peça na face, e só nas louças conta a partir de y = P. Trocar `PAREDE` muda tudo de lado.
 */

const MATERIAIS_MOLDURA: ReadonlyArray<readonly [string, string]> = [
  ['comp_carvalho', 'Madeira clara (carvalho)'], ['comp_freijo', 'Freijó'], ['comp_nogueira', 'Madeira escura (nogueira)'],
  ['comp_branco', 'Branca'], ['comp_grafite', 'Preta'], ['comp_aluminio', 'Alumínio'], ['comp_laton', 'Dourada (latão)'],
];
const TINTAS: ReadonlyArray<readonly [string, string]> = [
  ['comp_pvc_marrom', 'Terracota'], ['comp_sage', 'Verde sálvia'], ['comp_pvc_bege', 'Areia'], ['comp_grafite', 'Grafite'],
  ['comp_tecido_camurca', 'Castanho'], ['comp_pvc_azul', 'Azul'], ['comp_branco', 'Branco'],
];

const PARAMETROS: Parametro[] = [
  medida('L', 'Largura total', 500, 200, 3000, 5),
  medida('A', 'Altura', 700, 150, 2000, 5),
  medida('P', 'Profundidade até a parede', 34, 20, 60, 1),
  medida('hCentro', 'Altura do centro ao piso', 1600, 300, 2400, 10),
  contar('nQ', 'Quadros em linha', 1, 1, 3),
  medida('entre', 'Distância entre os quadros', 40, 10, 200, 5),
  opcao('modelo', 'Modelo', 'reta', [['filete', 'Moldura com filete interno'], ['reta', 'Moldura reta (caixa ou filete)'], ['canaleta', 'Tela em canaleta'], ['tela', 'Tela sem moldura']]),
  medida('wM', 'Largura da moldura vista de frente', 20, 6, 80, 1),
  medida('passe', 'Largura do passe-partout (0 = sem)', 60, 0, 150, 5),
  medida('afast', 'Folga entre o quadro e a parede', 4, 1, 8, 1),
  simNao('vidro', 'Vidro (o material do catálogo clareia as cores da gravura)', false),
  opcao('moldura', 'Acabamento da moldura', 'comp_carvalho', MATERIAIS_MOLDURA),
  opcao('corPasse', 'Cor do passe-partout', 'comp_branco', [['comp_branco', 'Branco'], ['comp_offwhite', 'Off-white'], ['comp_grafite', 'Preto']]),
  opcao('arte', 'Gravura', 'organica', [['organica', 'Formas orgânicas'], ['arcos', 'Arcos'], ['horizonte', 'Horizonte'], ['botanica', 'Ramo com folhas'], ['lisa', 'Sem desenho']]),
  opcao('corFundo', 'Fundo da gravura', 'comp_offwhite', [['comp_offwhite', 'Papel off-white'], ['comp_branco', 'Papel branco'], ['comp_tecido_algodao', 'Tela de algodão'], ['comp_grafite', 'Preto']]),
  opcao('tinta1', 'Tinta 1', 'comp_pvc_marrom', TINTAS),
  opcao('tinta2', 'Tinta 2', 'comp_sage', TINTAS),
  opcao('tinta3', 'Tinta 3', 'comp_grafite', TINTAS),
  calc('zB', 'Cota da borda de baixo', 'max(0, hCentro - A / 2)'),
  calc('vao', 'Vão entre quadros', 'nQ > 1 ? min(entre, L * 0.1) : 0'),
  calc('wQ', 'Largura de cada quadro', '(L - (nQ - 1) * vao) / nQ'),
  calc('af', 'Folga da parede', 'min(afast, P - 14)'),
  calc('D', 'Profundidade do quadro', 'P - af'),
  calc('wF', 'Face da moldura', 'modelo == "tela" ? 0 : min(wM, wQ * 0.2, A * 0.2)'),
  calc('FM', 'Aba da canaleta', 'modelo == "canaleta" ? wF : 0'),
  calc('FR', 'Respiro da canaleta', 'modelo == "canaleta" ? 6 : 0'),
  calc('rb', 'Rebaixo', 'min(6, wF * 0.5)'),
  calc('wL', 'Espessura da régua atrás do rebaixo', 'wF - rb'),
  calc('tL', 'Espessura da aba da frente', 'modelo == "filete" ? 5 : 3'),
  calc('pas', 'Passe-partout à vista', 'min(passe, (min(wQ, A) - 2 * wF) * 0.28)'),
  calc('wR', 'Largura do recheio', 'wQ - 2 * wL - 1'),
  calc('hR', 'Altura do recheio', 'A - 2 * wL - 1'),
  calc('dT', 'Recuo da tela', 'modelo == "canaleta" ? 4 : 1.3'),
  calc('dC', 'Fundo do chassi', 'modelo == "canaleta" ? D - 6 : D'),
  calc('wT', 'Largura da tela', 'wQ - 2 * (FR + FM)'),
  calc('hT', 'Altura da tela', 'A - 2 * (FR + FM)'),
  calc('bCh', 'Sarrafo do chassi', 'min(35, wT * 0.2, hT * 0.2)'),
  calc('dP', 'Recuo da gravura', `${MOLDURADO} ? tL + 5 : dT`),
  calc('wA', 'Largura da arte', `${MOLDURADO} ? wQ - 2 * (wF + (pas >= 1 ? pas : 0)) + 2 : wT - 4`),
  calc('hA', 'Altura da arte', `${MOLDURADO} ? A - 2 * (wF + (pas >= 1 ? pas : 0)) + 2 : hT - 4`),
  calc('mA', 'Menor lado da arte', 'min(wA, hA)'),
  calc('dG', 'Apoio do prego', `${MOLDURADO} ? tL + 8.3 : (modelo == "tela" ? D - 8 : D - 5.5)`),
  calc('zG', 'Descida do pendurador', `${MOLDURADO} ? wF + 20 : (modelo == "tela" ? bCh + 1.2 : wF + FR + bCh * 0.6 - 0.8)`),
  calc('uA', 'Recuo do apoio de feltro', `${MOLDURADO} ? wL / 2 : (modelo == "tela" ? 1 + bCh / 2 : (wF + FR) / 2 + 2)`),
  calc('dA', 'Diâmetro do apoio de feltro', `clamp(${MOLDURADO} ? wL - 1 : 9, 2, 10)`),
];

/** Planta: o perfil fino de cada quadro na parede, com a linha do rebaixo. */
function simbolos(): Simbolo2D[] {
  const y0 = `${PAREDE} - P`;
  const caixa = (k: number): Ponto2[] => {
    const a = `${k} * (wQ + vao)`;
    return [[a, y0], [`${a} + wQ`, y0], [`${a} + wQ`, PAREDE], [a, PAREDE]];
  };
  const recuo = (k: number): Primitivo2D => linha(`${k} * (wQ + vao) + max(wF, 2)`, `${y0} + P * 0.35`, `${k} * (wQ + vao) + wQ - max(wF, 2)`, `${y0} + P * 0.35`);
  return [1, 2, 3].map((n) => {
    const ks = Array.from({ length: n }, (_, k) => k);
    const outros = ks.slice(1).map((k): Primitivo2D => ({ tipo: 'mascara', pontos: caixa(k), borda: true }));
    return { ...simboloPlantaMovel(caixa(0), [...outros, ...ks.map(recuo)], `nQ == ${n}`), id: `planta${n}` };
  });
}

const FAMILIA_QUADRO: Familia = comForma(nova({
  id: 'fam_quadro',
  nome: 'Quadro de parede',
  categoria: 'decoracao',
  hospedagem: 'parede',
  etiqueta: 'quadro',
  ifc: { classe: 'IFCFURNITURE' },
  descricao: 'Quadro pronto com gravura abstrata: moldura com filete interno, moldura reta (caixa alta ou filete de alumínio), tela em canaleta ou tela esticada sem moldura. Vidro, passe-partout e cores por opção, e até três quadros em linha. A altura é a do centro do quadro ao piso.',
  parametros: PARAMETROS,
  pecas: [
    bloco('quadro', 'Quadro com moldura', '(i - 1) * (wQ + vao)', `${PAREDE} - P`, 'zB', 'wQ', 'P', 'A', 'moldura', { repetir: 'nQ', quando: 'modelo != "tela"' }),
    bloco('quadroTela', 'Tela em chassi', '(i - 1) * (wQ + vao)', `${PAREDE} - P`, 'zB', 'wQ', 'P', 'A', 'corFundo', { repetir: 'nQ', quando: 'modelo == "tela"' }),
  ],
  tipos: [
    { id: 'q50x70', nome: '50 × 70 cm, caixa alta', valores: { L: 500, A: 700, P: 34, modelo: 'reta', wM: 20, passe: 60, arte: 'organica' } },
    { id: 'q30x40', nome: '30 × 40 cm, moldura com filete', valores: { L: 324, A: 400, P: 24, modelo: 'filete', wM: 25, passe: 30, moldura: 'comp_nogueira', arte: 'botanica', tinta1: 'comp_sage', tinta2: 'comp_grafite' } },
    { id: 'a3', nome: 'A3, filete de alumínio', valores: { L: 306, A: 429, P: 22, modelo: 'reta', wM: 8, passe: 0, moldura: 'comp_aluminio', arte: 'arcos' } },
    { id: 'tela90x60', nome: 'Tela 90 × 60 cm em canaleta', valores: { L: 900, A: 600, P: 34, modelo: 'canaleta', wM: 10, moldura: 'comp_grafite', arte: 'horizonte', corFundo: 'comp_tecido_algodao', tinta1: 'comp_pvc_marrom', tinta2: 'comp_pvc_bege', tinta3: 'comp_sage' } },
    { id: 'trio30x40', nome: 'Trio 30 × 40 cm', valores: { L: 1010, A: 410, P: 24, nQ: 3, entre: 40, modelo: 'reta', wM: 18, passe: 30, arte: 'organica' } },
  ],
  tipoPadrao: 'q50x70',
}), [...corposMoldura(), ...corposRecheio(), ...corposTela(), ...corposArte(), ...corposPendurador()], simbolos());

/** Quadro de parede. */
export const QUADROS_PAREDE: Familia[] = [FAMILIA_QUADRO];
