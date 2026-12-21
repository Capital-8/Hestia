/*
 * Marcas da fiação do quadro (ficha quadro-ligacoes-visiveis): tocos de eletroduto nas bocas de entrada e saída, placa
 * com os circuitos de cada toco e anilha com o número do circuito nas duas pontas de cada condutor. Os números são
 * desenhados em sete segmentos (malha), virados para a frente. Malhas em mm no sistema local da família.
 */
import type { Component, Id } from '../../types.ts';
import type { ResultadoFiacaoQuadro } from '../../quadroFiacaoVista.ts';
import { rotulosDosCircuitosDoQuadro } from '../../quadroFiacaoRotulos.ts';
import { anilhasDaFiacao } from '../../quadroEsquemaMontagem.ts';

export interface MalhaMm {
  material: string;
  grupo: string;
  nome: string;
  posicoes: number[];
  indices: number[];
}

type P3 = [number, number, number];

const MATERIAL_TOCO = 'comp_pvc_cinza';
const MATERIAL_TOCO_ALIMENTACAO = 'comp_pvc_laranja';
const MATERIAL_PLACA = 'comp_placa_branco';
const MATERIAL_NUMERO = 'comp_placa_preto';
/** Espessura mínima da caixa antes do interior visível de frente. */
const PAREDE_MM = 9;

/** Segmentos acesos de cada dígito: topo, sup. direito, inf. direito, base, inf. esquerdo, sup. esquerdo, meio. */
const SEGMENTOS: Readonly<Record<string, string>> = {
  '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc',
  '8': 'abcdefg', '9': 'abcdfg', '-': 'g',
};

class Malhas {
  private readonly mapa = new Map<string, MalhaMm>();

  malha(material: string, grupo: string, nome: string): MalhaMm {
    const chave = `${material}|${grupo}`;
    let m = this.mapa.get(chave);
    if (!m) {
      m = { material, grupo, nome, posicoes: [], indices: [] };
      this.mapa.set(chave, m);
    }
    return m;
  }

  lista(): MalhaMm[] {
    return [...this.mapa.values()].filter((m) => m.indices.length > 0);
  }
}

function caixaEm(m: MalhaMm, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
  const base = m.posicoes.length / 3;
  for (const z of [z0, z1]) for (const y of [y0, y1]) for (const x of [x0, x1]) m.posicoes.push(x, y, z);
  // Faces com a normal para fora.
  for (const [a, b, c, d] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] as const) {
    m.indices.push(base + a, base + b, base + c, base + a, base + c, base + d);
  }
}

/** Cilindro ao longo de x (eixo 0) ou z (eixo 2), com tampas. */
function cilindroEm(m: MalhaMm, centro: P3, eixo: 0 | 2, comprimento: number, raio: number, lados = 16): void {
  const base = m.posicoes.length / 3;
  const ponto = (s: number, lado: number): P3 => {
    const ang = (s / lados) * Math.PI * 2;
    const u = Math.cos(ang) * raio;
    const v = Math.sin(ang) * raio;
    const t = (lado - 0.5) * comprimento;
    return eixo === 2 ? [centro[0] + u, centro[1] + v, centro[2] + t] : [centro[0] + t, centro[1] + v, centro[2] + u];
  };
  for (const lado of [0, 1]) for (let s = 0; s < lados; s++) m.posicoes.push(...ponto(s, lado));
  const c0 = base + lados * 2;
  m.posicoes.push(...(eixo === 2 ? [centro[0], centro[1], centro[2] - comprimento / 2] : [centro[0] - comprimento / 2, centro[1], centro[2]]));
  m.posicoes.push(...(eixo === 2 ? [centro[0], centro[1], centro[2] + comprimento / 2] : [centro[0] + comprimento / 2, centro[1], centro[2]]));
  for (let s = 0; s < lados; s++) {
    const t = (s + 1) % lados;
    m.indices.push(base + s, base + t, base + lados + s, base + t, base + lados + t, base + lados + s);
    m.indices.push(c0, base + t, base + s, c0 + 1, base + lados + s, base + lados + t);
  }
}

/** Um dígito de largura `w` e altura `h`, centrado em (x, z), na face `y`. */
function digitoEm(m: MalhaMm, digito: string, x: number, y: number, z: number, w: number, h: number): void {
  const e = Math.max(0.12, w * 0.2);
  const barra = (x0: number, x1: number, z0: number, z1: number): void => caixaEm(m, x + x0, x + x1, y - 0.15, y, z + z0, z + z1);
  const meiaL = w / 2;
  const meiaA = h / 2;
  for (const s of SEGMENTOS[digito] ?? '') {
    if (s === 'a') barra(-meiaL, meiaL, meiaA - e, meiaA);
    else if (s === 'd') barra(-meiaL, meiaL, -meiaA, -meiaA + e);
    else if (s === 'g') barra(-meiaL, meiaL, -e / 2, e / 2);
    else if (s === 'b') barra(meiaL - e, meiaL, 0, meiaA);
    else if (s === 'c') barra(meiaL - e, meiaL, -meiaA, 0);
    else if (s === 'f') barra(-meiaL, -meiaL + e, 0, meiaA);
    else if (s === 'e') barra(-meiaL, -meiaL + e, -meiaA, 0);
  }
}

/** Texto de dígitos centrado, numa linha, encolhendo para caber em `largura`. Devolve a largura usada. */
function textoEm(m: MalhaMm, texto: string, x: number, y: number, z: number, largura: number, altura: number): number {
  const n = texto.length;
  if (n === 0) return 0;
  const w = Math.min(altura * 0.55, largura / (n * 1.4 - 0.4));
  const h = Math.min(altura, w / 0.55);
  const total = w * (n * 1.4 - 0.4);
  [...texto].forEach((d, i) => {
    if (d !== ' ') digitoEm(m, d, x - total / 2 + w / 2 + i * w * 1.4, y, z, w, h);
  });
  return total;
}

/** Tocos, placas e anilhas da fiação já roteada. */
export function malhasDasMarcasDaFiacao(res: ResultadoFiacaoQuadro, c: Component, rotulos: Readonly<Record<Id, string>> = {}): MalhaMm[] {
  const malhas = new Malhas();
  const nomes = rotulosDosCircuitosDoQuadro(c, rotulos);
  const yBoca = res.P / 2;
  for (const t of res.tocos) {
    const vertical = t.face === 'cima' || t.face === 'baixo';
    const raio = Math.max(7, Math.min(13, t.largura / 2));
    const parede = t.face === 'baixo' || t.face === 'esquerda' ? PAREDE_MM - 2 : (vertical ? res.A : res.L) - PAREDE_MM + 2;
    const boca = vertical ? t.z : t.x;
    const comprimento = Math.max(2, Math.abs(boca - parede));
    const meio = (boca + parede) / 2;
    const material = t.alimentacao ? MATERIAL_TOCO_ALIMENTACAO : MATERIAL_TOCO;
    const grupo = t.alimentacao ? 'fiacao_toco_alimentacao' : 'fiacao_toco';
    const nome = t.alimentacao ? 'Entrada da alimentação geral' : 'Tocos de eletroduto de entrada e saída';
    const malha = malhas.malha(material, grupo, nome);
    // Boca larga: vários tubos lado a lado, para não virar um disco que cobre o quadro.
    const vaos = Math.max(1, Math.ceil(t.largura / (raio * 2)));
    for (let i = 0; i < vaos; i++) {
      const desloc = (i - (vaos - 1) / 2) * (t.largura / vaos);
      const centro: P3 = vertical ? [t.x + desloc, yBoca, meio] : [meio, yBoca, t.z + desloc];
      cilindroEm(malha, centro, vertical ? 2 : 0, comprimento, Math.min(raio, t.largura / vaos / 2 + 0.5));
    }
    const numeros = t.circuitos.map((id) => nomes[id] ?? '').filter(Boolean);
    if (numeros.length === 0 || !vertical) continue;
    // Placa com os circuitos do toco, na frente da boca, do lado de fora dos condutores.
    const texto = numeros.join(' ');
    const largura = Math.max(10, Math.min(46, texto.length * 4.2 + 3));
    const altura = 7;
    const zPlaca = t.face === 'baixo' ? PAREDE_MM + altura / 2 - 6 : res.A - PAREDE_MM - altura / 2 + 6;
    const y = yBoca - raio - 6;
    const x = Math.min(res.L - largura / 2 - PAREDE_MM, Math.max(largura / 2 + PAREDE_MM, t.x));
    caixaEm(malhas.malha(MATERIAL_PLACA, 'fiacao_placa', 'Placas dos circuitos'), x - largura / 2, x + largura / 2, y, y + 0.6, zPlaca - altura / 2, zPlaca + altura / 2);
    textoEm(malhas.malha(MATERIAL_NUMERO, 'fiacao_numero', 'Números dos circuitos'), texto, x, y, zPlaca, largura - 2, altura - 2);
  }
  // Anilhas: luva branca logo depois da ponteira, com o número ao longo do condutor.
  for (const a of anilhasDaFiacao(res, c, nomes)) {
    const metadeX = a.emPe ? a.meia : a.comprimento / 2;
    const metadeZ = a.emPe ? a.comprimento / 2 : a.meia;
    const y = a.y - a.diametro / 2 - 0.4;
    caixaEm(malhas.malha(MATERIAL_PLACA, 'fiacao_anilha', 'Anilhas dos circuitos'), a.x - metadeX, a.x + metadeX, y, a.y, a.z - metadeZ, a.z + metadeZ);
    const tinta = malhas.malha(MATERIAL_NUMERO, 'fiacao_numero', 'Números dos circuitos');
    if (a.emPe) {
      const passo = a.meia * 2.6;
      [...a.texto].forEach((d, i) => digitoEm(tinta, d, a.x, y, a.z + ((a.texto.length - 1) / 2 - i) * passo, a.meia * 1.35, passo * 0.8));
    } else textoEm(tinta, a.texto, a.x, y, a.z, a.comprimento - 1, a.meia * 1.7);
  }
  return malhas.lista();
}
