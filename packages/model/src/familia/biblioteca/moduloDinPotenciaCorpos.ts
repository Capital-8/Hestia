import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';
import type { DisposicaoModuloQuadro } from '../../quadroModulos.ts';
import {
  FORMATOS_FUSIVEL,
  TAMANHOS_CARCACA,
  tamanhoCarcacaPorCorrente,
  type TamanhoCarcaca,
} from '../../moduloDinPotenciaDados.ts';
import {
  MATERIAL_MODULO_POTENCIA as M,
  materialDaFuncaoBorne,
  materialDoSinalizador,
} from './moduloDinPotenciaMateriais.ts';
import type { OpcoesModulosDin } from './moduloDinMateriais.ts';

/*
 * Geometria própria dos módulos novos do quadro (ficha elet-disjuntores-potencia): disjuntores DIN 4P/1P+N/80–125 A,
 * disjuntor de caixa moldada fora do trilho (base com furos, alavanca central grande, indicador, botão de teste,
 * bornes grandes com orelha), guarda-motor, fusível seccionador 10x38/14x51, medidor de energia, temporizador,
 * sinaleiro, voltímetro/amperímetro, relé de falta de fase e borne de passagem. Medidas típicas de mercado (mm);
 * a cor de cada peça vem do catálogo único. O corpo principal mantém `modulo_<id>` com a caixa envolvente exata.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const FACE: Ponto3 = ['-90', '0', '0'];
const LATERAL_X: Ponto3 = ['0', '90', '0'];

const mm = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};
const pos = (v: number): number => (v > 0.2 ? v : 0.2);
const textoCorrente = (a: number): string => {
  const r = Math.round(a * 1000) / 1000;
  return `${Number.isInteger(r) ? String(r) : String(r).replace('.', ',')} A`; // units-ok: marcação de corrente em ampères gravada na peça; a geometria da família não depende do projeto
};
const textoCurva = (c: string | undefined): string => (c === 'B' || c === 'D' ? c : 'C');

function corpo(
  id: string,
  nome: string,
  papel: Corpo['papel'],
  forma: FormaCorpo,
  origem: Ponto3,
  material: string,
  rotacao?: Ponto3,
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    detalhe3d: MEDIO_FINO,
  };
}

interface Ctx {
  d: DisposicaoModuloQuadro;
  id: string;
  W: number;
  H: number;
  D: number;
  x0: number;
  y0: number;
  z0: number;
  out: Corpo[];
}

/** `opcoes.yMm/zMm` levam o módulo à altura de instalação e à montagem do quadro, como nos demais módulos. */
function contexto(d: DisposicaoModuloQuadro, out: Corpo[], opcoes: OpcoesModulosDin): Ctx {
  return {
    d,
    id: String(d.moduloId),
    W: d.larguraMm,
    H: d.alturaMm,
    D: d.profundidadeMm,
    x0: d.xInicioMm,
    y0: d.yFrontalMm + (opcoes.yMm ?? 0),
    z0: d.zCentroMm - d.alturaMm / 2 + (opcoes.zMm ?? 0),
    out,
  };
}

const lateral = (pontos: readonly [number, number][]): { tipo: 'poligono'; pontos: [string, string][] } => ({
  tipo: 'poligono',
  pontos: pontos.map(([z, y]) => [mm(-z), mm(y)] as [string, string]),
});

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
  const dx = pos(x1 - x0);
  const dy = pos(y1 - y0);
  const dz = pos(z1 - z0);
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  c.out.push(corpo(
    `din_${c.id}_${chave}`, nome, papel,
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: mm(dx), altura: mm(dz) }, comprimento: mm(dy) },
    [mm(c.x0 + cx), mm(c.y0 + y0), mm(c.z0 + cz)], material, FACE,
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
    [mm(c.x0 + cx), mm(c.y0 + y0), mm(c.z0 + cz)], material, FACE,
  ));
}

function cruz(c: Ctx, chave: string, nome: string, material: string, cx: number, cz: number, y0: number, y1: number, tamanho: number): void {
  const t = tamanho / 2;
  const a = Math.max(0.25, tamanho * 0.11);
  const pts: [number, number][] = [
    [-t, -a], [-a, -a], [-a, -t], [a, -t], [a, -a], [t, -a],
    [t, a], [a, a], [a, t], [-a, t], [-a, a], [-t, a],
  ];
  const dy = pos(y1 - y0);
  c.out.push(corpo(
    `din_${c.id}_${chave}`, nome, 'generico',
    { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: pts.map(([dx, dz]) => [mm(dx), mm(-dz)] as [string, string]) }, comprimento: mm(dy) },
    [mm(c.x0 + cx), mm(c.y0 + y0), mm(c.z0 + cz)], material, FACE,
  ));
}

function principal(c: Ctx, material: string, nomeTipo: string, pontos: readonly [number, number][]): void {
  c.out.push(corpo(
    `modulo_${c.id}`, `Módulo DIN ${c.id} (${nomeTipo})`, 'corpo',
    { tipo: 'extrusao', perfil: lateral(pontos), comprimento: mm(c.W) },
    [mm(c.x0), mm(c.y0), mm(c.z0)], material, LATERAL_X,
  ));
}

function pontosComDegrau(H: number, D: number, zDegrau: number, frenteCentral: number, frenteTerminal: number): [number, number][] {
  const notch = Math.min(8, D * 0.12);
  return [
    [0, frenteTerminal], [0, D],
    [H * 0.38, D], [H * 0.40, D - notch], [H * 0.60, D - notch], [H * 0.62, D],
    [H, D], [H, frenteTerminal],
    [H - zDegrau, frenteTerminal], [H - zDegrau, frenteCentral],
    [zDegrau, frenteCentral], [zDegrau, frenteTerminal],
  ];
}

function garra(c: Ctx): void {
  const notch = Math.min(8, c.D * 0.12);
  caixa(c, 'garraTrilho', 'Garra de encaixe no trilho', M.garra, 2, c.W - 2, c.D - notch, c.D - 0.6, c.H * 0.41, c.H * 0.59);
}

interface MedidaBorne { janelaW: number; janelaH: number; parafuso: number; cruz: number }
const BORNE_PADRAO: MedidaBorne = { janelaW: 11, janelaH: 11, parafuso: 7, cruz: 5 };
const BORNE_GRANDE: MedidaBorne = { janelaW: 14, janelaH: 12, parafuso: 9.5, cruz: 6.5 };

function bornes(
  c: Ctx,
  polos: number,
  frente: number,
  zCentroTopo: number,
  zCentroBase: number,
  medida: MedidaBorne = BORNE_PADRAO,
  larguraTotal: number = c.W,
  centroX: number = c.W / 2,
): void {
  const n = Math.max(1, Math.round(polos));
  const passo = larguraTotal / n;
  const inicio = centroX - larguraTotal / 2;
  for (let p = 0; p < n; p += 1) {
    const cx = inicio + (p + 0.5) * passo;
    for (const [lado, zc] of [['Superior', zCentroTopo], ['Inferior', zCentroBase]] as const) {
      const chave = `${lado === 'Superior' ? 'borneSup' : 'borneInf'}${p + 1}`;
      const rotulo = `Borne ${lado.toLowerCase()} ${p + 1}`;
      caixa(c, `${chave}_janela`, `${rotulo}: janela e entrada de cabo`, M.janelaBorne,
        cx - medida.janelaW / 2, cx + medida.janelaW / 2, frente - 0.9, frente + 0.1, zc - medida.janelaH / 2, zc + medida.janelaH / 2);
      cilindro(c, `${chave}_parafuso`, `${rotulo}: parafuso de latão`, M.parafuso, cx, frente - 2, frente - 0.4, zc, medida.parafuso);
      cruz(c, `${chave}_fenda`, `${rotulo}: fenda em cruz`, M.fenda, cx, zc, frente - 2.5, frente - 2, medida.cruz);
    }
  }
}

function etiqueta(c: Ctx, texto: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
  const rotulo = typeof c.d.rotulo === 'string' ? c.d.rotulo.trim() : '';
  caixa(c, 'etiqueta', `Área de identificação: ${texto}${rotulo !== '' ? ` · ${rotulo}` : ''}`, M.etiqueta, x0, x1, y0, y1, z0, z1);
}

function disjuntorDin(c: Ctx, opts: OpcoesModulosDin, tipo: string): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  const material = M.corpoClaro;
  const alto = tipo === 'DIN_ALTO';
  const compacto = tipo === '1P_N';
  principal(c, material, tipo, pontosComDegrau(H, D, Math.min(alto ? 16 : 14, H * 0.17), 0, 15));
  const curva = textoCurva(c.d.curva);
  const descricao = compacto ? `1P+N · 230 V~ · ${textoCorrente(c.d.corrente)} · curva ${curva}`
    : tipo === '4P' ? `400 V~ · ${textoCorrente(c.d.corrente)} · curva ${curva} · 3P+N`
      : `${polos}P · 400 V~ · ${textoCorrente(c.d.corrente)} · curva ${curva}`;
  etiqueta(c, descricao, 1.5, W - 1.5, -0.7, 0.1, H * 0.58, H * 0.80);
  const ligado = c.d.ligado !== false;
  const matLever = ligado ? (opts.alavancaCor === 'preto' ? M.alavancaPreta : opts.alavancaCor === 'cinza' ? M.alavancaCinza : M.alavancaVermelha) : M.alavancaPreta;
  if (compacto) {
    const zLever = ligado ? H * 0.48 : H * 0.32;
    caixa(c, 'alavanca1', 'Alavanca única do disjuntor 1P+N', matLever, 2.5, W - 2.5, -2.4, 4, zLever - 6.5, zLever + 6.5);
    caixa(c, 'marcaAlavanca1', 'Marca O OFF da alavanca', M.etiqueta, 4, W - 4, -3, -2.4, zLever + 0.4, zLever + 3.2);
    // Bipolar compacto: dois bornes por lado no mesmo módulo de 18 mm.
    for (const [lado, zc] of [['Superior', H - 7], ['Inferior', 7]] as const) {
      for (const [k, cx] of [5, 13].entries()) {
        const chave = `${lado === 'Superior' ? 'borneSup' : 'borneInf'}${k + 1}`;
        caixa(c, `${chave}_janela`, `Borne ${lado.toLowerCase()} ${k + 1}: janela de entrada`, M.janelaBorne, cx - 4, cx + 4, 14.1, 15.1, zc - 4, zc + 4);
        cilindro(c, `${chave}_parafuso`, `Borne ${lado.toLowerCase()} ${k + 1}: parafuso`, M.parafuso, cx, 12.8, 14, zc, 5);
        cruz(c, `${chave}_fenda`, `Borne ${lado.toLowerCase()} ${k + 1}: fenda`, M.fenda, cx, zc, 12.4, 12.8, 3.5);
      }
    }
  } else {
    const zLever = ligado ? H * 0.46 : H * 0.31;
    if (alto) {
      // Perfil mais alto e alavanca maior: uma barra larga central além das alavancas por polo.
      const lw = Math.min(W - 8, 22);
      caixa(c, 'alavancaMaior', 'Alavanca ampliada do disjuntor de alta corrente', matLever, (W - lw) / 2, (W + lw) / 2, -2.8, 4.8, zLever - 9, zLever + 9);
      caixa(c, 'marcaAlavancaMaior', 'Marca O OFF da alavanca ampliada', M.etiqueta, W / 2 - 4, W / 2 + 4, -3.4, -2.8, zLever + 5, zLever + 7.5);
    } else {
      for (let p = 0; p < polos; p += 1) {
        const cx = (p + 0.5) * 18;
        caixa(c, `alavanca${p + 1}`, `Alavanca do polo ${p + 1}`, matLever, cx - 5, cx + 5, -2.2, 4, zLever - 6.5, zLever + 6.5);
        caixa(c, `marcaAlavanca${p + 1}`, `Marca O OFF da alavanca ${p + 1}`, M.etiqueta, cx - 3.25, cx + 3.25, -2.8, -2.2, zLever + 0.4, zLever + 3.4);
      }
      if (polos > 1) caixa(c, 'barraAcoplamento', 'Barra de acoplamento das alavancas', matLever, 3, W - 3, -2.8, -0.6, zLever - 7, zLever - 2);
    }
    bornes(c, polos, 15, H - (alto ? 9 : 7), alto ? 9 : 7, alto ? BORNE_GRANDE : BORNE_PADRAO);
  }
  garra(c);
}

function caixaMoldada(c: Ctx, opts: OpcoesModulosDin): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  const tamanho: TamanhoCarcaca = (TAMANHOS_CARCACA as readonly string[]).includes(c.d.tamanhoCarcaca ?? '')
    ? (c.d.tamanhoCarcaca as TamanhoCarcaca)
    : tamanhoCarcacaPorCorrente(c.d.corrente);
  const corpoMat = M.caixaMoldadaCorpo;
  principal(c, corpoMat, 'CAIXA_MOLDADA', pontosComDegrau(H, D, Math.min(22, H * 0.12), 0, 16));
  // Base de fixação na placa de montagem (sem garra DIN) e furos: 2 na carcaça pequena, 4 nas demais.
  caixa(c, 'baseFixacao', 'Base de fixação na placa de montagem', M.caixaMoldadaBase, 1, W - 1, D - 9, D - 1, 1, H - 1);
  const furos: Array<[number, number]> = tamanho === 'pequena'
    ? [[W * 0.25, 6], [W * 0.75, H - 6]]
    : [[7, 7], [W - 7, 7], [7, H - 7], [W - 7, H - 7]];
  furos.forEach(([fx, fz], i) => {
    cilindro(c, `furoFixacao${i + 1}`, `Furo ${i + 1} da base de fixação`, M.caixaMoldadaFuro, fx, -1.6, 0.2, fz, tamanho === 'grande' ? 8 : 6);
    cilindro(c, `arruelaFixacao${i + 1}`, `Arruela do furo ${i + 1}`, M.caixaMoldadaMetal, fx, -0.8, 0.4, fz, tamanho === 'grande' ? 12 : 9);
  });
  // Tampa frontal central, em degrau, com janela/etiqueta de corrente.
  caixa(c, 'tampaFrontal', 'Tampa frontal da caixa moldada', corpoMat, 4, W - 4, -3.5, 2, H * 0.10, H * 0.90, 'corpo');
  const curva = textoCurva(c.d.curva);
  etiqueta(c, `400 V~ · ${textoCorrente(c.d.corrente)} · curva ${curva} · ${polos}P`, 6, W - 6, -4.4, -3.5, H * 0.78, H * 0.88);
  // Janela de corrente (etiqueta legível) e faixa de catálogo.
  caixa(c, 'janelaCorrente', 'Janela/etiqueta de corrente', M.etiqueta, W * 0.16, W * 0.62, -4.8, -4.3, H * 0.70, H * 0.78);
  caixa(c, 'faixaTipo', 'Faixa de identificação do tipo', M.caixaMoldadaIndicadorDisparo, W * 0.16, W * 0.24, -4.8, -4.3, H * 0.70, H * 0.78);
  // Alavanca grande central com indicador ON/OFF/TRIP.
  const ligado = c.d.ligado !== false;
  const zLever = ligado ? H * 0.55 : H * 0.38;
  const lw = Math.min(W * 0.36, 46);
  const lh = Math.min(H * 0.22, 46);
  caixa(c, 'alavanca', 'Alavanca grande central', M.caixaMoldadaAlavanca, (W - lw) / 2, (W + lw) / 2, -9, 2, zLever - lh / 2, zLever + lh / 2);
  caixa(c, 'alavancaGrip', 'Pega da alavanca central', M.caixaMoldadaEncaixe, W / 2 - lw * 0.32, W / 2 + lw * 0.32, -10.4, -8.8, zLever - lh * 0.28, zLever + lh * 0.28);
  // Indicador ON/OFF/TRIP: três marcas coloridas ao lado do curso da alavanca.
  const ix = W * 0.72;
  caixa(c, 'indicadorOn', 'Indicador ON (ligado)', M.caixaMoldadaIndicadorLigado, ix, ix + Math.min(8, W * 0.1), -4.8, -4, H * 0.57, H * 0.57 + Math.min(8, H * 0.04));
  caixa(c, 'indicadorOff', 'Indicador OFF (desligado)', M.caixaMoldadaIndicadorDesligado, ix, ix + Math.min(8, W * 0.1), -4.8, -4, H * 0.49, H * 0.49 + Math.min(8, H * 0.04));
  caixa(c, 'indicadorTrip', 'Indicador TRIP (disparo)', M.caixaMoldadaIndicadorDisparo, ix, ix + Math.min(8, W * 0.1), -4.8, -4, H * 0.41, H * 0.41 + Math.min(8, H * 0.04));
  // Botão de teste vermelho.
  const bt = Math.min(11, Math.max(6, W * 0.11));
  cilindro(c, 'botaoTeste', 'Botão de teste', M.botaoTesteVermelho, W * 0.78, -5.2, -2.8, H * 0.28, bt);
  caixa(c, 'aroBotaoTeste', 'Aro do botão de teste', M.caixaMoldadaMetal, W * 0.78 - bt * 0.62, W * 0.78 + bt * 0.62, -4, -3.4, H * 0.28 - bt * 0.62, H * 0.28 + bt * 0.62);
  // Bornes grandes com chapa/orelha para cabo.
  const passo = W / polos;
  const larguraBorne = Math.min(16, Math.max(8, passo - 4));
  const termZ = Math.max(10, Math.min(18, H * 0.09));
  for (let p = 0; p < polos; p += 1) {
    const cx = (p + 0.5) * passo;
    for (const [lado, zc] of [['Superior', H - termZ], ['Inferior', termZ]] as const) {
      const chave = `${lado === 'Superior' ? 'borneSup' : 'borneInf'}${p + 1}`;
      caixa(c, `${chave}_chapa`, `Borne grande ${lado.toLowerCase()} ${p + 1}: chapa/orelha`, M.caixaMoldadaMetal, cx - larguraBorne / 2, cx + larguraBorne / 2, -2.4, 6, zc - 8, zc + 8);
      caixa(c, `${chave}_janela`, `Borne grande ${lado.toLowerCase()} ${p + 1}: entrada de cabo`, M.caixaMoldadaFuro, cx - larguraBorne * 0.32, cx + larguraBorne * 0.32, -2.9, -1.5, zc - 4.5, zc + 4.5);
      cilindro(c, `${chave}_parafuso`, `Borne grande ${lado.toLowerCase()} ${p + 1}: parafuso`, M.caixaMoldadaParafuso, cx, -4.8, -2.2, zc, Math.min(11, larguraBorne * 0.62));
      cruz(c, `${chave}_fenda`, `Borne grande ${lado.toLowerCase()} ${p + 1}: fenda`, M.fenda, cx, zc, -5.4, -4.8, Math.min(7, larguraBorne * 0.4));
    }
  }
  void opts;
}

function guardaMotor(c: Ctx): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  principal(c, M.corpoClaro, c.d.tipo, pontosComDegrau(H, D, 14, 0, 14));
  etiqueta(c, `Guarda-motor · 400 V~ · ${textoCorrente(c.d.corrente)} · ${polos}P`, 2, W - 2, -0.7, 0.1, H * 0.76, H * 0.90);
  // Botão giratório central com ponteiro e botões liga/desliga.
  const knobZ = H * 0.46;
  const kd = Math.min(Math.max(12, W * 0.42), 30);
  cilindro(c, 'botaoGiratorio', 'Botão giratório de ajuste', M.caixaMoldadaAlavanca, W / 2, -7, 1, knobZ, kd);
  caixa(c, 'ponteiroBotao', 'Ponteiro do botão giratório', M.etiqueta, W / 2 - kd * 0.08, W / 2 + kd * 0.08, -7.6, -7, knobZ, knobZ + kd * 0.42);
  caixa(c, 'aroBotaoGiratorio', 'Aro do botão giratório', M.caixaMoldadaMetal, W / 2 - kd * 0.62, W / 2 + kd * 0.62, -4.2, -3, knobZ - kd * 0.62, knobZ + kd * 0.62);
  const bw = Math.min(12, W * 0.25);
  caixa(c, 'botaoLiga', 'Botão liga (verde)', M.botaoVerde, W / 2 - bw - 2, W / 2 - 2, -3, 0, H * 0.20, H * 0.20 + bw);
  caixa(c, 'botaoDesliga', 'Botão desliga (vermelho)', M.botaoParada, W / 2 + 2, W / 2 + bw + 2, -3, 0, H * 0.20, H * 0.20 + bw);
  bornes(c, polos, 14, H - 7, 7);
  garra(c);
}

function fusivel(c: Ctx): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  const formato = (FORMATOS_FUSIVEL as readonly string[]).includes(c.d.fusivel ?? '') ? c.d.fusivel! : '10x38';
  const porPolo = formato === '14x51' ? 2 : 1;
  const largPolo = W / Math.max(1, polos);
  principal(c, M.corpoClaro, c.d.tipo, pontosComDegrau(H, D, 14, 0, 14));
  etiqueta(c, `${formato} · ${textoCorrente(c.d.corrente)} · ${polos}P · 400 V~`, 2, W - 2, -0.7, 0.1, H * 0.80, H * 0.92);
  for (let p = 0; p < polos; p += 1) {
    const cx = (p + 0.5) * largPolo;
    const lc = Math.min(largPolo - 4, porPolo * 18 - 4);
    caixa(c, `portaFusivel${p + 1}`, `Porta-fusível do polo ${p + 1}`, M.corpoCinza, cx - lc / 2, cx + lc / 2, -3.6, 1, H * 0.30, H * 0.76);
    caixa(c, `puxador${p + 1}`, `Puxador do porta-fusível ${p + 1}`, M.caixaMoldadaEncaixe, cx - lc / 2 - 2, cx + lc / 2 + 2, -5.2, -3.4, H * 0.50, H * 0.58);
    caixa(c, `janelaFusivel${p + 1}`, `Janela do cartucho ${formato} do polo ${p + 1}`, M.janelaBorne, cx - lc * 0.28, cx + lc * 0.28, -4.1, -3.5, H * 0.36, H * 0.70);
    caixa(c, `cartucho${p + 1}`, `Cartucho ${formato} do polo ${p + 1}`, M.ceramicaFusivel, cx - Math.min(4, lc * 0.16), cx + Math.min(4, lc * 0.16), -3.9, -3.6, H * 0.40, H * 0.66);
    caixa(c, `tampaFusivelSup${p + 1}`, `Terminal superior do cartucho ${p + 1}`, M.metal, cx - Math.min(3, lc * 0.12), cx + Math.min(3, lc * 0.12), -3.85, -3.6, H * 0.62, H * 0.66);
    caixa(c, `tampaFusivelInf${p + 1}`, `Terminal inferior do cartucho ${p + 1}`, M.metal, cx - Math.min(3, lc * 0.12), cx + Math.min(3, lc * 0.12), -3.85, -3.6, H * 0.40, H * 0.44);
  }
  bornes(c, polos, 14, H - 7, 7, BORNE_PADRAO, c.W);
  garra(c);
}

function medidor(c: Ctx): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  principal(c, M.corpoMedidor, c.d.tipo, pontosComDegrau(H, D, 14, 0, 14));
  etiqueta(c, `Medidor de energia · ${textoCorrente(c.d.corrente)} · ${polos === 6 ? '3F' : '1F'}`, 3, W - 3, -0.7, 0.1, H * 0.79, H * 0.91);
  const lcdX0 = Math.max(5, W * 0.12);
  const lcdX1 = Math.min(W - 5, W * 0.88);
  caixa(c, 'displayLcd', 'Display LCD', M.lcd, lcdX0, lcdX1, -2.6, 0.5, H * 0.47, H * 0.72);
  caixa(c, 'molduraLcd', 'Moldura do display LCD', M.corpoPretoPainel, lcdX0 - 2, lcdX1 + 2, -1.8, 0.2, H * 0.45, H * 0.74);
  caixa(c, 'displayVidro', 'Vidro do display', M.vidroFusivel, lcdX0, lcdX1, -2.8, -2.6, H * 0.47, H * 0.72);
  // Botões de navegação e tampa de bornes.
  for (const [i, fx] of [0.22, 0.50, 0.78].entries()) {
    caixa(c, `botaoMedidor${i + 1}`, `Botão do medidor ${i + 1}`, i === 0 ? M.botaoTesteVermelho : M.botaoAzul, W * fx - 3, W * fx + 3, -2.4, 0, H * 0.30, H * 0.36);
  }
  caixa(c, 'tampaBornes', 'Tampa dos bornes do medidor', M.caixaMoldadaEncaixe, 2, W - 2, 1, 4, H * 0.10, H * 0.20);
  bornes(c, polos, 14, H - 7, 7, BORNE_PADRAO, c.W);
  garra(c);
}

function temporizador(c: Ctx): void {
  const { W, H, D } = c;
  const polos = Math.max(1, Math.round(c.d.polos));
  principal(c, M.corpoClaro, c.d.tipo, pontosComDegrau(H, D, 14, 0, 14));
  etiqueta(c, `Temporizador · ${textoCorrente(c.d.corrente)}`, 2, W - 2, -0.7, 0.1, H * 0.78, H * 0.90);
  const kd = Math.min(Math.max(10, W * 0.5), 20);
  cilindro(c, 'botaoTempo', 'Botão de ajuste de tempo', M.caixaMoldadaAlavanca, W / 2, -6, 1, H * 0.48, kd);
  caixa(c, 'marcaTempo', 'Marca do ajuste de tempo', M.etiqueta, W / 2 - 1, W / 2 + 1, -6.6, -6, H * 0.48, H * 0.48 + kd * 0.4);
  cilindro(c, 'ledTemporizador', 'Indicador luminoso do temporizador', M.indicadorVermelho, W / 2, -2, 0, H * 0.26, Math.min(5, W * 0.25));
  bornes(c, polos, 14, H - 7, 7);
  garra(c);
}

function sinaleiro(c: Ctx): void {
  const { W, H, D } = c;
  principal(c, M.corpoClaro, c.d.tipo, pontosComDegrau(H, D, 14, 0, 14));
  etiqueta(c, `Sinaleiro ${c.d.cor ?? 'verde'} · ${textoCorrente(c.d.corrente)}`, 2, W - 2, -0.7, 0.1, H * 0.76, H * 0.88);
  const lensD = Math.min(W - 5, 13);
  cilindro(c, 'lenteSinaleiro', `Lente do sinaleiro (${c.d.cor ?? 'verde'})`, materialDoSinalizador(c.d.cor), W / 2, -6.5, -1, H * 0.48, lensD);
  cilindro(c, 'aroSinaleiro', 'Aro da lente do sinaleiro', M.caixaMoldadaMetal, W / 2, -3.5, -0.5, H * 0.48, lensD + 3);
  bornes(c, 1, 14, H - 7, 7);
  garra(c);
}

function medidorPainel(c: Ctx, amperimetro: boolean): void {
  const { W, H, D } = c;
  principal(c, M.corpoPretoPainel, c.d.tipo, pontosComDegrau(H, D, 14, 0, 14));
  const titulo = amperimetro ? 'Amperímetro' : 'Voltímetro';
  etiqueta(c, `${titulo} · ${textoCorrente(c.d.corrente)} · painel DIN`, 4, W - 4, -0.7, 0.1, H * 0.78, H * 0.89);
  caixa(c, 'displayPainel', `Display do ${titulo.toLowerCase()}`, M.lcd, W * 0.14, W * 0.86, -2.8, 0.5, H * 0.42, H * 0.72);
  caixa(c, 'molduraDisplay', `Moldura do display do ${titulo.toLowerCase()}`, M.caixaMoldadaMetal, W * 0.12, W * 0.88, -1.8, 0.2, H * 0.40, H * 0.74);
  caixa(c, 'faixaMedidor', `Faixa de identificação do ${titulo.toLowerCase()}`, amperimetro ? M.botaoAzul : M.botaoVerde, W * 0.14, W * 0.30, -3.2, -2.8, H * 0.42, H * 0.48);
  for (const [i, fx] of [0.30, 0.50, 0.70].entries()) {
    caixa(c, `botaoPainel${i + 1}`, `Botão do ${titulo.toLowerCase()} ${i + 1}`, M.botaoAzul, W * fx - 2.5, W * fx + 2.5, -2.4, 0, H * 0.26, H * 0.31);
  }
  bornes(c, 2, 14, H - 7, 7, BORNE_PADRAO, Math.min(W, 36), W / 2);
  garra(c);
}

function releFaltaFase(c: Ctx): void {
  const { W, H, D } = c;
  principal(c, M.corpoClaro, c.d.tipo, pontosComDegrau(H, D, 14, 0, 14));
  etiqueta(c, `Relé de falta de fase · ${textoCorrente(c.d.corrente)} · 3P`, 2, W - 2, -0.7, 0.1, H * 0.78, H * 0.90);
  const leds: Array<[string, string]> = [
    ['ledFaseR', M.indicadorVermelho],
    ['ledFaseS', M.indicadorVerde],
    ['ledFaseT', M.indicadorAmarelo],
  ];
  leds.forEach(([chave, mat], i) => {
    cilindro(c, chave, `Indicador de fase ${i + 1}`, mat, (W * (i + 1)) / 4, -2.4, 0, H * 0.36, Math.min(6, W * 0.11));
  });
  const kd = Math.min(Math.max(10, W * 0.3), 20);
  cilindro(c, 'botaoAjuste', 'Botão de ajuste do relé', M.caixaMoldadaAlavanca, W / 2, -5.4, 0, H * 0.58, kd);
  caixa(c, 'marcaAjuste', 'Marca do botão de ajuste', M.etiqueta, W / 2 - 1, W / 2 + 1, -6, -5.4, H * 0.58, H * 0.58 + kd * 0.38);
  bornes(c, 3, 14, H - 7, 7);
  garra(c);
}

function bornePassagem(c: Ctx): void {
  const { W, H, D } = c;
  const mat = materialDaFuncaoBorne(c.d.cor ?? 'fase');
  principal(c, mat, c.d.tipo, pontosComDegrau(H, D, 12, 0, 8));
  caixa(c, 'canalPassagem', 'Canal de passagem do condutor', M.fenda, W * 0.34, W * 0.66, -1.2, 2, H * 0.22, H * 0.78);
  etiqueta(c, `Borne de passagem · ${c.d.cor ?? 'fase'} · ${textoCorrente(c.d.corrente)}`, 2, W - 2, -0.7, 0.1, H * 0.74, H * 0.88);
  for (const [lado, zc] of [['Superior', H - 7], ['Inferior', 7]] as const) {
    const chave = lado === 'Superior' ? 'borneSup1' : 'borneInf1';
    caixa(c, `${chave}_janela`, `Borne ${lado.toLowerCase()}: janela de entrada`, M.janelaBorne, W / 2 - 5, W / 2 + 5, 13.1, 14.1, zc - 5, zc + 5);
    cilindro(c, `${chave}_parafuso`, `Borne ${lado.toLowerCase()}: parafuso`, M.parafuso, W / 2, 11.8, 13, zc, 6);
    cruz(c, `${chave}_fenda`, `Borne ${lado.toLowerCase()}: fenda`, M.fenda, W / 2, zc, 11.4, 11.8, 4);
  }
  garra(c);
}

/** Constrói os corpos de um módulo novo; devolve false quando o tipo é dos antigos. */
export function corpoModuloPotencia(d: DisposicaoModuloQuadro, opcoes: OpcoesModulosDin, saida: Corpo[]): boolean {
  const tipo = String(d.tipo).trim().toUpperCase();
  const c = contexto(d, saida, opcoes);
  switch (tipo) {
    case '4P': disjuntorDin(c, opcoes, '4P'); return true;
    case '1P_N': disjuntorDin(c, opcoes, '1P_N'); return true;
    case 'DIN_ALTO': disjuntorDin(c, opcoes, 'DIN_ALTO'); return true;
    case 'CAIXA_MOLDADA': caixaMoldada(c, opcoes); return true;
    case 'GUARDA_MOTOR': guardaMotor(c); return true;
    case 'FUSIVEL': fusivel(c); return true;
    case 'MEDIDOR': medidor(c); return true;
    case 'TEMPORIZADOR': temporizador(c); return true;
    case 'SINALIZADOR': sinaleiro(c); return true;
    case 'VOLTIMETRO': medidorPainel(c, false); return true;
    case 'AMPERIMETRO': medidorPainel(c, true); return true;
    case 'RELE_FALTA_FASE': releFaltaFase(c); return true;
    case 'BORNE_PASSAGEM': bornePassagem(c); return true;
    default: return false;
  }
}
