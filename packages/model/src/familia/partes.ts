import { clonarSeguro } from './dependencias.ts';
import { compilar, referencias } from './expressao.ts';
import { idLivre, idsOcupados, idValido, lista, nomeBase, percorrerFamilia } from './edicaoApoio.ts';
import { dependenciasDaFamilia as dependenciasDosParametros } from './grafo.ts';
import { parametrosEditaveis } from './opcoesGerador.ts';
import { PARAMETROS_PADRAO, type Familia, type Parametro, type Peca } from './tipos.ts';
import type { Corpo } from './tiposCorpo.ts';

/*
 * PARTES do móvel (0.3.0, "criador fácil"). Uma PARTE é o conjunto de itens (corpos ou peças) que a pessoa entende como uma
 * coisa só: "os pés", "os braços", "o encosto". Funções puras e sem configuração por móvel:
 *  - o agrupamento sai do nome (e do papel) do item, ou do campo `grupo` quando a pessoa separou um item ("Editar só este");
 *  - os parâmetros de cada parte saem da ANÁLISE DAS DEPENDÊNCIAS das fórmulas do item (forma, posição, `quando`, `repetir`,
 *    matriz, material), seguindo as fórmulas dos parâmetros calculados até os parâmetros editáveis.
 * Nada aqui toca o DOM nem o store: o painel e o 3D só desenham o que estas funções devolvem (e os testes provam).
 */

export type CategoriaParte =
  | 'pe' | 'assento' | 'encosto' | 'braco' | 'cabeceira' | 'estrutura' | 'colchao' | 'travesseiro'
  | 'tampo' | 'travessa' | 'porta' | 'gaveta' | 'caixa' | 'prateleira' | 'divisoria' | 'outro';

export const CATEGORIAS_PARTE: readonly CategoriaParte[] = [
  'pe', 'assento', 'encosto', 'braco', 'cabeceira', 'estrutura', 'colchao', 'travesseiro',
  'tampo', 'travessa', 'porta', 'gaveta', 'caixa', 'prateleira', 'divisoria', 'outro',
];

/** Prefixo de `grupo` de um item separado do conjunto ("Editar só este"). */
export const PREFIXO_SOLO = 'solo:';

export interface ItemParte {
  tipo: 'corpo' | 'peca';
  id: string;
  nome: string;
}

export interface ParteMovel {
  /** Categoria (`pe`) ou `solo:<id do item>` quando o item foi separado. */
  id: string;
  categoria: CategoriaParte;
  /** Nome do item quando separado; senão vazio (o texto da categoria vem do dicionário). */
  nome: string;
  itens: ItemParte[];
  separada: boolean;
}

export interface ItensAtivos {
  corpos: ReadonlyArray<{ id: string; nome: string }>;
  pecas: ReadonlyArray<{ id: string; nome: string; papel?: string }>;
}

const SEM_ACENTO = /[\u0300-\u036f]/g;
const normalizar = (s: string): string => s.normalize('NFD').replace(SEM_ACENTO, '').toLowerCase();
const palavras = (s: string): string[] => normalizar(s).split(/[^a-z0-9]+/).filter((p) => p !== '');

const PAPEL_CAIXA = new Set(['lateral', 'base', 'topo', 'fundo', 'rodape']);

/**
 * Categoria de um item pelo nome (palavras inteiras, na ordem de prioridade) e, na falta, pelo papel da peça.
 * "Prolongamento da perna (apoio do braço)" é do braço; "Perna traseira contínua com o montante" é pé; "Travessa do encosto" é encosto.
 */
export function categoriaDoItem(nome: string, papel?: string): CategoriaParte {
  const w = new Set(palavras(nome));
  const tem = (...ps: string[]): boolean => ps.some((p) => w.has(p));
  const comecaCom = (...ps: string[]): boolean => [...w].some((x) => ps.some((p) => x.startsWith(p)));
  if (comecaCom('braco')) return 'braco';
  if (tem('cabeceira')) return 'cabeceira';
  if (comecaCom('travesseir') || (tem('almofada') && tem('decorativa'))) return 'travesseiro';
  if (tem('colchao', 'lencol', 'edredom') || (tem('vivo') && tem('borda'))) return 'colchao';
  if (tem('pe', 'pes', 'perna', 'pernas', 'palito', 'pedestal', 'coluna', 'disco', 'montante', 'taco', 'sapata', 'roda')) return 'pe';
  if (tem('encosto', 'costas') || (tem('almofada') && tem('encosto'))) return 'encosto';
  if (tem('assento') || (tem('almofada') && tem('assento'))) return 'assento';
  if (tem('tampo', 'aba', 'tabua', 'prato', 'chapa')) return 'tampo';
  if (comecaCom('travessa', 'avental', 'saia', 'trilho', 'espiga', 'grampo', 'dobradica', 'pino', 'asa')) return 'travessa';
  if (tem('porta', 'portas')) return 'porta';
  if (tem('gaveta', 'gavetas')) return 'gaveta';
  if (tem('prateleira', 'prateleiras')) return 'prateleira';
  if (tem('divisoria')) return 'divisoria';
  if (tem('base', 'estrutura', 'caixa', 'estofada')) return 'estrutura';
  switch (papel) {
    case 'porta': return 'porta';
    case 'frente_gaveta': return 'gaveta';
    case 'prateleira': return 'prateleira';
    case 'divisoria': return 'divisoria';
    case 'tampo': return 'tampo';
    default: return papel !== undefined && PAPEL_CAIXA.has(papel) ? 'caixa' : 'outro';
  }
}

function grupoDoItem(f: Familia, tipo: 'corpo' | 'peca', id: string): string | undefined {
  const lista_ = tipo === 'corpo' ? lista<Corpo>(f.corpos) : lista<Peca>(f.pecas);
  const item = lista_.find((x) => x?.id === id);
  return item?.grupo;
}

/**
 * Partes do móvel, na ordem em que aparecem. Só entram os itens ATIVOS (os que existem com as opções de agora). Famílias com
 * corpos agrupam os corpos (é o que o 3D mostra e o que se clica); sem corpos (puff, banco, marcenaria), agrupam as peças.
 */
export function partesDaFamilia(f: Familia, ativos: ItensAtivos): ParteMovel[] {
  const usarCorpos = ativos.corpos.length > 0;
  const brutos: Array<ItemParte & { papel?: string }> = [];
  const vistos = new Set<string>();
  if (usarCorpos) {
    for (const c of ativos.corpos) if (!vistos.has(c.id)) { vistos.add(c.id); brutos.push({ tipo: 'corpo', id: c.id, nome: c.nome }); }
  } else {
    for (const p of ativos.pecas) if (!vistos.has(p.id)) { vistos.add(p.id); brutos.push({ tipo: 'peca', id: p.id, nome: p.nome, ...(p.papel === undefined ? {} : { papel: p.papel }) }); }
  }
  const mapa = new Map<string, ParteMovel>();
  const ordem: ParteMovel[] = [];
  for (const b of brutos) {
    const grupo = grupoDoItem(f, b.tipo, b.id);
    const separada = grupo !== undefined && grupo.startsWith(PREFIXO_SOLO);
    const categoria = categoriaDoItem(b.nome, b.papel);
    const id = separada ? grupo : categoria;
    let parte = mapa.get(id);
    if (parte === undefined) {
      parte = { id, categoria, nome: separada ? b.nome : '', itens: [], separada };
      mapa.set(id, parte);
      ordem.push(parte);
    }
    parte.itens.push({ tipo: b.tipo, id: b.id, nome: b.nome });
  }
  return ordem;
}

/** Parte a que um item (corpo ou peça) pertence, ou `undefined`. */
export function parteDoItem(partes: readonly ParteMovel[], tipo: 'corpo' | 'peca', id: string): ParteMovel | undefined {
  return partes.find((p) => p.itens.some((i) => i.tipo === tipo && i.id === id));
}

// ───────────────────────────────────────── dependências ─────────────────────────────────────────

/**
 * Renomeia referências preservando o texto original (espaços e parênteses): o "Editar só este" pode ser desfeito sem
 * reescrever as fórmulas da família na forma canônica. Ignora literais de texto e membros depois do ponto (`corpo.esp`).
 */
function renomearPreservando(src: string, mapa: ReadonlyMap<string, string>): string {
  const c = compilar(src);
  if ('erro' in c) return src;
  const nomes = referencias(c.no);
  if (!nomes.some((n) => mapa.has(n.includes('.') ? n.slice(0, n.indexOf('.')) : n))) return src;
  let saida = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      saida += ch;
      while (j < src.length) {
        const atual = src[j]!;
        saida += atual;
        j++;
        if (atual === '\\' && j < src.length) {
          saida += src[j]!;
          j++;
          continue;
        }
        if (atual === ch) break;
      }
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch) && (i === 0 || !/[A-Za-z0-9_.]/.test(src[i - 1]!))) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      const ident = m === null ? ch : m[0];
      saida += mapa.get(ident) ?? ident;
      i += ident.length;
      continue;
    }
    saida += ch;
    i += 1;
  }
  return saida;
}

export type PapelDependencia = 'forma' | 'posicao' | 'variante' | 'material';

export interface ParametroDaParte {
  parametro: Parametro;
  papeis: PapelDependencia[];
  /** Ids das OUTRAS partes que o mesmo parâmetro também afeta (forma, variante ou material). */
  tambemAfeta: string[];
}

export interface AnaliseDaParte {
  parteId: string;
  /** Modelo, medidas, material e opções que mudam a parte (o que o painel mostra de cara). */
  principais: ParametroDaParte[];
  /** Só deslocam a parte (posição); recolhidos no painel. */
  posicao: ParametroDaParte[];
  /** Largura, altura e profundidade do móvel, quando afetam a parte; recolhidos. */
  gerais: ParametroDaParte[];
  /** Nenhum parâmetro editável afeta a parte: o painel oferece "Converter para editável". */
  semParametros: boolean;
}

/** Referências diretas de um item, por papel (`quadro` = posição; `quando`/`repetir`/matriz/espelho = variante). */
function referenciasDoItem(f: Familia, tipo: 'corpo' | 'peca', id: string): Record<PapelDependencia, Set<string>> {
  const saida: Record<PapelDependencia, Set<string>> = { forma: new Set(), posicao: new Set(), variante: new Set(), material: new Set() };
  const prefixo = `${tipo}:${id}.`;
  const nomes = (texto: string): string[] => {
    const c = compilar(texto);
    return 'erro' in c ? [] : referencias(c.no).map(nomeBase);
  };
  percorrerFamilia(f, {
    formula: (onde, texto) => {
      if (!onde.startsWith(prefixo)) return;
      const resto = onde.slice(prefixo.length);
      const papel: PapelDependencia = resto.startsWith('quadro.') || resto.startsWith('origem')
        ? 'posicao'
        : /^(quando|repetir|matriz|espelho)/.test(resto) ? 'variante' : 'forma';
      for (const n of nomes(texto)) saida[papel].add(n);
    },
    material: (pecaId, material) => { if (tipo === 'peca' && pecaId === id && material !== undefined) saida.material.add(material); },
    materialCorpo: (corpoId, material) => { if (tipo === 'corpo' && corpoId === id && material !== undefined) saida.material.add(material); },
  });
  return saida;
}

/** Fecho das dependências: de cada nome direto, segue as fórmulas dos parâmetros calculados e dos planos até os parâmetros base. */
function fecho(diretos: Iterable<string>, deps: ReadonlyMap<string, readonly string[]>): Set<string> {
  const alcancados = new Set<string>();
  const pilha = [...diretos];
  while (pilha.length > 0) {
    const atual = pilha.pop()!;
    if (alcancados.has(atual)) continue;
    alcancados.add(atual);
    for (const d of deps.get(atual) ?? []) pilha.push(d);
  }
  return alcancados;
}

interface Alcance {
  /** Parâmetro (base ou calculado) → papéis em que o item depende dele. */
  porId: Map<string, Set<PapelDependencia>>;
}

function alcanceDoItem(f: Familia, item: ItemParte, deps: ReadonlyMap<string, readonly string[]>): Alcance {
  const refs = referenciasDoItem(f, item.tipo, item.id);
  const porId = new Map<string, Set<PapelDependencia>>();
  for (const papel of ['forma', 'posicao', 'variante', 'material'] as const) {
    for (const id of fecho(refs[papel], deps)) {
      let papeis = porId.get(id);
      if (papeis === undefined) { papeis = new Set(); porId.set(id, papeis); }
      papeis.add(papel);
    }
  }
  return { porId };
}

function mapaDeDependencias(f: Familia): Map<string, readonly string[]> {
  return new Map(dependenciasDosParametros(f).map((d) => [d.id, d.deps]));
}

/**
 * Parâmetros que afetam cada parte, descobertos pelas fórmulas (nada configurado por móvel). Só entram parâmetros editáveis
 * (os calculados são seguidos até as suas origens). `tambemAfeta` lista as outras partes que dependem do mesmo parâmetro.
 */
export function analisarPartes(f: Familia, partes: readonly ParteMovel[]): Map<string, AnaliseDaParte> {
  const deps = mapaDeDependencias(f);
  const editaveis = new Map(parametrosEditaveis(f).map((p) => [p.id, p]));
  const gerais = new Set<string>(PARAMETROS_PADRAO);
  const alcanceParte = new Map<string, Map<string, Set<PapelDependencia>>>();
  for (const parte of partes) {
    const soma = new Map<string, Set<PapelDependencia>>();
    for (const item of parte.itens) {
      for (const [id, papeis] of alcanceDoItem(f, item, deps).porId) {
        let s = soma.get(id);
        if (s === undefined) { s = new Set(); soma.set(id, s); }
        for (const p of papeis) s.add(p);
      }
    }
    alcanceParte.set(parte.id, soma);
  }
  const afetaForma = (papeis: Set<PapelDependencia>): boolean => papeis.has('forma') || papeis.has('variante') || papeis.has('material');
  const resultado = new Map<string, AnaliseDaParte>();
  for (const parte of partes) {
    const soma = alcanceParte.get(parte.id)!;
    const principais: ParametroDaParte[] = [];
    const posicao: ParametroDaParte[] = [];
    const geraisDaParte: ParametroDaParte[] = [];
    for (const p of f.parametros) {
      const papeis = soma.get(p.id);
      const parametro = editaveis.get(p.id);
      if (papeis === undefined || parametro === undefined) continue;
      const tambemAfeta = partes
        .filter((o) => o.id !== parte.id && (() => { const x = alcanceParte.get(o.id)!.get(p.id); return x !== undefined && afetaForma(x); })())
        .map((o) => o.id);
      const entrada: ParametroDaParte = { parametro, papeis: [...papeis], tambemAfeta };
      if (gerais.has(p.id)) geraisDaParte.push(entrada);
      else if (afetaForma(papeis)) principais.push(entrada);
      else posicao.push(entrada);
    }
    // Parte que só conhece as medidas do móvel (ex.: uma cabeceira simples): L, A e P são o que ela tem para mostrar.
    if (principais.length === 0 && posicao.length === 0 && geraisDaParte.some((g) => afetaForma(new Set(g.papeis)))) {
      principais.push(...geraisDaParte.splice(0, geraisDaParte.length));
    }
    resultado.set(parte.id, {
      parteId: parte.id,
      principais,
      posicao,
      gerais: geraisDaParte,
      semParametros: principais.length + posicao.length + geraisDaParte.length === 0,
    });
  }
  return resultado;
}

/** Análise de uma parte só (conveniência). */
export function analisarParte(f: Familia, partes: readonly ParteMovel[], parteId: string): AnaliseDaParte | undefined {
  return analisarPartes(f, partes).get(parteId);
}

// ───────────────────────────────────────── editar só este ─────────────────────────────────────────

const SUFIXO = '__';

/** Ids de todos os parâmetros que aparecem em `quando`/`repetir`/matriz de algum item: seletores de modelo, que nunca são copiados. */
function seletores(f: Familia): Set<string> {
  const saida = new Set<string>();
  percorrerFamilia(f, {
    formula: (onde, texto) => {
      if (!/\.(quando|repetir|matriz|espelho)/.test(onde)) return;
      const c = compilar(texto);
      if (!('erro' in c)) for (const r of referencias(c.no)) saida.add(nomeBase(r));
    },
  });
  return saida;
}

function itemDe(f: Familia, tipo: 'corpo' | 'peca', id: string): (Corpo | Peca) | undefined {
  return (tipo === 'corpo' ? lista<Corpo>(f.corpos) : lista<Peca>(f.pecas)).find((x) => x?.id === id);
}

function sufixoDoItem(id: string): string {
  return `${SUFIXO}${id.replace(/[^A-Za-z0-9_]/g, '_')}`;
}

/**
 * "Editar só este": tira o item do conjunto. Os parâmetros que só mudam o item (medidas, material e os cálculos que dependem
 * deles) ganham uma cópia própria (`<id>__<item>`, `grupo: solo:<item>`) e as fórmulas do item passam a usar a cópia; o
 * restante (os seletores de modelo e a posição) continua compartilhado. Largura, altura e profundidade também ganham cópia quando mudam a FORMA do item (é o que dá a altura própria de um pé). Devolve o motivo da recusa ou `null`.
 */
export function separarItem(f: Familia, tipo: 'corpo' | 'peca', id: string): string | null {
  const item = itemDe(f, tipo, id);
  if (item === undefined) return `${tipo === 'corpo' ? 'corpo' : 'peça'} “${id}” não existe`;
  if (item.grupo?.startsWith(PREFIXO_SOLO) === true) return 'este item já está separado do conjunto';
  const deps = mapaDeDependencias(f);
  const refs = referenciasDoItem(f, tipo, id);
  const alcance = fecho([...refs.forma, ...refs.material], deps);
  const fixos = seletores(f);
  const porId = new Map(f.parametros.map((p) => [p.id, p]));
  // Base copiável: parâmetro sem fórmula, alcançado por forma ou material e que não é seletor de modelo.
  const copiaveis = new Set<string>();
  for (const idP of alcance) {
    const p = porId.get(idP);
    if (p !== undefined && p.formula === undefined && !fixos.has(idP)) copiaveis.add(idP);
  }
  // Calculados que (direta ou indiretamente) dependem de uma base copiada também ganham cópia: senão a cópia não chegaria à forma.
  const dependeDeCopia = (idP: string, visitados: Set<string>): boolean => {
    if (copiaveis.has(idP)) return true;
    if (visitados.has(idP)) return false;
    visitados.add(idP);
    const p = porId.get(idP);
    if (p?.formula === undefined) return false;
    return (deps.get(idP) ?? []).some((d) => dependeDeCopia(d, visitados));
  };
  const copias = new Set<string>(copiaveis);
  for (const idP of alcance) {
    const p = porId.get(idP);
    if (p?.formula !== undefined && dependeDeCopia(idP, new Set())) copias.add(idP);
  }
  const sufixo = sufixoDoItem(id);
  const ocupados = idsOcupados(f);
  const novoId = new Map<string, string>();
  for (const idP of copias) {
    const candidato = `${idP}${sufixo}`;
    if (!idValido(candidato)) return `não foi possível separar “${id}”: id inválido`;
    novoId.set(idP, idLivre(candidato, ocupados));
    ocupados.add(novoId.get(idP)!);
  }
  const novos: Parametro[] = [];
  for (const p of f.parametros) {
    if (!copias.has(p.id)) continue;
    const c: Parametro = clonarSeguro(p);
    c.id = novoId.get(p.id)!;
    c.grupo = `${PREFIXO_SOLO}${id}`;
    if (c.formula !== undefined) c.formula = renomearPreservando(c.formula, novoId);
    novos.push(c);
  }
  // Fórmulas e material do item passam a usar as cópias.
  const prefixo = `${tipo}:${id}.`;
  percorrerFamilia(f, {
    formula: (onde, texto, gravar) => {
      if (!onde.startsWith(prefixo)) return;
      const t = renomearPreservando(texto, novoId);
      if (t !== texto) gravar(t);
    },
  });
  if (item.material !== undefined && novoId.has(item.material)) item.material = novoId.get(item.material)!;
  f.parametros.push(...novos);
  const itemComGrupo = item as typeof item & { grupoAntes?: string };
  if (itemComGrupo.grupo !== undefined) itemComGrupo.grupoAntes = itemComGrupo.grupo;
  itemComGrupo.grupo = `${PREFIXO_SOLO}${id}`;
  return null;
}

/** Desfaz `separarItem`: o item volta ao conjunto e as cópias de parâmetro somem (os valores editados nelas se perdem). */
export function reunirItem(f: Familia, tipo: 'corpo' | 'peca', id: string): string | null {
  const item = itemDe(f, tipo, id);
  if (item === undefined) return `${tipo === 'corpo' ? 'corpo' : 'peça'} “${id}” não existe`;
  const marca = `${PREFIXO_SOLO}${id}`;
  if (item.grupo !== marca) return 'este item não está separado do conjunto';
  const copias = f.parametros.filter((p) => p.grupo === marca);
  const sufixo = sufixoDoItem(id);
  const original = (idC: string): string => {
    const i = idC.lastIndexOf(sufixo);
    return i > 0 ? idC.slice(0, i) : idC;
  };
  const prefixo = `${tipo}:${id}.`;
  const volta = new Map(copias.map((c) => [c.id, original(c.id)] as const));
  percorrerFamilia(f, {
    formula: (onde, texto, gravar) => {
      if (!onde.startsWith(prefixo)) return;
      const t = renomearPreservando(texto, volta);
      if (t !== texto) gravar(t);
    },
  });
  for (const c of copias) if (item.material === c.id) item.material = original(c.id);
  f.parametros = f.parametros.filter((p) => p.grupo !== marca);
  const itemComGrupo = item as typeof item & { grupoAntes?: string };
  if (itemComGrupo.grupoAntes !== undefined) itemComGrupo.grupo = itemComGrupo.grupoAntes;
  else delete itemComGrupo.grupo;
  delete itemComGrupo.grupoAntes;
  return null;
}
