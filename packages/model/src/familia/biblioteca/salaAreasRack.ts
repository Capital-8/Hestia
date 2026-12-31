import type { Peca } from '../tipos.ts';
import { conectoresDe } from './conectores.ts';
import { deitada, emPe, FERRAGENS, frente, fundo6, lateral, puxadorAlca } from './marcenariaKit.ts';
import { comRecorteAtras, emDuasPartes } from './marcenariaPainelPecas.ts';
import { material } from './novosApoio.ts';
import { chapaCorpo, comprimento, criarFamilia, derivado } from './salaAreasComum.ts';

/*
 * Rack baixo, montado como na oficina: base inteira sobre pés torneados, laterais e duas divisórias, tampo de 25 mm que cobre as
 * portas, fundo de 6 mm em três panos (o do meio com recorte para os cabos) e prateleiras em pinos. As portas são sobrepostas:
 * cobrem a lateral e a divisória, com 2 mm de folga nas bordas e sob o tampo; acima de 700 mm de vão viram duas folhas.
 *
 * Fundo de 6 mm: guia do marceneiro Arauco. Prateleira de 18 mm com mais de 800 mm de luz leva reforço de 40 mm sob a borda da
 * frente. Pé a cada 1100 mm no máximo (terceiro par acima de 1500 mm de largura) e travessa sob a base para não envergar: prática
 * de marcenaria (estimativa), a validar com o marceneiro. Medidas em mm.
 */

const ALTURA_PE = '60';
const ESP_TAMPO = '25';

const PARAMETROS = [
  comprimento('L', 'Largura', 1800, 800, 3000),
  comprimento('A', 'Altura', 500, 300, 1000),
  comprimento('P', 'Profundidade', 400, 250, 750),
  chapaCorpo(),
  material('materialPe', 'Material dos pés', 'comp_carvalho'),
  derivado('esp', 'Espessura do corpo', 'corpo.esp'),
  derivado('zBase', 'Cota do topo da base', `${ALTURA_PE} + esp`),
  derivado('hCorpo', 'Altura do corpo (sem tampo)', `A - ${ESP_TAMPO}`),
  derivado('hNicho', 'Altura dos nichos', 'hCorpo - zBase'),
  derivado('vInt', 'Vão interno entre laterais', 'L - 2 * esp'),
  derivado('vNicho', 'Largura de cada nicho lateral', 'floor((vInt - 2 * esp) / 3)'),
  derivado('vMeio', 'Largura do nicho do meio', 'vInt - 2 * esp - 2 * vNicho'),
  derivado('hPorta', 'Altura da porta', `hCorpo - ${ALTURA_PE} - 2`),
  derivado('wFrente', 'Largura da frente de cada lado', 'vNicho + 2 * esp - 4'),
  derivado('folhas', 'Folhas de porta em cada lado', 'vNicho > 700 ? 2 : 1'),
  derivado('wPorta', 'Largura de cada porta', 'floor((wFrente - 4 * (folhas - 1)) / folhas)'),
  derivado('nPrat', 'Prateleiras em cada nicho', 'hNicho < 230 ? 0 : (hNicho > 700 ? 2 : 1)'),
  derivado('hLuz', 'Luz entre prateleiras', 'floor((hNicho - nPrat * esp) / (nPrat + 1))'),
  derivado('nPe', 'Pares de pés', 'L <= 1500 ? 2 : (L <= 2400 ? 3 : 4)'),
];

const X_MEIO = '2 * esp + vNicho';
const X_DIR = '3 * esp + vNicho + vMeio';
/** Eixo da segunda divisória, onde se emendam base, tampo e travessa que passam da chapa (acima de 2730 mm). */
const X_JUNTA = '2.5 * esp + vNicho + vMeio';
const COMP_PUX = 'min(120, hPorta - 60)';

/** Prateleira em pinos (1 mm de folga por lado) e, quando o vão passa de 800 mm, o reforço sob a borda da frente. */
const prateleira = (id: string, nome: string, x: string, vao: string, recuoFundo: number): Peca[] => {
  const z = 'zBase + i * hLuz + (i - 1) * esp';
  return [
    deitada(id, nome, 'prateleira', `${x} + 1`, '20', z, `${vao} - 2`, `P - 26 - ${recuoFundo}`, { repetir: 'nPrat', quando: 'nPrat > 0' }),
    emPe(`${id}Ref`, `${nome}: reforço da frente`, 'travessa', `${x} + 1`, '20', `${z} - 40`, `${vao} - 2`, '40', { fita: { s: 'fita_pvc' }, repetir: 'nPrat', quando: `nPrat > 0 && ${vao} > 800` }),
  ];
};

const porta = (id: string, nome: string, x: string, quando?: string): Peca =>
  frente(id, nome, 'porta', x, '-18', ALTURA_PE, 'wPorta', 'hPorta', quando ? { quando } : {});
/** Puxador junto da borda livre da porta: `x` é a face esquerda da alça. */
const puxador = (id: string, nome: string, x: string, quando?: string): Peca =>
  puxadorAlca(id, nome, 'vertical', x, '-18', `hCorpo - 32 - (${COMP_PUX})`, COMP_PUX, '10', '10', quando ? { quando } : {});

const PECAS: Peca[] = [
  // Pé torneado comprado pronto: 32 mm no piso e 45 mm na base; os cantos ficam a 60 mm das faces.
  {
    id: 'pe', nome: 'Pé torneado', papel: 'bloco', eixo: 'z', repetir: '2 * nPe', grupo: FERRAGENS, material: 'materialPe', veio: 'livre',
    origem: ['54 + (i > nPe ? i - 1 - nPe : i - 1) * (L - 140) / (nPe - 1)', 'i > nPe ? P - 76 : 44', '0'],
    tamanho: ['32', '32'], espessura: ALTURA_PE, contorno: { tipo: 'retangulo', raioCanto: '15.9' }, deformar: [{ tipo: 'afunilar', eixo: 'z', escala: '1.4' }],
  },
  ...emDuasPartes(emPe('travBase', 'Travessa sob a base', 'travessa', '100', 'P / 2 - esp / 2', `${ALTURA_PE} - 40`, 'L - 200', '40', { fita: { s: 'fita_pvc' }, quando: 'L > 1500' }), X_JUNTA),
  ...emDuasPartes(deitada('base', 'Base', 'base', '0', '0', ALTURA_PE, 'L', 'P', { fita: { s: 'fita_pvc', l: 'fita_pvc', o: 'fita_pvc' } }), X_JUNTA),
  lateral('latE', 'Lateral esquerda', '0', '0', 'zBase', 'P', 'hNicho'),
  lateral('latD', 'Lateral direita', 'L - esp', '0', 'zBase', 'P', 'hNicho'),
  lateral('div1', 'Divisória 1', 'esp + vNicho', '0', 'zBase', 'P', 'hNicho', { papel: 'divisoria' }),
  lateral('div2', 'Divisória 2', `${X_DIR} - esp`, '0', 'zBase', 'P', 'hNicho', { papel: 'divisoria' }),
  fundo6('fundoE', 'Fundo do nicho esquerdo', 'esp', 'P - 6', 'zBase', 'vNicho', 'hNicho'),
  fundo6('fundoD', 'Fundo do nicho direito', X_DIR, 'P - 6', 'zBase', 'vNicho', 'hNicho'),
  // Passa-fio: o fundo do meio tem um recorte de 160 × 60 mm em cima, alinhado com o recorte do tampo.
  fundo6('fundoC', 'Fundo do nicho do meio, com passa-fio', X_MEIO, 'P - 6', 'zBase', 'vMeio', 'hNicho', {
    contorno: {
      tipo: 'poligono',
      pontos: [['0', '0'], ['vMeio', '0'], ['vMeio', 'hNicho'], ['vMeio / 2 + 80', 'hNicho'], ['vMeio / 2 + 80', 'hNicho - 60'], ['vMeio / 2 - 80', 'hNicho - 60'], ['vMeio / 2 - 80', 'hNicho'], ['0', 'hNicho']],
      raios: ['0', '0', '0', '8', '0', '0', '8', '0'],
    },
  }),
  ...prateleira('pratE', 'Prateleira esquerda', 'esp', 'vNicho', 0),
  ...prateleira('pratD', 'Prateleira direita', X_DIR, 'vNicho', 0),
  ...prateleira('pratC', 'Prateleira do aparelho', X_MEIO, 'vMeio', 30),
  ...emDuasPartes(deitada('tampo', 'Tampo', 'tampo', '0', '-18', 'hCorpo', 'L', 'P + 18', { espessura: ESP_TAMPO, material: 'mat_tampo', chapa: 'mdf25', fita: { s: 'fita_pvc', l: 'fita_pvc', o: 'fita_pvc' } }), X_JUNTA, (x) => comRecorteAtras(x, 'L / 2', 120, 30)),
  porta('portaE', 'Porta esquerda', '2'),
  porta('portaE2', 'Porta esquerda, segunda folha', '2 + wFrente - wPorta', 'folhas == 2'),
  porta('portaD', 'Porta direita', 'L - 2 - wPorta'),
  porta('portaD2', 'Porta direita, segunda folha', 'L - 2 - wFrente', 'folhas == 2'),
  puxador('puxadorE', 'Puxador esquerdo', '2 + wPorta - 36'),
  puxador('puxadorE2', 'Puxador esquerdo, segunda folha', '2 + wFrente - wPorta + 26', 'folhas == 2'),
  puxador('puxadorD', 'Puxador direito', 'L - 2 - wPorta + 26'),
  puxador('puxadorD2', 'Puxador direito, segunda folha', 'L - 2 - wFrente + wPorta - 36', 'folhas == 2'),
];

export const FAMILIA_RACK = criarFamilia({
  id: 'fam_rack',
  nome: 'Rack',
  descricao: 'Rack baixo com três nichos: portas com prateleira nos lados e nicho aberto no meio com prateleira para aparelho e passa-fio, fundo de 6 mm, tampo e pés torneados.',
  parametros: PARAMETROS,
  planos: [],
  pecas: PECAS,
  aninhados: [],
  ferragens: [
    { id: 'dobradica', nome: 'Dobradiça', quantidade: '(hPorta <= 900 ? 2 : hPorta <= 1600 ? 3 : hPorta <= 2200 ? 4 : 5) * 2 * folhas' },
    { id: 'puxador', nome: 'Puxador', quantidade: '2 * folhas' },
    { id: 'pe', nome: 'Pé torneado de 60 mm', quantidade: '2 * nPe' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: '12 * nPrat' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '16' },
  ],
  conectores: conectoresDe('movel'),
  tipos: [
    { id: 'rack140', nome: 'Rack 1400', valores: { L: 1400 } },
    { id: 'rack180', nome: 'Rack 1800', valores: { L: 1800 } },
    { id: 'rack200', nome: 'Rack 2000', valores: { L: 2000 } },
  ],
  tipoPadrao: 'rack180',
});
