/*
 * Vista de prancha do esquema de montagem do quadro (ficha quadro-ligacoes-visiveis): o quadro de frente, com os módulos,
 * os barramentos, os tocos de eletroduto, cada condutor na cor da função e o número do circuito nas duas pontas. O
 * desenho é derivado do modelo a cada leitura (mesma rota do 3D) e se ajusta à caixa da vista.
 */
import { dimensionarProjeto } from '@hestia/engine';
import { esquemaDeMontagemDoQuadro, type EsquemaDeMontagem, type Project, type SheetViewport } from '@hestia/model';
import { emptyParts, type ViewportParts } from './types.ts';
import { t, type Lang } from '../i18n.ts';

const INK = '#16181c';
const GREY = '#5b6169';
const WHITE = '#ffffff';

const COR_DO_FIO: Readonly<Record<string, string>> = {
  vermelho: '#c62828',
  azul: '#1565c0',
  verde: '#2e7d32',
  amarelo: '#e0a100',
  verdeAmarelo: '#2e7d32',
  preto: '#16181c',
  branco: '#f4f4f4',
  marrom: '#6d4c41',
  cinza: '#808890',
};

const COR_DA_BARRA: Readonly<Record<string, string>> = {
  neutro: '#bbd3ef',
  terra: '#c3dfc5',
};

type Ponto = { x: number; y: number };

const retangulo = (x0: number, y0: number, x1: number, y1: number): Ponto[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];

function caixa(out: ViewportParts, x0: number, y0: number, x1: number, y1: number, fill: string | null, borda: string | null, widthMm = 0.2): void {
  if (fill !== null) out.fills.push({ polygons: [[retangulo(x0, y0, x1, y1)]], color: fill });
  if (borda !== null) out.paths.push({ pts: retangulo(x0, y0, x1, y1), closed: true, widthMm, color: borda });
}

function texto(out: ViewportParts, x: number, y: number, conteudo: string, sizeMm: number, color = INK, center = true): void {
  out.texts.push({ at: { x, y }, text: conteudo, sizeMm, rotation: 0, center, color });
}

interface Etiqueta {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Tamanho natural da vista em mm de papel na escala 1:`escala`. */
export function tamanhoDoEsquemaDoQuadro(e: Pick<EsquemaDeMontagem, 'L' | 'A' | 'circuitos'>, escala: number): { w: number; h: number } {
  const w = e.L / escala + 10;
  const colunas = Math.max(1, Math.floor((w - 4) / 34));
  return { w, h: e.A / escala + 10 + Math.ceil(e.circuitos.length / colunas) * 3.2 };
}

export function esquemaQuadroPartsOf(p: Project, vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  if (vp.view.kind !== 'esquemaQuadro') return emptyParts();
  const out = emptyParts();
  const c = p.elements[vp.view.quadroId];
  if (c?.kind !== 'component' || (c.modulos ?? []).length === 0) {
    texto(out, vp.at.x + vp.size.w / 2, vp.at.y + vp.size.h / 2, t(lang, 'rn_sheet_panel_layout_empty'), 2.5, GREY);
    return out;
  }
  const e = esquemaDeMontagemDoQuadro(p, c);
  const colunas = Math.max(1, Math.floor((vp.size.w - 4) / 34));
  const legendaH = Math.ceil(e.circuitos.length / colunas) * 3.4;
  const TOPO_MM = 7;
  const k = Math.max(0.01, Math.min((vp.size.w - 6) / e.L, (vp.size.h - 6 - legendaH - TOPO_MM) / e.A));
  const ox = vp.at.x + (vp.size.w - e.L * k) / 2;
  const oy = vp.at.y + vp.size.h - 3 - TOPO_MM - e.A * k;
  const X = (x: number): number => ox + x * k;
  const Y = (z: number): number => oy + z * k;
  const nomeQuadro = (typeof c.mark === 'string' && c.mark.trim() !== '' ? c.mark.trim() : undefined) ?? p.quadrosEletricos?.[c.id]?.nome ?? vp.view.quadroId;
  texto(out, vp.at.x + 3, vp.at.y + vp.size.h - 5, `${t(lang, 'rn_sheet_panel_layout')} — ${nomeQuadro}`, 3.2, INK, false);
  const rect = (r: { x: number; z: number; largura: number; altura: number }, fill: string | null, borda: string | null, w = 0.2): void =>
    caixa(out, X(r.x), Y(r.z), X(r.x + r.largura), Y(r.z + r.altura), fill, borda, w);

  caixa(out, X(0), Y(0), X(e.L), Y(e.A), null, INK, 0.5);
  for (const tr of e.trilhos) rect(tr, '#e6e8eb', '#9aa0a8', 0.13);
  for (const b of e.barramentos) rect(b.rect, COR_DA_BARRA[b.funcao] ?? '#ecd9b8', INK, 0.18);
  for (const toco of e.tocos) {
    const vertical = toco.face === 'cima' || toco.face === 'baixo';
    const meia = toco.largura / 2;
    const r = vertical
      ? { x: toco.x - meia, z: toco.face === 'cima' ? toco.z : toco.z - 6, largura: toco.largura, altura: 6 }
      : { x: toco.face === 'esquerda' ? toco.x - 6 : toco.x, z: toco.z - meia, largura: 6, altura: toco.largura };
    rect(r, toco.alimentacao ? '#f0a45c' : '#b9bec5', INK, 0.18);
  }
  for (const m of e.modulos) {
    rect(m.rect, WHITE, INK, 0.3);
    const cx = X(m.rect.x + m.rect.largura / 2);
    const largura = m.rect.largura * k;
    const tipo = m.tipo.toUpperCase();
    const nomeTipo = tipo.startsWith('DR') ? t(lang, 'rn_unif_dr') : tipo.includes('DPS') ? t(lang, 'rn_unif_dps') : '';
    const base = nomeTipo !== '' ? `${nomeTipo}${m.etiqueta !== '' ? ` ${m.etiqueta}` : ''}` : m.etiqueta;
    const cabe = Math.max(1, Math.floor(largura / 1.1));
    const curto = nomeTipo !== '' ? nomeTipo : base;
    const rotulo = base.length <= cabe ? base : curto.slice(0, cabe);
    if (rotulo !== '') {
      const tam = Math.max(0.75, Math.min(2.1, largura / Math.max(1, rotulo.length * 0.62)));
      texto(out, cx, Y(m.rect.z + m.rect.altura * 0.58), rotulo, tam);
    }
    if (m.numero !== '') texto(out, cx, Y(m.rect.z + m.rect.altura * 0.30), m.numero, Math.min(2.8, largura / 2.4));
  }
  for (const f of e.fios) {
    const pts = f.pontos.map(([x, z]) => ({ x: X(x), y: Y(z) }));
    // Um traço por sequência de trechos de mesma espessura.
    const larguraDe = (n: number): number => Math.max(0.2, Math.min(0.9, (f.espessuras?.[n] ?? f.diametro) * k * 0.75));
    for (let ini = 0; ini + 1 < pts.length;) {
      let fim = ini + 1;
      while (fim + 1 < pts.length && Math.abs(larguraDe(fim) - larguraDe(ini)) < 0.02) fim += 1;
      const largura = larguraDe(ini);
      const parte = pts.slice(ini, fim + 1);
      if (f.cor === 'branco') out.paths.push({ pts: parte, closed: false, widthMm: largura + 0.2, color: GREY });
      out.paths.push({ pts: parte, closed: false, widthMm: largura, color: COR_DO_FIO[f.cor] ?? INK });
      if (f.cor === 'verdeAmarelo') out.paths.push({ pts: parte, closed: false, widthMm: largura, color: '#f2c200', dashMm: [1.4, 1.4] });
      ini = fim;
    }
  }
  // Barramentos pente: a barra com os dentes até os bornes.
  for (const b of e.pentes) {
    const cor = COR_DO_FIO[b.cor] ?? INK;
    const largura = Math.max(0.4, Math.min(1.4, 4.4 * k));
    out.paths.push({ pts: [{ x: X(b.x0), y: Y(b.z) }, { x: X(b.x1), y: Y(b.z) }], closed: false, widthMm: largura, color: cor });
    for (const q of b.dentes) out.paths.push({ pts: [{ x: X(q.x), y: Y(b.z) }, { x: X(q.x), y: Y(q.z) }], closed: false, widthMm: largura * 0.6, color: cor });
  }
  // Número do circuito nas duas pontas: onde duas etiquetas se encostariam, a segunda sobe o condutor.
  const postas: Etiqueta[] = [];
  const tam = Math.max(1.1, Math.min(1.8, 4 * k));
  for (const a of e.anilhas) {
    const w = a.texto.length * tam * 0.62 + 0.5;
    const h = tam + 0.4;
    let x = X(a.x);
    let y = Y(a.z);
    const dirY = a.z > e.A / 2 ? 1 : -1;
    const dirX = a.x > e.L / 2 ? 1 : -1;
    for (let tentativa = 0; tentativa < 16; tentativa++) {
      const bate = postas.some((q) => x - w / 2 < q.x1 && x + w / 2 > q.x0 && y - h / 2 < q.y1 && y + h / 2 > q.y0);
      if (!bate) break;
      if (tentativa < 8) y += dirY * h * 1.05;
      else x += dirX * w * 1.05;
    }
    // A etiqueta nunca sai da caixa da vista.
    x = Math.max(vp.at.x + w / 2 + 0.5, Math.min(vp.at.x + vp.size.w - w / 2 - 0.5, x));
    y = Math.max(vp.at.y + h / 2 + 0.5, Math.min(vp.at.y + vp.size.h - h / 2 - 0.5, y));
    postas.push({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
    caixa(out, x - w / 2, y - h / 2, x + w / 2, y + h / 2, WHITE, COR_DO_FIO[e.fios.find((f) => f.id === a.fioId)?.cor ?? ''] ?? INK, 0.15);
    texto(out, x, y - tam * 0.36, a.texto, tam);
  }
  for (const toco of e.tocos) {
    const rotulo = toco.alimentacao ? t(lang, 'rn_sheet_panel_feed') : toco.texto;
    if (rotulo === '') continue;
    const acima = toco.face === 'cima';
    texto(out, X(toco.x), acima ? Y(toco.z + 7) : Y(toco.z - 9), rotulo, 1.8);
  }
  const dim = dimensionarProjeto(p);
  const larguraCol = Math.max(10, (vp.size.w - 6) / colunas);
  const cabe = Math.max(4, Math.floor((larguraCol - 1) / (0.56 * 2)));
  e.circuitos.forEach((circ, i) => {
    const x = vp.at.x + 3 + (i % colunas) * larguraCol;
    const y = oy - 3.4 - Math.floor(i / colunas) * 3.4;
    const circuito = p.circuitosEletricos?.[circ.id];
    const ambiente = circuito?.notas?.trim() ? ` — ${circuito.notas.trim()}` : '';
    const d = dim[circ.id]?.final;
    const disj = d?.disjuntorSugeridoA == null ? '' : ` · ${Math.round(d.disjuntorSugeridoA)} A`;
    const cabo = d?.secaoSugeridaMm2 == null ? '' : ` · ${d.secaoSugeridaMm2} mm²`; // units-ok: seção do condutor em mm²
    const linha = `${circ.numero} — ${circ.nome}${ambiente}${disj}${cabo}`;
    texto(out, x, y, linha.length <= cabe ? linha : `${linha.slice(0, cabe - 1)}…`, 2, INK, false);
  });
  return out;
}
