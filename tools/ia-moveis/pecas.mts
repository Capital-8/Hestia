/** As cinco peças da primeira entrega: cada linha é uma chamada de ação (os números foram escritos à mão). */
import type { PedidoFolha } from './folha.ts';

export interface Retorno {
  vaos: { id: string; filhos: Retorno['vaos'][] };
  pontos: ([number, number, number] | null)[];
  partes: { id: string; canto: number[]; tamanho: number[] }[];
}
type Chamar = (acao: string, params: Record<string, unknown>) => Promise<Retorno>;
export interface Peca {
  arquivo: string;
  titulo: string;
  recorte: PedidoFolha['recorte'];
  frente?: PedidoFolha['frente'];
  perspectiva?: PedidoFolha['perspectiva'];
  extras?: PedidoFolha['extras'];
  /** Pares de ids que se cruzam de propósito (solda das travessas). */
  intencionais?: string[][];
  montar(chamar: Chamar): Promise<void>;
}

const corpo = (c: Chamar, id: string, forma: object, material: string, resto: object = {}): Promise<unknown> =>
  c('criador.corpo', { id, forma, material, ...resto });

const guardaRoupa: Peca = {
  arquivo: 'A1-guarda-roupa',
  titulo: 'Guarda-roupa 2400 × 2400 × 600 com interior (caixaria do criador)',
  frente: { semPortas: true },
  recorte: { azimute: 0, elevacao: 6, semPortas: true, recorte: { min: [780, 0, 0], max: [2400, 600, 1900] } },
  async montar(c) {
    await c('criador.criar', { tipo: 'guarda_roupa', nome: 'Guarda-roupa', largura: 2400, altura: 2400, profundidade: 600 });
    await c('criador.caixa', { rodape: { tipo: 'sapata', altura: 80, recuo: 40, sapataLados: ['frente', 'fundo', 'esquerda', 'direita'] } });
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
    // Duas folhas por módulo: os puxadores ficam em pares no encontro delas.
    for (const vaoId of [a, b, d]) await c('criador.preencher', { vaoId, tipo: 'portas', quantidade: 2 });
    await c('criador.material', { material: 'comp_carvalho' });
    await c('criador.material', { funcao: 'frente', material: 'comp_sage' });
    await c('criador.material', { funcao: 'fundo', material: 'comp_offwhite' });
    // Flanges dos cabideiros: entram 2 mm na lateral e abraçam a ponta do tubo.
    const partes = (await c('criador.ler', {})).partes.filter((p) => p.id.startsWith('cx_cabideiro'));
    for (const p of partes) {
      const [x, y, z] = p.canto;
      for (const [lado, xf] of [['e', x! - 2], ['d', x! + p.tamanho[0]! - 6]] as const) {
        await corpo(c, `flange_${p.id.slice(13)}_${lado}`, { tipo: 'cilindro', eixo: 'x', diametro: 42, altura: 8, boleado: 1.5 }, 'comp_aco_preto_fosco', { posicao: [xf, y! + p.tamanho[1]! / 2 - 21, z! + p.tamanho[2]! / 2 - 21] });
      }
    }
  },
};

const mesa: Peca = {
  arquivo: 'A2-mesa-jantar',
  titulo: 'Mesa de jantar 1800 × 950 × 760 com pés torneados',
  recorte: { azimute: -30, elevacao: 8, recorte: { min: [20, 20, 380], max: [480, 400, 765] } },
  async montar(c) {
    await c('criador.criar', { tipo: 'mesa', nome: 'Mesa de jantar', largura: 1800, altura: 760, profundidade: 950 });
    await corpo(c, 'tampo', { tipo: 'caixa', tamanho: [1800, 950, 34], raio: 110, boleado: 12 }, 'comp_nogueira', { posicao: [0, 0, 726] });
    const perna = [[17, 0], [26, 13], [27, 28], [20, 50], [18, 92], [23, 250], [33, 420], [36, 478], [28, 512], [28, 522], [36, 538], [38, 550], [34, 564], [29, 576], [34, 600]];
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
    // Braço: caixa macia com o topo levemente abaulado, até a frente.
    const braco = { tipo: 'macia', tamanho: [222, 940, 384], raio: 46, abaulamento: 16 };
    await corpo(c, 'braco_esq', braco, 'comp_tecido_linho', { posicao: [0, 0, 118] });
    await corpo(c, 'braco_dir', braco, 'comp_tecido_linho', { posicao: [1978, 0, 118] });
    await corpo(c, 'encosto', { tipo: 'caixa', tamanho: [1790, 150, 500], raio: 40, boleado: 40 }, 'comp_tecido_linho', { rotacao: [-12, 0, 0], posicao: [205, 695, 262] });
    for (const [i, x] of [[1, 222], [2, 1102]] as const) {
      await c('criador.estofado', { id: `assento_${i}`, tamanho: [876, 740, 185], posicao: [x, 20, 285], material: 'comp_tecido_linho', opcoes: { pressao: 42, pressaoBase: 6, raioCanto: 60, vivo: true } });
      // Inclinada e encostada no encosto: a face de trás toca a borda de cima dele.
      await c('criador.estofado', { id: `almofada_${i}`, tamanho: [870, 390, 180], posicao: [x + 3, 500, 440], rotacao: [78, 0, 0], material: 'comp_tecido_linho', opcoes: { pressao: 75, pressaoBase: 20, raioCanto: 90, vivo: true, vincoBorda: 0.3 } });
      // Encosta a face de trás no encosto, medindo as duas superfícies na mesma altura (8 mm de aperto no tecido).
      const onde = [[x + 440, 540], [x + 440, 640], [x + 440, 720]];
      const atras = (await c('criador.superficie', { ref: `almofada_${i}`, lado: 'tras', pontos: onde })).pontos;
      const frente = (await c('criador.superficie', { ref: 'encosto', lado: 'frente', pontos: onde })).pontos;
      const falta = Math.min(...onde.map((_, k) => frente[k]![1] - atras[k]![1]));
      await c('criador.estofado', { id: `almofada_${i}`, tamanho: [870, 390, 180], posicao: [x + 3, 500 + falta + 8, 440], rotacao: [78, 0, 0], material: 'comp_tecido_linho', opcoes: { pressao: 75, pressaoBase: 20, raioCanto: 90, vivo: true, vincoBorda: 0.3 } });
    }
    for (const [id, x, y, dx, dy] of [['pe_fe', 90, 90, -28, -28], ['pe_fd', 2110, 90, 28, -28], ['pe_te', 90, 850, -28, 28], ['pe_td', 2110, 850, 28, 28]] as const) {
      await corpo(c, id, { tipo: 'barra', pontos: [[x, y, 125], [x + dx, y + dy, 0]], diametro: 56, diametroFim: 30 }, 'comp_nogueira');
    }
  },
};

/** Grade da concha: perfil lateral (y, z) do assento ao topo do encosto, com as bordas levantadas para quem senta. */
function gradeDaConcha(): number[][][] {
  const perfil = [[22, 424], [52, 450], [130, 447], [240, 434], [345, 436], [420, 468], [454, 540], [470, 630], [486, 715], [502, 782], [512, 826]];
  const meia = [205, 230, 240, 242, 234, 224, 216, 218, 218, 208, 186];
  const concavo = [2, 12, 36, 56, 72, 88, 74, 60, 50, 40, 30];
  // Queda das pontas: só nas duas últimas linhas, em parábola, para a borda de cima ser uma curva única.
  const queda = [0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 34];
  return perfil.map(([y, z], i) => {
    const [ya, za] = perfil[Math.max(0, i - 1)]!;
    const [yb, zb] = perfil[Math.min(perfil.length - 1, i + 1)]!;
    const n = Math.hypot(yb! - ya!, zb! - za!);
    const ny = -(zb! - za!) / n;
    const nz = (yb! - ya!) / n;
    return [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((u) => {
      const d = concavo[i]! * u * u;
      return [260 + u * meia[i]!, y! + ny * d, z! + nz * d - queda[i]! * u * u].map((v) => Math.round(v * 10) / 10);
    });
  });
}

const PES = [['pe_fe', 160, 150, 48, 36], ['pe_fd', 360, 150, 472, 36], ['pe_te', 160, 355, 48, 508], ['pe_td', 360, 355, 472, 508]] as const;

const cadeira: Peca = {
  arquivo: 'A4-cadeira-concha',
  titulo: 'Cadeira de concha curva (casca moldada, estrutura metálica e pés de madeira)',
  perspectiva: { azimute: -40, elevacao: 20 },
  recorte: { azimute: 90, elevacao: -6, recorte: { min: [150, 90, 330], max: [370, 420, 470] } },
  extras: [
    { rotulo: 'Vista de baixo', tomada: { azimute: 0, elevacao: -78, fov: 18 } },
    { rotulo: 'Recorte do encaixe (por baixo)', tomada: { azimute: -35, elevacao: -28, recorte: { min: [130, 120, 340], max: [390, 390, 450] } } },
  ],
  intencionais: [['trava_a', 'trava_b']],
  async montar(c) {
    await c('criador.criar', { tipo: 'cadeira', nome: 'Cadeira de concha', largura: 483, altura: 830, profundidade: 500 });
    await corpo(c, 'concha', { tipo: 'casca', grade: gradeDaConcha(), espessura: 13, subdivisao: 2 }, 'comp_sage');
    const baixo = async (pontos: number[][]): Promise<number[]> => (await c('criador.superficie', { ref: 'concha', lado: 'baixo', pontos })).pontos.map((p) => p![2]);
    // Duas longarinas de tubo acompanham a curva de baixo, 14 mm sob a casca; duas travessas ligam as longarinas.
    const ys = [128, 150, 205, 260, 310, 355, 380];
    for (const [id, x] of [['longarina_esq', 160], ['longarina_dir', 360]] as const) {
      const z = await baixo(ys.map((y) => [x, y]));
      // Percurso suave (curva pelos pontos), sem quinas nos tubos.
      await corpo(c, id, { tipo: 'barra', suave: true, passos: 8, pontos: ys.map((y, i) => [x, y, z[i]! - 14]), diametro: 16 }, 'comp_aco_preto_fosco');
    }
    for (const [id, y] of [['ponte_frente', 150], ['ponte_tras', 355]] as const) {
      const [z] = await baixo([[160, y]]);
      await corpo(c, id, { tipo: 'barra', pontos: [[160, y, z! - 14], [360, y, z! - 14]], diametro: 14 }, 'comp_aco_preto_fosco');
    }
    for (const [id, x, y, fx, fy] of PES) {
      const [z] = await baixo([[x, y]]);
      const topo = z! - 14;
      // Coxim entre o tubo e a casca, e a cabeça do parafuso por baixo.
      await corpo(c, `${id}_coxim`, { tipo: 'cilindro', diametro: 36, altura: 12.5, boleado: 1.5 }, 'comp_preto_fosco', { posicao: [x - 18, y - 18, z! - 9.5] });
      await corpo(c, `${id}_parafuso`, { tipo: 'cilindro', diametro: 11, altura: 6, boleado: 1.5 }, 'comp_aluminio', { posicao: [x - 5.5, y - 5.5, topo - 12] });
      await corpo(c, id, { tipo: 'barra', pontos: [[x, y, topo - 4], [fx, fy, 6]], diametro: 34, diametroFim: 22 }, 'comp_carvalho');
      await corpo(c, `${id}_ponteira`, { tipo: 'cilindro', diametro: 24, altura: 10, boleado: 3 }, 'comp_aco_preto_fosco', { posicao: [fx - 12, fy - 12, 0] });
    }
    // Travessa em X entre os pés em diagonal, na altura de 210 mm sobre o eixo de cada pé.
    const noPe = async (k: number): Promise<number[]> => {
      const [, x, y, fx, fy] = PES[k]!;
      const topo = (await baixo([[x, y]]))[0]! - 18;
      const s = (210 - 6) / (topo - 6);
      return [fx + (x - fx) * s, fy + (y - fy) * s, 210];
    };
    await corpo(c, 'trava_a', { tipo: 'barra', pontos: [await noPe(0), await noPe(3)], diametro: 10 }, 'comp_aco_preto_fosco');
    await corpo(c, 'trava_b', { tipo: 'barra', pontos: [await noPe(1), await noPe(2)], diametro: 10 }, 'comp_aco_preto_fosco');
  },
};

/** Perfil lateral (y, z) do aparelho: frente curva; `rebaixo` abre o canal da saída de ar. O terceiro número 1 = quina. */
function perfilAr(rebaixo: boolean): number[][] {
  const alto = [[220, 0, 1], [220, 300, 1], [130, 300], [100, 300], [70, 300], [28, 288], [8, 250], [0, 180], [3, 122]];
  const baixo = rebaixo
    ? [[9, 100, 1], [92, 96, 1], [112, 66], [58, 31, 1], [72, 21, 1], [96, 13]]
    : [[9, 98], [22, 68], [58, 31, 1], [72, 21, 1], [96, 13]];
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
    await corpo(c, 'miolo', lado(true, 58, 804), 'comp_branco_eletrico');
    await corpo(c, 'tampa_esq', lado(false, 0, 58, 3), 'comp_branco_eletrico');
    await corpo(c, 'tampa_dir', lado(false, 862, 58, 3), 'comp_branco_eletrico');
    await corpo(c, 'fundo_saida', { tipo: 'contorno', eixo: 'x', pontos: [[91, 95], [110, 66], [59, 30], [62, 29], [115, 65], [94, 97]], inicio: 59, comprimento: 802 }, 'comp_preto_fosco');
    await corpo(c, 'aletas_verticais', { tipo: 'contorno', eixo: 'x', pontos: [[79, 95], [90, 95], [106, 68], [92, 57], [80, 49]], inicio: 84, comprimento: 3 }, 'comp_grafite', {
      matriz: { tipo: 'linear', quantidade: 20, passo: [39.4, 0, 0] },
    });
    await corpo(c, 'defletor', { tipo: 'contorno', eixo: 'x', suave: true, pontos: [[22, 74, 1], [34, 66], [48, 53], [60, 41], [57, 38], [44, 49], [30, 62], [20, 71]], inicio: 61, comprimento: 798 }, 'comp_branco_eletrico');
    await corpo(c, 'defletor_interno', { tipo: 'contorno', eixo: 'x', suave: true, pontos: [[38, 86, 1], [52, 85], [74, 74], [72, 71], [52, 80]], inicio: 61, comprimento: 798 }, 'comp_branco_eletrico');
    // Eixos das aletas, presos nas duas tampas com 3 mm de folga para girar.
    for (const [id, y, z] of [['eixo_defletor', 38, 56], ['eixo_interno', 62, 79]] as const) {
      for (const [lado, x] of [['esq', 54], ['dir', 854]] as const) await corpo(c, `${id}_${lado}`, { tipo: 'cilindro', eixo: 'x', diametro: 5, altura: 12 }, 'comp_grafite', { posicao: [x, y - 2.5, z - 2.5] });
    }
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
    await corpo(c, 'grelha_topo', { tipo: 'caixa', tamanho: [9, 96, 2] }, 'comp_grafite', { posicao: [84, 106, 298.3], matriz: { tipo: 'linear', quantidade: 42, passo: [18.2, 0, 0] } });
  },
};

export const PECAS: readonly Peca[] = [guardaRoupa, mesa, sofa, cadeira, ar];
