import {
  PEN_FUNCTIONS, PEN_LAYERED, isCurtainType, penDoElemento, penSegueTodos, penTablePreset, valoresAoMudarTodos,
  type Layer, type LayerFunction, type PenAllKey, type PenKey, type PenLayered, type PenTable, type PenTablePresetId, type Project,
} from '@hestia/model';

/**
 * Grade da aba "Camadas por função": uma linha por função (e o contorno externo), a coluna "Todos" e uma por elemento em camadas.
 * Tudo puro: a navegação, a digitação e o que cada gesto grava. A janela só desenha e executa.
 */

export type ColunaGrade = 'all' | PenLayered;
export const COLUNAS: readonly ColunaGrade[] = ['all', ...PEN_LAYERED];
export const LINHAS: readonly PenAllKey[] = [...PEN_FUNCTIONS.map((f): PenAllKey => `all.layer.${f}`), 'all.cut'];

/** Penas oferecidas na barra do alto; a tecla é a posição (1 a 6). */
export const PENAS_RAPIDAS: readonly number[] = [0.13, 0.18, 0.25, 0.35, 0.5, 0.7];

export interface EstadoGrade {
  col: number;
  /** Linha ativa e a outra ponta da faixa escolhida (Shift). */
  linha: number;
  ate: number;
  /** Texto em digitação ('' = nenhum). */
  texto: string;
}

export const GRADE_INICIAL: EstadoGrade = { col: 0, linha: 0, ate: 0, texto: '' };

/** Funções que os tipos do projeto usam em cada elemento. Elemento sem tipo nenhum: todas (nada a esconder). */
export type FuncoesUsadas = Readonly<Record<PenLayered, ReadonlySet<LayerFunction>>>;

export interface TipoEmCamadas { id: string; name: string; layers: readonly Layer[] }

export function tiposDoElemento(p: Project, e: PenLayered): TipoEmCamadas[] {
  const tipos: TipoEmCamadas[] =
    e === 'wall' ? Object.values(p.wallTypes ?? {}).filter((t) => !isCurtainType(t))
    : e === 'floor' ? Object.values(p.floorTypes ?? {})
    : e === 'slab' ? Object.values(p.slabTypes ?? {})
    : e === 'roof' ? Object.values(p.roofTypes ?? {})
    : Object.values(p.ceilingTypes ?? {});
  return tipos.filter((t) => t.layers.length > 0);
}

/** Tipo que o desenho mostra primeiro: o mais usado no projeto; sem uso, o que tem mais camadas. */
export function tipoInicial(p: Project, e: PenLayered): TipoEmCamadas | undefined {
  const usos = new Map<string, number>();
  for (const el of Object.values(p.elements)) if (el.kind === e && 'typeId' in el && el.typeId) usos.set(el.typeId, (usos.get(el.typeId) ?? 0) + 1);
  return tiposDoElemento(p, e).sort((a, b) => (usos.get(b.id) ?? 0) - (usos.get(a.id) ?? 0) || b.layers.length - a.layers.length)[0];
}

export function funcoesUsadas(p: Project): FuncoesUsadas {
  const out = {} as Record<PenLayered, ReadonlySet<LayerFunction>>;
  for (const e of PEN_LAYERED) {
    const s = new Set(tiposDoElemento(p, e).flatMap((t) => t.layers.map((l) => l.function)));
    out[e] = s.size > 0 ? s : new Set(PEN_FUNCTIONS);
  }
  return out;
}

export const usa = (u: FuncoesUsadas, col: number, linha: number): boolean => {
  const c = COLUNAS[col]!;
  const all = LINHAS[linha]!;
  return c === 'all' || all === 'all.cut' || u[c].has(all.slice(10) as LayerFunction);
};

export const chaveDa = (col: number, linha: number): PenKey => {
  const c = COLUNAS[col]!;
  return c === 'all' ? LINHAS[linha]! : penDoElemento(c, LINHAS[linha]!);
};

export const segue = (t: PenTable, col: number, linha: number): boolean => {
  const c = COLUNAS[col]!;
  return c !== 'all' && penSegueTodos(t, c, LINHAS[linha]!);
};

/** Linhas da faixa escolhida que existem na coluna. */
export function linhasEscolhidas(s: EstadoGrade, u: FuncoesUsadas): number[] {
  const a = Math.min(s.linha, s.ate);
  const b = Math.max(s.linha, s.ate);
  return LINHAS.map((_, i) => i).filter((i) => i >= a && i <= b && usa(u, s.col, i));
}

/** O que gravar ao pôr `mm` na escolha: em "Todos", vai junto quem seguia. */
export function valoresNaGrade(t: PenTable, s: EstadoGrade, u: FuncoesUsadas, mm: number): Map<PenKey, number> {
  const out = new Map<PenKey, number>();
  for (const l of linhasEscolhidas(s, u)) {
    if (s.col === 0) for (const [k, v] of valoresAoMudarTodos(t, LINHAS[l]!, mm)) out.set(k, v);
    else out.set(chaveDa(s.col, l), mm);
  }
  return out;
}

/** Volta a escolha a seguir "Todos" (na própria coluna "Todos" não há o que voltar). */
export function valoresAoSeguir(t: PenTable, s: EstadoGrade, u: FuncoesUsadas): Map<PenKey, number> {
  const out = new Map<PenKey, number>();
  if (s.col > 0) for (const l of linhasEscolhidas(s, u)) out.set(chaveDa(s.col, l), t.rows[LINHAS[l]!].mm);
  return out;
}

/** "Começar de": preenche "Todos" com um conjunto pronto, sem apagar as exceções. */
export function valoresDoComeco(t: PenTable, id: PenTablePresetId): Map<PenKey, number> {
  const base = penTablePreset(id).rows;
  const out = new Map<PenKey, number>();
  for (const all of LINHAS) for (const [k, v] of valoresAoMudarTodos(t, all, base[all].mm)) out.set(k, v);
  return out;
}

/** Valor digitado: vírgula ou ponto, de 0,01 a 10 mm; `null` = não é valor. */
export function lerValor(texto: string): number | null {
  const n = Number(texto.replace(',', '.'));
  return texto !== '' && Number.isFinite(n) && n >= 0.01 && n <= 10 ? Math.round(n * 100) / 100 : null;
}

const ir = (col: number, linha: number): EstadoGrade => ({ col, linha, ate: linha, texto: '' });

/** Próxima célula que existe: no fim da coluna, desce para o começo da seguinte. */
export function andar(s: EstadoGrade, u: FuncoesUsadas, dl: number, dc: number): EstadoGrade {
  const primeira = (c: number): number => Math.max(0, LINHAS.findIndex((_, i) => usa(u, c, i)));
  if (dc !== 0) {
    const c = Math.max(0, Math.min(COLUNAS.length - 1, s.col + dc));
    return ir(c, usa(u, c, s.linha) ? s.linha : primeira(c));
  }
  for (let l = s.linha + dl; l >= 0 && l < LINHAS.length; l += dl) if (usa(u, s.col, l)) return ir(s.col, l);
  if (dl > 0 && s.col < COLUNAS.length - 1) return ir(s.col + 1, primeira(s.col + 1));
  return ir(s.col, s.linha);
}

export interface ResultadoTecla {
  estado: EstadoGrade;
  gravar?: Map<PenKey, number>;
}

export interface TeclaGrade { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }

/** Efeito de uma tecla na grade; `null` = a tecla não é da grade (deixar passar). */
export function teclar(t: PenTable, s: EstadoGrade, u: FuncoesUsadas, e: TeclaGrade): ResultadoTecla | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const valor = lerValor(s.texto);
  const gravar = valor === null ? {} : { gravar: valoresNaGrade(t, s, u, valor) };
  if (s.texto === '' && /^[1-6]$/.test(e.key)) {
    const g = valoresNaGrade(t, s, u, PENAS_RAPIDAS[Number(e.key) - 1]!);
    return { estado: s.linha === s.ate ? andar(s, u, 1, 0) : s, gravar: g };
  }
  // units-ok: tecla digitada no campo (ponto vira vírgula); o valor é lido por `lerValor`
  if (/^[0-9.,]$/.test(e.key)) return { estado: s.texto.length < 5 ? { ...s, texto: s.texto + e.key.replace('.', ',') } : s };
  switch (e.key) {
    case 'Escape': return s.texto === '' ? null : { estado: { ...s, texto: '' } };
    case 'Backspace': return { estado: { ...s, texto: s.texto.slice(0, -1) } };
    case 'Delete': return { estado: { ...s, texto: '' }, gravar: valoresAoSeguir(t, s, u) };
    case 'Enter': return { estado: s.linha === s.ate ? andar(s, u, 1, 0) : { ...s, texto: '' }, ...gravar };
    case 'Tab': {
      // Nas pontas, o Tab sai da grade como em qualquer campo.
      const fim = e.shiftKey ? s.col === 0 : s.col === COLUNAS.length - 1;
      return fim ? null : { estado: andar(s, u, 0, e.shiftKey ? -1 : 1), ...gravar };
    }
    case 'ArrowDown':
    case 'ArrowUp': {
      const d = e.key === 'ArrowDown' ? 1 : -1;
      if (e.shiftKey) return { estado: { ...s, ate: Math.max(0, Math.min(LINHAS.length - 1, s.ate + d)), texto: '' }, ...gravar };
      const n = andar(s, u, d, 0);
      return { estado: n.col === s.col ? n : { ...s, ate: s.linha, texto: '' }, ...gravar };
    }
    case 'ArrowRight': return { estado: andar(s, u, 0, 1), ...gravar };
    case 'ArrowLeft': return { estado: andar(s, u, 0, -1), ...gravar };
    default: return null;
  }
}
