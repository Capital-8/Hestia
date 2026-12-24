/*
 * Marcas da fiação do quadro (ficha quadro-ligacoes-visiveis): tocos de eletroduto nas bocas de entrada e saída, placa
 * com os circuitos de cada toco e anilha com o número do circuito nas duas pontas de cada condutor. Os números são
 * desenhados em sete segmentos (malha), virados para a frente. Malhas em mm no sistema local da família.
 */
import { textoNaFace } from './quadroFiacaoTexto.ts';
import type { Component, Id } from '../../types.ts';
import type { ResultadoFiacaoQuadro } from '../../quadroFiacaoVista.ts';
import { rotulosDosCircuitosDoQuadro } from '../../quadroFiacaoRotulos.ts';
import { anilhasDaFiacao } from '../../quadroFiacaoRotulos.ts';

export interface MalhaMm {
  material: string;
  grupo: string;
  nome: string;
  posicoes: number[];
  indices: number[];
}

const MATERIAL_TOCO = 'comp_pvc_cinza';
const MATERIAL_TOCO_ALIMENTACAO = 'comp_pvc_laranja';
const MATERIAL_PLACA = 'comp_placa_branco';
const MATERIAL_NUMERO = 'comp_placa_preto';
/** Espessura mínima da caixa antes do interior visível de frente. */
const PAREDE_MM = 9;
const MEIA_FUNDURA_DO_TOCO_MM = 9;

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

/** Largura do aro da caixa que fica na frente do interior aberto (mm). */
const ARO_A_FRENTE_MM = 11.5;

/** Tocos, placas e anilhas da fiação já roteada. */
export function malhasDasMarcasDaFiacao(res: ResultadoFiacaoQuadro, c: Component, rotulos: Readonly<Record<Id, string>> = {}): MalhaMm[] {
  const malhas = new Malhas();
  const nomes = rotulosDosCircuitosDoQuadro(c, rotulos);
  const yBoca = res.P / 2;
  for (const t of res.tocos) {
    const vertical = t.face === 'cima' || t.face === 'baixo';
    const parede = t.face === 'baixo' || t.face === 'esquerda' ? PAREDE_MM - 4 : (vertical ? res.A : res.L) - PAREDE_MM + 4;
    const boca = vertical ? t.z : t.x;
    const [n0, n1] = boca < parede ? [boca, parede] : [parede, boca];
    const material = t.alimentacao ? MATERIAL_TOCO_ALIMENTACAO : MATERIAL_TOCO;
    const grupo = t.alimentacao ? 'fiacao_toco_alimentacao' : 'fiacao_toco';
    const nome = t.alimentacao ? 'Entrada da alimentação geral' : 'Tocos de eletroduto de entrada e saída';
    // Um toco só por entrada, da parede até onde os condutores entram.
    const meia = t.largura / 2;
    const frente = yBoca - MEIA_FUNDURA_DO_TOCO_MM;
    const [x0, x1, z0, z1] = vertical ? [t.x - meia, t.x + meia, n0, n1] : [n0, n1, t.z - meia, t.z + meia];
    caixaEm(malhas.malha(material, grupo, nome), x0, x1, frente, yBoca + MEIA_FUNDURA_DO_TOCO_MM, z0, z1);
    const numeros = t.circuitos.map((id) => nomes[id] ?? '').filter(Boolean);
    if (numeros.length === 0 || !vertical) continue;
    // Placa com os circuitos na frente do próprio toco, na parte que o aro deixa à vista.
    const texto = numeros.join(' ');
    const largura = Math.max(8, Math.min(t.largura, texto.length * 3.6 + 3));
    // Começa depois do aro (que taparia metade dos números) e avança um pouco sobre a chegada dos condutores.
    const [p0, p1] = t.face === 'baixo' ? [ARO_A_FRENTE_MM, boca + 2.5] : [boca - 2.5, res.A - ARO_A_FRENTE_MM];
    if (p1 - p0 < 2) continue;
    caixaEm(malhas.malha(MATERIAL_PLACA, 'fiacao_placa', 'Placas dos circuitos'), t.x - largura / 2, t.x + largura / 2, frente - 0.6, frente, p0, p1);
    textoNaFace(malhas.malha(MATERIAL_NUMERO, 'fiacao_numero', 'Números dos circuitos'), texto, t.x, frente - 0.75, (p0 + p1) / 2, largura - 2, p1 - p0 - 1.5);
  }
  // Na frente de cada peça, o que o desenho mostra: número do circuito e curva com corrente; no diferencial a corrente e
  // a sensibilidade; no protetor contra surto a corrente de descarga.
  for (const m of res.layout) {
    if (!(m.corrente > 0)) continue;
    const y = m.yFrontalMm - 1;
    const largura = Math.min(m.larguraMm - 3, 30);
    const placa = (texto: string, z: number, altura: number): void => {
      if (texto === '') return;
      // O protetor tem o bloco da frente saliente: a placa vai à frente dele.
      const face = m.tipo === 'DPS' ? y - 2 : y;
      caixaEm(malhas.malha(MATERIAL_PLACA, 'fiacao_placa', 'Placas dos circuitos'), m.xCentroMm - largura / 2, m.xCentroMm + largura / 2, face, face + 0.6, z - altura / 2 - 1, z + altura / 2 + 1);
      textoNaFace(malhas.malha(MATERIAL_NUMERO, 'fiacao_numero', 'Números dos circuitos'), texto, m.xCentroMm, face - 0.15, z, largura - 2, altura);
    };
    const diferencial = m.tipo === 'DR2P' || m.tipo === 'DR4P';
    if (m.tipo === 'DPS') placa(`${m.corrente} kA`, m.zCentroMm + 14, 7);
    else if (diferencial) {
      placa('30 mA', m.zCentroMm + 23, 7);
      // Acima da alavanca, que no diferencial ocupa a parte de baixo da face.
      placa(`${m.corrente} A`, m.zCentroMm + 12.5, 7);
    } else {
      placa(m.circuitoId === undefined ? '' : nomes[m.circuitoId] ?? '', m.zCentroMm + 23, 8);
      placa(`${m.curva ?? 'C'}${m.corrente}`, m.zCentroMm - 24, 6.5);
    }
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
      [...a.texto].forEach((d, i) => textoNaFace(tinta, d, a.x, y - 0.15, a.z + ((a.texto.length - 1) / 2 - i) * passo, a.meia * 1.35, passo * 0.8));
    } else textoNaFace(tinta, a.texto, a.x, y - 0.15, a.z, a.comprimento - 1, a.meia * 1.7);
  }
  return malhas.lista();
}
