import type { Familia, Peca, Tipo } from '../tipos.ts';
import { PECAS_BASE } from './cozinhaBases.ts';
import { conectoresDe } from './conectores.ts';
import { chapaCorpo, comprimento, derivado, enumerado, familia, FITA } from './cozinhaComum.ts';
import { deitada, emPe, FERRAGENS, frente, fundo6, lateral, METAL, peNivelador, puxadorAlca } from './marcenariaKit.ts';
import { bloco, placaY } from './novosApoio.ts';

/*
 * Torres de cozinha (ficha E7-cozinha): torre de forno e paneleiro. Medidas em milímetros.
 *
 * Nicho do forno, medidas com fonte (manuais e fichas de fornos de embutir de 60 cm vendidos no Brasil):
 * - 580 × 560 × 560 (A × L × P) para um forno de 595 × 595 × 565 e 36 kg: ficha do BO260AR,
 *   https://www.brastemp.com.br/forno-eletrico-de-embutir-brastemp-inox-bo260ar/p?skuId=129
 * - luz de 558 a 565 mm, fundo do gabinete retirado e respiros de 450 × 35 e 400 × 40 mm: figuras da página 11 de
 *   https://elettromec.com.br/wp-content/uploads/2025/05/Manual-5-1.pdf
 * - 560 × 600 com 570 mm de profundidade mínima, ar circulando atrás do forno e 2 parafusos de fixação no nicho:
 *   https://product-hub-prd.madeiramadeira.com.br/328275/documents/fff3a820-1dfa-4d67-bf41-4010c78155ee269501079oe8mbmxabr17rev08.pdf
 * Os desenhos dos dois últimos não trazem rótulo de eixo legível: confira no manual do forno comprado antes de cortar.
 * O resto (respiro de 55 mm, réguas, travessas, prateleiras e folgas) é prática de marcenaria, PROPOSTA do Hestia (ADR 0049 R5).
 */

const TAMPAS = [
  { valor: 'sem', rotulo: 'Sem tampo' },
  { valor: 'comum', rotulo: 'Comum (25 mm)' },
  { valor: 'engrossado', rotulo: 'Engrossado (38 mm)' },
];

/** Contorno de chapa deitada com o respiro na borda de trás: recorte de `duto` de fundo entre duas abas de 55 mm que chegam à parede. */
const comRespiro = (larg: string, aba: string): Partial<Peca> => ({
  contorno: {
    tipo: 'poligono',
    pontos: [['0', '0'], [larg, '0'], [larg, 'P'], [`${larg} - ${aba}`, 'P'], [`${larg} - ${aba}`, 'P - duto'], [aba, 'P - duto'], [aba, 'P'], ['0', 'P']],
  },
});

/** Prateleiras reguláveis de um compartimento, repartidas em `nCol` colunas: 1 mm de folga por lado e 20 mm de recuo. */
const prateleiras = (id: string, nome: string, n: string, z0: string, luz: string): Peca => {
  const col = `floor((i - 1) / ${n})`;
  return deitada(id, nome, 'prateleira', `esp + 1 + ${col} * (wCol + esp)`, '20', `${z0} + (i - ${n} * ${col}) * (${luz} - ${n} * esp) / (${n} + 1) + (i - 1 - ${n} * ${col}) * esp`, 'wCol - 2', 'yFundo - 20', {
    repetir: `nCol * ${n}`, quando: `${n} > 0`,
  });
};

/** Puxador em alça junto da borda que abre: na folha única, à direita; no par, um de cada lado do meio. */
const puxadorPorta = (id: string, nome: string, z: string, comp: string): Peca =>
  puxadorAlca(id, nome, 'vertical', 'nPt == 1 ? L - 28 : (i == 1 ? L / 2 - 26 : L / 2 + 14)', '-18', z, comp, '12', '12', { repetir: 'nPt' });

const porta = (id: string, nome: string, z: string, alt: string): Peca =>
  frente(id, nome, 'porta', '(i - 1) * L / nPt + 2', '-18', z, 'L / nPt - 4', alt, { repetir: 'nPt' });

/** Forno de embutir genérico: equipamento, não peça de marcenaria (grupo de ferragens = fora da lista de corte). */
const FORNO = { grupo: FERRAGENS, quando: 'temForno > 0' };
const PECAS_FORNO: Peca[] = [
  bloco('fornoCorpo', 'Forno: corpo', '(L - 555) / 2', '0', 'zNicho', '555', 'min(545, P - 40)', 'hFr - 20', METAL, FORNO),
  placaY('fornoPorta', 'Forno: porta de vidro', 'generica', 'xFr', '-12', 'zNicho + 2', 'wFr', 'hFr - 103', '12', 'mat_preto', { ...FORNO, contorno: { tipo: 'retangulo', raioCanto: '3' } }),
  placaY('fornoVisor', 'Forno: visor de vidro escuro', 'generica', 'xFr + 70', '-14', 'zNicho + 60', 'wFr - 140', 'hFr - 260', '2', 'comp_aco_preto_fosco', { ...FORNO, contorno: { tipo: 'retangulo', raioCanto: '12' } }),
  placaY('fornoPainel', 'Forno: painel de comandos', 'generica', 'xFr', '-12', 'zNicho + hFr - 98', 'wFr', '96', '12', METAL, { ...FORNO, contorno: { tipo: 'retangulo', raioCanto: '3' } }),
  placaY('fornoVisorHora', 'Forno: mostrador', 'generica', 'L / 2 - 60', '-14', 'zNicho + hFr - 70', '120', '40', '2', 'mat_preto', FORNO),
  placaY('fornoBotao', 'Forno: botão', 'generica', 'xFr + wFr * (i == 1 ? 0.2 : 0.8) - 20', '-28', 'zNicho + hFr - 70', '40', '40', '16', 'mat_preto', { ...FORNO, repetir: '2', contorno: { tipo: 'retangulo', raioCanto: '19.9' } }),
  puxadorAlca('fornoPuxador', 'Forno: puxador', 'horizontal', 'xFr + 50', '-12', 'zNicho + hFr - 150', 'wFr - 100', '16', '18', FORNO),
];

const PECAS_TORRE_FORNO: Peca[] = [
  // Caixa: laterais inteiras sobre a base, topo entre elas; base, prateleiras do nicho e topo têm o respiro atrás.
  lateral('latE', 'Lateral esquerda', '0', '0', 'zBase', 'P', 'A - zBase'),
  lateral('latD', 'Lateral direita', 'L - esp', '0', 'zBase', 'P', 'A - zBase'),
  deitada('base', 'Base com respiro', 'base', '0', '0', 'rodape', 'L', 'P', comRespiro('L', '(esp + 55)')),
  deitada('topo', 'Topo com respiro', 'topo', 'esp', '0', 'A - esp', 'wI', 'P', comRespiro('wI', '55')),
  emPe('rodap', 'Rodapé com respiro', 'rodape', 'esp', '50', '0', 'wI', 'rodape', {
    quando: 'rodape > 0',
    contorno: { tipo: 'poligono', pontos: [['0', '0'], ['wI', '0'], ['wI', 'rodape'], ['(wI + wResp) / 2', 'rodape'], ['(wI + wResp) / 2', 'rodape - 25'], ['(wI - wResp) / 2', 'rodape - 25'], ['(wI - wResp) / 2', 'rodape'], ['0', 'rodape']] },
  }),
  peNivelador('pe', 'Pé regulável', '60 + (i - 1 - nPeL * floor((i - 1) / nPeL)) * (L - 120) / (nPeL - 1)', 'i <= nPeL ? 100 : P - 100', 'rodape', { repetir: '2 * nPeL', quando: 'rodape > 0' }),
  // Nicho: prateleira de apoio de 25 mm com travessa por baixo da borda da frente; sem fundo neste trecho.
  deitada('divBaixa', 'Prateleira de apoio do forno', 'divisoria', 'esp', '0', 'zApoio', 'wI', 'P', { espessura: '25', chapa: 'mdf25', ...comRespiro('wI', '55') }),
  emPe('travApoio', 'Travessa frontal da prateleira do forno', 'travessa', 'esp', '0', 'zApoio - 60', 'wI', '60', { fita: { s: FITA } }),
  deitada('divAlta', 'Teto do nicho com respiro', 'divisoria', 'esp', '0', 'zFornoTopo', 'wI', 'P', comRespiro('wI', '55')),
  // Luz maior que 565: montante na frente e régua no plano das portas fecham o que sobra de cada lado do forno.
  emPe('montante', 'Montante do nicho', 'travessa', 'i == 1 ? esp + wSobra - wMont : L - esp - wSobra', '0', 'zNicho', 'wMont', 'hForno', { repetir: '2', quando: 'wSobra >= 12', veio: 'b', fita: { l: FITA, o: FITA } }),
  frente('regua', 'Régua de fechamento lateral', 'porta', 'i == 1 ? 2 : L - 2 - wReg', '-18', 'zNicho', 'wReg', 'hForno', { papel: 'frente_gaveta', repetir: '2', quando: 'wReg >= 12' }),
  frente('reguaAlta', 'Régua de fechamento sobre o forno', 'porta', 'xFr', '-18', 'zNicho + hFr + 4', 'wFr', 'hForno - hFr - 4', { papel: 'frente_gaveta', veio: 'a', quando: 'hForno - hFr >= 20 && L >= 600 && wI >= 558' }),
  // Fundos só nos armários, entre as laterais e afastados da parede pelo respiro.
  fundo6('fundo', 'Fundo do armário inferior', 'esp', 'yFundo', 'zBase', 'wI', 'zApoio - zBase'),
  fundo6('fundoAlto', 'Fundo do armário superior', 'esp', 'yFundo', 'zFornoTopo + esp', 'wI', 'A - 2 * esp - zFornoTopo'),
  emPe('travParede', 'Travessa de fixação na parede', 'travessa', 'esp', 'P - 18', 'A - esp - 80', 'wI', '80', { espessura: '18', chapa: 'mdf18' }),
  // Armários de baixo e de cima.
  lateral('apoioMeio', 'Divisória do armário inferior', 'esp + wCol', 'esp', 'zBase', 'yFundo - esp', 'zApoio - zBase', { papel: 'divisoria', quando: 'nCol == 2' }),
  lateral('divCima', 'Divisória do armário superior', 'esp + wCol', '0', 'zFornoTopo + esp', 'yFundo', 'A - 2 * esp - zFornoTopo', { papel: 'divisoria', quando: 'nCol == 2' }),
  prateleiras('pratBaixa', 'Prateleira do armário inferior', 'nPrB', 'zBase', 'luzB'),
  prateleiras('pratAlta', 'Prateleira do armário superior', 'nPrA', '(zFornoTopo + esp)', 'luzA'),
  porta('portaBaixa', 'Porta inferior', 'rodape + 2', 'hPB'),
  puxadorPorta('puxadorBaixo', 'Puxador inferior', 'zNicho - 22 - min(160, hPB - 60)', 'min(160, hPB - 60)'),
  porta('portaAlta', 'Porta superior', 'zFornoTopo + 2', 'hPA'),
  puxadorPorta('puxadorAlto', 'Puxador superior', 'zFornoTopo + 22', 'min(160, max(40, hPA - 60))'),
  ...PECAS_FORNO,
];

const TIPOS_TORRE_FORNO: Tipo[] = [
  { id: 'T60', nome: 'Torre de forno 60', valores: { L: 600 } },
  { id: 'T70', nome: 'Torre de forno 70', valores: { L: 700 } },
];

/** Dobradiças de uma folha pela altura: até 900 mm 2, até 1600 3, até 2200 4, acima 5. */
const dobradicas = (h: string): string => `(${h} <= 900 ? 2 : ${h} <= 1600 ? 3 : ${h} <= 2200 ? 4 : 5)`;

/** Torre alta com nicho ventilado para forno de embutir, armário inferior e armário superior. */
export const FAMILIA_TORRE_FORNO: Familia = familia({
  id: 'fam_torre_forno',
  nome: 'Torre de forno',
  descricao: 'Torre alta de cozinha com nicho para forno de embutir (prateleira reforçada, sem fundo e com respiro de cima a baixo), armário inferior e armário superior com prateleiras. O forno desenhado é genérico e só aparece quando cabe: largura de 600 mm, luz de 558 mm ou mais e profundidade de 560 mm ou mais.',
  parametros: [
    comprimento('L', 'Largura', 600, 350, 1400, 10),
    comprimento('A', 'Altura', 2100, 1400, 2700, 10),
    comprimento('P', 'Profundidade', 580, 350, 950, 10),
    comprimento('hForno', 'Altura do nicho do forno', 600, 500, 700, 10, 'tipo'),
    comprimento('rodape', 'Altura do rodapé', 100, 80, 120, 10, 'tipo'),
    chapaCorpo(),
    { id: 'forno', nome: 'Mostrar o forno', tipo: 'booleano', escopo: 'instancia', padrao: true, grupo: 'Construção' },
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('zBase', 'Cota do topo da base', 'rodape + esp'),
    derivado('interior', 'Altura interna entre base e topo', 'A - esp - zBase'),
    derivado('hBaixo', 'Altura do compartimento inferior', 'round(clamp(interior * 0.25, 300, 800))'),
    derivado('zNicho', 'Cota do fundo do nicho do forno', 'zBase + hBaixo'),
    derivado('zFornoTopo', 'Cota do topo do nicho do forno', 'zNicho + hForno'),
    derivado('hCima', 'Altura do compartimento superior', 'A - esp - zFornoTopo'),
    derivado('duto', 'Respiro entre o fundo e a parede', '55'),
    derivado('yFundo', 'Face frontal do fundo (Y)', 'P - duto - 6'),
    derivado('wI', 'Luz entre as laterais', 'L - 2 * esp'),
    derivado('wResp', 'Largura do respiro do rodapé', 'min(300, wI * 0.6)'),
    derivado('zApoio', 'Cota de baixo da prateleira do forno', 'zNicho - 25'),
    derivado('nPt', 'Folhas de porta por armário', 'L > 620 ? 2 : 1'),
    derivado('nPeL', 'Pés por fileira', 'L > 900 ? 3 : 2'),
    derivado('nCol', 'Colunas de prateleira', 'wI > 800 ? 2 : 1'),
    derivado('wCol', 'Luz de cada coluna', '(wI - (nCol - 1) * esp) / nCol'),
    derivado('luzB', 'Altura livre do armário inferior', 'zApoio - zBase'),
    derivado('luzA', 'Altura livre do armário superior', 'hCima - esp'),
    derivado('nPrB', 'Prateleiras do armário inferior', 'clamp(ceil(luzB / 450) - 1, 0, 4)'),
    derivado('nPrA', 'Prateleiras do armário superior', 'clamp(ceil(luzA / 450) - 1, 0, 4)'),
    derivado('hPB', 'Altura da porta inferior', 'zNicho - rodape - 4'),
    derivado('hPA', 'Altura da porta superior', 'A - zFornoTopo - 4'),
    derivado('wSobra', 'Sobra de luz de cada lado do forno', 'max(0, floor((wI - 564) / 2))'),
    derivado('wMont', 'Largura do montante', 'clamp(wSobra, 12, 70)'),
    derivado('wFr', 'Largura da frente do forno', '595'),
    derivado('xFr', 'Início da frente do forno', '(L - wFr) / 2'),
    derivado('wReg', 'Largura da régua lateral', 'floor(xFr - 4)'),
    derivado('hFr', 'Altura da frente do forno', 'hForno >= 570 ? min(595, hForno) : 455'),
    derivado('temForno', 'O forno cabe e está ligado', 'forno && L >= 600 && wI >= 558 && P >= 560 ? 1 : 0'),
  ],
  pecas: PECAS_TORRE_FORNO,
  ferragens: [
    { id: 'dobradica', nome: 'Dobradiça', quantidade: `nPt * (${dobradicas('hPB')} + ${dobradicas('hPA')})` },
    { id: 'puxador', nome: 'Puxador', quantidade: '2 * nPt' },
    { id: 'pe_armario_100', nome: 'Pé regulável', quantidade: '2 * nPeL' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: '4 * nCol * (nPrB + nPrA)', quando: 'nPrB + nPrA > 0' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '16' },
  ],
  conectores: conectoresDe('torre'),
  tipos: TIPOS_TORRE_FORNO,
  tipoPadrao: 'T60',
});

const TIPOS_PANELEIRO: Tipo[] = [
  { id: 'PL40', nome: 'Paneleiro 40', valores: { L: 400 } },
  { id: 'PL50', nome: 'Paneleiro 50', valores: { L: 500 } },
];

/** Torre baixa com quatro gavetas altas e carcaça completa. */
export const FAMILIA_PANELEIRO: Familia = familia({
  id: 'fam_paneleiro',
  nome: 'Paneleiro',
  descricao: 'Torre baixa de cozinha com carcaça completa e quatro gavetas altas empilhadas.',
  parametros: [
    comprimento('L', 'Largura', 400, 250, 1200, 10),
    comprimento('A', 'Altura', 900, 600, 2400, 10),
    comprimento('P', 'Profundidade', 560, 250, 950, 10),
    comprimento('rodape', 'Altura do rodapé', 100, 80, 120, 10, 'tipo'),
    chapaCorpo(),
    enumerado('tampo', 'Tampo', 'comum', TAMPAS),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('tampoEsp', 'Espessura do tampo', 'tampo == "sem" ? 0 : (tampo == "comum" ? 25 : 38)'),
    derivado('hCorpo', 'Altura do corpo', 'A - tampoEsp'),
    derivado('zBase', 'Cota do topo da base', 'rodape + esp'),
    derivado('vao', 'Vão interno útil', 'hCorpo - zBase'),
    derivado('yFundo', 'Face frontal do fundo (Y)', 'P - 21'),
    derivado('li', 'Largura interna', 'L - 2 * esp'),
    derivado('pg', 'Profundidade da gaveta', 'P - 30'),
    derivado('hG', 'Altura de cada gaveta', 'floor(vao / 4)'),
  ],
  pecas: PECAS_BASE,
  aninhados: [
    {
      id: 'gaveta',
      nome: 'Gaveta',
      familiaId: 'fam_gaveta',
      tipoId: 'alta',
      valores: { L: 'li', A: 'hG', P: 'pg' },
      origem: ['esp', '0', 'zBase + (i - 1) * hG'],
      repetir: '4',
    },
  ],
  ferragens: [
    { id: 'corredica', nome: 'Corrediça telescópica', quantidade: '4' },
    { id: 'puxador', nome: 'Puxador', quantidade: '4' },
  ],
  conectores: conectoresDe('torre'),
  tipos: TIPOS_PANELEIRO,
  tipoPadrao: 'PL40',
});

