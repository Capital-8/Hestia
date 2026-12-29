import {
  ALTURA_MINIMA_TEXTO_PAPEL_MM, CORES_SIMBOLO, ESPESSURA_PADRAO_SIMBOLO_MM, LIMITES_CONJUNTO_SIMBOLOS, PALETA_SIMBOLOS,
  normalizarDesenho, type CorSimbolo, type DesenhoSimbolo, type PontoSimbolo, type PrimitivoDesenhoSimbolo,
} from './conjuntosSimbolos.ts';
import { caixaDosPrimitivos, linhasDeHachura } from './simbolosPrimitivos.ts';
import type { ErroImportacaoSimbolo, ResultadoImportacaoSimbolo } from './simbolosArquivo.ts';

/*
 * SVG simples de UM símbolo: exporta os primitivos como formas básicas (sem script, sem estilo externo) e importa só
 * essas formas básicas com validação rígida: tamanho máximo, nada de script/evento/URL, esquema fechado de atributos e
 * de elementos, textos e medidas válidos. Cores da paleta são convertidas de volta para o token correspondente.
 */

export const LIMITE_CARACTERES_SVG = 200_000;

const n3 = (v: number): string => {
  const x = Math.round(v * 1000) / 1000;
  return String(x === 0 ? 0 : x);
};

function escapar(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function desescapar(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function attrsEstilo(p: PrimitivoDesenhoSimbolo): string {
  const cor = PALETA_SIMBOLOS[p.cor ?? 'tinta'];
  const largura = p.traco ?? ESPESSURA_PADRAO_SIMBOLO_MM;
  const tracejo = p.tracejado ? ` stroke-dasharray="${n3(largura * 3)} ${n3(largura * 2)}"` : '';
  return `stroke="${cor}" stroke-width="${n3(largura)}"${tracejo}`;
}

function pontosArco(cx: number, cy: number, r: number, ini: number, fim: number): PontoSimbolo[] {
  const out: PontoSimbolo[] = [];
  const passos = Math.max(2, Math.ceil(Math.abs(fim - ini) / 5));
  for (let i = 0; i <= passos; i++) {
    const a = ((ini + ((fim - ini) * i) / passos) * Math.PI) / 180;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

function pontosElipse(p: Extract<PrimitivoDesenhoSimbolo, { tipo: 'elipse' }>): PontoSimbolo[] {
  const out: PontoSimbolo[] = [];
  const rot = ((p.rotacaoGraus ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rot); const sen = Math.sin(rot);
  for (let i = 0; i < 36; i++) {
    const a = (2 * Math.PI * i) / 36;
    const x = p.raioX * Math.cos(a); const y = p.raioY * Math.sin(a);
    out.push([p.centro[0] + x * cos - y * sen, p.centro[1] + x * sen + y * cos]);
  }
  return out;
}

function pontosAttr(pontos: readonly PontoSimbolo[]): string {
  return pontos.map(([x, y]) => `${n3(x)},${n3(-y)}`).join(' ');
}

/** SVG simples do símbolo (mm de papel; eixo Y invertido para a tela). */
export function exportarSimboloSVG(d: DesenhoSimbolo): string {
  const b = caixaDosPrimitivos(d.primitivos);
  const minX = Number.isFinite(b.minX) ? b.minX - 1 : -10;
  const minY = Number.isFinite(b.minY) ? b.minY - 1 : -10;
  const maxX = Number.isFinite(b.maxX) ? b.maxX + 1 : 10;
  const maxY = Number.isFinite(b.maxY) ? b.maxY + 1 : 10;
  const largura = Math.max(1, maxX - minX);
  const altura = Math.max(1, maxY - minY);
  const partes: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n3(minX)} ${n3(-maxY)} ${n3(largura)} ${n3(altura)}">`,
  ];
  for (const p of d.primitivos) {
    const est = attrsEstilo(p);
    switch (p.tipo) {
      case 'linha':
        partes.push(`<line x1="${n3(p.de[0])}" y1="${n3(-p.de[1])}" x2="${n3(p.ate[0])}" y2="${n3(-p.ate[1])}" ${est}/>`);
        break;
      case 'retangulo': {
        const x = Math.min(p.de[0], p.ate[0]); const y = Math.min(p.de[1], p.ate[1]);
        const w = Math.abs(p.ate[0] - p.de[0]); const h = Math.abs(p.ate[1] - p.de[1]);
        partes.push(`<rect x="${n3(x)}" y="${n3(-(y + h))}" width="${n3(w)}" height="${n3(h)}" fill="none" ${est}/>`);
        break;
      }
      case 'circulo':
        partes.push(`<circle cx="${n3(p.centro[0])}" cy="${n3(-p.centro[1])}" r="${n3(p.raio)}" fill="none" ${est}/>`);
        break;
      case 'arco':
        partes.push(`<path d="${pontosArco(p.centro[0], p.centro[1], p.raio, p.deGraus, p.ateGraus).map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${n3(x)} ${n3(-y)}`).join(' ')}" fill="none" ${est}/>`);
        break;
      case 'elipse':
        partes.push(`<polyline points="${pontosAttr([...pontosElipse(p), pontosElipse(p)[0]!])}" fill="none" ${est}/>`);
        break;
      case 'polilinha':
        partes.push(p.fechada
          ? `<polygon points="${pontosAttr(p.pontos)}" fill="none" ${est}/>`
          : `<polyline points="${pontosAttr(p.pontos)}" fill="none" ${est}/>`);
        break;
      case 'poligono':
        partes.push(`<polygon points="${pontosAttr(p.pontos)}" fill="${PALETA_SIMBOLOS[p.cor ?? 'tinta']}" ${est}/>`);
        break;
      case 'preenchimento': {
        const cheio = p.preenchimento !== false;
        const borda = p.borda === true;
        partes.push(`<polygon points="${pontosAttr(p.pontos)}" fill="${cheio ? PALETA_SIMBOLOS[p.cor ?? 'tinta'] : 'none'}" ${borda ? est : 'stroke="none"'}/>`);
        break;
      }
      case 'texto':
        partes.push(`<text x="${n3(p.posicao[0])}" y="${n3(-p.posicao[1])}" font-size="${n3(p.altura)}" fill="${PALETA_SIMBOLOS[p.cor ?? 'tinta']}">${escapar(p.texto)}</text>`);
        break;
      case 'hachura':
        for (const [a, bpt] of linhasDeHachura(p.pontos, p.espacamento ?? 1.5, p.anguloGraus ?? 45)) {
          partes.push(`<line x1="${n3(a[0])}" y1="${n3(-a[1])}" x2="${n3(bpt[0])}" y2="${n3(-bpt[1])}" ${est}/>`);
        }
        break;
    }
  }
  partes.push('</svg>');
  return `${partes.join('\n')}\n`;
}

const TAGS_PERIGOSAS = /<\s*\/?\s*(script|foreignobject|image|use|style|iframe|object|embed|link|meta)\b/i;
const ATRIBUTO_PERIGOSO = /\s(?:on[a-z]+|href|xlink:href|style|transform)\s*=/i;

interface Attr { [k: string]: string; }

const ATRIBUTOS_PERMITIDOS = new Set([
  'xmlns', 'viewBox', 'version', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height',
  'points', 'd', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin',
  'font-size', 'text-anchor', 'dominant-baseline', 'id', 'class',
]);

function lerAttrs(texto: string): Attr | null {
  const out: Attr = {};
  const resto = texto.replace(/([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_m, nome: string, v1: string | undefined, v2: string | undefined) => {
    if (!ATRIBUTOS_PERMITIDOS.has(nome) || Object.prototype.hasOwnProperty.call(out, nome)) throw new Error('attr');
    out[nome] = v1 ?? v2 ?? '';
    return ' ';
  });
  if (resto.trim() !== '' && resto.trim() !== '/') return null;
  return out;
}

const num = (v: string | undefined, padrao?: number): number | null => {
  if (v === undefined) return padrao === undefined ? null : padrao;
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};

function pontosDeAtributo(v: string | undefined): PontoSimbolo[] | null {
  if (v === undefined) return null;
  const nums = v.trim().split(/[\s,]+/).filter(Boolean).map(Number);
  if (nums.length < 4 || nums.length % 2 !== 0 || nums.some((x) => !Number.isFinite(x))) return null;
  const out: PontoSimbolo[] = [];
  for (let i = 0; i < nums.length; i += 2) out.push([nums[i]!, -nums[i + 1]!]);
  return out;
}

function corDe(v: string | undefined): CorSimbolo | undefined {
  if (!v) return undefined;
  const s = v.trim().toLowerCase();
  for (const c of CORES_SIMBOLO) if (PALETA_SIMBOLOS[c].toLowerCase() === s) return c;
  return undefined;
}

function estiloDeAttrs(a: Attr): { tracejado?: boolean; traco?: number; cor?: CorSimbolo } {
  const out: { tracejado?: boolean; traco?: number; cor?: CorSimbolo } = {};
  if (a['stroke-dasharray'] && a['stroke-dasharray'].trim().toLowerCase() !== 'none') out.tracejado = true;
  if (a['stroke-width'] !== undefined) {
    const t = num(a['stroke-width']);
    if (t !== null && t > 0 && t <= 10) out.traco = t;
  }
  const cor = corDe(a.stroke) ?? corDe(a.fill);
  if (cor !== undefined) out.cor = cor;
  return out;
}

function pathParaPolilinha(d: string): { pontos: PontoSimbolo[]; fechada: boolean } | null {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g);
  if (!tokens) return null;
  const pontos: PontoSimbolo[] = [];
  let i = 0; let atual: PontoSimbolo = [0, 0]; let cmd = ''; let fechada = false;
  const ler = (): number | null => (i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]!) ? Number(tokens[i++]!) : null);
  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i]!)) cmd = tokens[i++]!;
    if (cmd === 'Z' || cmd === 'z') { fechada = true; cmd = ''; continue; }
    const rel = cmd === cmd.toLowerCase();
    const c = cmd.toUpperCase();
    if (c === 'M' || c === 'L') {
      const x = ler(); const y = ler();
      if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
      atual = rel ? [atual[0] + x, atual[1] - y] : [x, -y];
      pontos.push(atual);
      if (c === 'M') cmd = rel ? 'l' : 'L';
    } else if (c === 'H' || c === 'V') {
      const v = ler();
      if (v === null) return null;
      if (c === 'H') atual = [rel ? atual[0] + v : v, atual[1]];
      else atual = [atual[0], rel ? atual[1] - v : -v];
      pontos.push(atual);
    } else return null;
  }
  if (pontos.length < 2) return null;
  return { pontos, fechada };
}

function primitivoDeTag(tag: string, a: Attr): PrimitivoDesenhoSimbolo | null {
  const est = estiloDeAttrs(a);
  switch (tag) {
    case 'line': {
      const x1 = num(a.x1); const y1 = num(a.y1); const x2 = num(a.x2); const y2 = num(a.y2);
      if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
      return { tipo: 'linha', de: [x1, -y1], ate: [x2, -y2], ...est };
    }
    case 'rect': {
      const x = num(a.x, 0); const y = num(a.y, 0); const w = num(a.width); const h = num(a.height);
      if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) return null;
      return { tipo: 'retangulo', de: [x, -(y + h)], ate: [x + w, -y], ...est };
    }
    case 'circle': {
      const cx = num(a.cx, 0); const cy = num(a.cy, 0); const r = num(a.r);
      if (cx === null || cy === null || r === null || r <= 0) return null;
      return { tipo: 'circulo', centro: [cx, -cy], raio: r, ...est };
    }
    case 'ellipse': {
      const cx = num(a.cx, 0); const cy = num(a.cy, 0); const rx = num(a.rx); const ry = num(a.ry);
      if (cx === null || cy === null || rx === null || ry === null || rx <= 0 || ry <= 0) return null;
      return { tipo: 'elipse', centro: [cx, -cy], raioX: rx, raioY: ry, ...est };
    }
    case 'polyline': {
      const pontos = pontosDeAtributo(a.points);
      return pontos ? { tipo: 'polilinha', pontos, ...est } : null;
    }
    case 'polygon': {
      const pontos = pontosDeAtributo(a.points);
      if (!pontos) return null;
      const preenchido = (a.fill ?? '').trim().toLowerCase() !== 'none';
      return preenchido
        ? { tipo: 'poligono', pontos, ...est }
        : { tipo: 'polilinha', pontos, fechada: true, ...est };
    }
    case 'path': {
      if (a.d === undefined) return null;
      const path = pathParaPolilinha(a.d);
      if (!path) return null;
      if (path.fechada && path.pontos.length >= 3 && (a.fill ?? '').trim().toLowerCase() !== 'none') {
        return { tipo: 'poligono', pontos: path.pontos, ...est };
      }
      return path.fechada ? { tipo: 'polilinha', pontos: path.pontos, fechada: true, ...est } : { tipo: 'polilinha', pontos: path.pontos, ...est };
    }
    default:
      return null;
  }
}

/** Importa SVG só de formas básicas; recusa scripts, eventos, URLs, tamanho excessivo e conteúdo fora do esquema. */
export function importarSimboloSVG(texto: string, nome = 'Símbolo importado'): ResultadoImportacaoSimbolo {
  if (typeof texto !== 'string') return { ok: false, erro: 'json' };
  if (texto.length > LIMITE_CARACTERES_SVG) return { ok: false, erro: 'tamanho' };
  if (TAGS_PERIGOSAS.test(texto) || ATRIBUTO_PERIGOSO.test(texto) || /<!doctype|<!entity|javascript:/i.test(texto)) {
    return { ok: false, erro: 'proibido' };
  }
  if (/<!--|<!\[CDATA\[/i.test(texto)) return { ok: false, erro: 'conteudo' };
  const primitivos: PrimitivoDesenhoSimbolo[] = [];
  let temSvg = false;
  let textoAtivo: { a: Attr } | null = null;
  let textoConteudo = '';
  for (const token of texto.match(/<[^>]*>|[^<]+/g) ?? []) {
    if (!token.startsWith('<')) {
      if (textoAtivo) textoConteudo += token;
      else if (token.trim() !== '') return { ok: false, erro: 'conteudo' };
      continue;
    }
    if (token.startsWith('<?')) continue;
    const fechamento = /^<\s*\/\s*([a-zA-Z][\w:-]*)\s*>$/.exec(token);
    if (fechamento) {
      const nomeTag = fechamento[1]!.toLowerCase();
      if (textoAtivo && nomeTag === 'text') {
        const t = desescapar(textoConteudo).trim();
        const x = num(textoAtivo.a.x, 0); const y = num(textoAtivo.a.y, 0);
        const fs = num(textoAtivo.a['font-size'], 1.8);
        if (t === '' || t.length > LIMITES_CONJUNTO_SIMBOLOS.texto || x === null || y === null || fs === null || fs <= 0) return { ok: false, erro: 'conteudo' };
        primitivos.push({ tipo: 'texto', posicao: [x, -y], texto: t, altura: Math.max(ALTURA_MINIMA_TEXTO_PAPEL_MM, fs), ...estiloDeAttrs(textoAtivo.a) });
        textoAtivo = null; textoConteudo = '';
      } else if (nomeTag !== 'svg' && nomeTag !== 'g' && !(textoAtivo && nomeTag === 'text')) {
        return { ok: false, erro: 'conteudo' };
      }
      continue;
    }
    const auto = /\/\s*>$/.test(token);
    const corpo = token.slice(1, auto ? -2 : -1).trim();
    const m = /^([a-zA-Z][\w:-]*)([\s\S]*)$/.exec(corpo);
    if (!m) return { ok: false, erro: 'conteudo' };
    const tag = m[1]!.toLowerCase();
    if (textoAtivo && tag !== 'text') return { ok: false, erro: 'conteudo' };
    let attrs: Attr | null;
    try {
      attrs = lerAttrs(m[2]!);
    } catch {
      return { ok: false, erro: 'proibido' };
    }
    if (!attrs) return { ok: false, erro: 'conteudo' };
    if (tag === 'svg') { temSvg = true; continue; }
    if (tag === 'g') continue;
    if (tag === 'text') {
      if (auto) return { ok: false, erro: 'conteudo' };
      textoAtivo = { a: attrs };
      textoConteudo = '';
      continue;
    }
    if (!auto) return { ok: false, erro: 'conteudo' };
    if (primitivos.length >= LIMITES_CONJUNTO_SIMBOLOS.primitivos) return { ok: false, erro: 'conteudo' };
    const p = primitivoDeTag(tag, attrs);
    if (!p) return { ok: false, erro: 'conteudo' };
    primitivos.push(p);
  }
  if (!temSvg || textoAtivo || primitivos.length === 0) return { ok: false, erro: 'conteudo' };
  const simbolo = normalizarDesenho({ id: 'simbolo_importado', nome, vistas: ['planta'], plano: 'xy', primitivos }, 'simbolo_importado');
  if (!simbolo) return { ok: false, erro: 'conteudo' };
  return { ok: true, simbolo };
}

export type { ErroImportacaoSimbolo };
