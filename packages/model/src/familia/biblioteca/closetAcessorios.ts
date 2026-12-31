import type { Familia } from '../tipos.ts';
import { caixaDeGaveta, deitada, emPe, frenteComRecorte, fundo6, lateral } from './marcenariaKit.ts';
import { bloco, chapa, chapaZ, comprimento, derivado, FITA_PVC, inteiro, nova, placaX } from './novosApoio.ts';

/*
 * Acessórios avulsos de closet, em MDF do catálogo padrão: sapateira (prateleiras para calçado), cabideiro (módulo com barra e
 * prateleira superior) e gaveteiro (fileira de gavetas com frente). Todos com laterais, base e topo, parametrizáveis em largura.
 * A FRENTE fica em y = 0. Medidas em mm; montagem PROPOSTA do Hestia, a validar com o marceneiro. Valor típico de mercado (conferir).
 */

const F = { fita: { n: FITA_PVC }, veio: 'b' as const };
const CORPO = chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']);
const ESP = derivado('esp', 'Espessura do corpo', 'corpo.esp');

// ───────────────────────── sapateira ─────────────────────────

/** Sapateira aberta: `nPrat` prateleiras de calçado entre base e topo, com profundidade de 340 mm. */
export const FAMILIA_CLOSET_SAPATEIRA: Familia = nova({
  id: 'fam_closet_sapateira',
  nome: 'Sapateira de closet',
  categoria: 'marcenaria',
  descricao: 'Sapateira aberta de closet: laterais, base, topo e prateleiras de calçado repartidas igualmente na altura. Sem portas e sem fundo.',
  parametros: [
    comprimento('L', 'Largura', 800, 400, 1200, 10),
    comprimento('P', 'Profundidade', 340, 300, 400, 5),
    comprimento('A', 'Altura', 1100, 900, 1400, 10),
    inteiro('nPrat', 'Número de prateleiras', 4, 2, 8),
    CORPO,
    ESP,
    derivado('wI', 'Largura interna', 'L - 2 * esp'),
    derivado('vaoP', 'Vão entre prateleiras', '(A - 2 * esp - nPrat * esp) / (nPrat + 1)'),
  ],
  pecas: [
    placaX('latE', 'Lateral esquerda', 'lateral', '0', '0', '0', 'P', 'A', 'esp', 'corpo', F),
    placaX('latD', 'Lateral direita', 'lateral', 'L - esp', '0', '0', 'P', 'A', 'esp', 'corpo', F),
    chapaZ('base', 'Base', 'base', 'esp', '0', '0', 'wI', 'P', 'esp', 'corpo', F),
    chapaZ('topo', 'Topo', 'topo', 'esp', '0', 'A - esp', 'wI', 'P', 'esp', 'corpo', F),
    chapaZ('prateleira', 'Prateleira de calçado', 'prateleira', 'esp', '0', 'esp + i * vaoP + (i - 1) * esp', 'wI', 'P', 'esp', 'corpo', { ...F, repetir: 'nPrat' }),
  ],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: 'nPrat * 4' },
  ],
  tipos: [
    { id: 'sap80', nome: 'Sapateira 0,80 m (4 prateleiras)', valores: { L: 800, nPrat: 4 } },
    { id: 'sap120', nome: 'Sapateira 1,20 m (6 prateleiras)', valores: { L: 1200, nPrat: 6 } },
    { id: 'sap50', nome: 'Sapateira 0,50 m (3 prateleiras)', valores: { L: 500, nPrat: 3 } },
  ],
  tipoPadrao: 'sap80',
});

// ───────────────────────── cabideiro ─────────────────────────

/** Módulo de cabideiro: barra de cabide metálica e prateleira superior, sem fundo. */
export const FAMILIA_CLOSET_CABIDEIRO: Familia = nova({
  id: 'fam_closet_cabideiro',
  nome: 'Cabideiro de closet',
  categoria: 'marcenaria',
  descricao: 'Módulo de cabideiro de closet: barra metálica de cabide e prateleira superior, entre laterais, base e topo. Sem fundo, para encostar na parede.',
  parametros: [
    comprimento('L', 'Largura', 800, 400, 1200, 10),
    comprimento('P', 'Profundidade', 550, 400, 650, 10),
    comprimento('A', 'Altura', 2000, 1500, 2400, 10),
    comprimento('hBarra', 'Altura da barra', 1700, 1000, 2200, 10),
    CORPO,
    ESP,
    derivado('wI', 'Largura interna', 'L - 2 * esp'),
    derivado('zBarra', 'Cota da barra', 'min(hBarra, A - 360)'),
    derivado('zPrat', 'Cota da prateleira superior', 'A - 300'),
  ],
  pecas: [
    placaX('latE', 'Lateral esquerda', 'lateral', '0', '0', '0', 'P', 'A', 'esp', 'corpo', F),
    placaX('latD', 'Lateral direita', 'lateral', 'L - esp', '0', '0', 'P', 'A', 'esp', 'corpo', F),
    chapaZ('base', 'Base', 'base', 'esp', '0', '0', 'wI', 'P', 'esp', 'corpo', F),
    chapaZ('topo', 'Topo', 'topo', 'esp', '0', 'A - esp', 'wI', 'P', 'esp', 'corpo', F),
    chapaZ('pratSup', 'Prateleira superior', 'prateleira', 'esp', '0', 'zPrat', 'wI', 'P', 'esp', 'corpo', F),
    bloco('barra', 'Barra de cabide', 'esp + 18', 'P / 2 - 12', 'zBarra', 'wI - 36', '24', '24', 'comp_cromado'),
    bloco('suporteE', 'Suporte da barra esquerdo', 'esp', 'P / 2 - 12', 'zBarra - 6', '18', '24', '36', 'comp_cromado'),
    bloco('suporteD', 'Suporte da barra direito', 'L - esp - 18', 'P / 2 - 12', 'zBarra - 6', '18', '24', '36', 'comp_cromado'),
  ],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '12' },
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
    emPe('rodape_', 'Rodapé', 'rodape', 'esp', '40', '0', 'wI', 'rodape'),
    frenteComRecorte('frente', 'Frente da gaveta', 'esp + 3', '0', 'zBase + 3 + (i - 1) * (hGav + 3)', 'wI - 6', 'hGav', 'min(140, wI / 3)', '26', { repetir: 'nGav' }),
    ...caixaDeGaveta({ id: 'gav', nome: 'Gaveta', x: 'esp', vao: 'wI', y: '18', prof: 'pCx', z: 'zBase + 9 + (i - 1) * (hGav + 3)', alt: 'hCx' }, { repetir: 'nGav' }),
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
