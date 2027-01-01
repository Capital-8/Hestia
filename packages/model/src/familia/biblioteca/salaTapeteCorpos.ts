import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { corpoLivre, MEDIO } from './eletroFormas.ts';

/*
 * Corpos do tapete: base, pelo de borda macia, debrum costurado em volta, desenhos e franja. Os desenhos são o próprio pelo em
 * outra cor: placas enterradas no pelo que sobem frações de milímetro, para as faces nunca coincidirem. As fórmulas usam os
 * derivados de `salaTapete.ts`: `Lc` (comprimento sem a franja), `hB` (base), `zT` (topo do pelo liso), `rP` (borda macia).
 */

type Ex = string;
type Extra = Partial<Corpo>;

export const RET = 'forma == "ret"';
export const OVAL = 'forma == "oval"';
const XC = 'L / 2';
const YC = 'P / 2';
const NO_CHAO: Ponto3 = [XC, YC, '0'];
const r6 = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;

/** Elipse de `n` lados centrada na origem, com semieixos `a` e `b`. */
export const elipse = (a: Ex, b: Ex, n: number): Ponto2[] => Array.from({ length: n }, (_, k): Ponto2 => {
  const t = (2 * Math.PI * k) / n;
  return [`(${a}) * ${r6(Math.cos(t))}`, `(${b}) * ${r6(Math.sin(t))}`];
});

/** Placa deitada do contorno do tapete, `recuo` para dentro da borda, de `z0` a `z1`: uma versão reta e outra oval. */
function placa(id: string, nome: string, recuo: Ex, z0: Ex, z1: Ex, aresta: Ex, material: Ex, quando = '', extra: Extra = {}): Corpo[] {
  const perfis: ReadonlyArray<readonly [string, string, Perfil]> = [
    ['', RET, { tipo: 'retangulo', largura: `Lc - 2 * (${recuo})`, altura: `P - 2 * (${recuo})`, raioCanto: '8' }],
    ['Oval', OVAL, { tipo: 'poligono', pontos: elipse(`Lc / 2 - (${recuo})`, `P / 2 - (${recuo})`, 96) }],
  ];
  return perfis.map(([s, q, perfil]) => corpoLivre(id + s, nome, {
    tipo: 'extrusao', perfil, comprimento: `(${z1}) - (${z0})`, ...(aresta === '0' ? {} : { arredondarArestas: aresta }),
  }, [XC, YC, z0], material, undefined, { quando: q + quando, ...extra }));
}

/** Debrum: cordão costurado que abraça a borda, mais baixo que o pelo. */
function debrum(): Corpo[] {
  const forma = (pontos: Ponto3[], raios?: Ex[]): FormaCorpo => ({
    tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '8', altura: 'hDb', raioCanto: 'min(3.6, hDb / 2 - 0.2)' },
    caminho: { fechado: true, pontos, ...(raios ? { raios, segmentosPorCurva: '5' } : {}) },
  });
  const a = 'Lc / 2 - 4';
  const b = 'P / 2 - 4';
  const z = 'hDb / 2';
  return [
    corpoLivre('debrum', 'Debrum costurado', forma([[`0 - (${a})`, `0 - (${b})`, z], [a, `0 - (${b})`, z], [a, b, z], [`0 - (${a})`, b, z]], ['12', '12', '12', '12']), NO_CHAO, 'corDebrum', undefined, { quando: RET }),
    corpoLivre('debrumOval', 'Debrum costurado', forma(elipse(a, b, 60).map(([x, y]): Ponto3 => [x, y, z])), NO_CHAO, 'corDebrum', undefined, { quando: OVAL }),
  ];
}

/** Lugar do losango `i` na malha de `n` colunas: centro contado do centro do tapete, em meios passos. */
interface Malha {
  total: Ex;
  u: Ex;
  v: Ex;
  cabe: Ex;
}
const malha = (colunas: Ex, linhas: Ex, resto: number, cabe: (u: Ex, v: Ex) => Ex): Malha => {
  const lin = `floor((i - 1) / ${colunas})`;
  const u = `(2 * (i - ${colunas} * ${lin}) - ${1 + resto} - nX)`;
  const v = `(2 * ${lin} + ${1 - resto} - nY)`;
  return { total: `${colunas} * ${linhas}`, u, v, cabe: `(${RET} || ${cabe(u, v)})` };
};
/** Losangos grandes: no tapete oval só entram os que têm as quatro pontas dentro da borda. */
const GRANDES = malha('nX', 'nY', 0, (u, v) => `((abs(${u}) + 1) * (abs(${u}) + 1) / (nX * nX) + ${v} * ${v} / (nY * nY) <= 1.03 `
  + `&& ${u} * ${u} / (nX * nX) + (abs(${v}) + 1) * (abs(${v}) + 1) / (nY * nY) <= 1.03)`);
/** Losangos pequenos nos vãos entre quatro grandes. */
const ENTRE = malha('(nX - 1)', '(nY - 1)', -1, (u, v) => `${u} * ${u} / (nX * nX) + ${v} * ${v} / (nY * nY) <= 0.62`);

function losango(id: string, nome: string, m: Malha, escala: number, topo: Ex, material: Ex): Corpo {
  const a = `cX / 2 * ${escala}`;
  const b = `cY / 2 * ${escala}`;
  return corpoLivre(id, nome, {
    tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [[a, '0'], ['0', b], [`0 - ${a}`, '0'], ['0', `0 - ${b}`]] }, comprimento: 'eD', chanfrarArestas: '0.3',
  }, [`${XC} + ${m.u} * cX / 2`, `${YC} + ${m.v} * cY / 2`, `${topo} - eD`], material, undefined, { repetir: m.total, quando: `estampa == "losangos" && ${m.cabe}`, ...MEDIO });
}

/** Listra `i` atravessada na largura: desvio e largura em fração do passo. No oval as pontas acompanham a curva da borda. */
function listra(id: string, nome: string, desvio: number, larg: number): Corpo {
  const x = `((i - 0.5 + ${desvio}) * pS - (Lc / 2 - rB))`;
  const fatias = [-0.5, -0.25, 0, 0.25, 0.5].map((f) => `pS * ${larg * f}`);
  const u = (dx: Ex): Ex => `((${x} + ${dx}) / (Lc / 2 - rB))`;
  const meia = (dx: Ex): Ex => `(P / 2 - rB) * (${RET} ? 1 : sqrt(max(0.0001, 1 - ${u(dx)} * ${u(dx)})))`;
  return corpoLivre(id, nome, {
    tipo: 'extrusao', comprimento: 'eD', chanfrarArestas: '0.2',
    perfil: { tipo: 'poligono', pontos: [...fatias.map((dx): Ponto2 => [dx, `0 - ${meia(dx)}`]), ...[...fatias].reverse().map((dx): Ponto2 => [dx, meia(dx)])] },
  }, [`${XC} + ${x}`, YC, 'A - eD'], 'cor2', undefined, { repetir: 'nS', quando: `estampa == "listras" && (${RET} || abs(${u('0')}) < 0.93)`, ...MEDIO });
}

/** Feixe de fios visto de cima: sai estreito do nó e se abre em três pontas desiguais. */
const FEIXE: readonly (readonly [number, number])[] = [
  [0, -0.16], [0.3, -0.26], [1, -0.5], [0.985, -0.27], [0.36, -0.07], [0.95, -0.11], [0.96, 0.13], [0.36, 0.08], [0.97, 0.3], [0.94, 0.5], [0.3, 0.27], [0, 0.16],
];

/** Franja: feixes de fios com um nó junto do debrum, em duas fileiras intercaladas por lado. */
function franja(): Corpo[] {
  const lados = [['Esq', 'fr', '180', '-'], ['Dir', 'L - fr', '0', '+']] as const;
  return lados.flatMap(([lado, x, giro, sinal]) => [0, 1].flatMap((par): Corpo[] => {
    const y = `12 + (P - 24) * (2 * i - ${2 - par} + 0.5) / (2 * nF)`;
    const q: Extra = { repetir: 'nF', quando: 'fr > 0', ...MEDIO };
    return [
      corpoLivre(`feixe${lado}${par + 1}`, 'Franja: feixe de fios', {
        tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: FEIXE.map(([u, v]): Ponto2 => [`(fr - 2) * ${u}`, `min(15, P / nF * 0.36) * ${v}`]) }, comprimento: '2.6',
      }, [x, y, '0.4'], 'corFranja', ['0', '0', `${giro} + 5 * sin(i * ${137 + 60 * par})`], q),
      corpoLivre(`no${lado}${par + 1}`, 'Franja: nó', {
        tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '7', segmentos: '10' }, comprimento: '8', chanfrarArestas: '1.8',
      }, [`${x} ${sinal} 2`, y, '3.5'], 'corFranja', ['0', '90', giro], { ...q, detalhe3d: ['fino'] }),
    ];
  }));
}

export function corposTapete(): Corpo[] {
  const moldura = ' && estampa == "moldura"';
  return [
    ...placa('baseCorpo', 'Base de juta e látex', '3', '0', 'hB', '0', 'comp_tecido_linho'),
    ...placa('peloCorpo', 'Pelo', '5', 'hB', 'zT', 'rP', 'cor1'),
    ...debrum(),
    ...placa('faixa', 'Faixa da moldura', 'rM', 'A - 0.4 - eD', 'A - 0.4', '0.3', 'cor2', moldura, MEDIO),
    ...placa('campo', 'Campo dentro da moldura', 'rM + wFx', 'A - eD', 'A', '0.3', 'cor1', moldura, MEDIO),
    listra('listraLarga', 'Listra larga', -0.1, 0.42),
    listra('listraFina', 'Listra fina', 0.28, 0.08),
    losango('losangoFora', 'Losango', GRANDES, 0.96, 'A - 0.8', 'cor2'),
    losango('losangoDentro', 'Miolo do losango', GRANDES, 0.78, 'A - 0.4', 'cor1'),
    losango('losangoCentro', 'Centro do losango', GRANDES, 0.3, 'A', 'cor2'),
    losango('losangoEntre', 'Losango pequeno', ENTRE, 0.3, 'A', 'cor2'),
    ...franja(),
  ];
}
