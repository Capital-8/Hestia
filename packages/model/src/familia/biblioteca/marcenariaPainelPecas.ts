import type { Parametro, Peca } from '../tipos.ts';
import { deitada, FERRAGENS, fundo6, lateral, par } from './marcenariaKit.ts';
import { FITA_PVC } from './geralApoio.ts';

/*
 * Peças comuns dos painéis (ripados e de TV) e do rack que vai preso com eles na parede, montados como na oficina:
 *
 *   parede → sarrafos de pinus parafusados com bucha → chapa de fundo → ripas coladas e pinadas (ou placa lisa).
 *
 * A ripa é tira de chapa: de FACE (15, 18 ou 25 mm de espessura, com fita nas duas bordas longas) ou de CUTELO (tira de 25 mm em
 * pé, com fita na borda da frente). Seção que não sai de chapa, ou mais comprida que a chapa, vira barra maciça. A chapa de
 * fundo é emendada quando não cabe na chapa de 2750 × 1850 mm com 10 mm de refilo por lado (catálogo padrão do Hestia).
 *
 * Rack: laterais, base e divisórias sob o tampo; o fundo de 6 mm fica recuado e, atrás dele, correm as travessas de fixação e os
 * cabos. Fundo de 6 mm: guia do marceneiro Arauco. Sarrafo a cada 600 mm, travessa de 80 mm, canal de 120 mm para os cabos e
 * passa-fio de 60 mm são prática de marcenaria (estimativa), a validar com o marceneiro.
 */

type N = string | number;
type Fita = NonNullable<Peca['fita']>;
type Usinagens = Peca['usinagens'];

const s = (v: N): string => String(v);
const e = (...partes: Array<string | undefined>): string => partes.filter((p) => p !== undefined && p !== '').map((p) => par(p!)).join(' && ');

/** Medida útil da chapa de 2750 × 1850 mm, sem o refilo. */
const UTIL_C = 2730;
const UTIL_L = 1830;
export const PINUS = 'comp_madeira_clara';
export const PRETO = 'comp_preto_fosco';
/** Metade da largura do canal dos cabos (sem sarrafo nem travessa) atrás do painel e do rack. */
export const MEIO_CANAL = 60;
/** Lateral e topo fitados: as bordas da chapa de fundo que aparecem. */
export const BORDAS_DO_FUNDO: Peca['fita'] = { n: FITA_PVC, l: FITA_PVC, o: FITA_PVC };
export const FITA_EM_PE: Peca['fita'] = { l: FITA_PVC, o: FITA_PVC };
export const FITA_DEITADA: Peca['fita'] = { n: FITA_PVC, s: FITA_PVC };

export const cabeNaChapa = (larg: N, alt: N): string =>
  `(${par(larg)} <= ${UTIL_C} && ${par(alt)} <= ${UTIL_L}) || (${par(larg)} <= ${UTIL_L} && ${par(alt)} <= ${UTIL_C})`;

/** Derivados da emenda: `nCol` colunas e `nLin` faixas de chapa em `larg` × `alt`. */
export const emendas = (larg: N, alt: N): Parametro[] => [
  calc('nCol', 'Colunas de chapa no fundo', `(${cabeNaChapa(larg, alt)}) || ${par(larg)} <= ${UTIL_L} ? 1 : 2`),
  calc('nLin', 'Faixas de chapa no fundo', `${par(alt)} <= ${UTIL_C} ? 1 : 2`),
];

export function calc(id: string, nome: string, formula: string): Parametro {
  return { id, nome, tipo: 'numero', escopo: 'tipo', padrao: 0, formula, grupo: 'Derivados' };
}

/** Emenda na coordenada `alvo` (sob uma ripa), sem deixar nenhum lado passar da chapa. */
export const emendaEm = (alvo: N, total: N, util = UTIL_L): string => `clamp(${s(alvo)}, ${par(total)} - ${util}, ${util})`;

export interface ChapaDeFundo {
  id: string;
  nome: string;
  papel: 'fundo' | 'painel';
  y: N;
  z: N;
  larg: N;
  alt: N;
  esp: N;
  chapa: string;
  material: string;
  /** Emenda vertical (x) e horizontal (altura a partir de `z`), usadas quando `nCol`/`nLin` valem 2. */
  xEmenda: N;
  zEmenda: N;
  usinagens?: Usinagens;
  quando?: string;
}

/** Chapa de fundo inteira, ou em duas colunas (e duas faixas) quando não cabe na chapa. Usa os derivados `nCol` e `nLin`. */
export function chapaDeFundo(c: ChapaDeFundo): Peca[] {
  const z = `${par(c.z)} + (i - 1) * ${par(c.zEmenda)}`;
  const alt = `nLin == 1 ? ${par(c.alt)} : (i == 1 ? ${par(c.zEmenda)} : ${par(c.alt)} - ${par(c.zEmenda)})`;
  const peca = (sufixo: string, rotulo: string, x: N, larg: string, fita: Fita, quando: string, usinagens: Usinagens): Peca => ({
    id: `${c.id}${sufixo}`, nome: `${c.nome}${rotulo}`, papel: c.papel, eixo: 'y', origem: [s(x), s(c.y), z], tamanho: [larg, alt], espessura: s(c.esp), material: c.material, chapa: c.chapa,
    fita, veio: 'b', repetir: 'nLin', quando: e(c.quando, quando), ...(usinagens ? { usinagens } : {}),
  });
  return [
    peca('', '', '0', s(c.larg), BORDAS_DO_FUNDO!, 'nCol == 1', c.usinagens),
    peca('E', ', parte esquerda', '0', s(c.xEmenda), { n: FITA_PVC, o: FITA_PVC }, 'nCol == 2', c.usinagens),
    peca('D', ', parte direita', c.xEmenda, `${par(c.larg)} - ${par(c.xEmenda)}`, { n: FITA_PVC, l: FITA_PVC }, 'nCol == 2', undefined),
  ];
}

export type SecaoRipa = 15 | 18 | 25 | 'cutelo' | 'macica';

/** Código da seção da ripa: 15, 18 ou 25 = tira de chapa de face; 125 = tira de 25 mm de cutelo; 0 = barra maciça. */
export const secaoDaRipa = (largura: N, prof: N, comp: N): string =>
  `${par(comp)} > ${UTIL_C} ? 0 : (${par(prof)} == 15 || ${par(prof)} == 18 || ${par(prof)} == 25 ? ${par(prof)} : (${par(largura)} == 25 && ${par(prof)} > 25 ? 125 : 0))`;

export interface Ripas {
  id: string;
  nome: string;
  sentido: 'vertical' | 'horizontal';
  /** Quantidade (fórmula) e o máximo de ripas em lotes de 64 (limite do `repetir`). */
  total: string;
  lotes: number;
  /** Posição da primeira ripa e passo, na largura (vertical) ou na altura (horizontal). */
  inicio: N;
  passo: N;
  largura: N;
  y: N;
  prof: N;
  /** Começo e comprimento no sentido da ripa. */
  de: N;
  comp: N;
  material: string;
  secoes: readonly SecaoRipa[];
  /** Derivado com o código de `secaoDaRipa`; sem ele, a única seção de `secoes` vale sempre. */
  codigo?: string;
}

/** Ripas em lotes de até 64, uma variante por seção (a que vale é escolhida pelo `codigo`). */
export function ripas(r: Ripas): Peca[] {
  const v = r.sentido === 'vertical';
  const saida: Peca[] = [];
  for (let lote = 0; lote < r.lotes; lote++) {
    const pos = `${par(r.inicio)} + (i - 1${lote ? ` + ${64 * lote}` : ''}) * ${par(r.passo)}`;
    for (const sec of r.secoes) {
      const cutelo = sec === 'cutelo';
      const cod = cutelo ? 125 : sec === 'macica' ? 0 : sec;
      const origem: Peca['origem'] = v ? [pos, s(r.y), s(r.de)] : [s(r.de), s(r.y), pos];
      const base = { id: `${r.id}${sec === r.secoes[0] ? '' : cutelo ? 'Cut' : sec === 'macica' ? 'Mac' : sec}${lote ? `L${lote + 1}` : ''}`, nome: cutelo ? `${r.nome} (de cutelo)` : sec === 'macica' ? `${r.nome} (maciça)` : r.nome, papel: 'painel' as const, origem, material: r.material };
      const forma: Pick<Peca, 'eixo' | 'tamanho' | 'espessura' | 'fita' | 'veio'> = cutelo
        ? v
          ? { eixo: 'x', tamanho: [s(r.prof), s(r.comp)], espessura: s(r.largura), fita: { o: FITA_PVC }, veio: 'b' }
          : { eixo: 'z', tamanho: [s(r.comp), s(r.prof)], espessura: s(r.largura), fita: { s: FITA_PVC }, veio: 'a' }
        : v
          ? { eixo: 'y', tamanho: [s(r.largura), s(r.comp)], espessura: s(r.prof), veio: 'b', ...(sec === 'macica' ? {} : { fita: FITA_EM_PE }) }
          : { eixo: 'y', tamanho: [s(r.comp), s(r.largura)], espessura: s(r.prof), veio: 'a', ...(sec === 'macica' ? {} : { fita: FITA_DEITADA }) };
      const quando = e(r.codigo ? `${r.codigo} == ${cod}` : undefined, lote ? `${par(r.total)} > ${64 * lote}` : undefined);
      saida.push({
        ...base, ...forma, ...(sec === 'macica' ? {} : { chapa: `mdf${cutelo ? 25 : sec}` }),
        repetir: r.lotes === 1 ? r.total : `clamp(${par(r.total)} - ${64 * lote}, 0, 64)`, ...(quando ? { quando } : {}),
      });
    }
  }
  return saida;
}

export interface Sarrafos {
  id: string;
  nome: string;
  y: N;
  esp: N;
  z: N;
  alt: N;
  /** Eixo do canal dos cabos: os sarrafos param 60 mm antes de cada lado. Ausente = sarrafo inteiro. */
  canal?: N;
  quando?: string;
}

/** Sarrafos horizontais de pinus de 45 mm, a cada 600 mm no máximo, recuados 30 mm das pontas para não aparecer. */
export function sarrafosDeParede(p: Sarrafos): Peca[] {
  const n = `(max(1, ceil((${par(p.alt)} - 85) / 600)))`;
  const z = `${par(p.z)} + 30 + round((i - 1) * (${par(p.alt)} - 85) / ${n})`;
  const peca = (sufixo: string, x: string, larg: string): Peca => ({
    id: `${p.id}${sufixo}`, nome: p.nome, papel: 'travessa', eixo: 'y', origem: [x, s(p.y), z], tamanho: [larg, '45'], espessura: s(p.esp), material: PINUS, veio: 'a',
    repetir: `${n} + 1`, ...(p.quando ? { quando: p.quando } : {}),
  });
  if (p.canal === undefined) return [peca('', '30', 'L - 60')];
  return [peca('E', '30', `${par(p.canal)} - ${MEIO_CANAL} - 30`), peca('D', `${par(p.canal)} + ${MEIO_CANAL}`, `L - 30 - ${par(p.canal)} - ${MEIO_CANAL}`)];
}

/** Tampa de passa-fio de 70 mm sobre um furo de 60 mm (`cx`, `c2` = centro; `face` = cota da face onde encosta). */
export function passaFio(id: string, nome: string, eixo: 'y' | 'z', cx: N, c2: N, face: N, extra: Partial<Peca> = {}): Peca {
  const u = `${par(cx)} - 35`; const v = `${par(c2)} - 35`;
  return {
    id, nome, papel: 'generica', eixo, origem: eixo === 'y' ? [u, `${par(face)} - 3`, v] : [u, v, s(face)], tamanho: ['70', '70'], espessura: '3',
    contorno: { tipo: 'retangulo', raioCanto: '34.9' }, material: PRETO, veio: 'livre', grupo: FERRAGENS, ...extra,
  };
}

/** Furo de 60 mm do passa-fio, em coordenadas da chapa. */
export const furoPassaFio = (id: string, u: N, v: N): NonNullable<Usinagens>[number] => ({ id, tipo: 'furo', face: 'a', posicao: [s(u), s(v)], diametro: '60', profundidade: 'passante' });

/** Tampo com recorte de `larg` × `fundura` no meio da borda da parede, por onde descem os cabos. `eixo` é o meio do recorte. */
export function comRecorteAtras(tampo: Peca, eixo: N, larg: number, fundura: number): Peca {
  const [w, p] = tampo.tamanho;
  const a = `${par(eixo)} - ${par(tampo.origem[0])} - ${larg / 2}`; const b = `${par(eixo)} - ${par(tampo.origem[0])} + ${larg / 2}`; const f = `${par(p)} - ${fundura}`;
  return { ...tampo, contorno: { tipo: 'poligono', pontos: [['0', '0'], [w, '0'], [w, p], [b, p], [b, f], [a, f], [a, p], ['0', p]], raios: ['0', '0', '0', '6', '0', '0', '6', '0'] } };
}

/**
 * Peça deitada ou travessa que corre a largura toda: inteira até 2730 mm e, acima disso, em duas partes com a junta em `xJunta` (no
 * eixo de uma divisória, que apoia as duas). `acabar` põe o recorte na peça inteira e na parte esquerda, onde passam os cabos.
 */
export function emDuasPartes(p: Peca, xJunta: N, acabar: (x: Peca) => Peca = (x) => x): Peca[] {
  const [x, y, z] = p.origem;
  const [w, h] = p.tamanho;
  const { usinagens: _, ...semUsinagem } = p;
  const e2 = (extra: string): string => e(p.quando, extra);
  const { l, o, ...resto } = p.fita ?? {};
  const cabe = 'L <= 2730'; const naoCabe = 'L > 2730';
  return [
    acabar({ ...p, quando: e2(cabe) }),
    acabar({ ...p, id: `${p.id}E`, nome: `${p.nome}, parte esquerda`, tamanho: [`${par(xJunta)} - ${par(x)}`, h], fita: o === undefined ? resto : { ...resto, o }, quando: e2(naoCabe) }),
    { ...semUsinagem, id: `${p.id}D`, nome: `${p.nome}, parte direita`, origem: [s(xJunta), y, z], tamanho: [`${par(x)} + ${par(w)} - ${par(xJunta)}`, h], fita: l === undefined ? resto : { ...resto, l }, quando: e2(naoCabe) },
  ];
}

/** Derivados dos módulos do rack preso na parede: `nMod` módulos iguais e inteiros; a sobra em mm fica no módulo `iMeio`. */
export const modulosDoRack = (nMod: string): Parametro[] => [
  calc('nMod', 'Módulos do rack', nMod),
  calc('wMod', 'Largura de cada módulo', 'floor((L - (nMod + 1) * esp) / nMod)'),
  calc('resto', 'Sobra no módulo do meio', 'L - (nMod + 1) * esp - nMod * wMod'),
  calc('iMeio', 'Módulo que leva a sobra', 'floor(nMod / 2) + 1'),
  calc('xJunta', 'Junta do tampo, da base e do fundo, no eixo de uma divisória', 'ceil(nMod / 2) * (wMod + esp) + esp / 2 + (ceil(nMod / 2) >= iMeio ? resto : 0)'),
];

/** Face esquerda e largura do módulo `k` (fórmula com `i`). */
export const xModulo = (k: string): string => `esp + (${par(k)} - 1) * (wMod + esp) + (${par(k)} > iMeio ? resto : 0)`;
export const wModulo = (k: string): string => `wMod + (${par(k)} == iMeio ? resto : 0)`;

export interface RackDeParede {
  /** Cota de baixo das laterais, da base e de cima do tampo. */
  z: N;
  zBase: N;
  zTopo: N;
  /** Recuo do corpo para a frente do tampo (18 = o tampo cobre frentes sobrepostas). */
  balanco: N;
  materialTampo: string;
  /** `topo` quando o tampo é da mesma chapa do corpo (a aparência sai do papel); padrão `tampo`. */
  papelTampo?: 'tampo' | 'topo';
  canal: N;
  quando?: string;
  usinagensTampo?: Usinagens;
  usinagensFundo?: Usinagens;
}

/**
 * Corpo do rack preso na parede, com `nMod` módulos: tampo com recorte para os cabos, laterais, base entre elas, divisórias, fundo
 * de 6 mm recuado e, atrás dele, as travessas parafusadas na parede (a de cima leva o peso). Usa `modulosDoRack` e `esp`.
 */
export function rackDeParede(r: RackDeParede): Peca[] {
  const q = r.quando;
  const cond = (...x: Array<string | undefined>): Partial<Peca> => { const t = e(q, ...x); return t ? { quando: t } : {}; };
  const zi = `${par(r.zBase)} + esp`;
  const zt = `${par(r.zTopo)} - esp`;
  const hi = `${par(r.zTopo)} - 2 * esp - ${par(r.zBase)}`;
  const li = 'L - 2 * esp';
  const yf = 'P - esp - 6';
  const trav = (id: string, x: string, larg: string, z: string, alt: number, extra: Partial<Peca>): Peca => ({
    id, nome: alt === 80 ? 'Travessa de fixação na parede' : 'Travessa de apoio', papel: 'travessa', eixo: 'y', origem: [x, 'P - esp', z], tamanho: [larg, s(alt)], espessura: 'esp', material: 'corpo', veio: 'a', ...extra,
  });
  return [
    ...emDuasPartes(
      deitada('topoRack', 'Tampo do rack', r.papelTampo ?? 'tampo', '0', `-${s(r.balanco)}`, zt, 'L', `P + ${s(r.balanco)}`, {
        material: r.materialTampo, chapa: 'corpo', fita: { s: FITA_PVC, l: FITA_PVC, o: FITA_PVC }, ...(r.usinagensTampo ? { usinagens: r.usinagensTampo } : {}), ...cond(),
      }), 'xJunta', (x) => comRecorteAtras(x, r.canal, 2 * MEIO_CANAL, 22)),
    lateral('latERack', 'Lateral esquerda do rack', '0', '0', r.z, 'P', `${zt} - ${par(r.z)}`, cond()),
    lateral('latDRack', 'Lateral direita do rack', 'L - esp', '0', r.z, 'P', `${zt} - ${par(r.z)}`, cond()),
    ...emDuasPartes(deitada('baseRack', 'Base do rack', 'base', 'esp', '0', r.zBase, li, 'P', cond()), 'xJunta'),
    lateral('divRack', 'Divisória do rack', `${xModulo('i + 1')} - esp`, '0', zi, yf, hi, { papel: 'divisoria', repetir: 'nMod - 1', ...cond() }),
    ...emDuasPartes(fundo6('fundoRack', 'Fundo do rack', 'esp', yf, zi, li, hi, { ...(r.usinagensFundo ? { usinagens: r.usinagensFundo } : {}), ...cond() }), 'xJunta'),
    trav('travParedeE', 'esp', `${par(r.canal)} - ${MEIO_CANAL} - esp`, `${zt} - 80`, 80, cond()),
    trav('travParedeD', `${par(r.canal)} + ${MEIO_CANAL}`, `L - esp - ${par(r.canal)} - ${MEIO_CANAL}`, `${zt} - 80`, 80, cond()),
    ...emDuasPartes(trav('travApoio', 'esp', li, zi, 50, cond(`${hi} >= 150`)), 'xJunta'),
  ];
}

