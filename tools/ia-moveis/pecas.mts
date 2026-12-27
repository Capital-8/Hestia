/** As cinco peças da primeira entrega: cada linha é uma chamada de ação (os números foram escritos à mão). */
import type { PedidoFolha } from './folha.ts';

export interface Retorno {
  vaos: { id: string; filhos: Retorno['vaos'][] };
}
type Chamar = (acao: string, params: Record<string, unknown>) => Promise<Retorno>;
export interface Peca {
  arquivo: string;
  titulo: string;
  recorte: PedidoFolha['recorte'];
  frente?: PedidoFolha['frente'];
  perspectiva?: PedidoFolha['perspectiva'];
  montar(chamar: Chamar): Promise<void>;
}

const corpo = (c: Chamar, id: string, forma: object, material: string, resto: object = {}): Promise<unknown> =>
  c('criador.corpo', { id, forma, material, ...resto });

const guardaRoupa: Peca = {
  arquivo: 'A1-guarda-roupa',
  titulo: 'Guarda-roupa 2400 × 2400 × 600 com interior (caixaria do criador)',
  frente: { semPortas: true },
  recorte: { azimute: -28, elevacao: 14, semPortas: true, recorte: { min: [780, 0, 0], max: [2400, 600, 1450] } },
  async montar(c) {
    await c('criador.criar', { tipo: 'guarda_roupa', nome: 'Guarda-roupa', largura: 2400, altura: 2400, profundidade: 600 });
    await c('criador.caixa', { rodape: { tipo: 'recuado', altura: 80, recuo: 40 } });
    const colunas = (await c('criador.dividir', { vaoId: 'raiz', eixo: 'x', partes: 3 })).vaos.filhos!;
    const [a, b, d] = colunas.map((v) => v.id);
    const va = (await c('criador.dividir', { vaoId: a, eixo: 'z', distancia: 380, de: 'fim' })).vaos.filhos[0].filhos;
    await c('criador.preencher', { vaoId: va[0].id, tipo: 'cabideiro' });
    let arvore = (await c('criador.dividir', { vaoId: b, eixo: 'z', distancia: 380, de: 'fim' })).vaos.filhos[1].filhos;
    arvore = (await c('criador.dividir', { vaoId: arvore[0].id, eixo: 'z', partes: 2 })).vaos.filhos[1].filhos[0].filhos;
    await c('criador.preencher', { vaoId: arvore[0].id, tipo: 'cabideiro' });
    await c('criador.preencher', { vaoId: arvore[1].id, tipo: 'cabideiro' });
    const vd = (await c('criador.dividir', { vaoId: d, eixo: 'z', distancia: 800 })).vaos.filhos[2].filhos;
    await c('criador.preencher', { vaoId: vd[0].id, tipo: 'gavetas', quantidade: 4, interna: true });
    await c('criador.dividir', { vaoId: vd[1].id, eixo: 'z', partes: 4 });
    await c('criador.preencher', { vaoId: 'raiz', tipo: 'portas', quantidade: 6 });
    await c('criador.material', { material: 'comp_carvalho' });
    await c('criador.material', { funcao: 'frente', material: 'comp_sage' });
    await c('criador.material', { funcao: 'fundo', material: 'comp_offwhite' });
  },
};

const mesa: Peca = {
  arquivo: 'A2-mesa-jantar',
  titulo: 'Mesa de jantar 1800 × 950 × 760 com pés torneados',
  recorte: { azimute: -30, elevacao: 8, recorte: { min: [20, 20, 380], max: [480, 400, 765] } },
  async montar(c) {
    await c('criador.criar', { tipo: 'mesa', nome: 'Mesa de jantar', largura: 1800, altura: 760, profundidade: 950 });
    await corpo(c, 'tampo', { tipo: 'caixa', tamanho: [1800, 950, 34], raio: 110, boleado: 12 }, 'comp_nogueira', { posicao: [0, 0, 726] });
    const perna = [[17, 0], [27, 14], [27, 30], [19, 48, 1], [18, 90], [23, 250], [33, 420], [37, 480], [26, 520, 1], [38, 540], [38, 552], [27, 572, 1], [34, 600]];
    await corpo(c, 'pe', { tipo: 'torneado', pontos: perna, suave: true, passos: 6, segmentos: 40 }, 'comp_nogueira', {
      posicao: [112, 92, 0], matriz: { tipo: 'linear', quantidade: 2, passo: [1500, 0, 0] }, espelho: { eixo: 'y' },
    });
    await corpo(c, 'bloco', { tipo: 'caixa', tamanho: [84, 84, 130], boleado: 6 }, 'comp_nogueira', {
      encaixe: { ref: 'movel', z: 'min', dz: 597 }, posicao: [108, 88, 0], matriz: { tipo: 'linear', quantidade: 2, passo: [1500, 0, 0] }, espelho: { eixo: 'y' },
    });
    await corpo(c, 'saia_frente', { tipo: 'caixa', tamanho: [1416, 22, 90], boleado: 3 }, 'comp_nogueira', { posicao: [192, 98, 636], espelho: { eixo: 'y' } });
    await corpo(c, 'saia_lado', { tipo: 'caixa', tamanho: [22, 606, 90], boleado: 3 }, 'comp_nogueira', { posicao: [118, 172, 636], espelho: { eixo: 'x' } });
  },
};

const sofa: Peca = {
  arquivo: 'A3-sofa',
  titulo: 'Sofá 2200 × 950 × 860 (estofados do criador)',
  recorte: { azimute: -38, elevacao: 22, recorte: { min: [0, 0, 0], max: [720, 700, 700] } },
  async montar(c) {
    await c('criador.criar', { tipo: 'sofa', nome: 'Sofá', largura: 2200, altura: 860, profundidade: 950 });
    await corpo(c, 'base', { tipo: 'caixa', tamanho: [1800, 900, 170], raio: 25, boleado: 22 }, 'comp_tecido_linho', { posicao: [200, 30, 120] });
    await c('criador.estofado', { id: 'braco_esq', tamanho: [220, 940, 500], posicao: [0, 0, 118], material: 'comp_tecido_linho', opcoes: { pressao: 34, raioCanto: 75, vivo: true, vincoBorda: 0.2 } });
    await c('criador.estofado', { id: 'braco_dir', tamanho: [220, 940, 500], posicao: [1980, 0, 118], material: 'comp_tecido_linho', opcoes: { pressao: 34, raioCanto: 75, vivo: true, vincoBorda: 0.2 } });
    await corpo(c, 'encosto', { tipo: 'caixa', tamanho: [1790, 150, 500], raio: 40, boleado: 40 }, 'comp_tecido_linho', { posicao: [205, 790, 260] });
    for (const [i, x] of [[1, 222], [2, 1102]] as const) {
      await c('criador.estofado', { id: `assento_${i}`, tamanho: [876, 740, 185], posicao: [x, 20, 285], material: 'comp_tecido_linho', opcoes: { pressao: 42, pressaoBase: 6, raioCanto: 60, vivo: true } });
      await c('criador.estofado', { id: `almofada_${i}`, tamanho: [870, 440, 190], posicao: [x + 3, 610, 440], rotacao: [78, 0, 0], material: 'comp_tecido_linho', opcoes: { pressao: 75, pressaoBase: 20, raioCanto: 90, vivo: true, vincoBorda: 0.3 } });
    }
    for (const [id, x, y, dx, dy] of [['pe_fe', 90, 90, -28, -28], ['pe_fd', 2110, 90, 28, -28], ['pe_te', 90, 850, -28, 28], ['pe_td', 2110, 850, 28, 28]] as const) {
      await corpo(c, id, { tipo: 'barra', pontos: [[x, y, 125], [x + dx, y + dy, 0]], diametro: 56, diametroFim: 30 }, 'comp_nogueira');
    }
  },
};

/** Grade da concha: perfil lateral (y, z) do assento ao topo do encosto, com as bordas levantadas para quem senta. */
function gradeDaConcha(): number[][][] {
  const perfil = [[22, 424], [52, 450], [130, 447], [240, 434], [345, 436], [420, 468], [452, 540], [468, 630], [490, 720], [506, 790], [512, 822]];
  const meia = [200, 228, 240, 242, 232, 220, 214, 222, 226, 204, 148];
  const concavo = [2, 12, 36, 56, 72, 88, 74, 60, 52, 38, 20];
  return perfil.map(([y, z], i) => {
    const [ya, za] = perfil[Math.max(0, i - 1)]!;
    const [yb, zb] = perfil[Math.min(perfil.length - 1, i + 1)]!;
    const n = Math.hypot(yb! - ya!, zb! - za!);
    const ny = -(zb! - za!) / n;
    const nz = (yb! - ya!) / n;
    return [-1, -0.82, -0.52, -0.2, 0.2, 0.52, 0.82, 1].map((u) => {
      const d = concavo[i]! * u * u;
      const cai = i === perfil.length - 1 ? 26 * u * u : 0;
      return [260 + u * meia[i]!, y! + ny * d, z! + nz * d - cai].map((v) => Math.round(v * 10) / 10);
    });
  });
}

const cadeira: Peca = {
  arquivo: 'A4-cadeira-concha',
  titulo: 'Cadeira de concha curva (casca moldada e pés inclinados)',
  perspectiva: { azimute: -40, elevacao: 20 },
  recorte: { azimute: 128, elevacao: 14, recorte: { min: [0, 200, 250], max: [520, 540, 640] } },
  async montar(c) {
    await c('criador.criar', { tipo: 'cadeira', nome: 'Cadeira de concha', largura: 520, altura: 830, profundidade: 540 });
    await corpo(c, 'concha', { tipo: 'casca', grade: gradeDaConcha(), espessura: 13, subdivisao: 2 }, 'comp_sage');
    await corpo(c, 'prato', { tipo: 'caixa', tamanho: [250, 230, 24], raio: 45, boleado: 7 }, 'comp_aco_preto_fosco', { posicao: [135, 130, 402] });
    for (const [id, x, y, fx, fy] of [['pe_fe', 165, 160, 62, 50], ['pe_fd', 355, 160, 458, 50], ['pe_te', 165, 330, 62, 500], ['pe_td', 355, 330, 458, 500]] as const) {
      await corpo(c, id, { tipo: 'barra', pontos: [[x, y, 408], [fx, fy, 6]], diametro: 38, diametroFim: 22 }, 'comp_carvalho');
      await corpo(c, `${id}_ponteira`, { tipo: 'cilindro', diametro: 24, altura: 10, boleado: 3 }, 'comp_aco_preto_fosco', { posicao: [fx - 12, fy - 12, 0] });
    }
    await corpo(c, 'trava_a', { tipo: 'barra', pontos: [[120, 112, 205], [400, 410, 205]], diametro: 9 }, 'comp_aco_preto_fosco');
    await corpo(c, 'trava_b', { tipo: 'barra', pontos: [[400, 112, 205], [120, 410, 205]], diametro: 9 }, 'comp_aco_preto_fosco');
  },
};

/** Perfil lateral (y, z) do aparelho: frente curva; `rebaixo` abre o canal da saída de ar. O terceiro número 1 = quina. */
function perfilAr(rebaixo: boolean): number[][] {
  const alto = [[220, 0, 1], [220, 300, 1], [70, 300], [28, 288], [8, 250], [0, 180], [3, 122]];
  const baixo = rebaixo
    ? [[9, 100, 1], [92, 96, 1], [112, 66], [58, 28, 1], [96, 13]]
    : [[9, 98], [22, 68], [52, 36], [96, 13]];
  return [...alto, ...baixo, [160, 2]];
}

const ar: Peca = {
  arquivo: 'A5-ar-condicionado',
  titulo: 'Ar-condicionado de parede 920 × 300 × 220',
  perspectiva: { azimute: -30, elevacao: -12 },
  recorte: { azimute: -38, elevacao: -18, recorte: { min: [560, 0, 0], max: [920, 130, 210] } },
  async montar(c) {
    await c('criador.criar', { tipo: 'livre', nome: 'Ar-condicionado', largura: 920, altura: 300, profundidade: 220 });
    const lado = (rebaixo: boolean, inicio: number, comprimento: number, boleado?: number): object =>
      ({ tipo: 'contorno', eixo: 'x', pontos: perfilAr(rebaixo), suave: true, passos: 7, inicio, comprimento, ...(boleado ? { boleado } : {}) });
    await corpo(c, 'miolo', lado(true, 58, 804), 'comp_branco');
    await corpo(c, 'tampa_esq', lado(false, 0, 58, 9), 'comp_branco');
    await corpo(c, 'tampa_dir', lado(false, 862, 58, 9), 'comp_branco');
    await corpo(c, 'fundo_saida', { tipo: 'contorno', eixo: 'x', pontos: [[91, 95], [110, 66], [59, 30], [62, 27], [115, 65], [94, 97]], inicio: 59, comprimento: 802 }, 'comp_preto_fosco');
    await corpo(c, 'aletas_verticais', { tipo: 'contorno', eixo: 'x', pontos: [[44, 91], [88, 90], [103, 66], [70, 45]], inicio: 84, comprimento: 3 }, 'comp_grafite', {
      matriz: { tipo: 'linear', quantidade: 20, passo: [39.4, 0, 0] },
    });
    await corpo(c, 'defletor', { tipo: 'contorno', eixo: 'x', suave: true, pontos: [[2, 52, 1], [18, 52], [42, 44], [60, 34], [58, 30], [38, 37], [14, 45]], inicio: 66, comprimento: 788 }, 'comp_branco');
    await corpo(c, 'defletor_interno', { tipo: 'contorno', eixo: 'x', suave: true, pontos: [[38, 86, 1], [52, 85], [74, 74], [72, 71], [52, 80]], inicio: 66, comprimento: 788 }, 'comp_branco');
    await corpo(c, 'friso', { tipo: 'caixa', tamanho: [804, 2.4, 3] }, 'comp_aluminio', { posicao: [58, -0.4, 140] });
    await corpo(c, 'visor', { tipo: 'contorno', eixo: 'y', pontos: [[716, 162], [812, 162], [812, 198], [716, 198]], raioCanto: 9, inicio: -0.8, comprimento: 4 }, 'comp_preto_sg');
    const digito = (id: string, x: number, segs: string): Promise<unknown[]> => {
      const onde: Record<string, [number, number, number, number]> = { a: [1, 18, 8, 2], b: [9, 10, 2, 8], c: [9, 2, 2, 8], d: [1, 0, 8, 2], e: [-1, 2, 2, 8], f: [-1, 10, 2, 8], g: [1, 9, 8, 2] };
      return Promise.all([...segs].map((s) => {
        const [dx, dz, l, a] = onde[s]!;
        return corpo(c, `${id}_${s}`, { tipo: 'caixa', tamanho: [l, 1.2, a] }, 'comp_difusor_branco_aceso', { posicao: [x + dx, -1.6, 170 + dz] });
      }));
    };
    for (const s of 'abged') await digito('dois', 750, s);
    for (const s of 'abgcd') await digito('tres', 766, s);
    await corpo(c, 'led', { tipo: 'cilindro', eixo: 'y', diametro: 5, altura: 1.4 }, 'comp_led_laranja', { posicao: [793, -1.8, 172] });
    await corpo(c, 'grelha_topo', { tipo: 'caixa', tamanho: [9, 118, 2] }, 'comp_grafite', { posicao: [84, 84, 298.4], matriz: { tipo: 'linear', quantidade: 42, passo: [18.2, 0, 0] } });
  },
};

export const PECAS: readonly Peca[] = [guardaRoupa, mesa, sofa, cadeira, ar];
