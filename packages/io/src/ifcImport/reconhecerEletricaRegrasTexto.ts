import type { IfcProperty } from '@hestia/model';

export type TextosReconhecimento = string | null | undefined | readonly string[] | Readonly<Record<string, unknown>>;
export type PropriedadesReconhecimento = Readonly<Record<string, unknown>> | ReadonlyMap<string, unknown> | readonly IfcProperty[] | undefined;

const NAO_ASCII = /[\u0080-\uffff]/;
const MARCA_ACENTO = /[\u0300-\u036f]/g;

/** Sem acento, minúsculo, só letras/dígitos e espaços simples (caminho rápido para texto ASCII). */
export function normalizarTexto(valor: unknown): string {
  let s = String(valor ?? '');
  if (NAO_ASCII.test(s)) s = s.normalize('NFD').replace(MARCA_ACENTO, '');
  s = s.toLowerCase();
  let out = '';
  let espaco = true;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 97 && c <= 122) {
      out += s[i]!;
      espaco = false;
    } else if (c >= 48 && c <= 57) {
      out += s[i]!;
      espaco = false;
    } else if (!espaco) {
      out += ' ';
      espaco = true;
    }
  }
  return espaco && out.endsWith(' ') ? out.slice(0, -1) : out;
}

function semAcentoMinusculo(valor: unknown): string {
  let s = String(valor ?? '');
  if (NAO_ASCII.test(s)) s = s.normalize('NFD').replace(MARCA_ACENTO, '');
  return s.toLowerCase();
}

const CHAVES_TEXTO = new Set([
  'descricao', 'description', 'descripcion', 'descripcion', 'nome', 'name', 'nombre',
  'tipo', 'type', 'tipo de ponto', 'tipo ponto', 'classe', 'class', 'clase',
  'aplicacao', 'application', 'aplicacion', 'reference', 'referencia', 'indicacao', 'indication', 'indicacion',
  'familia', 'family', 'shape', 'forma', 'lighttype', 'tipo de luz',
]);

function chaveNormalizada(k: string): string {
  return normalizarTexto(k);
}

function caminharLeaves(valor: unknown, chaveAtual: string, out: Array<[string, string]>): void {
  if (valor == null) return;
  if (typeof valor === 'string' || typeof valor === 'number' || typeof valor === 'boolean') {
    const texto = String(valor).trim();
    if (texto) out.push([chaveAtual, texto]);
    return;
  }
  if (Array.isArray(valor)) {
    for (const item of valor) {
      if (item && typeof item === 'object' && 'name' in (item as object) && 'value' in (item as object)) {
        const p = item as { name?: unknown; value?: unknown };
        caminharLeaves(p.value, String(p.name ?? chaveAtual), out);
      } else {
        caminharLeaves(item, chaveAtual, out);
      }
    }
    return;
  }
  if (valor instanceof Map) {
    for (const [k, v] of valor.entries()) caminharLeaves(v, String(k), out);
    return;
  }
  if (typeof valor === 'object') {
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) caminharLeaves(v, k, out);
  }
}

export function coletarEntrada(textos: TextosReconhecimento, propriedades: PropriedadesReconhecimento): {
  textos: string[];
  bruto: string;
  porChave: Map<string, string[]>;
} {
  const lista: string[] = [];
  const brutoPartes: string[] = [];
  const porChave = new Map<string, string[]>();
  const adicionar = (valor: unknown, chave?: string): void => {
    if (valor == null) return;
    const t = String(valor).trim();
    if (!t) return;
    lista.push(t);
    brutoPartes.push(t);
    if (chave !== undefined) {
      const nk = chaveNormalizada(chave);
      const arr = porChave.get(nk);
      if (arr) arr.push(t);
      else porChave.set(nk, [t]);
    }
  };
  if (typeof textos === 'string') {
    adicionar(textos);
  } else if (Array.isArray(textos)) {
    for (const t of textos) if (typeof t === 'string' || typeof t === 'number') adicionar(t);
  } else if (textos && typeof textos === 'object') {
    const leaves: Array<[string, string]> = [];
    caminharLeaves(textos, '', leaves);
    for (const [k, v] of leaves) {
      adicionar(v, k);
    }
  }
  const leaves: Array<[string, string]> = [];
  caminharLeaves(propriedades, '', leaves);
  for (const [k, v] of leaves) {
    const nk = chaveNormalizada(k);
    const arr = porChave.get(nk);
    if (arr) arr.push(v);
    else porChave.set(nk, [v]);
    if (CHAVES_TEXTO.has(nk)) {
      lista.push(v);
      brutoPartes.push(v);
    }
  }
  return { textos: lista, bruto: brutoPartes.join(' '), porChave };
}

function primeiroValor(porChave: Map<string, string[]>, chaves: readonly string[]): string {
  for (const k of chaves) {
    const v = porChave.get(k)?.[0];
    if (v) return v.trim();
  }
  return '';
}

/** Texto principal do item (descrição, depois nome, depois o primeiro texto disponível). */
export function textoPrincipalReconhecimento(textos: TextosReconhecimento, propriedades: PropriedadesReconhecimento): string {
  const { textos: lista, porChave } = coletarEntrada(textos, propriedades);
  const desc = primeiroValor(porChave, ['descricao', 'description', 'descripcion']);
  if (desc) return desc;
  const nome = primeiroValor(porChave, ['nome', 'name', 'nombre']);
  if (nome) return nome;
  return lista.find((x) => x.trim().length > 0)?.trim() ?? '';
}

/** Chave estável do grupo de reconhecimento: classe + texto normalizado (hash FNV-1a em base 36). */
export function chaveReconhecimento(classe: string, texto: string): string {
  const base = `${classe.toUpperCase()}|${normalizarTexto(texto)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < base.length; i++) {
    h ^= base.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${classe.toLowerCase()}_${(h >>> 0).toString(36)}`;
}

/** Altura em metros lida em um texto bruto já concatenado; `null` quando não há número. */
export function alturaDeBruto(bruto: string): number | null {
  const s = semAcentoMinusculo(bruto);
  const m = /(\d+(?:[.,]\d+)?)\s*m\b/.exec(s);
  if (m) {
    const n = Number(m[1]!.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  const cm = /(\d+(?:[.,]\d+)?)\s*cm\b/.exec(s);
  if (cm) {
    const n = Number(cm[1]!.replace(',', '.'));
    if (Number.isFinite(n)) return n / 100;
  }
  const h = /\bh\s*=\s*(\d+(?:[.,]\d+)?)/.exec(s);
  if (h) {
    const n = Number(h[1]!.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  if (/\b(no|do|de|em|ao)\s+piso\b|\bon\s+floor\b|\bat\s+floor\b|\ben\s+el\s+piso\b|\bal\s+suelo\b/.test(s)) return 0;
  return null;
}

/** Altura em metros lida na descrição/título (ponto de altura do piso); `null` quando não há número. */
export function alturaDescritaM(textos: TextosReconhecimento, propriedades: PropriedadesReconhecimento): number | null {
  const { bruto } = coletarEntrada(textos, propriedades);
  return alturaDeBruto(bruto);
}
