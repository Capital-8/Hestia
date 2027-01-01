import type { Parametro, Peca } from '../tipos.ts';
import { FITA_PVC } from './geralApoio.ts';
import { caixaDeGaveta, deitada, emPe, FERRAGENS, frente, frenteComRecorte, fundo6, lateral, METAL, par, peNivelador, puxadorAlca, TOPO } from './marcenariaKit.ts';
import { derivado } from './novosApoio.ts';

/*
 * Gabinetes de banheiro montados como na oficina, para as famílias `fam_bancada_banheiro`, `fam_gabinete_banheiro` e
 * `fam_bancada_cuba`. Aqui fica só o MDF e a ferragem do gabinete; pedra, cuba, válvula e torneira são de cada família.
 *
 * Vazio da hidráulica: largura da cuba + 40 mm, do fundo do móvel até a frente, e 220 mm abaixo da cuba. A gaveta que cruza esse
 * vazio vira uma caixa em U: duas caixas estreitas presas na mesma frente e na mesma contrafrente, com o meio aberto para o sifão.
 *
 * Com fonte: corrediça telescópica 46 × 12,7 mm (Hettich KA 4532); fundo de 6 mm (guia do marceneiro Arauco). Folga de 13 mm por
 * lado da gaveta, 4 mm entre portas, rodapé recuado 50 mm: referência de montagem da casa. O resto (vazio da hidráulica, travessas
 * de 80 mm, pé de 100 mm, bolso atrás da pega) é prática de marcenaria, estimativa.
 */

type N = string | number;
type Extra = Partial<Peca>;

const PORTA18 = { material: 'mat_porta', chapa: 'mdf18', espessura: '18' } as const;
/** Altura reservada abaixo da pedra: 150 mm de cuba de embutir + 220 mm de válvula e sifão. */
const VAZIO = 370;

/** Fundo de 6 mm com um recorte aberto no alto (`larg` × daí até a borda de cima, a partir da cota local `h0`), para registros e sifão. */
function fundoComRecorte(id: string, nome: string, x: N, y: N, z: N, larg: string, alt: string, recorte: string, h0: string, extra: Extra = {}): Peca {
  const a = `(${par(larg)} - ${par(recorte)}) / 2`;
  const b = `(${par(larg)} + ${par(recorte)}) / 2`;
  return fundo6(id, nome, x, y, z, larg, alt, {
    contorno: { tipo: 'poligono', pontos: [['0', '0'], [larg, '0'], [larg, alt], [b, alt], [b, h0], [a, h0], [a, alt], ['0', alt]] }, ...extra,
  });
}

/** Travessa frontal de 80 mm em pé, com um bolso de 48 mm atrás de cada pega: os dedos entram pelo recorte e descem por trás da frente. */
function travessaComBolsos(id: string, y: N, z: N, centros: readonly string[], larguraBolso: string, quando: string): Peca {
  const w = 'L - 2 * esp';
  const pontos: Array<[string, string]> = [['0', '0'], [w, '0'], [w, '80']];
  for (const c of [...centros].reverse()) {
    const a = `${c} - ${par(larguraBolso)} / 2`; const b = `${c} + ${par(larguraBolso)} / 2`;
    pontos.push([b, '80'], [b, '32'], [a, '32'], [a, '80']);
  }
  pontos.push(['0', '80']);
  return emPe(id, 'Travessa frontal sob o tampo', 'travessa', 'esp', y, z, w, '80', { quando, ...(centros.length === 0 ? {} : { contorno: { tipo: 'poligono', pontos } }) });
}

export interface GavetaEmU {
  id: string;
  nome: string;
  /** Face da lateral esquerda e luz do vão do gabinete. */
  x: N;
  vao: N;
  /** Face de trás da frente e profundidade da caixa. */
  y: N;
  prof: N;
  z: N;
  alt: N;
  /** Abertura do meio: início (absoluto) e luz. */
  vaoX: N;
  vaoW: N;
}

/**
 * Gaveta em U: duas caixas estreitas, uma de cada lado do sifão, com contrafrente única de 15 mm (parafusada na frente), traseira e
 * fundo de 6 mm próprios de cada lado e uma corrediça em cada lateral de fora. Nenhuma peça ocupa o vão do meio, a não ser a contrafrente.
 */
export function caixaEmU(g: GavetaEmU, extra: Extra = {}): Peca[] {
  const x0 = `${par(g.x)} + 13`;
  const x1 = `${par(g.x)} + ${par(g.vao)} - 13`;
  const v0 = par(g.vaoX);
  const v1 = `(${v0} + ${par(g.vaoW)})`;
  const zc = `${par(g.z)} + 6`;
  const hc = `${par(g.alt)} - 6`;
  const yt = `${par(g.y)} + ${par(g.prof)} - 15`;
  const chapa15 = { espessura: '15', chapa: 'mdf15', fita: TOPO, veio: 'a' as const, ...extra };
  const lat = (k: string, nome: string, x: string, y: N, prof: N): Peca => lateral(`${g.id}${k}`, `${g.nome}: ${nome}`, x, y, zc, prof, hc, chapa15);
  const pe = (k: string, nome: string, x: string, y: N, larg: string): Peca => emPe(`${g.id}${k}`, `${g.nome}: ${nome}`, 'painel', x, y, zc, larg, hc, chapa15);
  const fundo = (k: string, nome: string, x: string, larg: string): Peca => ({
    id: `${g.id}${k}`, nome: `${g.nome}: ${nome}`, papel: 'fundo', eixo: 'z', origem: [x, String(g.y), String(g.z)], tamanho: [larg, String(g.prof)], espessura: '6', material: 'mat_fundo', chapa: 'mdf6', veio: 'livre', ...extra,
  });
  const corredica = (k: string, x: string): Peca => ({
    id: `${g.id}${k}`, nome: `${g.nome}: corrediça`, papel: 'generica', eixo: 'x', origem: [x, String(g.y), `${zc} + (${hc}) / 2 - 23`], tamanho: [String(g.prof), '46'], espessura: '12.7',
    material: METAL, veio: 'livre', grupo: FERRAGENS, ...extra,
  });
  return [
    lat('LatE', 'lateral de fora, esquerda', x0, g.y, g.prof),
    lat('LatD', 'lateral de fora, direita', `${x1} - 15`, g.y, g.prof),
    lat('RecE', 'lateral junto ao sifão, esquerda', `${v0} - 15`, `${par(g.y)} + 15`, `${par(g.prof)} - 15`),
    lat('RecD', 'lateral junto ao sifão, direita', v1, `${par(g.y)} + 15`, `${par(g.prof)} - 15`),
    pe('Contra', 'contrafrente', `${x0} + 15`, g.y, `${par(g.vao)} - 56`),
    pe('TrasE', 'traseira esquerda', `${x0} + 15`, yt, `${v0} - 15 - (${x0} + 15)`),
    pe('TrasD', 'traseira direita', `${v1} + 15`, yt, `${x1} - 15 - (${v1} + 15)`),
    fundo('FundoE', 'fundo esquerdo', x0, `${v0} - (${x0})`),
    fundo('FundoD', 'fundo direito', v1, `${x1} - ${v1}`),
    corredica('CorE', String(g.x)),
    corredica('CorD', `${par(g.x)} + ${par(g.vao)} - 12.7`),
  ];
}

// ───────────────────────── fam_bancada_banheiro: gabinete sobre pés, com portas ou gavetas ─────────────────────────

/** Derivados do gabinete da bancada (usam `cuW`, `cx`, `cy` e `hC` da família). */
export const DERIVADOS_BANCADA_BANHEIRO: Parametro[] = [
  derivado('zPedra', 'Cota de baixo da pedra', 'A - 30'),
  derivado('wPorta', 'Largura de cada porta', 'floor(L / nFr) - 4'),
  derivado('passoFr', 'Passo das frentes de gaveta', 'floor(hC / nFr)'),
  derivado('vaoX', 'Início X do vazio da hidráulica', 'cx - 20'),
  derivado('vaoW', 'Largura do vazio da hidráulica', 'cuW + 40'),
  derivado('zVao', 'Cota de baixo do vazio da hidráulica', `zPedra - ${VAZIO}`),
  // Quatro gavetas baixas: a frente de cima fica na altura da cuba e não sobra caixa útil; vira frente fixa, como na oficina.
  derivado('falsa', 'Frente de cima fixa (0 ou 1)', 'frente == "gavetas" && cuba && passoFr < 210 ? 1 : 0'),
  derivado('nGav', 'Gavetas com caixa', 'frente == "gavetas" ? nFr - falsa : 0'),
  derivado('zCruza', 'Cota a partir da qual a gaveta é em U', 'cuba ? zVao : A'),
  derivado('pCx', 'Profundidade da caixa da gaveta', 'floor((P - 34) / 50) * 50'),
  derivado('nPe', 'Pés por fileira', 'L > 1000 ? 3 : 2'),
];

const PEGA_PORTA = 'clamp(floor(wPorta * 0.4), 70, 140)';
const BOLSO_PORTA = `${PEGA_PORTA} + 20`;
/** Cota de baixo e de cima da caixa da gaveta `i`: livra a base, a pega da própria frente e a travessa. */
const Z_CX = 'max(108 + (i - 1) * passoFr, 108 + esp)';
const T_CX = 'min(64 + i * passoFr, zPedra - 85)';
const GAVETA_I = 'frente == "gavetas" && i <= nFr - falsa';
const CRUZA_I = `${T_CX} > zCruza`;
/** A pega fica a 40 mm do lado que abre: as portas de fora giram na lateral e as do meio, no montante. */
const ABRE_DIREITA = 'i == 1 || (i == 2 && nFr == 3) || (i == 3 && nFr == 4)';
const PONTA_PEGA = `(40 + ${PEGA_PORTA} / 2)`;
const centroPorta = (k: number, n: number): string => {
  const abreDireita = k === 1 || (k === 2 && n === 3) || (k === 3 && n === 4);
  return `(L * ${k - 1} / ${n} + 2 + ${abreDireita ? `wPorta - ${PONTA_PEGA}` : PONTA_PEGA} - esp)`;
};
/** Desloca a pega de uma frente recortada do meio da peça para o centro `c`: só os vértices de cima do contorno andam. */
function comPegaEm(p: Peca, c: string): Peca {
  if (p.contorno?.tipo !== 'poligono') return p;
  const ultimo = p.contorno.pontos.length - 1;
  const pontos = p.contorno.pontos.map(([u, v], k): [string, string] => (k < 3 || k === ultimo ? [u, v] : [`${u} + (${c}) - ${par(p.tamanho[0])} / 2`, v]));
  return { ...p, contorno: { ...p.contorno, pontos } };
}
const portasN = (n: number): string => `frente == "portas" && nFr == ${n}`;
const PE_X = 'esp + 20 + (i - 1) * (L - 2 * esp - 40) / (nPe - 1)';
const flange = (id: string, nome: string, yCentro: string): Peca => ({
  id, nome, papel: 'generica', eixo: 'z', origem: [`${PE_X} - 32`, `${yCentro} - 32`, '96'], tamanho: ['64', '64'], espessura: '4', contorno: { tipo: 'retangulo', raioCanto: '8' },
  material: METAL, veio: 'livre', grupo: FERRAGENS, repetir: 'nPe',
});

/** Gabinete da bancada: caixa de MDF sobre pés de 100 mm com rodapé em chapa, travessas sob a pedra e frentes com pega recortada. */
export const GABINETE_BANCADA_BANHEIRO: Peca[] = [
  comPegaEm(
    frenteComRecorte('porta', 'Porta', '(i - 1) * L / nFr + 2', '0', '102', 'wPorta', 'hC - 4', PEGA_PORTA, 28, { papel: 'porta', veio: 'b', repetir: 'nFr', quando: 'frente == "portas"' }),
    `${ABRE_DIREITA} ? wPorta - ${PONTA_PEGA} : ${PONTA_PEGA}`,
  ),
  frenteComRecorte('frenteGaveta', 'Frente de gaveta', '2', '0', '102 + (i - 1) * passoFr', 'L - 4', 'passoFr - 4', 140, 28, { repetir: 'nFr', quando: GAVETA_I }),
  frente('frenteFalsa', 'Frente fixa na altura da cuba', 'frente_gaveta', '2', '0', '102 + (nFr - 1) * passoFr', 'L - 4', 'passoFr - 4', { quando: 'falsa == 1' }),
  // Rodapé de 95 mm encaixado nos pés: sobra uma folga de 5 mm sob a base, para o MDF não puxar água do piso.
  emPe('rodape', 'Rodapé da frente', 'rodape', '0', '50', '0', 'L', '95', { ...PORTA18, fita: { l: FITA_PVC, o: FITA_PVC } }),
  lateral('rodapeE', 'Rodapé lateral esquerdo', '0', '68', '0', 'P - 68', '95', { ...PORTA18, papel: 'rodape', fita: {}, veio: 'a' }),
  lateral('rodapeD', 'Rodapé lateral direito', 'L - 18', '68', '0', 'P - 68', '95', { ...PORTA18, papel: 'rodape', fita: {}, veio: 'a' }),
  peNivelador('peF', 'Pé regulável da frente', PE_X, '105', 96, { repetir: 'nPe' }),
  peNivelador('peT', 'Pé regulável de trás', PE_X, 'P - 50', 96, { repetir: 'nPe' }),
  flange('flangeF', 'Base do pé da frente', '105'),
  flange('flangeT', 'Base do pé de trás', '(P - 50)'),
  lateral('latE', 'Lateral esquerda', '0', '18', '100', 'P - 18', 'hC'),
  lateral('latD', 'Lateral direita', 'L - esp', '18', '100', 'P - 18', 'hC'),
  deitada('base', 'Base', 'base', 'esp', '18', '100', 'L - 2 * esp', 'P - 24'),
  // Três ou quatro portas: as do meio precisam de um montante para prender a dobradiça; com cuba ele é estreito e passa na frente dela.
  lateral('montante', 'Montante das dobradiças', 'floor(L / (nFr == 4 ? 2 : 3) - esp / 2)', '18', '100 + esp', 'cuba ? floor(min(100, cy - 26)) : P - 24', 'zPedra - 180 - esp', {
    papel: 'divisoria', quando: 'frente == "portas" && nFr >= 3',
  }),
  ...[1, 2, 3, 4].map((n) => travessaComBolsos(`travF${n}`, '18', 'zPedra - 80', Array.from({ length: n }, (_, k) => centroPorta(k + 1, n)), BOLSO_PORTA, portasN(n))),
  travessaComBolsos('travFg', '18', 'zPedra - 80', ['(L / 2 - esp)'], '160', 'frente == "gavetas" && falsa == 0'),
  travessaComBolsos('travFf', '18', 'zPedra - 80', [], '0', 'falsa == 1'),
  emPe('travT', 'Travessa traseira sob o tampo', 'travessa', 'esp', 'P - esp', 'zPedra - 80', 'L - 2 * esp', '80'),
  fundoComRecorte('fundo', 'Fundo com recorte para a hidráulica', 'esp', 'P - 6', '100', 'L - 2 * esp', 'hC - 80', 'vaoW', 'zVao - 100', { quando: 'cuba' }),
  fundo6('fundoInteiro', 'Fundo', 'esp', 'P - 6', '100', 'L - 2 * esp', 'hC - 80', { quando: '!cuba' }),
  ...caixaDeGaveta({ id: 'gav', nome: 'Gaveta', x: 'esp', vao: 'L - 2 * esp', y: '18', prof: 'pCx', z: Z_CX, alt: `${T_CX} - ${Z_CX}` }, { repetir: 'max(1, nGav)', quando: `nGav > 0 && !(${CRUZA_I})` }),
  ...caixaEmU({ id: 'gavU', nome: 'Gaveta em U', x: 'esp', vao: 'L - 2 * esp', y: '18', prof: 'pCx', z: Z_CX, alt: `${T_CX} - ${Z_CX}`, vaoX: 'vaoX', vaoW: 'vaoW' }, { repetir: 'max(1, nGav)', quando: `nGav > 0 && ${CRUZA_I}` }),
];

export const FERRAGENS_BANCADA_BANHEIRO = [
  { id: 'dobradica', nome: 'Dobradiça 35 mm', quantidade: 'frente == "portas" ? nFr * 2 : 0' },
  { id: 'corredica', nome: 'Corrediça telescópica (par)', quantidade: 'nGav' },
  { id: 'pe_armario_100', nome: 'Pé regulável de 100 mm', quantidade: 'nPe * 2' },
  { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16' },
  { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' },
];

// ───────────────────────── fam_gabinete_banheiro: suspenso, duas portas ─────────────────────────

/** Derivados do gabinete suspenso (usam `cubaX`, `cubaY` e `cubaLUsada` da família). */
export const DERIVADOS_GABINETE_BANHEIRO: Parametro[] = [
  derivado('zTopo', 'Cota de baixo do tampo', 'zFixacao + A - 25'),
  derivado('wI', 'Largura interna', 'L - 2 * esp'),
  derivado('zMeia', 'Cota da prateleira', 'zBase + floor(hLateral * 0.42)'),
  derivado('pMeia', 'Profundidade da meia prateleira', 'floor(P / 2 - 80)'),
  // Gabinete largo: uma divisória de cada lado da cuba quando sobram pelo menos 200 mm de nicho.
  derivado('nicho', 'Luz do nicho ao lado da cuba', 'floor(cubaX - 20 - 2 * esp)'),
  derivado('temNicho', 'Tem nichos laterais (0 ou 1)', 'nicho >= 200 && P >= 300 ? 1 : 0'),
];

const H_PUX = 'min(140, max(40, hPorta - 40))';

/** Gabinete suspenso: base entre as laterais, travessa de fixação na parede sob o tampo e meia prateleira à frente do sifão. */
export const GABINETE_SUSPENSO: Peca[] = [
  lateral('latE', 'Lateral esquerda', '0', '0', 'zFixacao', 'P', 'A - 25'),
  lateral('latD', 'Lateral direita', 'L - esp', '0', 'zFixacao', 'P', 'A - 25'),
  deitada('base', 'Base', 'base', 'esp', '0', 'zFixacao', 'wI', 'P - 6'),
  emPe('travFix', 'Travessa de fixação na parede', 'travessa', 'esp', 'P - esp', 'zTopo - 80', 'wI', '80'),
  emPe('travF', 'Travessa frontal sob o tampo', 'travessa', 'esp', '0', 'zTopo - 80', 'wI', '80', { quando: 'cubaY >= esp + 20' }),
  fundoComRecorte('fundo', 'Fundo com recorte para a hidráulica', 'esp', 'P - 6', 'zFixacao', 'wI', 'A - 105', 'min(cubaLUsada + 40, wI - 80)', `clamp(A - 25 - ${VAZIO}, 60, A - 145)`),
  lateral('divE', 'Divisória do nicho esquerdo', 'esp + nicho', '0', 'zBase', 'P - 6', 'hLateral - 80', { papel: 'divisoria', quando: 'temNicho == 1' }),
  lateral('divD', 'Divisória do nicho direito', 'L - 2 * esp - nicho', '0', 'zBase', 'P - 6', 'hLateral - 80', { papel: 'divisoria', quando: 'temNicho == 1' }),
  deitada('meiaPrat', 'Meia prateleira à frente do sifão', 'prateleira', 'temNicho == 1 ? 2 * esp + nicho + 1 : esp + 1', '20', 'zMeia', '(temNicho == 1 ? L - 4 * esp - 2 * nicho : wI) - 2', 'pMeia', { quando: 'hLateral >= 400 && pMeia >= 100' }),
  deitada('prateleiraN', 'Prateleira do nicho', 'prateleira', 'i == 1 ? esp + 1 : L - esp - nicho + 1', '20', 'zMeia', 'nicho - 2', 'P - 26', { repetir: '2', quando: 'temNicho == 1 && hLateral >= 400' }),
  frente('porta', 'Porta', 'porta', '(i - 1) * (L / 2) + 2', '-18', 'zFixacao + 2', 'L / 2 - 4', 'hPorta', { repetir: '2' }),
  puxadorAlca('puxador', 'Puxador em alça', 'vertical', 'i == 1 ? L / 2 - 46 : L / 2 + 34', '-18', `zFixacao + 2 + hPorta - 30 - ${H_PUX}`, H_PUX, 12, 12, { repetir: '2' }),
];

export const FERRAGENS_GABINETE_BANHEIRO = [
  { id: 'dobradica', nome: 'Dobradiça', quantidade: '(hPorta <= 900 ? 2 : hPorta <= 1600 ? 3 : hPorta <= 2200 ? 4 : 5) * 2' },
  { id: 'puxador', nome: 'Puxador', quantidade: '2' },
  { id: 'pino', nome: 'Pino de prateleira', quantidade: 'hLateral >= 400 ? (pMeia >= 100 ? 4 : 0) + temNicho * 8 : 0' },
  { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '12 + temNicho * 8' },
  { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' },
];

// ───────────────────────── fam_bancada_cuba: suspensa, dois gavetões ─────────────────────────

/** Derivados dos gavetões (usam `hGab`, `hFrente`, `cubaX`, `cubaY` e `cubaLUsada` da família). */
export const DERIVADOS_BANCADA_CUBA: Parametro[] = [
  derivado('zGab', 'Cota de cima do gabinete', 'zFixacao + hGab'),
  derivado('wI', 'Largura interna', 'L - 2 * esp'),
  derivado('pCx', 'Profundidade da caixa do gavetão', 'floor((P - esp - 10) / 50) * 50'),
  // A cuba esculpida termina 10 mm acima do gabinete: dos 220 mm da válvula e do sifão, 210 ficam dentro dele.
  derivado('cruzaBaixo', 'Gavetão de baixo cruza o sifão (0 ou 1)', 'hFrente - 18 > hGab - 210 ? 1 : 0'),
  derivado('cabeU', 'Cabe gaveta dos dois lados do sifão (0 ou 1)', 'cubaX - 20 >= esp + 75 ? 1 : 0'),
];

const Z_GAVETAO = 'zFixacao + (i == 1 ? esp + 8 : hFrente + 10)';
const T_GAVETAO = '(i == 1 ? zFixacao + hFrente - 18 : zGab - esp - 8)';
const CRUZA_GAVETAO = '(i == 2 || cruzaBaixo == 1)';

/** Gabinete suspenso dos gavetões: caixa de MDF, travessas, sarrafos que apoiam a pedra dentro da saia e gavetas completas. */
export const GABINETE_BANCADA_CUBA: Peca[] = [
  lateral('latE', 'Lateral esquerda', '0', '0', 'zFixacao', 'P', 'hGab'),
  lateral('latD', 'Lateral direita', 'L - esp', '0', 'zFixacao', 'P', 'hGab'),
  deitada('base', 'Base do gabinete', 'base', 'esp', '0', 'zFixacao', 'wI', 'P - 6'),
  deitada('travF', 'Travessa frontal', 'travessa', 'esp', '0', 'zGab - esp', 'wI', 'clamp(floor(cubaY - 40), 40, 80)'),
  emPe('travFix', 'Travessa de fixação na parede', 'travessa', 'esp', 'P - esp', 'zGab - 100', 'wI', '100'),
  emPe('apoioF', 'Sarrafo de apoio da pedra, frente', 'travessa', '30', '10', 'zGab', 'L - 60', '100'),
  emPe('apoioT', 'Sarrafo de apoio da pedra, parede', 'travessa', '30', 'P - esp', 'zGab', 'L - 60', '100'),
  fundoComRecorte('fundo', 'Fundo com recorte para a hidráulica', 'esp', 'P - 6', 'zFixacao', 'wI', 'hGab - 100', 'min(cubaLUsada + 40, wI - 80)', 'clamp(hGab - 210, 60, hGab - 140)'),
  frente('frenteGav', 'Frente de gavetão', 'frente_gaveta', '2', '-18', 'zFixacao + 2 + (i - 1) * (hFrente + 2)', 'L - 4', 'hFrente', { repetir: '2' }),
  puxadorAlca('puxadorGav', 'Puxador bronze em alça', 'horizontal', '(L - min(L - 80, 280)) / 2', '-18', 'zFixacao + 2 + (i - 1) * (hFrente + 2) + hFrente - 36', 'min(L - 80, 280)', 12, 10, {
    material: 'mat_cobre', repetir: '2', quando: `cabeU == 1 || !${CRUZA_GAVETAO}`,
  }),
  ...caixaDeGaveta({ id: 'gav', nome: 'Gavetão', x: 'esp', vao: 'wI', y: '0', prof: 'pCx', z: Z_GAVETAO, alt: `${T_GAVETAO} - (${Z_GAVETAO})` }, { repetir: '2', quando: `!${CRUZA_GAVETAO}` }),
  ...caixaEmU({ id: 'gavU', nome: 'Gavetão em U', x: 'esp', vao: 'wI', y: '0', prof: 'pCx', z: Z_GAVETAO, alt: `${T_GAVETAO} - (${Z_GAVETAO})`, vaoX: 'cubaX - 20', vaoW: 'cubaLUsada + 40' }, {
    repetir: '2', quando: `cabeU == 1 && ${CRUZA_GAVETAO}`,
  }),
];

export const FERRAGENS_BANCADA_CUBA = [
  { id: 'corredica', nome: 'Corrediça telescópica (par)', quantidade: 'cabeU == 1 ? 2 : 1 - cruzaBaixo' },
  { id: 'puxador', nome: 'Puxador bronze', quantidade: 'cabeU == 1 ? 2 : 1 - cruzaBaixo' },
  { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '12' },
  { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' },
];
