/**
 * Desenho puro do fluxograma proposto: SVG determinístico com nós por setor (cores do kit), setas de acesso,
 * ambientes terminais destacados, entrada e conflitos em vermelho. Não lê DOM nem o projeto.
 */

import type { AmbienteFluxograma, ConflitoFluxograma, LigacaoFluxograma, PropostaFluxograma, SetorFluxo } from './fluxoPropor.ts';

export interface RotulosFluxogramaSvg {
  readonly titulo: string;
  readonly entrada: string;
  readonly terminal: string;
  readonly conflito: string;
  readonly setores: Readonly<Record<SetorFluxo, string>>;
  /** Nomes dos pavimentos (`terreo`, `superior`...). Ausente = id cru. */
  readonly pavimentos?: Readonly<Record<string, string>>;
}

export interface OpcoesFluxogramaSvg {
  readonly rotulos?: RotulosFluxogramaSvg;
}

const ROTULOS_PT: RotulosFluxogramaSvg = {
  titulo: 'Fluxograma proposto',
  entrada: 'Entrada',
  terminal: 'Terminal',
  conflito: 'Conflito',
  setores: { social: 'Social', intimo: 'Íntimo', servico: 'Serviço' },
  pavimentos: { terreo: 'Térreo', superior: 'Pavimento superior' },
};

const ORDEM_SETORES: readonly SetorFluxo[] = ['social', 'intimo', 'servico'];
const NODE_W = 168;
const NODE_H = 40;
const MARGEM_X = 90;
const COL_GAP = 76;
const ROW_GAP = 34;
const PAD_TOP = 62;
const PAD_BOTTOM = 30;
const PAV_HEADER = 26;
const SETOR_HEADER = 22;
const BLOCO_GAP = 24;

interface Ponto {
  readonly x: number;
  readonly y: number;
}

function esc(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const n = (v: number): string => String(Math.round(v * 10) / 10);

function idsEmConflito(conflitos: readonly ConflitoFluxograma[]): Set<string> {
  const out = new Set<string>();
  for (const c of conflitos) for (const id of c.ambienteIds) out.add(id);
  return out;
}

function arestaEmConflito(l: LigacaoFluxograma, conflitos: readonly ConflitoFluxograma[]): boolean {
  if (l.nivel === 'proibido') return true;
  return conflitos.some((c) => c.ambienteIds.includes(l.a) && c.ambienteIds.includes(l.b));
}

/** Ponto onde a reta centro→centro cruza a borda da caixa do nó. */
function pontoBorda(centro: Ponto, rumo: Ponto): Ponto {
  const dx = rumo.x - centro.x;
  const dy = rumo.y - centro.y;
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return centro;
  const tx = Math.abs(dx) < 0.001 ? Number.POSITIVE_INFINITY : NODE_W / 2 / Math.abs(dx);
  const ty = Math.abs(dy) < 0.001 ? Number.POSITIVE_INFINITY : NODE_H / 2 / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: centro.x + dx * t, y: centro.y + dy * t };
}

interface Layout {
  readonly largura: number;
  readonly altura: number;
  readonly posicoes: Map<string, Ponto>;
  readonly pavimentos: readonly { readonly id: string; readonly topo: number; readonly altura: number }[];
  readonly cabecalhosSetor: readonly { readonly setor: SetorFluxo; readonly x: number; readonly y: number }[];
}

function montarLayout(ambientes: readonly AmbienteFluxograma[], ordemPavimentos: readonly string[]): Layout {
  const porPav = new Map<string, Map<SetorFluxo, AmbienteFluxograma[]>>();
  for (const id of ordemPavimentos) {
    const mapa = new Map<SetorFluxo, AmbienteFluxograma[]>();
    for (const setor of ORDEM_SETORES) mapa.set(setor, []);
    porPav.set(id, mapa);
  }
  for (const a of ambientes) {
    const chave = a.pavimentoId ?? '';
    const mapa = porPav.get(chave);
    if (!mapa) continue;
    mapa.get(a.setor)!.push(a);
  }
  const colunaX = (indice: number): number => MARGEM_X + indice * (NODE_W + COL_GAP) + NODE_W / 2;
  const posicoes = new Map<string, Ponto>();
  const pavimentos: Array<{ id: string; topo: number; altura: number }> = [];
  const cabecalhosSetor: Array<{ setor: SetorFluxo; x: number; y: number }> = [];
  let y = PAD_TOP;
  for (const pavId of ordemPavimentos) {
    const mapa = porPav.get(pavId)!;
    const linhas = Math.max(1, ...ORDEM_SETORES.map((s) => mapa.get(s)!.length));
    const altura = PAV_HEADER + SETOR_HEADER + linhas * NODE_H + (linhas - 1) * ROW_GAP;
    pavimentos.push({ id: pavId, topo: y, altura });
    ORDEM_SETORES.forEach((setor, coluna) => {
      const cx = colunaX(coluna);
      cabecalhosSetor.push({ setor, x: cx, y: y + PAV_HEADER + 14 });
      mapa.get(setor)!.forEach((a, i) => {
        posicoes.set(a.id, { x: cx, y: y + PAV_HEADER + SETOR_HEADER + NODE_H / 2 + i * (NODE_H + ROW_GAP) });
      });
    });
    y += altura + BLOCO_GAP;
  }
  const largura = MARGEM_X * 2 + ORDEM_SETORES.length * NODE_W + (ORDEM_SETORES.length - 1) * COL_GAP;
  const altura = Math.max(260, y - BLOCO_GAP + PAD_BOTTOM);
  return { largura, altura, posicoes, pavimentos, cabecalhosSetor };
}

function rotuloPavimento(id: string, rotulos: RotulosFluxogramaSvg): string {
  if (!id) return '';
  return rotulos.pavimentos?.[id] ?? id;
}

/** Gera o SVG do fluxograma; mesma proposta + mesmos rótulos = mesma string. */
export function renderFluxogramaSvg(proposta: PropostaFluxograma, opcoes: OpcoesFluxogramaSvg = {}): string {
  const rotulos = opcoes.rotulos ?? ROTULOS_PT;
  const ambientes = proposta.grafo.ambientes;
  const ligacoes = proposta.grafo.ligacoes;
  const conflitos = proposta.conflitos;
  const ordemPavimentos: string[] = [];
  for (const a of ambientes) {
    const chave = a.pavimentoId ?? '';
    if (!ordemPavimentos.includes(chave)) ordemPavimentos.push(chave);
  }
  const layout = montarLayout(ambientes, ordemPavimentos);
  const conflitantes = idsEmConflito(conflitos);
  const temConflito = conflitos.length > 0;
  const out: string[] = [];

  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(layout.largura)}" height="${n(layout.altura)}" viewBox="0 0 ${n(layout.largura)} ${n(layout.altura)}" role="img" data-fluxograma="${esc(proposta.tipo)}" data-conflitos="${conflitos.length}">`,
  );
  out.push(`<title>${esc(rotulos.titulo)}</title>`);
  out.push('<defs>');
  out.push(
    '<marker id="fluxo-seta" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" class="fluxo-seta-ponta"/></marker>',
  );
  out.push(
    '<marker id="fluxo-seta-conflito" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" class="fluxo-seta-ponta conflito"/></marker>',
  );
  out.push(
    '<marker id="fluxo-seta-entrada" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" class="fluxo-seta-ponta entrada"/></marker>',
  );
  out.push('</defs>');
  out.push('<style>');
  out.push('.fluxo-fundo{fill:var(--sheet,#ffffff)}');
  out.push('.fluxo-titulo{fill:var(--fg,#1a202c);font:700 16px sans-serif}');
  out.push('.fluxo-pavimento{fill:var(--fg-soft,#4a5568);font:600 12px sans-serif;letter-spacing:.04em;text-transform:uppercase}');
  out.push('.fluxo-setor{font:600 11px sans-serif}');
  out.push('.fluxo-setor.social{fill:var(--accent,#0078d4)}.fluxo-setor.intimo{fill:var(--revit-green,#107c41)}.fluxo-setor.servico{fill:var(--warn,#c25e00)}');
  out.push('.fluxo-no rect{stroke-width:1.6}');
  out.push('.fluxo-no.fluxo-social rect{fill:var(--accent-soft,#deecf9);stroke:var(--accent,#0078d4)}');
  out.push('.fluxo-no.fluxo-intimo rect{fill:var(--revit-green-soft,#dff6dd);stroke:var(--revit-green,#107c41)}');
  out.push('.fluxo-no.fluxo-servico rect{fill:var(--panel,#f7f9fa);stroke:var(--warn,#c25e00)}');
  out.push('.fluxo-no.fluxo-terminal rect{stroke-dasharray:6 3;stroke-width:2.2}');
  out.push('.fluxo-no.fluxo-conflito rect{fill:var(--sheet,#ffffff);stroke:var(--danger,#d13438);stroke-width:3;stroke-dasharray:none}');
  out.push('.fluxo-no-nome{fill:var(--fg,#1a202c);font:600 12px sans-serif}');
  out.push('.fluxo-aresta{fill:none;stroke:var(--fg-soft,#4a5568);stroke-width:1.8}');
  out.push('.fluxo-aresta-conflito{fill:none;stroke:var(--danger,#d13438);stroke-width:2.8}');
  out.push('.fluxo-seta-ponta{fill:var(--fg-soft,#4a5568)}.fluxo-seta-ponta.conflito{fill:var(--danger,#d13438)}.fluxo-seta-ponta.entrada{fill:var(--accent,#0078d4)}');
  out.push('.fluxo-entrada-seta{fill:none;stroke:var(--accent,#0078d4);stroke-width:2}');
  out.push('.fluxo-entrada-texto{fill:var(--accent,#0078d4);font:700 11px sans-serif}');
  out.push('.fluxo-terminais-marca{fill:var(--fg-soft,#4a5568)}');
  out.push('.fluxo-conflito-texto{fill:var(--danger,#d13438);font:700 11px sans-serif}');
  out.push('</style>');
  out.push(`<rect class="fluxo-fundo" x="0" y="0" width="${n(layout.largura)}" height="${n(layout.altura)}"/>`);
  out.push(`<text class="fluxo-titulo" x="${n(MARGEM_X - 54)}" y="26">${esc(rotulos.titulo)}</text>`);
  if (temConflito) {
    out.push(
      `<text class="fluxo-conflito-texto" x="${n(MARGEM_X - 54)}" y="46">${esc(rotulos.conflito)}: ${conflitos.length}</text>`,
    );
  }

  for (const pav of layout.pavimentos) {
    const nome = rotuloPavimento(pav.id, rotulos);
    if (nome && ordemPavimentos.length > 1) {
      out.push(`<text class="fluxo-pavimento" x="${n(MARGEM_X - 54)}" y="${n(pav.topo + 16)}">${esc(nome)}</text>`);
    }
  }
  for (const cab of layout.cabecalhosSetor) {
    out.push(
      `<text class="fluxo-setor ${cab.setor}" x="${n(cab.x)}" y="${n(cab.y)}" text-anchor="middle">${esc(rotulos.setores[cab.setor])}</text>`,
    );
  }
  out.push('<g class="fluxo-arestas">');
  for (const l of ligacoes) {
    const a = layout.posicoes.get(l.a);
    const b = layout.posicoes.get(l.b);
    if (!a || !b) continue;
    const inicio = pontoBorda(a, b);
    const fim = pontoBorda(b, a);
    const conflito = arestaEmConflito(l, conflitos);
    const classe = conflito ? 'fluxo-aresta fluxo-aresta-conflito' : 'fluxo-aresta';
    const marcador = conflito ? 'url(#fluxo-seta-conflito)' : 'url(#fluxo-seta)';
    out.push(
      `<path class="${classe}" data-aresta="${esc(l.a)}-${esc(l.b)}" data-nivel="${esc(l.nivel)}" d="M ${n(inicio.x)} ${n(inicio.y)} L ${n(fim.x)} ${n(fim.y)}" marker-end="${marcador}"/>`,
    );
  }
  out.push('</g>');
  out.push('<g class="fluxo-nos">');
  for (const a of ambientes) {
    const centro = layout.posicoes.get(a.id);
    if (!centro) continue;
    const conflito = conflitantes.has(a.id);
    const classes = ['fluxo-no', `fluxo-${a.setor}`, a.terminal ? 'fluxo-terminal' : '', conflito ? 'fluxo-conflito' : '']
      .filter(Boolean)
      .join(' ');
    const x = centro.x - NODE_W / 2;
    const y = centro.y - NODE_H / 2;
    const titulo = a.terminal ? `${a.nome} · ${rotulos.terminal}` : a.nome;
    out.push(
      `<g class="${classes}" data-no="${esc(a.id)}" data-setor="${a.setor}" data-uso="${esc(a.uso)}"${a.terminal ? ' data-terminal="true"' : ''}${conflito ? ' data-conflito="true"' : ''}>`,
    );
    out.push(`<title>${esc(conflito ? `${titulo} · ${rotulos.conflito}` : titulo)}</title>`);
    out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(NODE_W)}" height="${n(NODE_H)}" rx="8"/>`);
    if (a.terminal) out.push(`<circle class="fluxo-terminais-marca" cx="${n(x + NODE_W - 10)}" cy="${n(y + 10)}" r="3"/>`);
    out.push(`<text class="fluxo-no-nome" x="${n(centro.x)}" y="${n(centro.y + 4)}" text-anchor="middle">${esc(a.nome)}</text>`);
    out.push('</g>');
  }
  out.push('</g>');
  const origem = layout.posicoes.get(proposta.entrada.id);
  if (origem) {
    const xFim = origem.x - NODE_W / 2 - 4;
    const xIni = origem.x - NODE_W / 2 - 54;
    out.push(`<g class="fluxo-entrada" data-entrada="${esc(proposta.entrada.id)}">`);
    out.push(`<path class="fluxo-entrada-seta" d="M ${n(xIni)} ${n(origem.y)} L ${n(xFim)} ${n(origem.y)}" marker-end="url(#fluxo-seta-entrada)"/>`);
    out.push(`<text class="fluxo-entrada-texto" x="${n(xIni)}" y="${n(origem.y - 8)}">${esc(rotulos.entrada)}</text>`);
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n');
}
