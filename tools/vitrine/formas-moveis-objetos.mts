/* Objetos das folhas de conferência das formas (medidas em mm; Z para cima, frente em −Y). */
import type { Corpo, Laco, Perfil } from '../../packages/model/src/index.ts';
import type { Quadro } from './formas-moveis.mts';
import type { V } from './render-cpu.mts';

type P3 = [string, string, string];
const s = (n: number): string => String(n);
const p3 = (x: number, y: number, z: number): P3 => [s(x), s(y), s(z)];
const corpo = (id: string, forma: Corpo['forma'], origem: P3 = p3(0, 0, 0), rotacao?: P3, extra: Partial<Corpo> = {}): Corpo =>
  ({ id, nome: id, papel: 'corpo', forma, quadro: { origem, ...(rotacao ? { rotacao } : {}) }, ...extra });
const pontos = (lista: number[][], cantos?: number[]): Laco => ({ tipo: 'pontos', pontos: lista.map(([u, v]) => [s(u!), s(v!)]), ...(cantos ? { cantos } : {}) });
const circulo = (d: number, x = 0, y = 0): Laco => ({ tipo: 'circulo', centro: [s(x), s(y)], diametro: s(d) });
const ret = (l: number, a: number, r: number, x = 0, y = 0): Laco => ({ tipo: 'retangulo', centro: [s(x), s(y)], largura: s(l), altura: s(a), raio: s(r) });
const rperfil = (l: number, a: number, r: number): Perfil => ({ tipo: 'retangulo', largura: s(l), altura: s(a), raio: s(r) });

const CORES: Record<string, V> = {
  branco: [0.96, 0.96, 0.95], escuro: [0.2, 0.22, 0.25], louca: [0.94, 0.95, 0.95], madeira: [0.72, 0.53, 0.34],
  metal: [0.66, 0.68, 0.71], verde: [0.42, 0.55, 0.46], latao: [0.78, 0.62, 0.32],
};

/* ---------- B1: carcaça de ar-condicionado e cuba por seções ---------- */

// Corte lateral da unidade interna: u = 150 − altura, v = profundidade (frente negativa, costas planas em +105).
// `q` encolhe a seção mantendo as costas e o chanfro de trás no lugar: arredonda as pontas sem desencostar da parede.
const corte = (q: number, barriga = 0): Perfil => {
  const lista = [
    [105, 300], [-62, 300], [-96, 262], [-108, 185], [-102, 108], [-80, 58], [84, 6.6], [105, 24],
  ].map(([y, z]) => {
    const v = y! >= 84 ? y! : y! + q - (y! < 0 ? barriga : 0);
    const alto = z! >= 250 ? z! - q : z! <= 110 ? z! + q * 0.6 : z!;
    return [150 - alto, v];
  });
  return { tipo: 'contorno', externo: pontos(lista, [0, 5, 6, 7]) };
};
const secaoEm = (x: number, q: number, barriga: number) => ({ perfil: corte(q, barriga), posicao: s(x) });
const carcaca = corpo('carcaca', {
  tipo: 'secoes',
  secoes: [
    secaoEm(0, 16, 0), secaoEm(7, 6, 0), secaoEm(24, 0, 0), secaoEm(450, 0, 5), secaoEm(876, 0, 0), secaoEm(893, 6, 0), secaoEm(900, 16, 0),
  ],
}, p3(-450, 0, 150), ['0', '90', '0'], { material: 'branco', furar: ['boca'] });

// Base inclinada: do lábio da frente (y −80, z 58) até as costas (y 105, z 0). Quadro local: x na largura, y ao longo da base
// (para a frente), z para dentro do aparelho.
const INCL = -Math.atan2(58, 185) * (180 / Math.PI);
const naBase = (u: number, w: number): P3 => {
  const a = (INCL * Math.PI) / 180;
  return p3(0, 12.5 + u * Math.cos(a) - w * Math.sin(a), 29 + u * Math.sin(a) + w * Math.cos(a));
};
const giroBase: P3 = [s(0), s(0), s(0)];
giroBase[0] = INCL.toFixed(3);
const boca = [
  corpo('boca', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: '772', altura: '112', espessura: '6' }, comprimento: '40' }, naBase(-14, -3), giroBase, { material: 'branco' }),
  corpo('aletas', {
    tipo: 'grelha', contorno: ret(761, 101, 6), espessura: '14', margem: '3', padrao: 'aletas', passo: '24', abertura: '17', inclinacao: '40', travessas: '3', larguraTravessa: '7',
  }, naBase(-14, 9), giroBase, { material: 'escuro' }),
];
// Junta: sulco de 6 mm cujo eixo corre na própria face da frente.
const eixoJunta = [[-464, -94], [-420, -98.4], [-300, -101.3], [-150, -102.9], [0, -103.2], [150, -102.9], [300, -101.3], [420, -98.4], [464, -94]];
const junta = corpo('junta', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '6', segmentos: '12' }, caminho: { pontos: eixoJunta.map(([x, y]) => p3(x!, y!, 96)), suave: true, segmentosPorCurva: '4' } }, p3(0, 0, 0), undefined, { vazio: true });
const visor = corpo('visor', { tipo: 'extrusao', perfil: rperfil(96, 26, 12), comprimento: '9.5', arredondarArestas: '1.5' }, p3(250, -103, 160), ['90', '0', '0'], { material: 'escuro', papel: 'visor' });
const aparelho = [carcaca, ...boca, junta, visor];

const cubaExterna: Corpo['forma'] = {
  tipo: 'secoes',
  secoes: [
    { perfil: { tipo: 'circulo', diametro: '240' }, posicao: '0' },
    { perfil: rperfil(400, 300, 130), posicao: '60' },
    { perfil: rperfil(520, 390, 110), posicao: '150' },
    { perfil: rperfil(540, 410, 100), posicao: '170' },
  ],
  arredondarInicio: '18',
};
const cubaInterna: Corpo['forma'] = {
  tipo: 'secoes',
  secoes: [
    { perfil: { tipo: 'circulo', diametro: '190' }, posicao: '22' },
    { perfil: rperfil(370, 270, 118), posicao: '66' },
    { perfil: rperfil(488, 358, 96), posicao: '150' },
    { perfil: rperfil(504, 374, 90), posicao: '200' },
  ],
  arredondarInicio: '30',
};
const cuba = [
  corpo('cuba', cubaExterna, p3(0, 0, 0), undefined, { material: 'louca' }),
  corpo('cavidade', cubaInterna, p3(0, 0, 0), undefined, { vazio: true }),
  corpo('ralo', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '46' }, comprimento: '60' }, p3(0, 0, -20), undefined, { vazio: true }),
];

/* ---------- B3: grelhas recortadas por contorno ---------- */

type Grelha = Extract<Corpo['forma'], { tipo: 'grelha' }>;
const deitada = (id: string, forma: Omit<Grelha, 'tipo'>, x: number, z: number, material: string): Corpo =>
  corpo(id, { tipo: 'grelha', ...forma }, p3(x, 0, z), ['90', '0', '0'], { material });

const grelhaRedonda = [
  deitada('rasgos', { contorno: circulo(420), espessura: '16', margem: '26', padrao: 'rasgos', passo: '26', abertura: '14', travessas: '3', larguraTravessa: '10', arredondarArestas: '2' }, 0, 210, 'escuro'),
  // Miolo maciço no plano da grelha (recuado 0,2 mm das faces): o botão assenta sobre ele, sem rasgo aberto sob a base.
  corpo('miolo', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '120', segmentos: '64' }, comprimento: '15.6' }, p3(0, -0.2, 210), ['90', '0', '0'], { material: 'escuro' }),
  corpo('botao', { tipo: 'secoes', secoes: [{ perfil: { tipo: 'circulo', diametro: '86', segmentos: '64' }, posicao: '0' }, { perfil: { tipo: 'circulo', diametro: '70', segmentos: '64' }, posicao: '16' }], arredondarFim: '10' }, p3(0, -15, 210), ['90', '0', '0'], { material: 'metal' }),
];
const grelhaAletas = [deitada('aletas', { contorno: ret(620, 300, 70), espessura: '30', margem: '24', padrao: 'aletas', passo: '34', abertura: '22', inclinacao: '35', travessas: '1', larguraTravessa: '14' }, 0, 150, 'branco')];
const folhaOrganica = pontos([[-300, -20], [-190, 150], [20, 110], [180, 170], [310, 40], [220, -140], [20, -110], [-180, -170]]);
const grelhaFuros = [deitada('furos', { contorno: folhaOrganica, espessura: '10', margem: '22', padrao: 'furos', passo: '30', abertura: '18', alternado: true, angulo: '12' }, 0, 180, 'latao')];
const grelhaInteiros = [deitada('oblongos', { contorno: ret(560, 260, 130), espessura: '10', margem: '22', padrao: 'furosAlongados', passo: '30', abertura: '14', comprimentoFuro: '60', passoFileira: '28', alternado: true, angulo: '30' }, 0, 130, 'verde')];
const grelhaOblonga = [deitada('oblongos', { contorno: ret(560, 260, 130), espessura: '10', margem: '22', padrao: 'furosAlongados', passo: '30', abertura: '14', comprimentoFuro: '60', passoFileira: '28', alternado: true, angulo: '30', bordas: 'cortados' }, 0, 130, 'verde')];

/* ---------- B2: painel vazado com desenho ---------- */

const petala = (ang: number): Laco => {
  const c = Math.cos((ang * Math.PI) / 180), si = Math.sin((ang * Math.PI) / 180);
  return pontos([[38, 0], [85, 34], [150, 0], [85, -34]].map(([x, y]) => [Math.round(x! * c - y! * si), Math.round(x! * si + y! * c)]), [0, 2]);
};
const painel = [corpo('painel', {
  tipo: 'extrusao',
  perfil: {
    tipo: 'contorno',
    externo: pontos([[-260, -380], [260, -380], [260, 240], [150, 340], [0, 385], [-150, 340], [-260, 240]], [0, 1, 2, 6]),
    furos: [
      ...[0, 60, 120, 180, 240, 300].map(petala),
      circulo(52),
      ret(360, 40, 20, 0, -310), ret(360, 40, 20, 0, -245),
      pontos([[-150, 230], [-60, 290], [0, 320], [60, 290], [150, 230], [60, 225], [0, 250], [-60, 225]], [0, 4]),
      circulo(46, -190, -175), circulo(46, 190, -175), circulo(30, -200, 180), circulo(30, 200, 180),
    ],
  },
  comprimento: '24', arredondarArestas: '4',
}, p3(0, 0, 385), ['90', '0', '0'], { material: 'madeira' })];

/* ---------- B4: frisos e filetes seguindo caminhos sobre a face ---------- */

const caminhoNaFace = (lista: number[][], y: number) => lista.map(([x, z]) => p3(x!, y, z!));
const porta = [
  corpo('frente', { tipo: 'extrusao', perfil: rperfil(500, 720, 14), comprimento: '24', arredondarArestas: '3' }, p3(0, 0, 360), ['90', '0', '0'], { material: 'verde' }),
  corpo('friso', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '12', segmentos: '24' }, caminho: { pontos: caminhoNaFace([[-200, 60], [200, 60], [200, 660], [-200, 660]], -24), raios: ['40', '40', '40', '40'], fechado: true } }, p3(0, 0, 0), undefined, { vazio: true }),
  corpo('junta', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '9', segmentos: '20' }, caminho: { pontos: caminhoNaFace([[-150, 200], [-60, 290], [50, 200], [150, 290]], -24), suave: true } }, p3(0, 0, 0), undefined, { vazio: true }),
  corpo('filete', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '10', segmentos: '24' }, caminho: { pontos: caminhoNaFace([[0, 640], [150, 520], [0, 390], [-150, 520]], -26), suave: true, fechado: true } }, p3(0, 0, 0), undefined, { material: 'latao' }),
  corpo('puxador', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '16', segmentos: '24' }, caminho: { pontos: [p3(228, -20, 300), p3(228, -58, 300), p3(228, -58, 440), p3(228, -20, 440)], raios: ['18', '18'] } }, p3(0, 0, 0), undefined, { material: 'latao' }),
];

const q = (titulo: string, corpos: Corpo[], azimute: number, elevacao: number, zoom = 1, alvo?: V, mais: Partial<Quadro['camera']> = {}): Quadro =>
  ({ titulo, corpos, cores: CORES, camera: { azimute, elevacao, zoom, ...(alvo ? { alvo } : {}), ...mais } });

export const FOLHAS: Record<string, { titulo: string; quadros: Quadro[] }> = {
  'B1-transicao-por-secoes': {
    titulo: 'B1 — Transição suave por várias seções (forma "secoes")',
    quadros: [
      q('Ar-condicionado, 3/4: carcaça por 7 seções, junta, visor e boca com aletas', aparelho, 30, 6, 1.15, undefined, { parede: 0.107 }),
      q('De baixo: base inclinada, boca de saída e aletas', aparelho, 22, -24, 1.5, [0.1, 0, 0.1], { parede: 0.107 }),
      q('Ponta arredondada, costas planas na parede', aparelho, 62, 8, 2.5, [0.4, 0, 0.15], { parede: 0.107 }),
      q('Cuba, 3/4 (casca por seções, cavidade e ralo recortados)', cuba, 28, 38, 1.05, undefined, { semOclusao: true }),
      q('Cuba: borda, fundo e ralo de perto', cuba, 0, 55, 1.9, [0.05, 0, 0.1], { semOclusao: true }),
      q('Conferência: a mesma cuba pintada pelas normais', cuba, 0, 62, 1.35, undefined, { normais: true }),
      q('Conferência: a mesma carcaça pintada pelas normais', aparelho, 30, 14, 1.15, undefined, { normais: true }),
    ],
  },
  'B2-contorno-com-furos': {
    titulo: 'B2 — Contorno livre com curvas suaves e vários furos (perfil "contorno")',
    quadros: [q('Painel vazado, 3/4', painel, 28, 10, 1.15), q('Recorte e aresta arredondada de perto', painel, 40, 22, 2.9, [0.07, -0.02, 0.42])],
  },
  'B3-grelhas': {
    titulo: 'B3 — Padrões recortados pelo contorno, com margem (forma "grelha")',
    quadros: [
      q('Rasgos em contorno redondo, com travessas', grelhaRedonda, 26, 10, 1.15),
      q('Rasgos: recorte próximo', grelhaRedonda, 38, 20, 2.8, [0.13, -0.01, 0.3]),
      q('Aletas inclinadas em moldura', grelhaAletas, 24, 14, 1.2),
      q('Aletas: recorte próximo', grelhaAletas, 40, 26, 3, [0.2, -0.02, 0.22]),
      q('Furos alternados em contorno curvo', grelhaFuros, 22, 10, 1.25),
      q('Furos oblongos a 30 graus, só os inteiros (padrão)', grelhaInteiros, 22, 10, 1.25),
      q('Opção: cortados pela margem', grelhaOblonga, 22, 10, 1.25),
    ],
  },
  'B4-frisos-e-filetes': {
    titulo: 'B4 — Friso, sulco e filete seguindo um caminho (percurso "suave" e "fechado")',
    quadros: [q('Frente de armário: friso fechado, sulco curvo, filete e puxador', porta, 28, 8, 1.15), q('Friso e filete de perto', porta, 40, 22, 2.9, [0.11, -0.02, 0.6])],
  },
};
