/* eslint-disable max-lines -- geometria declarativa dos módulos DIN numa só fonte. */
import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';
import type { DisposicaoModuloQuadro } from '../../quadroModulos.ts';
import {
  MATERIAL_MODULO_DIN,
  materialDaAlavanca,
  type OpcoesModulosDin,
} from './moduloDinMateriais.ts';
import { corpoModuloPotencia } from './moduloDinPotenciaCorpos.ts';

/*
 * Geometria própria dos módulos DIN do quadro de distribuição (ficha elet-modulos-visual): disjuntor 1P/2P/3P, DR 2P/4P,
 * DPS, geral/seccionador em caixa moldada, reserva, contator, relé, tomada para trilho, além dos acessórios do interior
 * (rasgos do trilho, barramento pente, barramentos de neutro/terra e terminais de fase). Medidas típicas de mercado em mm
 * (conferir); sem marcas nem nomes de normas. A cor de cada peça vem do catálogo único de materiais.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const FACE: Ponto3 = ['-90', '0', '0'];
const LATERAL_X: Ponto3 = ['0', '90', '0'];

const mm = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};

/** Fator seguro para medidas positivas de peças muito finas. */
const pos = (v: number): number => (v > 0.2 ? v : 0.2);

function corpo(
  id: string,
  nome: string,
  papel: Corpo['papel'],
  forma: FormaCorpo,
  origem: Ponto3,
  material: string,
  rotacao?: Ponto3,
  extras?: Pick<Corpo, 'quando' | 'repetir'>,
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    ...(extras?.quando !== undefined ? { quando: extras.quando } : {}),
    ...(extras?.repetir !== undefined ? { repetir: extras.repetir } : {}),
    detalhe3d: MEDIO_FINO,
  };
}

const lateral = (pontos: readonly [number, number][]): { tipo: 'poligono'; pontos: [string, string][] } => ({
  tipo: 'poligono',
  pontos: pontos.map(([z, y]) => [mm(-z), mm(y)] as [string, string]),
});

const numeroCurto = (n: number): string => {
  const r = Math.round(n * 1000) / 1000;
  return Number.isInteger(r) ? String(r) : String(r).replace('.', ','); // units-ok: marcação de corrente em ampères gravada na peça; a geometria da família não depende do projeto
};

const textoCorrente = (a: number): string => `${numeroCurto(a)} A`;

interface Ctx {
  d: DisposicaoModuloQuadro;
  id: string;
  W: number;
  H: number;
  D: number;
  x0: number;
  y0: number;
  z0: number;
  yMm: number;
  zMm: number;
  out: Corpo[];
}

function caixa(
  c: Ctx,
  chave: string,
  nome: string,
  material: string,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  papel: Corpo['papel'] = 'generico',
): void {
  const dx = pos(x1 - x0), dy = pos(y1 - y0), dz = pos(z1 - z0);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  c.out.push(corpo(
    `din_${c.id}_${chave}`, nome, papel,
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: mm(dx), altura: mm(dz) }, comprimento: mm(dy) },
    [mm(c.x0 + cx), mm(c.y0 + y0 + c.yMm), mm(c.z0 + cz + c.zMm)], material, FACE,
  ));
}

function cilindro(
  c: Ctx,
  chave: string,
  nome: string,
  material: string,
  cx: number,
  y0: number,
  y1: number,
  cz: number,
  diametro: number,
): void {
  const dy = pos(y1 - y0);
  c.out.push(corpo(
    `din_${c.id}_${chave}`, nome, 'generico',
    { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: mm(diametro), segmentos: '10' }, comprimento: mm(dy) },
    [mm(c.x0 + cx), mm(c.y0 + y0 + c.yMm), mm(c.z0 + cz + c.zMm)], material, FACE,
  ));
}

function poligonoFrontal(
  c: Ctx,
  chave: string,
  nome: string,
  material: string,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  pontos: readonly [number, number][],
): void {
  const dy = pos(y1 - y0);
  c.out.push(corpo(
    `din_${c.id}_${chave}`, nome, 'generico',
    { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: pontos.map(([dx, dz]) => [mm(dx), mm(-dz)] as [string, string]) }, comprimento: mm(dy) },
    [mm(c.x0 + cx), mm(c.y0 + y0 + c.yMm), mm(c.z0 + cz + c.zMm)], material, FACE,
  ));
}

function cruz(c: Ctx, chave: string, nome: string, material: string, cx: number, cz: number, y0: number, y1: number, tamanho: number): void {
  const t = tamanho / 2;
  const a = Math.max(0.25, tamanho * 0.11);
  const pts: [number, number][] = [
    [-t, -a], [-a, -a], [-a, -t], [a, -t], [a, -a], [t, -a],
    [t, a], [a, a], [a, t], [-a, t], [-a, a], [-t, a],
  ];
  poligonoFrontal(c, chave, nome, material, cx, cz, y0, y1, pts);
}

function letraT(c: Ctx, chave: string, nome: string, material: string, cx: number, cz: number, y0: number, y1: number, largura: number, altura: number): void {
  const w = largura / 2;
  const topo = altura / 2;
  const baseBarra = topo - altura * 0.3;
  const base = -altura / 2;
  const haste = largura * 0.16;
  const pts: [number, number][] = [
    [-w, topo], [w, topo], [w, baseBarra], [haste, baseBarra],
    [haste, base], [-haste, base], [-haste, baseBarra], [-w, baseBarra],
  ];
  poligonoFrontal(c, chave, nome, material, cx, cz, y0, y1, pts);
}

// A extrusão lateral do corpo principal usa o giro em Y para deitar o perfil no plano XZ; a origem é o canto
// inferior-esquerdo da face frontal, e as cotas locais vão em milímetros resolvidos.
function principal(c: Ctx, material: string, nomeTipo: string, pontos: readonly [number, number][]): void {
  c.out.push(corpo(
    `modulo_${c.id}`, `Módulo DIN ${c.id} (${nomeTipo})`, 'corpo',
    { tipo: 'extrusao', perfil: lateral(pontos), comprimento: mm(c.W) },
    [mm(c.x0), mm(c.y0 + c.yMm), mm(c.z0 + c.zMm)], material, LATERAL_X,
  ));
}

// Perfil frontal (planta XZ) extrudado na profundidade D: dá ao módulo um contorno próprio, com degraus de largura
// ao longo da altura que a extrusão lateral de largura constante não consegue expressar.
function principalFrontal(c: Ctx, material: string, nomeTipo: string, pontos: readonly [number, number][]): void {
  c.out.push(corpo(
    `modulo_${c.id}`, `Módulo DIN ${c.id} (${nomeTipo})`, 'corpo',
    { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: pontos.map(([dx, dz]) => [mm(dx), mm(-dz)] as [string, string]) }, comprimento: mm(c.D) },
    [mm(c.x0 + c.W / 2), mm(c.y0 + c.yMm), mm(c.z0 + c.H / 2 + c.zMm)], material, FACE,
  ));
}

function pontosComDegrau(H: number, D: number, zDegrau: number, frenteCentral: number, frenteTerminal: number, comTrilha = true): [number, number][] {
  const notch = Math.min(8, D * 0.12);
  if (!comTrilha) {
    return [
      [0, frenteTerminal], [0, D], [H, D], [H, frenteTerminal],
      [H - zDegrau, frenteTerminal], [H - zDegrau, frenteCentral],
      [zDegrau, frenteCentral], [zDegrau, frenteTerminal],
    ];
  }
  return [
    [0, frenteTerminal], [0, D],
    [H * 0.38, D], [H * 0.40, D - notch], [H * 0.60, D - notch], [H * 0.62, D],
    [H, D], [H, frenteTerminal],
    [H - zDegrau, frenteTerminal], [H - zDegrau, frenteCentral],
    [zDegrau, frenteCentral], [zDegrau, frenteTerminal],
  ];
}

function garra(c: Ctx, H = c.H, D = c.D): void {
  const notch = Math.min(8, D * 0.12);
  caixa(
    c, 'garraTrilho', 'Garra de encaixe no trilho', MATERIAL_MODULO_DIN.garraTrilho,
    2, c.W - 2, D - notch, D - 0.6, H * 0.41, H * 0.59,
  );
}

interface MedidaBorne { janelaW: number; janelaH: number; parafuso: number; cruz: number }

const BORNE_PADRAO: MedidaBorne = { janelaW: 11, janelaH: 11, parafuso: 7, cruz: 5 };
const BORNE_GERAL: MedidaBorne = { janelaW: 14, janelaH: 12, parafuso: 9.5, cruz: 6.5 };

function bornes(
  c: Ctx,
  polos: number,
  frente: number,
  zCentroTopo: number,
  zCentroBase: number,
  medida: MedidaBorne = BORNE_PADRAO,
): void {
  for (let p = 0; p < polos; p += 1) {
    const cx = (p + 0.5) * 18;
    for (const [lado, zc] of [['Superior', zCentroTopo], ['Inferior', zCentroBase]] as const) {
      const chave = `${lado === 'Superior' ? 'borneSup' : 'borneInf'}${p + 1}`;
      const rotulo = `Borne ${lado.toLowerCase()} ${p + 1}`;
      caixa(
        c, `${chave}_janela`, `${rotulo}: janela quadrada e entrada de cabo`, MATERIAL_MODULO_DIN.janelaBorne,
        cx - medida.janelaW / 2, cx + medida.janelaW / 2, frente - 0.9, frente + 0.1, zc - medida.janelaH / 2, zc + medida.janelaH / 2,
      );
      cilindro(
        c, `${chave}_parafuso`, `${rotulo}: parafuso de latão de cabeça cruzada`, MATERIAL_MODULO_DIN.parafuso,
        cx, frente - 2, frente - 0.4, zc, medida.parafuso,
      );
      cruz(c, `${chave}_fenda`, `${rotulo}: fenda em cruz do parafuso`, MATERIAL_MODULO_DIN.fendaBorne, cx, zc, frente - 2.5, frente - 2, medida.cruz);
    }
  }
}

function bornePontual(c: Ctx, chave: string, rotulo: string, cx: number, frente: number, zc: number, medida: MedidaBorne = BORNE_PADRAO): void {
  caixa(
    c, `${chave}_janela`, `${rotulo}: janela quadrada e entrada de cabo`, MATERIAL_MODULO_DIN.janelaBorne,
    cx - medida.janelaW / 2, cx + medida.janelaW / 2, frente - 0.9, frente + 0.1, zc - medida.janelaH / 2, zc + medida.janelaH / 2,
  );
  cilindro(
    c, `${chave}_parafuso`, `${rotulo}: parafuso de latão de cabeça cruzada`, MATERIAL_MODULO_DIN.parafuso,
    cx, frente - 2, frente - 0.4, zc, medida.parafuso,
  );
  cruz(c, `${chave}_fenda`, `${rotulo}: fenda em cruz do parafuso`, MATERIAL_MODULO_DIN.fendaBorne, cx, zc, frente - 2.5, frente - 2, medida.cruz);
}

function etiqueta(c: Ctx, texto: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
  const rotulo = typeof c.d.rotulo === 'string' ? c.d.rotulo.trim() : '';
  caixa(c, 'etiqueta', `Área de identificação: ${texto}${rotulo !== '' ? ` · ${rotulo}` : ''}`, MATERIAL_MODULO_DIN.etiqueta, x0, x1, y0, y1, z0, z1);
}

/**
 * Zona vertical efetiva da alavanca: o estado próprio do módulo (`ligado`) manda quando definido; senão vale o parâmetro
 * do quadro (`alavancaPosicao`). Com o módulo definido, o parâmetro "ligada" continua mudando a geometria, subindo a
 * alavanca um degrau a mais (o padrão "desligada" preserva o estado de cada módulo).
 */
function zonaAlavancaEfetiva(
  opts: OpcoesModulosDin,
  d: DisposicaoModuloQuadro,
  H: number,
  ligada: number,
  desligada: number,
): number {
  const definido = d.ligadoDefinido === true;
  if (!definido) return (opts.alavancaPosicao === 'ligada' ? ligada : desligada) * H;
  let fracao = d.ligado ? ligada : desligada;
  if (opts.alavancaPosicao === 'ligada') fracao += ligada - desligada;
  return fracao * H;
}

function disjuntor(c: Ctx, opts: OpcoesModulosDin, medida: MedidaBorne = BORNE_PADRAO): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  const material = MATERIAL_MODULO_DIN.disjuntorCorpo;
  principal(c, material, c.d.tipo, pontosComDegrau(H, D, Math.min(14, H * 0.17), 0, 15));
  etiqueta(c, `400 V~ · ${textoCorrente(c.d.corrente)} · curva C · ${polos}P`, 2, W - 2, -0.7, 0.1, H * 0.55, H * 0.78);
  const zLever = zonaAlavancaEfetiva(opts, c.d, H, 0.46, 0.31);
  // Alavanca desligada no próprio módulo (`ModuloQuadro.ligado === false`) usa a cor escura, como no desenho real.
  const matLever = c.d.ligado === false ? MATERIAL_MODULO_DIN.alavancaPreta : materialDaAlavanca(opts.alavancaCor);
  for (let p = 0; p < polos; p += 1) {
    const cx = (p + 0.5) * 18;
    caixa(c, `alavanca${p + 1}`, `Alavanca do polo ${p + 1}`, matLever, cx - 5, cx + 5, -2.2, 4, zLever - 6.5, zLever + 6.5);
    caixa(c, `marcaAlavanca${p + 1}`, `Marca O OFF da alavanca ${p + 1}`, MATERIAL_MODULO_DIN.etiqueta, cx - 3.25, cx + 3.25, -2.8, -2.2, zLever + 0.4, zLever + 3.4);
  }
  if (polos > 1) {
    caixa(c, 'barraAcoplamento', 'Barra de acoplamento das alavancas', matLever, 3, W - 3, -2.8, -0.6, zLever - 7, zLever - 2);
  }
  bornes(c, polos, 15, H - 7, 7, medida);
  garra(c);
}

function dr(c: Ctx, opts: OpcoesModulosDin): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  const material = MATERIAL_MODULO_DIN.drCorpo;
  principal(c, material, c.d.tipo, pontosComDegrau(H, D, 16, 0, 16));
  const etiquetaX0 = Math.min(17, W * 0.42);
  const etiquetaX1 = Math.max(etiquetaX0 + 8, W - 3);
  etiqueta(c, `230 V~ · ${textoCorrente(c.d.corrente)} · ${polos}P · 30 mA`, etiquetaX0, etiquetaX1, -0.7, 0.1, H * 0.64, H * 0.80);
  caixa(c, 'pingoTeste', 'Botão de teste quadrado vermelho', MATERIAL_MODULO_DIN.botaoTesteVermelho, 4, 14, -1.8, 0.8, H * 0.74 - 5, H * 0.74 + 5);
  letraT(c, 'letraTeste', 'Letra T do botão de teste', MATERIAL_MODULO_DIN.etiqueta, 9, H * 0.74, -2.4, -1.8, 6, 6);
  caixa(c, 'esquemaLigacao', 'Esquema de ligação impresso em linhas finas', MATERIAL_MODULO_DIN.impressao, etiquetaX0, etiquetaX1, -0.6, 0.1, H * 0.47, H * 0.57);
  const zLever = zonaAlavancaEfetiva(opts, c.d, H, 0.34, 0.24);
  const leverW = Math.min(22, Math.max(14, W - 16));
  const cxLever = W / 2;
  caixa(c, 'alavanca', 'Alavanca vermelha-escura', MATERIAL_MODULO_DIN.alavancaVermelhoEscuro, cxLever - leverW / 2, cxLever + leverW / 2, -2.2, 4, zLever - 6.5, zLever + 6.5);
  caixa(c, 'marcaAlavanca', 'Marca O OFF da alavanca', MATERIAL_MODULO_DIN.etiqueta, cxLever - Math.min(7, leverW / 2 - 1), cxLever + Math.min(7, leverW / 2 - 1), -2.8, -2.2, zLever + 0.4, zLever + 3.2);
  bornes(c, polos, 16, H - 8, 8);
  garra(c);
}

function dps(c: Ctx, opts: OpcoesModulosDin): void {
  const { W, H } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  const material = MATERIAL_MODULO_DIN.dpsCorpo;
  // Silhueta própria de DPS: terminais mais estreitos em cima/embaixo e corpo central mais largo, com degrau frontal.
  const hw = W / 2;
  const hn = Math.max(4, hw - 1.5);
  const hh = H / 2;
  principalFrontal(c, material, c.d.tipo, [
    [-hn, -hh], [hn, -hh], [hn, -hh + 9], [hw, -hh + 14], [hw, hh - 14], [hn, hh - 9], [hn, hh],
    [-hn, hh], [-hn, hh - 9], [-hw, hh - 14], [-hw, -hh + 14], [-hn, -hh + 9],
  ]);
  const blocoW = Math.max(8, W - 2);
  const blocoH = Math.max(24, H - 20);
  const blocoCh = Math.min(2.4, blocoW / 4, blocoH / 4);
  poligonoFrontal(
    c, 'blocoFrontal', 'Bloco frontal mais largo e alto (degrau)', material, W / 2, H / 2, -2.2, 0.8,
    [
      [-blocoW / 2 + blocoCh, -blocoH / 2], [blocoW / 2 - blocoCh, -blocoH / 2], [blocoW / 2, -blocoH / 2 + blocoCh], [blocoW / 2, blocoH / 2 - blocoCh],
      [blocoW / 2 - blocoCh, blocoH / 2], [-blocoW / 2 + blocoCh, blocoH / 2], [-blocoW / 2, blocoH / 2 - blocoCh], [-blocoW / 2, -blocoH / 2 + blocoCh],
    ],
  );
  etiqueta(c, `Classe II · 275 V~ · ${textoCorrente(c.d.corrente)} · ${polos}P`, 3, W - 3, -2.8, -2.2, H * 0.55, H * 0.72);
  const matJanela = opts.dpsFalha ? MATERIAL_MODULO_DIN.indicadorFalha : MATERIAL_MODULO_DIN.indicadorOk;
  const janW = Math.max(5, Math.min(12, W - 8));
  const janH = 11;
  const zJanela = H * 0.27;
  caixa(c, 'molduraIndicacao', 'Moldura escura da janela de indicação', MATERIAL_MODULO_DIN.janelaBorne,
    W / 2 - (janW + 3) / 2, W / 2 + (janW + 3) / 2, -2.65, -2.45, zJanela - (janH + 3) / 2, zJanela + (janH + 3) / 2);
  caixa(c, 'janelaIndicacao', opts.dpsFalha ? 'Janela de indicação em falha' : 'Janela de indicação em operação', matJanela,
    W / 2 - janW / 2, W / 2 + janW / 2, -2.85, -2.65, zJanela - janH / 2, zJanela + janH / 2);
  if (opts.dpsFalha) {
    cilindro(c, 'ledFalha', 'LED vermelho de falha', MATERIAL_MODULO_DIN.indicadorFalha, W / 2, -2.95, -2.75, zJanela, Math.min(6, janW - 1));
  }
  bornes(c, polos, 0, H - 8, 8);
  garra(c);
}

function seccionador(c: Ctx, opts: OpcoesModulosDin): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  const material = MATERIAL_MODULO_DIN.disjuntorCorpo;
  principal(c, material, 'seccionador', pontosComDegrau(H, D, 18, 0, 18));
  const cx = W / 2;
  const bw = Math.max(8, W - 6);
  const bh = Math.max(24, H - 42);
  const ch = Math.min(3, bw / 4, bh / 4);
  poligonoFrontal(
    c, 'frente', 'Frente cinza do seccionador',
    MATERIAL_MODULO_DIN.drCorpo,
    cx, H / 2, -1.6, 0.4,
    [
      [-bw / 2 + ch, -bh / 2], [bw / 2 - ch, -bh / 2], [bw / 2, -bh / 2 + ch], [bw / 2, bh / 2 - ch],
      [bw / 2 - ch, bh / 2], [-bw / 2 + ch, bh / 2], [-bw / 2, bh / 2 - ch], [-bw / 2, -bh / 2 + ch],
    ],
  );
  etiqueta(
    c, `400 V~ · ${textoCorrente(c.d.corrente)} · ${polos}P`,
    4, W - 4, -2.0, -1.6, H * 0.64, H * 0.78,
  );
  const zLever = zonaAlavancaEfetiva(opts, c.d, H, 0.46, 0.30);
  const leverW = Math.min(42, Math.max(10, W - 14));
  const leverH = Math.min(26, H * 0.26);
  caixa(c, 'molduraAlavanca', 'Moldura escura da alavanca', MATERIAL_MODULO_DIN.fendaBorne, cx - leverW / 2 - 2, cx + leverW / 2 + 2, -2.4, 0.1, zLever - leverH / 2 - 2, zLever + leverH / 2 + 2);
  caixa(c, 'alavanca', 'Alavanca preta larga central', MATERIAL_MODULO_DIN.alavancaPreta, cx - leverW / 2, cx + leverW / 2, -3.0, 0.8, zLever - leverH / 2, zLever + leverH / 2);
  caixa(c, 'marcaPosicao', 'Marca de posição da alavanca', MATERIAL_MODULO_DIN.etiqueta, cx - Math.min(5, leverW / 2 - 1.5), cx + Math.min(5, leverW / 2 - 1.5), -3.15, -2.95, zLever + leverH / 2 - 4.2, zLever + leverH / 2 - 1.6);
  const bx = Math.min(W - 6, cx + bw / 2 - 5);
  caixa(c, 'botaoTeste', 'Botão de teste vermelho', MATERIAL_MODULO_DIN.botaoTesteVermelho, bx, bx + 4, -2.0, -1.6, H * 0.25 - 2.5, H * 0.25 + 2.5);
  bornes(c, polos, 18, H - 9, 9, BORNE_GERAL);
  garra(c);
}

function reserva(c: Ctx): void {
  const { W, H, D } = c;
  principal(c, MATERIAL_MODULO_DIN.reservaCorpo, c.d.tipo, pontosComDegrau(H, D, Math.min(14, H * 0.17), 0, 15, false));
  caixa(c, 'ranhura', 'Ranhura da tampa cega', MATERIAL_MODULO_DIN.fendaBorne, W / 2 - Math.min(5, W / 2 - 2), W / 2 + Math.min(5, W / 2 - 2), -0.7, 0.1, H / 2 - 1.8, H / 2 + 1.8);
}

function contatorOuRele(c: Ctx, rele = false): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  principal(c, MATERIAL_MODULO_DIN.contatorCorpo, rele ? 'relé' : c.d.tipo, pontosComDegrau(H, D, Math.min(14, H * 0.17), 0, 14));
  etiqueta(c, `400 V~ · ${textoCorrente(c.d.corrente)} · ${polos}P`, 2, W - 2, -0.7, 0.1, H * 0.72, H * 0.88);
  caixa(c, 'bobina', rele ? 'Bobina preta do relé' : 'Bobina preta do contator', MATERIAL_MODULO_DIN.bobinaPreta, Math.max(2, W * 0.18), Math.min(W - 2, W * 0.82), -1.8, 1, H * 0.43, H * 0.62);
  caixa(c, 'botaoAzul', 'Botão azul', MATERIAL_MODULO_DIN.botaoAzul, Math.max(3, W * 0.28), Math.min(W - 3, W * 0.72), -2.6, 0.5, H * 0.22, H * 0.34);
  bornes(c, polos, 14, H - 7, 7);
  const xA1 = Math.max(2, Math.min(W / 2, Math.min(4.5, W * 0.25)));
  const xA2 = Math.max(W - xA1, W - 2);
  bornePontual(c, 'borneComandoA1', 'Borne A1 (bobina)', xA1, 14, H - 7);
  bornePontual(c, 'borneComandoA2', 'Borne A2 (bobina)', xA2, 14, H - 7);
  garra(c);
}

function tomadaDin(c: Ctx): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  principal(c, MATERIAL_MODULO_DIN.tomadaCorpo, c.d.tipo, pontosComDegrau(H, D, 14, 0, 8));
  const diam = Math.min(14, Math.max(8, W - 8));
  cilindro(c, 'contato', 'Contato escuro da tomada para trilho', MATERIAL_MODULO_DIN.tomadaContato, W / 2, -1.6, 0.3, H * 0.50, diam);
  etiqueta(c, `250 V~ · ${textoCorrente(c.d.corrente)}`, 2, W - 2, -0.7, 0.1, H * 0.72, H * 0.86);
  bornes(c, polos, 8, H - 7, 7);
  garra(c);
}

const normTipo = (tipo: string): string => tipo.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');

function contexto(d: DisposicaoModuloQuadro, out: Corpo[], opcoes: OpcoesModulosDin): Ctx {
  return {
    d,
    id: String(d.moduloId),
    W: d.larguraMm,
    H: d.alturaMm,
    D: d.profundidadeMm,
    x0: d.xInicioMm,
    y0: d.yFrontalMm,
    z0: d.zCentroMm - d.alturaMm / 2,
    yMm: opcoes.yMm ?? 0,
    zMm: opcoes.zMm ?? 0,
    out,
  };
}

/**
 * Corpos resolvidos dos módulos DIN do quadro. Prefixo dos corpos do módulo: `modulo_<id>` no corpo principal (mantém
 * exatamente a caixa envolvente de 18 mm por polo × altura × profundidade) e `din_<id>_*` nas peças visuais (alavanca,
 * etiqueta, bornes, garra). Dimensões literais resolvidas a partir da disposição; materiais sempre pelo id do catálogo único.
 */
export function corposDosModulosDin(disposicao: readonly DisposicaoModuloQuadro[], opcoes: OpcoesModulosDin = {}): Corpo[] {
  const saida: Corpo[] = [];
  for (const d of disposicao) {
    if (corpoModuloPotencia(d, opcoes, saida)) continue;
    const c = contexto(d, saida, opcoes);
    const tipo = normTipo(String(d.tipo));
    switch (tipo) {
      case '1P':
      case '2P':
      case '3P':
        disjuntor(c, opcoes);
        break;
      case 'DR2P':
      case 'DR4P':
        dr(c, opcoes);
        break;
      case 'DPS':
        dps(c, opcoes);
        break;
      // O geral é um disjuntor de trilho como os outros, só com bornes maiores para o cabo de entrada.
      case 'GERAL':
        disjuntor(c, opcoes, BORNE_GERAL);
        break;
      case 'SECCIONADOR':
      case 'SECCIONADORA':
        seccionador(c, opcoes);
        break;
      case 'RESERVA':
      case 'BLOCO_CEGO':
      case 'CEGO':
      case 'ESPACADOR':
      case 'TAMPA':
        reserva(c);
        break;
      case 'CONTATOR':
        contatorOuRele(c, false);
        break;
      case 'RELE':
      case 'RELE_IMPULSO':
      case 'RELE_DE_IMPULSO':
        contatorOuRele(c, true);
        break;
      case 'TOMADA':
      case 'TOMADA_DIN':
        tomadaDin(c);
        break;
      default:
        contatorOuRele(c, true);
        break;
    }
  }
  return saida;
}

// Acessórios do interior (trilho, barramento pente, barras e terminais) em moduloDinAcessorios.ts.
