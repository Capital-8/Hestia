import {
  barramentosDoQuadro,
  chegadaDoQuadro,
  ehTampaCega,
  numeracaoDosCircuitos,
  pecasNoTrilho,
  pentesDasLigacoes,
  pontosAlimentados,
  pontosDeConexaoDoQuadro,
  listarQuadros,
  parametrosDeMontagemDoQuadro,
  polosOcupados,
  rotuloDoModulo,
  trilhosDoQuadro,
  vistaFrontalDaFiacao,
  type Component,
  type DimensionamentoDoQuadro,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { nomeDaBarra } from './nomes.ts';
import type { Dict, useT } from '../../editor/i18n.ts';
import { decimais, comprimento } from './numero.ts';
import { chaveDaChegada } from './UsoDoQuadro.tsx';

/*
 * Documentos do quadro montado: etiquetas da porta em tamanho real, diagrama unifilar, lista de material e a conferência
 * final de obra. Só montam texto e SVG a partir do que está no quadro; nenhum cálculo novo.
 */

type Traduzir = ReturnType<typeof useT>['t'];

const LARGURA_MODULO_MM = 18;
const ALTURA_ETIQUETA_MM = 20;
/** Sobra de cabo somada a cada pedaço na lista de material. */
const SOBRA_POR_FIO_M = 0.15;

const ehDr = (m: ModuloQuadro): boolean => m.tipo === 'DR2P' || m.tipo === 'DR4P';
const ehGeral = (m: ModuloQuadro): boolean => m.tipo === 'GERAL' || m.tipo === 'CAIXA_MOLDADA' || m.tipo === 'SECCIONADOR';
const escapar = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nomeDoQuadro = (p: Project, c: Component): string => listarQuadros(p).find((q) => q.id === c.id)?.nome ?? c.mark;
const tipoLegivel = (t: Traduzir, tipo: string): string => t(`qx_tipo_${ehTampaCega(tipo) ? 'CEGO' : tipo}` as keyof Dict);

const usoDoTitulo = (p: Project, c: Component, t: Traduzir): string => {
  const uso = p.quadrosEletricos?.[c.id]?.uso;
  return uso ? ` · ${t(uso === 'geral' ? 'qmj_uso_geral' : 'qmj_uso_distribuicao')}` : '';
};
const nomeDaFase = (f: string): string => `L${'RST'.indexOf(f) + 1}`;

/** Sequências viram intervalos: 1, 2, 3, 4, 5, 7 → "1–5, 7". */
export function intervalos(numeros: readonly number[]): string {
  const em = [...new Set(numeros)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < em.length; i += 1) {
    let j = i;
    while (em[j + 1] === em[j]! + 1) j += 1;
    out.push(j - i >= 2 ? `${em[i]}–${em[j]}` : em.slice(i, j + 1).join(', '));
    i = j;
  }
  return out.join(', ');
}

/** O que o protetor contra surto tem de ter junto: depois do geral, ou antes dele (o geral não o desliga). */
function dpsAntesDoGeral(p: Project, c: Component, geral: ModuloQuadro | undefined, dps: readonly ModuloQuadro[]): boolean {
  if (!geral || dps.length === 0) return false;
  const pontos = pontosDeConexaoDoQuadro(p, c);
  const semGeral = pontosAlimentados(pontos, chegadaDoQuadro(p, c).fases, c.ligacoesQuadro ?? [], new Set([geral.id]));
  return pontos.some((x) => dps.some((m) => m.id === x.moduloId) && x.categoria === 'modulo_entrada' && x.papel === 'fase' && semGeral.has(x.id));
}

export interface CelulaEtiqueta { slot: number; polos: number; titulo: string; texto: string; detalhe?: string; moduloId: string | null }
export interface FaixaEtiquetas { trilho: number; posicoes: number; celulas: CelulaEtiqueta[] }

export function etiquetasDaPorta(p: Project, c: Component, t: Traduzir): FaixaEtiquetas[] {
  const modulos = pecasNoTrilho(p, c);
  const numero = numeracaoDosCircuitos(p, c);
  return trilhosDoQuadro(p, c).map((trilho, i) => {
    const n = i + 1;
    const posicoes = Math.round(trilho.comprimentoModulos);
    const celulas: CelulaEtiqueta[] = [];
    let livre = 0;
    const reservaAte = (slot: number): void => {
      if (slot > livre) celulas.push({ slot: livre, polos: slot - livre, titulo: '', texto: t('qmj_reserva'), moduloId: null });
    };
    for (const x of modulos.filter((q) => q.trilho === n)) {
      reservaAte(x.slot);
      const { m } = x;
      let titulo = '';
      let texto: string;
      let detalhe = '';
      const disjuntor = `${m.curva ?? 'C'}${m.corrente}`;
      if (ehDr(m)) {
        titulo = 'DR';
        const protegidos = [m.circuitoId, ...(m.circuitosIds ?? [])].flatMap((id) => (id && numero.has(id) ? [numero.get(id)!] : []));
        texto = intervalos(protegidos);
        detalhe = `${m.corrente} A · 30 mA`;
      } else if (ehGeral(m)) {
        texto = t('qmj_peca_geral');
        detalhe = disjuntor;
      } else if (m.tipo === 'DPS') {
        texto = 'DPS';
        detalhe = `${m.corrente} kA`;
      } else if (ehTampaCega(m.tipo)) texto = m.rotulo?.trim() ?? '';
      else {
        titulo = m.circuitoId ? String(numero.get(m.circuitoId) ?? '') : '';
        texto = m.circuitoId || m.rotulo?.trim() ? rotuloDoModulo(p, m) : t('qmj_reserva');
        detalhe = disjuntor;
      }
      celulas.push({ slot: x.slot, polos: x.polos, titulo, texto, ...(detalhe !== '' ? { detalhe } : {}), moduloId: m.id });
      livre = x.slot + x.polos;
    }
    reservaAte(posicoes);
    return { trilho: n, posicoes, celulas };
  });
}

/** Quebra o texto em linhas que caibam na largura (aproximação pela largura média da letra). */
export function quebrarTexto(texto: string, larguraMm: number, corpoMm: number, maxLinhas: number): string[] {
  const porLinha = Math.max(2, Math.floor((larguraMm - 1) / (corpoMm * 0.55)));
  const linhas: string[] = [];
  let resto = texto.trim();
  while (resto !== '' && linhas.length < maxLinhas) {
    if (resto.length <= porLinha) {
      linhas.push(resto);
      resto = '';
      break;
    }
    let corte = resto.lastIndexOf(' ', porLinha);
    if (corte < 1) corte = porLinha - 1;
    linhas.push(resto.slice(0, corte).trim() + (resto[corte] === ' ' ? '' : '-'));
    resto = resto.slice(corte).trim();
  }
  if (resto !== '' && linhas.length > 0) linhas[linhas.length - 1] = `${linhas[linhas.length - 1]!.slice(0, porLinha - 1)}…`;
  return linhas;
}

const svg = (w: number, h: number, unidade: string, corpo: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}${unidade}" height="${h}${unidade}" viewBox="0 0 ${w} ${h}" font-family="sans-serif"><rect width="${w}" height="${h}" fill="#fff"/>${corpo}</svg>`;

/** Etiquetas em milímetros reais: imprimir em 100 % e recortar uma tira por fileira. */
export function svgDasEtiquetas(p: Project, c: Component, t: Traduzir): string {
  const faixas = etiquetasDaPorta(p, c, t);
  const largura = Math.max(...faixas.map((f) => f.posicoes), 1) * LARGURA_MODULO_MM + 10;
  const altura = 12 + faixas.length * (ALTURA_ETIQUETA_MM + 9);
  let corpo = `<text x="5" y="7" font-size="4" font-weight="700">${escapar(nomeDoQuadro(p, c))}</text>`;
  faixas.forEach((f, i) => {
    const y = 12 + i * (ALTURA_ETIQUETA_MM + 9);
    corpo += `<text x="5" y="${y + 2.5}" font-size="2.6" fill="#555">${escapar(t('qx_trilho', { n: f.trilho }))}</text>`;
    for (const cel of f.celulas) {
      const x = 5 + cel.slot * LARGURA_MODULO_MM;
      const w = cel.polos * LARGURA_MODULO_MM;
      const meio = x + w / 2;
      corpo += `<rect x="${x}" y="${y + 4}" width="${w}" height="${ALTURA_ETIQUETA_MM}" fill="none" stroke="#000" stroke-width="0.25"/>`;
      if (cel.titulo !== '') corpo += `<text x="${meio}" y="${y + 9}" font-size="3.6" font-weight="700" text-anchor="middle">${escapar(cel.titulo)}</text>`;
      if (cel.detalhe !== undefined) corpo += `<text x="${meio}" y="${y + 23}" font-size="2.4" text-anchor="middle">${escapar(cel.detalhe)}</text>`;
      quebrarTexto(cel.texto, w, 2.6, (cel.titulo === '' ? 4 : 3) - (cel.detalhe === undefined ? 0 : 1)).forEach((linha, k) => {
        corpo += `<text x="${meio}" y="${y + (cel.titulo === '' ? 10 : 13.5) + k * 3.2}" font-size="2.6" text-anchor="middle">${escapar(linha)}</text>`;
      });
    }
  });
  return svg(largura, altura, 'mm', corpo);
}

const CIRCUITOS_POR_FILEIRA = 10;
const LARGURA_DA_CAIXA_DR = 112;
const ALTURA_DA_FILEIRA = 236;

/** Diagrama unifilar do quadro: chegada, geral, DPS, cada DR com os seus circuitos e os demais circuitos. */
export function svgDoDiagrama(p: Project, c: Component, t: Traduzir, dimensionamento: DimensionamentoDoQuadro): string {
  const modulos = pecasNoTrilho(p, c);
  const numero = numeracaoDosCircuitos(p, c);
  const chegada = chegadaDoQuadro(p, c);
  const todos = modulos.map((x) => x.m);
  const geral = todos.find(ehGeral);
  const drs = todos.filter(ehDr);
  const protegidosDe = (dr: ModuloQuadro): string[] => [dr.circuitoId, ...(dr.circuitosIds ?? [])].filter((x): x is string => !!x);
  const ramais = todos.filter((m) => !ehDr(m) && !ehGeral(m) && m.tipo !== 'DPS' && !ehTampaCega(m.tipo));
  const dps = todos.filter((m) => m.tipo === 'DPS');
  const grupos: Array<{ dr: ModuloQuadro | null; itens: ModuloQuadro[] }> = [];
  const usados = new Set<string>();
  for (const dr of drs) {
    const ids = new Set(protegidosDe(dr));
    const itens = ramais.filter((m) => m.circuitoId !== undefined && ids.has(m.circuitoId) && !usados.has(m.id));
    for (const m of itens) usados.add(m.id);
    grupos.push({ dr, itens });
  }
  const soltos = ramais.filter((m) => !usados.has(m.id));
  if (soltos.length > 0) grupos.push({ dr: null, itens: soltos });

  const COLUNA = 116;
  const colunasDps = dps.length > 0 ? 1 : 0;
  const total = colunasDps + grupos.reduce((s, g) => s + Math.max(1, g.itens.length), 0);
  // Muitos circuitos numa linha só ficam ilegíveis: cada grupo se parte em fileiras, umas abaixo das outras.
  const emFileiras = total > CIRCUITOS_POR_FILEIRA + 2;
  const fileiras = emFileiras ? grupos.flatMap((g) => Array.from({ length: Math.ceil(Math.max(1, g.itens.length) / CIRCUITOS_POR_FILEIRA) }, (_, i) => ({ dr: g.dr, continua: i > 0, itens: g.itens.slice(i * CIRCUITOS_POR_FILEIRA, (i + 1) * CIRCUITOS_POR_FILEIRA) }))) : [];
  const colunas = Math.max(1, emFileiras ? CIRCUITOS_POR_FILEIRA : total);
  const largura = Math.max(520, colunas * COLUNA + (emFileiras ? 80 : 40));
  const yBarra = 176;
  const altura = emFileiras ? 300 + fileiras.length * ALTURA_DA_FILEIRA : 470;
  const caixa = (x: number, y: number, linhas: string[], w = 96): string => {
    const h = 14 + linhas.length * 13;
    return `<rect x="${x - w / 2}" y="${y}" width="${w}" height="${h}" rx="4" fill="#fff" stroke="#1f2328"/>` +
      linhas.map((l, i) => `<text x="${x}" y="${y + 18 + i * 13}" font-size="11" text-anchor="middle"${i === 0 ? ' font-weight="700"' : ''}>${escapar(l)}</text>`).join('');
  };
  const linha = (x1: number, y1: number, x2: number, y2: number): string => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1f2328" stroke-width="1.4"/>`;
  const disjuntor = (m: ModuloQuadro): string => `${m.curva ?? 'C'}${m.corrente} · ${m.polos}P`;
  const fasesDe = (m: ModuloQuadro): string => {
    const ordem = ['R', 'S', 'T'];
    const i = Math.max(0, ordem.indexOf(m.fase ?? 'R'));
    return Array.from({ length: Math.min(polosOcupados(m), chegada.fases) }, (_, k) => nomeDaFase(ordem[(i + k) % Math.max(1, chegada.fases)]!)).join('+');
  };
  /** Disjuntor, número, nome, cabo e tensão de um circuito, pendurado em `topo`; `y` é o alto da caixa. */
  const ramal = (m: ModuloQuadro, xi: number, topo: number, y: number): string => {
    const circuito = m.circuitoId ? p.circuitosEletricos?.[m.circuitoId] : undefined;
    const secao = m.circuitoId ? dimensionamento[m.circuitoId]?.secaoMm2 : null;
    let out = linha(xi, topo, xi, y) + caixa(xi, y, [disjuntor(m), fasesDe(m)]) + linha(xi, y + 40, xi, y + 62);
    const num = m.circuitoId ? numero.get(m.circuitoId) : undefined;
    out += `<text x="${xi}" y="${y + 78}" font-size="13" font-weight="700" text-anchor="middle">${num ?? '—'}</text>`;
    quebrarTexto(circuito?.nome ?? m.rotulo?.trim() ?? t('qmj_reserva'), 108, 11, 3).forEach((l, i) => {
      out += `<text x="${xi}" y="${y + 94 + i * 13}" font-size="11" text-anchor="middle">${escapar(l)}</text>`;
    });
    if (secao) out += `<text x="${xi}" y="${y + 138}" font-size="11" text-anchor="middle">${decimais(secao, t)} mm²</text>`; // units-ok: seção em mm² é unidade fixa de bitola; o separador vem de decimais()
    if (circuito) out += `<text x="${xi}" y="${y + 152}" font-size="10" fill="#555" text-anchor="middle">${circuito.tensao} V</text>`;
    return out;
  };

  const meio = largura / 2;
  let corpo = `<text x="16" y="22" font-size="14" font-weight="700">${escapar(`${t('qmj_diagrama')} ${nomeDoQuadro(p, c)}${usoDoTitulo(p, c, t)}`)}</text>`;
  corpo += `<text x="${meio}" y="44" font-size="11" text-anchor="middle">${escapar(`${t(chaveDaChegada(p, c.id))} · ${chegada.fases}F+N+T · ${decimais(chegada.secaoFaseMm2, t)} mm² · ${chegada.tensaoFaseNeutro === 220 ? '220/380 V' : '127/220 V'}`)}</text>`; // units-ok: seção em mm² é unidade fixa de bitola; o separador vem de decimais()
  // Quadro sem peça nenhuma: nada de traço solto, só o aviso de que está vazio.
  if (!geral && dps.length === 0 && grupos.length === 0) {
    corpo += `<text x="${meio}" y="200" font-size="12" fill="#555" text-anchor="middle">${escapar(t('qmj_quadro_vazio'))}</text>`;
    corpo += `<text x="16" y="${altura - 14}" font-size="10" fill="#555">${escapar(t('qmj_valores_tipicos'))}</text>`;
    return svg(largura, altura, '', corpo);
  }
  corpo += linha(meio, 52, meio, 80);
  if (geral) corpo += caixa(meio, 80, [t('qmj_peca_geral'), disjuntor(geral)]) + linha(meio, 120, meio, yBarra);
  else corpo += linha(meio, 80, meio, yBarra);

  let x = emFileiras ? meio - COLUNA * 2 : (largura - colunas * COLUNA) / 2 + COLUNA / 2;
  // O protetor contra surto sai de onde os fios mandam: antes ou depois do geral.
  const antes = dpsAntesDoGeral(p, c, geral, dps);
  const primeiro = dps.length > 0 && antes ? x + COLUNA : x;
  let ultimo = primeiro;
  if (dps.length > 0) {
    if (antes) corpo += linha(x, 66, meio, 66) + linha(x, 66, x, 200);
    else corpo += linha(x, yBarra, x, 200);
    corpo += caixa(x, 200, ['DPS', `${dps[0]!.corrente} kA · ${dps.length > 1 ? `${dps.length}×` : ''}${dps[0]!.polos}P`]);
    corpo += linha(x, 240, x, 262) + linha(x - 12, 262, x + 12, 262) + linha(x - 8, 267, x + 8, 267) + linha(x - 4, 272, x + 4, 272);
    x += COLUNA;
  }
  if (emFileiras) {
    // Um tronco à esquerda desce do barramento e alimenta cada diferencial e os circuitos sem diferencial.
    const xTronco = 24;
    const x0 = 40 + COLUNA / 2;
    let base = 300;
    let ultimaEntrada = yBarra;
    let ultimaBarra = 0;
    for (const f of fileiras) {
      const x1 = x0 + (Math.max(1, f.itens.length) - 1) * COLUNA;
      const yFileira = base + 14;
      // A barra da fileira de cima avança até a descida, para o traço não ficar solto.
      if (f.continua) corpo += linha(x0 - COLUNA / 2 + 6, ultimaBarra, x0, ultimaBarra) + linha(x0 - COLUNA / 2 + 6, ultimaBarra, x0 - COLUNA / 2 + 6, yFileira) + linha(x0 - COLUNA / 2 + 6, yFileira, x0, yFileira);
      else if (f.dr) {
        corpo += linha(xTronco, base - 36, x0, base - 36) + linha(x0, base - 36, x0, base - 32);
        corpo += caixa(x0, base - 32, ['DR', `${f.dr.corrente} A · ${f.dr.polos}P · 30 mA`], LARGURA_DA_CAIXA_DR) + linha(x0, base + 8, x0, yFileira);
        ultimaEntrada = base - 36;
      } else {
        corpo += linha(xTronco, yFileira, x0, yFileira);
        ultimaEntrada = yFileira;
      }
      corpo += linha(x0, yFileira, x1, yFileira);
      ultimaBarra = yFileira;
      f.itens.forEach((m, k) => { corpo += ramal(m, x0 + k * COLUNA, yFileira, yFileira + 22); });
      base += ALTURA_DA_FILEIRA;
    }
    corpo += linha(xTronco, yBarra, xTronco, ultimaEntrada) + linha(xTronco, yBarra, meio, yBarra);
    if (dps.length > 0) corpo += linha(Math.min(primeiro, meio), yBarra, meio, yBarra);
    corpo += `<text x="16" y="${altura - 14}" font-size="10" fill="#555">${escapar(t('qmj_valores_tipicos'))}</text>`;
    return svg(largura, altura, '', corpo);
  }
  for (const g of grupos) {
    const n = Math.max(1, g.itens.length);
    const x0 = x;
    const x1 = x + (n - 1) * COLUNA;
    const centro = (x0 + x1) / 2;
    ultimo = centro;
    let topo = yBarra;
    if (g.dr) {
      corpo += linha(centro, yBarra, centro, 196) + caixa(centro, 196, ['DR', `${g.dr.corrente} A · ${g.dr.polos}P · 30 mA`], LARGURA_DA_CAIXA_DR) + linha(centro, 236, centro, 256);
      corpo += linha(x0, 256, x1, 256);
      topo = 256;
    } else if (n > 1) {
      corpo += linha(centro, yBarra, centro, 256) + linha(x0, 256, x1, 256);
      topo = 256;
    }
    g.itens.forEach((m, k) => { corpo += ramal(m, x0 + k * COLUNA, topo, 278); });
    x = x1 + COLUNA;
  }
  corpo += linha(Math.min(primeiro, meio), yBarra, Math.max(ultimo, meio), yBarra);
  corpo += `<text x="16" y="${altura - 14}" font-size="10" fill="#555">${escapar(t('qmj_valores_tipicos'))}</text>`;
  return svg(largura, altura, '', corpo);
}

export interface ItemDeMaterial { descricao: string; quantidade: string }

/** Como a peça é pedida no balcão: nome, polos e corrente (com a curva, nos disjuntores). */
function descricaoDaPeca(t: Traduzir, m: ModuloQuadro): string {
  if (ehTampaCega(m.tipo)) return tipoLegivel(t, m.tipo);
  const polos = `${m.polos}P`;
  if (ehDr(m)) return `${t('qmj_peca_dr_2p')} · ${polos} · ${m.corrente} A · 30 mA`;
  if (m.tipo === 'DPS') return `${t('qmj_peca_dps_1p')} · ${polos} · ${m.corrente} kA`;
  const corrente = m.curva !== undefined ? `${m.curva}${m.corrente}` : `${m.corrente} A`;
  if (m.tipo === '1P' || m.tipo === '2P' || m.tipo === '3P') return `${t(`qmj_peca_disjuntor_${m.polos}p` as keyof Dict)} · ${corrente}`;
  return `${tipoLegivel(t, m.tipo)} · ${polos} · ${corrente}`;
}

export function listaDeMaterial(p: Project, c: Component, t: Traduzir): ItemDeMaterial[] {
  const q = parametrosDeMontagemDoQuadro(p, c);
  const out: ItemDeMaterial[] = [{ descricao: `${t('qmj_quadro')} ${t('qmj_n_modulos', { n: q.modulosDIN })} · ${t(q.montagem === 'sobrepor' ? 'qmj_sobrepor' : 'qmj_embutir')}`, quantidade: '1' }];
  const somar = (mapa: Map<string, number>, chave: string, n = 1): void => { mapa.set(chave, (mapa.get(chave) ?? 0) + n); };

  const pecas = new Map<string, number>();
  for (const m of c.modulos ?? []) somar(pecas, descricaoDaPeca(t, m));
  for (const [descricao, n] of pecas) out.push({ descricao, quantidade: String(n) });

  const barras = new Map<string, number>();
  for (const b of barramentosDoQuadro(c)) {
    const nome = b.funcao === 'neutro' ? t('qmj_barra_neutro') : b.funcao === 'terra' ? t('qmj_barra_terra') : nomeDaBarra(b, t);
    somar(barras, `${nome} · ${t('qmj_n_terminais', { n: b.terminais })}`);
  }
  for (const [descricao, n] of barras) out.push({ descricao, quantidade: String(n) });

  const vista = vistaFrontalDaFiacao(p, c);
  // Pente: fases e comprimento, para cortar a barra. Sem elos gravados vale o que o desenho 3D deduz.
  const pontos = new Map(pontosDeConexaoDoQuadro(p, c).map((x) => [x.id, x]));
  const noTrilho = pecasNoTrilho(p, c);
  const pentes = new Map<string, number>();
  for (const pente of pentesDasLigacoes(c.ligacoesQuadro ?? [], pontos)) {
    const dentes = noTrilho.filter((x) => pente.modulos.includes(x.m.id));
    if (dentes.length === 0) continue;
    const modulos = Math.max(...dentes.map((x) => x.slot + x.polos)) - Math.min(...dentes.map((x) => x.slot));
    somar(pentes, t('qmj_pente_material', { fases: new Set(pente.bornes.map((id) => pontos.get(id)?.funcao)).size, modulos }));
  }
  if (pentes.size === 0) for (const b of vista.pentes) somar(pentes, t('qmj_pente_material', { fases: 1, modulos: Math.round((b.x1 - b.x0) / LARGURA_MODULO_MM) }));
  for (const [descricao, n] of pentes) out.push({ descricao, quantidade: String(n) });
  // Condutores: cada pedaço leva uma sobra para decapar e dar a volta, e o total sobe ao meio metro.
  const condutores = new Map<string, { metros: number; n: number }>();
  for (const l of vista.lista) {
    const chave = `${l.secaoMm2}|${l.funcao}|${l.cor}`;
    const atual = condutores.get(chave) ?? { metros: 0, n: 0 };
    condutores.set(chave, { metros: atual.metros + l.comprimentoAproximadoM + SOBRA_POR_FIO_M, n: atual.n + 1 });
  }
  for (const [chave, { metros, n }] of [...condutores].sort((a, b) => Number(a[0].split('|')[0]) - Number(b[0].split('|')[0]))) {
    const [secao, funcao, cor] = chave.split('|') as [string, string, string];
    const nomeDaCor = t(`qfi_cor_${cor === 'verdeAmarelo' ? 'verde_amarelo' : cor}` as keyof Dict).toLowerCase();
    const papel = funcao === 'neutro' || funcao === 'terra' ? t(`qmj_papel_${funcao}` as keyof Dict) : `${t('qmj_papel_fase')} ${nomeDaFase(funcao.replace('fase', ''))}`;
    out.push({ descricao: `${t('qmj_condutor')} ${decimais(secao, t)} mm² · ${papel} · ${nomeDaCor}`, quantidade: t(n === 1 ? 'qmj_pedaco_um' : 'qmj_pedacos', { m: comprimento(p, Math.ceil(metros * 2) / 2, t), n }) }); // units-ok: seção em mm² (unidade fixa de bitola); o comprimento segue o projeto
  }
  return out;
}

/** Conferência final de obra: lembretes, sem promessa de cálculo. */
export function conferenciaDeObra(c: Component, t: Traduzir): string[] {
  // Só o que o quadro tem: sem diferencial não se testa botão, sem circuito não há o que etiquetar.
  const modulos = c.modulos ?? [];
  const itens = [
    modulos.length > 0 && 'qmj_obra_reapertar',
    modulos.some(ehDr) && 'qmj_obra_dr',
    modulos.some((m) => m.circuitoId !== undefined) && 'qmj_obra_identificar',
    'qmj_obra_tensao',
    'qmj_obra_tampa',
  ] as const;
  return itens.flatMap((k) => (k ? [t(k)] : []));
}

export function csvDoMaterial(p: Project, c: Component, t: Traduzir): string {
  const celula = (s: string): string => (/[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [[t('qmj_col_item'), t('qmj_col_qtd')], ...listaDeMaterial(p, c, t).map((x) => [x.descricao, x.quantidade])]
    .map((l) => l.map(celula).join(',')).join('\r\n');
}
