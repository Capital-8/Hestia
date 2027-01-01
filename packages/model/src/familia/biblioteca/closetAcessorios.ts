import type { Familia } from '../tipos.ts';
import { apoioDeTras, FOLGA_TUBO, LUZ_REFORCO, prateleiraDeCalcado, RECUO_RODAPE, reforcoFrontal, travessaDeParede, Y_TUBO } from './marcenariaClosetPecas.ts';
import { cabideiro, caixaDeGaveta, deitada, emPe, frenteComRecorte, fundo6, lateral } from './marcenariaKit.ts';
import { chapa, comprimento, derivado, inteiro, nova } from './novosApoio.ts';

/*
 * Acessórios avulsos de closet, em MDF do catálogo padrão: sapateira (prateleiras inclinadas com batente), cabideiro (tubo e maleiro) e
 * gaveteiro (fileira de gavetas com frente). Todos com laterais até o piso, base sobre rodapé recuado, topo e fundo de 6 mm entre as
 * laterais. A FRENTE fica em y = 0. Medidas em mm.
 *
 * Com fonte: fundo de 6 e tubo 2 cm atrás do meio (guia do marceneiro Arauco); tubo de 30 × 15 até 1200 mm (Salice); corrediça de
 * 46 × 12,7 (Hettich KA 4532). Prática de marcenaria, ESTIMATIVA a validar com o marceneiro: calçado adulto de 300 mm com 180 a 200 mm
 * de vão, prateleira a 15 graus com batente de 40, reforço de 45 e apoio de trás acima de 800 mm de luz, rodapé de 60 recuado 40.
 */

const CORPO = chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']);
const ESP = derivado('esp', 'Espessura do corpo', 'corpo.esp');

// ───────────────────────── sapateira ─────────────────────────

/** Altura do batente (mm), da face de baixo da prateleira: sobra cerca de 22 mm para o calçado encostar. */
const BATENTE = 40;

/** Sapateira aberta: `nPrat` prateleiras inclinadas com batente na frente, e a base reta como mais um nível quando a altura deixa. */
export const FAMILIA_CLOSET_SAPATEIRA: Familia = nova({
  id: 'fam_closet_sapateira',
  nome: 'Sapateira de closet',
  categoria: 'marcenaria',
  descricao: 'Sapateira aberta de closet: prateleiras inclinadas para a frente com batente que segura o calçado, entre laterais, base, topo e fundo de 6 mm, sobre rodapé recuado.',
  parametros: [
    comprimento('L', 'Largura', 800, 400, 1200, 10),
    comprimento('P', 'Profundidade', 340, 300, 400, 5),
    comprimento('A', 'Altura', 1100, 900, 1400, 10),
    inteiro('nPrat', 'Número de prateleiras', 4, 2, 8),
    { id: 'inclinacao', nome: 'Inclinação das prateleiras', tipo: 'angulo', escopo: 'instancia', padrao: 15, min: 0, max: 20, passo: 1, grupo: 'Dimensões' },
    comprimento('rodape', 'Altura do rodapé', 60, 40, 150, 10),
    CORPO,
    ESP,
    derivado('wI', 'Largura interna', 'L - 2 * esp'),
    derivado('zBase', 'Topo da base', 'rodape + esp'),
    derivado('yBat', 'Recuo do batente (não passa da frente ao tombar)', `ceil(${BATENTE} * sin(inclinacao)) + 1`),
    derivado('pPrat', 'Profundidade da prateleira de calçado', 'floor(P - 6 - yBat - esp - 0.1)'),
    derivado('hInc', 'Altura ocupada pela prateleira inclinada', 'ceil((pPrat + esp) * sin(inclinacao) + esp)'),
    derivado('hLivre', 'Altura para repartir', 'A - esp - zBase - hInc'),
    derivado('folgada', 'Reparte também sob a primeira e sobre a última', 'floor(hLivre / (nPrat + 1)) >= 170 ? 1 : 0'),
    derivado('passoP', 'Passo entre prateleiras', 'folgada == 1 ? floor(hLivre / (nPrat + 1)) : floor((hLivre - 90) / (nPrat - 1))'),
    derivado('zPri', 'Canto da frente da primeira prateleira', 'zBase + (folgada == 1 ? passoP : 0)'),
  ],
  pecas: [
    lateral('latE', 'Lateral esquerda', '0', '0', '0', 'P', 'A'),
    lateral('latD', 'Lateral direita', 'L - esp', '0', '0', 'P', 'A'),
    deitada('base', 'Base', 'base', 'esp', '0', 'rodape', 'wI', 'P - 6'),
    deitada('topo', 'Topo', 'topo', 'esp', '0', 'A - esp', 'wI', 'P - 6'),
    fundo6('fundo', 'Fundo', 'esp', 'P - 6', 'rodape', 'wI', 'A - rodape'),
    emPe('rodape_', 'Rodapé', 'travessa', 'esp', RECUO_RODAPE, '0', 'wI', 'rodape'),
    apoioDeTras('rodapeTras', 'Apoio de trás da base', 'esp', 'wI', { quando: `wI > ${LUZ_REFORCO}` }),
    reforcoFrontal('topoRef', 'Reforço do topo', 'esp', '0', 'A - esp', 'wI', { quando: `wI > ${LUZ_REFORCO}` }),
    ...prateleiraDeCalcado({ id: 'prateleira', nome: 'Prateleira de calçado', x: 'esp', larg: 'wI', y: 'yBat', z: 'zPri + (i - 1) * passoP', prof: 'pPrat', batente: BATENTE, graus: 'inclinacao' }, { repetir: 'nPrat' }),
  ],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30 (4 por prateleira fixa)', quantidade: '8 + nPrat * 4' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' },
  ],
  tipos: [
    { id: 'sap80', nome: 'Sapateira 0,80 m (4 prateleiras)', valores: { L: 800, nPrat: 4 } },
    { id: 'sap120', nome: 'Sapateira 1,20 m (6 prateleiras)', valores: { L: 1200, nPrat: 6 } },
    { id: 'sap50', nome: 'Sapateira 0,50 m (3 prateleiras)', valores: { L: 500, nPrat: 3 } },
  ],
  tipoPadrao: 'sap80',
});

// ───────────────────────── cabideiro ─────────────────────────

/** Módulo de cabideiro: tubo oblongo com suportes sob uma prateleira de maleiro, com fundo e rodapé. */
export const FAMILIA_CLOSET_CABIDEIRO: Familia = nova({
  id: 'fam_closet_cabideiro',
  nome: 'Cabideiro de closet',
  categoria: 'marcenaria',
  descricao: 'Módulo de cabideiro de closet: tubo metálico oblongo com suportes e prateleira superior de maleiro, entre laterais, base, topo e fundo de 6 mm, sobre rodapé recuado.',
  parametros: [
    comprimento('L', 'Largura', 800, 400, 1200, 10),
    comprimento('P', 'Profundidade', 550, 400, 650, 10),
    comprimento('A', 'Altura', 2000, 1500, 2400, 10),
    comprimento('hBarra', 'Altura da barra', 1700, 1000, 2200, 10),
    comprimento('rodape', 'Altura do rodapé', 60, 40, 150, 10),
    CORPO,
    ESP,
    derivado('wI', 'Largura interna', 'L - 2 * esp'),
    derivado('zBase', 'Topo da base', 'rodape + esp'),
    derivado('hMal', 'Altura útil do maleiro', `clamp(A - 2 * esp - hBarra - ${FOLGA_TUBO + 10}, 250, 450)`),
    derivado('zPrat', 'Cota da prateleira superior', 'A - 2 * esp - hMal'),
    derivado('zBarra', 'Eixo do tubo', `min(hBarra, zPrat - ${FOLGA_TUBO})`),
  ],
  pecas: [
    lateral('latE', 'Lateral esquerda', '0', '0', '0', 'P', 'A'),
    lateral('latD', 'Lateral direita', 'L - esp', '0', '0', 'P', 'A'),
    deitada('base', 'Base', 'base', 'esp', '0', 'rodape', 'wI', 'P - 6'),
    deitada('topo', 'Topo', 'topo', 'esp', '0', 'A - esp', 'wI', 'P - 6'),
    fundo6('fundo', 'Fundo', 'esp', 'P - 6', 'rodape', 'wI', 'A - rodape'),
    emPe('rodape_', 'Rodapé', 'travessa', 'esp', RECUO_RODAPE, '0', 'wI', 'rodape'),
    apoioDeTras('rodapeTras', 'Apoio de trás da base', 'esp', 'wI', { quando: `wI > ${LUZ_REFORCO}` }),
    deitada('pratSup', 'Prateleira superior', 'prateleira', 'esp', '0', 'zPrat', 'wI', 'P - 6'),
    reforcoFrontal('pratSupRef', 'Reforço da prateleira superior', 'esp', '0', 'zPrat', 'wI', { quando: `wI > ${LUZ_REFORCO}` }),
    travessaDeParede('fixacao', 'Travessa de fixação na parede', 'esp', 'wI'),
    ...cabideiro('barra', 'Tubo do cabideiro', 'esp', Y_TUBO, 'zBarra', 'wI'),
  ],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '12' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '12' },
    { id: 'suporte_cabide', nome: 'Suporte de barra de cabide', quantidade: '2' },
  ],
  tipos: [
    { id: 'cab80', nome: 'Cabideiro 0,80 m', valores: { L: 800, A: 2000, hBarra: 1700 } },
    { id: 'cab120', nome: 'Cabideiro 1,20 m', valores: { L: 1200, A: 2000, hBarra: 1700 } },
    { id: 'cab50', nome: 'Cabideiro 0,50 m (curto)', valores: { L: 500, A: 1500, hBarra: 1150 } },
  ],
  tipoPadrao: 'cab80',
});

// ───────────────────────── gaveteiro ─────────────────────────

/** Gaveteiro avulso: `nGav` gavetas completas em uma coluna, com recorte de pega na frente, sobre rodapé recuado. */
export const FAMILIA_CLOSET_GAVETEIRO: Familia = nova({
  id: 'fam_closet_gaveteiro',
  nome: 'Gaveteiro de closet',
  categoria: 'marcenaria',
  descricao: 'Gaveteiro avulso de closet: gavetas com caixa de 15 mm, corrediça telescópica e recorte de pega na frente, entre laterais, base, topo e fundo, sobre rodapé recuado. As frentes ficam em y = 0.',
  parametros: [
    comprimento('L', 'Largura', 600, 400, 900, 10),
    comprimento('P', 'Profundidade', 500, 400, 600, 10),
    comprimento('A', 'Altura', 900, 600, 1200, 10),
    inteiro('nGav', 'Número de gavetas', 4, 2, 6),
    CORPO,
    ESP,
    derivado('wI', 'Largura interna', 'L - 2 * esp'),
    derivado('nCx', 'Caixas de gaveta', 'nGav'),
    derivado('rodape', 'Altura do rodapé', '60'),
    derivado('zBase', 'Topo da base', 'rodape + esp'),
    derivado('hGav', 'Altura de cada frente', 'floor((A - esp - zBase - 3 * (nGav + 1)) / nGav)'),
    derivado('hCx', 'Altura da caixa da gaveta', 'hGav - 40'),
    derivado('pCx', 'Profundidade da caixa da gaveta', 'floor((P - 6 - 18 - 10) / 50) * 50'),
  ],
  pecas: [
    lateral('latE', 'Lateral esquerda', '0', '0', '0', 'P', 'A'),
    lateral('latD', 'Lateral direita', 'L - esp', '0', '0', 'P', 'A'),
    deitada('base', 'Base', 'base', 'esp', '0', 'rodape', 'wI', 'P - 6'),
    deitada('topo', 'Topo', 'topo', 'esp', '0', 'A - esp', 'wI', 'P - 6'),
    fundo6('fundo', 'Fundo', 'esp', 'P - 6', 'rodape', 'wI', 'A - rodape'),
    emPe('rodape_', 'Rodapé', 'travessa', 'esp', '40', '0', 'wI', 'rodape'),
    frenteComRecorte('frente', 'Frente da gaveta', 'esp + 3', '0', 'zBase + 3 + (i - 1) * (hGav + 3)', 'wI - 6', 'hGav', 'min(140, wI / 3)', '26', { repetir: 'nGav' }),
    ...caixaDeGaveta({ id: 'gav', nome: 'Gaveta', x: 'esp', vao: 'wI', y: '18', prof: 'pCx', z: 'zBase + 9 + (i - 1) * (hGav + 3)', alt: 'hCx' }, { repetir: 'nCx' }),
  ],
  ferragens: [
    { id: 'corredica', nome: 'Corrediça telescópica (par)', quantidade: 'nGav' },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '12' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' },
  ],
  tipos: [
    { id: 'gav60', nome: 'Gaveteiro 0,60 m (4 gavetas)', valores: { L: 600, nGav: 4 } },
    { id: 'gav40', nome: 'Gaveteiro 0,40 m (3 gavetas)', valores: { L: 400, nGav: 3 } },
    { id: 'gav90', nome: 'Gaveteiro 0,90 m (5 gavetas)', valores: { L: 900, nGav: 5, A: 1100 } },
  ],
  tipoPadrao: 'gav60',
});

/** Acessórios de closet (sapateira, cabideiro e gaveteiro), na ordem da galeria. */
export const CLOSET_ACESSORIOS: Familia[] = [FAMILIA_CLOSET_SAPATEIRA, FAMILIA_CLOSET_CABIDEIRO, FAMILIA_CLOSET_GAVETEIRO];
