import type { Id, Project, SectionView } from './types.ts';
import type { PlanoSimbolo, VistaSimbolo } from './familia/tiposRepresentacao.ts';
import { DESENHOS_ELETRICOS_PADRAO } from './conjuntoEletricoPadrao.ts';
import { normalizarAncorasSimbolo, normalizarPrimitivoSimbolo } from './simbolosPrimitivos.ts';
import { normalizarRegrasVariantes, normalizarVinculos } from './simbolosVariantes.ts';

/*
 * CONJUNTOS DE SÍMBOLOS (0.2.9): uma camada de desenho 2D independente da família, por cima dos símbolos que já existem
 * em `Familia.simbolos`. O conjunto PADRÃO DO PROGRAMA é virtual: não guarda desenhos e cada família cai no próprio
 * símbolo. Um conjunto do escritório substitui só as famílias que tiverem um desenho próprio; as demais caem no conjunto
 * de fallback (por padrão, o do programa). O conjunto ativo é escolhido por projeto (`settings`) e pode ser trocado por
 * vista (`PlanView` e `SectionView`). A escala diz se as medidas do desenho são milímetros de MODELO ou de PAPEL.
 *
 * Tudo aqui é puro, sem fórmulas: as medidas são números literais em milímetros; a conversão para metros e a escala de
 * papel acontecem na resolução do motor. Campos novos são opcionais e NÃO mudam SCHEMA_VERSION.
 */

export const CONJUNTO_PADRAO_ID = 'programa';
export const FORMATO_ARQUIVO_CONJUNTO = 'hestia.conjunto-simbolos';
export const VERSAO_ARQUIVO_CONJUNTO = 1;

export const LIMITES_CONJUNTO_SIMBOLOS = {
  conjuntos: 64,
  desenhos: 256,
  primitivos: 256,
  nome: 80,
  texto: 120,
} as const;

/** Medida do desenho: milímetros de modelo (acompanha a escala da vista) ou de papel (fixa na prancha). */
export type EscalaSimboloConjunto = 'modelo' | 'papel';

export type PontoSimbolo = [number, number];

/** Paleta do desenho do símbolo (as cores fixas da prancha saem daqui; a interface usa as classes da paleta). */
export const CORES_SIMBOLO = ['tinta', 'meio-tom', 'vermelho-preventivo', 'destaque', 'fundo'] as const;
export type CorSimbolo = (typeof CORES_SIMBOLO)[number];
export const PALETA_SIMBOLOS: Readonly<Record<CorSimbolo, string>> = {
  tinta: '#16181c',
  'meio-tom': '#7a828c',
  'vermelho-preventivo': '#c62828',
  destaque: '#0f766e',
  fundo: '#ffffff',
};

export const ALTURA_MINIMA_TEXTO_PAPEL_MM = 1.4;
export const ESPESSURA_PADRAO_SIMBOLO_MM = 0.18;

/** Campos opcionais de estilo/ordem que valem para qualquer primitivo do desenho. */
export interface EstiloPrimitivoSimbolo {
  tracejado?: boolean;
  /** Espessura do traço em mm de PAPEL (não muda com a escala da vista). */
  traco?: number;
  /** Cor da paleta do símbolo; ausente = a cor do traço da vista. */
  cor?: CorSimbolo;
  /** Ordem de camada (menor desenha antes); ausente = posição na lista. */
  camada?: number;
  /** Grupo de edição: clicar num primitivo do grupo seleciona todos. */
  grupo?: string;
}

/**
 * Primitivos aceitos pelo editor completo: linha, polilinha, retângulo, círculo, arco, elipse, polígono preenchido,
 * texto, preenchimento e hachura simples. Ângulos em graus; medidas em milímetros de papel. O preenchimento pode ser
 * só contorno (`borda: true`, `preenchimento: false`) ou área cheia (padrão).
 */
export type PrimitivoDesenhoSimbolo =
  | ({ tipo: 'linha'; de: PontoSimbolo; ate: PontoSimbolo } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'polilinha'; pontos: PontoSimbolo[]; fechada?: boolean } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'retangulo'; de: PontoSimbolo; ate: PontoSimbolo } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'circulo'; centro: PontoSimbolo; raio: number } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'arco'; centro: PontoSimbolo; raio: number; deGraus: number; ateGraus: number } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'elipse'; centro: PontoSimbolo; raioX: number; raioY: number; rotacaoGraus?: number } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'poligono'; pontos: PontoSimbolo[]; borda?: boolean } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'texto'; posicao: PontoSimbolo; texto: string; altura: number } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'preenchimento'; pontos: PontoSimbolo[]; borda?: boolean; preenchimento?: boolean } & EstiloPrimitivoSimbolo)
  | ({ tipo: 'hachura'; pontos: PontoSimbolo[]; espacamento?: number; anguloGraus?: number } & EstiloPrimitivoSimbolo);

/** Origem do desenho no ponto de inserção da família. Ausente = origem local (0, 0). */
export type AncoraDesenhoSimbolo = 'fundo-centro' | 'centro';

/** Situações das variantes do mesmo símbolo (teto, parede, piso, emergência, teclas do interruptor). */
export const SITUACOES_SIMBOLO = ['teto', 'parede', 'piso', 'emergencia', 'um-tecla', 'duas-teclas', 'tres-teclas'] as const;
export type SituacaoSimbolo = (typeof SITUACOES_SIMBOLO)[number];

/** Pontos de ancoragem editáveis do símbolo, em mm de papel: inserção, ligação com direção e chamada de etiqueta. */
export interface PontosAncoraSimbolo {
  insercao?: PontoSimbolo;
  ligacao?: { ponto: PontoSimbolo; direcaoGraus: number };
  etiqueta?: PontoSimbolo;
}

/** Vínculo de um desenho do usuário a outra família ou a um tipo dela. */
export interface VinculoSimbolo {
  familiaId: Id;
  tipoId?: Id;
}

/** Regra que escolhe a variante desenhada pela situação, pelo tipo ou pela altura de instalação (mm). */
export interface RegraVarianteSimbolo {
  id: string;
  familiaId: Id;
  /** Sufixo da chave `familiaId#variante`. */
  variante: string;
  situacao?: SituacaoSimbolo;
  tipoId?: Id;
  alturaMinMm?: number;
  alturaMaxMm?: number;
}

export interface DesenhoSimbolo {
  id: string;
  nome: string;
  vistas: VistaSimbolo[];
  plano: PlanoSimbolo;
  primitivos: PrimitivoDesenhoSimbolo[];
  /** Âncora do desenho no modelo: `fundo-centro` (parede) ou `centro` (teto/piso); ausente = origem local. */
  ancora?: AncoraDesenhoSimbolo;
  /** `true` = o desenho manda e esconde a projeção automática do corpo nas mesmas vistas. */
  substituiGeometria?: boolean;
  /** Pontos de ancoragem do editor (inserção, ligação com direção, etiqueta). */
  ancoras?: PontosAncoraSimbolo;
  /** Outras famílias/tipos que usam este mesmo desenho quando não têm desenho próprio. */
  vinculos?: VinculoSimbolo[];
}

export interface ConjuntoSimbolos {
  id: Id;
  nome: string;
  origem: 'programa' | 'escritorio';
  /** Conjunto consultado quando a família não tem desenho aqui; ausente = o padrão do programa. */
  fallbackId?: Id;
  escala: EscalaSimboloConjunto;
  /** Desenhos próprios por id de família. */
  desenhos: Record<Id, DesenhoSimbolo>;
  /** Regras de escolha de variante do conjunto (situação, tipo ou altura). Aditivo. */
  regrasVariantes?: RegraVarianteSimbolo[];
}

export interface AlvoConjuntoSimbolos {
  planId?: Id;
  sectionViewId?: Id;
  sectionPlano?: { a: { x: number; y: number }; b: { x: number; y: number } };
  conjuntoSimbolosId?: Id;
}

/** Conjunto virtual do programa: escala de papel e desenhos elétricos padrão; família sem desenho usa o próprio símbolo. */
export function conjuntoPadraoDoPrograma(): ConjuntoSimbolos {
  return { id: CONJUNTO_PADRAO_ID, nome: 'Padrão do programa', origem: 'programa', escala: 'papel', desenhos: DESENHOS_ELETRICOS_PADRAO };
}

/** Normalização por referência da lista: o render chama por componente e a lista imutável do projeto não muda. */
const CONJUNTOS_NORMALIZADOS = new WeakMap<readonly unknown[], ConjuntoSimbolos[]>();

/** Conjuntos gravados no projeto, sanitizados e sem o virtual; nunca compartilha objetos com o projeto. */
export function conjuntosDoProjeto(p: Pick<Project, 'conjuntosSimbolos'>): ConjuntoSimbolos[] {
  const bruto = p.conjuntosSimbolos;
  if (!Array.isArray(bruto)) return [];
  const guardado = CONJUNTOS_NORMALIZADOS.get(bruto);
  if (guardado !== undefined) return guardado;
  const out: ConjuntoSimbolos[] = [];
  const vistos = new Set<string>();
  for (const item of bruto) {
    const c = normalizarConjunto(item);
    if (!c || c.origem !== 'escritorio' || c.id === CONJUNTO_PADRAO_ID || vistos.has(c.id)) continue;
    vistos.add(c.id);
    out.push(c);
    if (out.length >= LIMITES_CONJUNTO_SIMBOLOS.conjuntos) break;
  }
  CONJUNTOS_NORMALIZADOS.set(bruto, out);
  return out;
}

/** Todos os conjuntos disponíveis: o do programa primeiro, depois os do projeto. */
export function catalogoDeConjuntos(p: Pick<Project, 'conjuntosSimbolos'>): ConjuntoSimbolos[] {
  return [conjuntoPadraoDoPrograma(), ...conjuntosDoProjeto(p)];
}

export function conjuntoPorId(p: Pick<Project, 'conjuntosSimbolos'>, id: Id | undefined): ConjuntoSimbolos | undefined {
  if (id === undefined) return undefined;
  if (id === CONJUNTO_PADRAO_ID) return conjuntoPadraoDoPrograma();
  return conjuntosDoProjeto(p).find((c) => c.id === id);
}

/** Desenho direto do conjunto (sem fallback). */
export function desenhoDoConjunto(c: ConjuntoSimbolos | undefined, familiaId: Id): DesenhoSimbolo | undefined {
  // O conjunto já vem normalizado do projeto ou das funções do editor; não revalida a cada componente desenhado.
  return c?.desenhos?.[familiaId];
}

/** Chave de desenho da família, com a variante quando houver. */
export function chaveDeDesenho(familiaId: Id, variante?: string): Id {
  return variante === undefined || variante === '' ? familiaId : `${familiaId}#${variante}`;
}

/**
 * Variantes de desenho por TIPO de peça (aditivo, sem bump de schema): o sufixo da chave vem do id do tipo quando ele
 * tem símbolo próprio no conjunto. Tipos sem entrada aqui continuam usando o desenho base da família.
 */
const VARIANTE_POR_TIPO: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  fam_interruptor_simples: { duplo: 'duplo', triplo: 'triplo' },
  fam_interruptor_paralelo: { intermediario: 'intermediario' },
  fam_inc_suporte_extintor: { parede: 'parede', piso: 'piso' },
};

/** Variante de desenho pelo id do tipo da peça; `undefined` para o tipo base ou tipo sem variante própria. */
export function varianteDeTipo(familiaId: Id, tipoId: string | null | undefined): string | undefined {
  if (tipoId === null || tipoId === undefined) return undefined;
  return VARIANTE_POR_TIPO[familiaId]?.[tipoId];
}

/**
 * Procura o desenho na cadeia de fallback, sem repetir conjunto. Dentro de cada conjunto a chave `familiaId#variante`
 * é consultada antes de `familiaId`. Devolve `undefined` = usar o símbolo da família.
 */
const INDICE_VINCULOS = new WeakMap<Record<Id, DesenhoSimbolo>, Map<string, DesenhoSimbolo>>();

function desenhoVinculado(c: ConjuntoSimbolos, familiaId: Id, variante?: string): DesenhoSimbolo | undefined {
  const desenhos = c.desenhos;
  let mapa = INDICE_VINCULOS.get(desenhos);
  if (!mapa) {
    mapa = new Map();
    for (const d of Object.values(desenhos)) {
      for (const v of d.vinculos ?? []) {
        const chave = `${v.familiaId}#${v.tipoId ?? ''}`;
        if (!mapa.has(chave)) mapa.set(chave, d);
        if (v.tipoId === undefined && !mapa.has(`${v.familiaId}#`)) mapa.set(`${v.familiaId}#`, d);
      }
    }
    INDICE_VINCULOS.set(desenhos, mapa);
  }
  if (variante !== undefined && variante !== '') {
    const exato = mapa.get(`${familiaId}#${variante}`);
    if (exato) return exato;
  }
  return mapa.get(`${familiaId}#`);
}

export function desenhoDaFamilia(p: Pick<Project, 'conjuntosSimbolos'>, conjuntoId: Id | undefined, familiaId: Id, variante?: string): DesenhoSimbolo | undefined {
  const vistos = new Set<Id>();
  let id = conjuntoId ?? CONJUNTO_PADRAO_ID;
  for (let passo = 0; passo < LIMITES_CONJUNTO_SIMBOLOS.conjuntos + 1; passo++) {
    if (vistos.has(id)) return undefined;
    vistos.add(id);
    const c = conjuntoPorId(p, id);
    if (!c) return undefined;
    const d = (variante === undefined || variante === '' ? undefined : desenhoDoConjunto(c, chaveDeDesenho(familiaId, variante)))
      ?? desenhoDoConjunto(c, familiaId)
      ?? desenhoVinculado(c, familiaId, variante);
    if (d) return d;
    if (c.origem === 'programa') return undefined;
    id = c.fallbackId === undefined || c.fallbackId === '' ? CONJUNTO_PADRAO_ID : c.fallbackId;
  }
  return undefined;
}

/** Vista de corte/elevação cuja linha coincide com o plano do corte (tolerância em metros). */
export function secaoDoPlano(
  p: Pick<Project, 'views'>,
  plano: { a: { x: number; y: number }; b: { x: number; y: number } } | undefined,
): SectionView | undefined {
  if (!plano) return undefined;
  const igual = (q: { x: number; y: number }, r: { x: number; y: number }): boolean => Math.abs(q.x - r.x) <= 1e-6 && Math.abs(q.y - r.y) <= 1e-6;
  return p.views.find((v) => (igual(v.a, plano.a) && igual(v.b, plano.b)) || (igual(v.a, plano.b) && igual(v.b, plano.a)));
}

/**
 * Conjunto ativo: a escolha explícita vence; depois a vista (planta adicional, corte/elevação); depois o projeto; por
 * último o padrão do programa. Id gravado que não existe cai no próximo nível, nunca quebra.
 */
export function conjuntoSimbolosAtivo(p: Project, alvo: AlvoConjuntoSimbolos = {}): ConjuntoSimbolos {
  const candidatos: Array<Id | undefined> = [alvo.conjuntoSimbolosId, alvo.planId ? p.planViews?.find((v) => v.id === alvo.planId)?.conjuntoSimbolosId : undefined,
    alvo.sectionViewId ? p.views.find((v) => v.id === alvo.sectionViewId)?.conjuntoSimbolosId : undefined,
    secaoDoPlano(p, alvo.sectionPlano)?.conjuntoSimbolosId, p.settings.conjuntoSimbolosId];
  for (const id of candidatos) {
    const c = conjuntoPorId(p, id);
    if (c) return c;
  }
  return conjuntoPadraoDoPrograma();
}

/** Escala do conjunto ativo (`papel` = medidas fixas na prancha). */
export function escalaDoConjunto(c: ConjuntoSimbolos): EscalaSimboloConjunto {
  return c.escala === 'papel' ? 'papel' : 'modelo';
}

const VISTAS: readonly VistaSimbolo[] = ['planta', 'corte', 'elevacao'];
const PLANOS: readonly PlanoSimbolo[] = ['xy', 'xz', 'yz'];
const ANCHORAS: readonly AncoraDesenhoSimbolo[] = ['fundo-centro', 'centro'];

/** Normaliza um desenho; `null` = inválido. `familiaId` só completa nome/id ausentes. */
export function normalizarDesenho(bruto: unknown, familiaId: Id): DesenhoSimbolo | null {
  if (bruto === null || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const d = bruto as Record<string, unknown>;
  if (!Array.isArray(d.primitivos) || d.primitivos.length === 0 || d.primitivos.length > LIMITES_CONJUNTO_SIMBOLOS.primitivos) return null;
  const primitivos: PrimitivoDesenhoSimbolo[] = [];
  for (const item of d.primitivos) {
    const p = normalizarPrimitivoSimbolo(item);
    if (!p) return null;
    primitivos.push(p);
  }
  const vistas = Array.isArray(d.vistas) ? d.vistas.filter((v): v is VistaSimbolo => VISTAS.includes(v as VistaSimbolo)) : [];
  if (vistas.length === 0) return null;
  const plano = PLANOS.includes(d.plano as PlanoSimbolo) ? (d.plano as PlanoSimbolo) : null;
  if (!plano) return null;
  const id = typeof d.id === 'string' && d.id.trim() !== '' ? d.id.trim() : `desenho_${familiaId}`;
  const nome = typeof d.nome === 'string' && d.nome.trim() !== '' ? d.nome.trim().slice(0, LIMITES_CONJUNTO_SIMBOLOS.nome) : id;
  const ancora = ANCHORAS.includes(d.ancora as AncoraDesenhoSimbolo) ? (d.ancora as AncoraDesenhoSimbolo) : undefined;
  const ancoras = d.ancoras === undefined ? undefined : normalizarAncorasSimbolo(d.ancoras);
  if (ancoras === null) return null;
  const vinculos = d.vinculos === undefined ? undefined : normalizarVinculos(d.vinculos);
  if (vinculos === null) return null;
  return {
    id, nome, vistas: [...new Set(vistas)], plano, primitivos,
    ...(ancora ? { ancora } : {}),
    ...(d.substituiGeometria === true ? { substituiGeometria: true } : {}),
    ...(ancoras !== undefined && Object.keys(ancoras).length > 0 ? { ancoras } : {}),
    ...(vinculos !== undefined && vinculos.length > 0 ? { vinculos } : {}),
  };
}

/** Normaliza um conjunto vindo de arquivo/projeto; `null` = inválido (entrada malformada é ignorada na leitura). */
export function normalizarConjunto(bruto: unknown): ConjuntoSimbolos | null {
  if (bruto === null || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const c = bruto as Record<string, unknown>;
  if (typeof c.id !== 'string' || c.id.trim() === '') return null;
  const id = c.id.trim();
  if (id.length > 120) return null;
  if (typeof c.nome !== 'string' || c.nome.trim() === '') return null;
  const nome = c.nome.trim().slice(0, LIMITES_CONJUNTO_SIMBOLOS.nome);
  const desenhos: Record<Id, DesenhoSimbolo> = {};
  if (c.desenhos !== undefined && (c.desenhos === null || typeof c.desenhos !== 'object' || Array.isArray(c.desenhos))) return null;
  const entradas = Object.entries((c.desenhos ?? {}) as Record<string, unknown>);
  if (entradas.length > LIMITES_CONJUNTO_SIMBOLOS.desenhos) return null;
  for (const [familiaId, desenho] of entradas) {
    if (familiaId.trim() === '') return null;
    const d = normalizarDesenho(desenho, familiaId);
    if (!d) return null;
    desenhos[familiaId] = d;
  }
  const fallbackId = typeof c.fallbackId === 'string' && c.fallbackId.trim() !== '' ? c.fallbackId.trim() : undefined;
  const regrasVariantes = c.regrasVariantes === undefined ? undefined : normalizarRegrasVariantes(c.regrasVariantes);
  if (regrasVariantes === null) return null;
  return {
    id,
    nome,
    origem: c.origem === 'programa' ? 'programa' : 'escritorio',
    ...(fallbackId ? { fallbackId } : {}),
    escala: c.escala === 'papel' ? 'papel' : 'modelo',
    desenhos,
    ...(regrasVariantes !== undefined && regrasVariantes.length > 0 ? { regrasVariantes } : {}),
  };
}

/** Conjunto novo do escritório (um passo do editor); `nome` já vem traduzido da interface. */
export function criarConjuntoSimbolos(id: Id, nome: string, escala: EscalaSimboloConjunto = 'modelo'): ConjuntoSimbolos {
  const limpo = nome.trim().slice(0, LIMITES_CONJUNTO_SIMBOLOS.nome);
  return { id, nome: limpo === '' ? id : limpo, origem: 'escritorio', escala, desenhos: {} };
}

/** Desenho de exemplo do editor: uma linha de 80 mm no plano da planta. */
export function desenhoPadrao(familiaId: Id, nome: string): DesenhoSimbolo {
  return {
    id: `desenho_${familiaId}`,
    nome: nome.trim() === '' ? familiaId : nome.trim().slice(0, LIMITES_CONJUNTO_SIMBOLOS.nome),
    vistas: ['planta'],
    plano: 'xy',
    primitivos: [{ tipo: 'linha', de: [-40, 0], ate: [40, 0] }],
  };
}

/** Devolve uma cópia do conjunto com o desenho da família trocado (ou removido com `undefined`). */
export function comDesenho(c: ConjuntoSimbolos, familiaId: Id, desenho: DesenhoSimbolo | undefined): ConjuntoSimbolos {
  const desenhos = { ...c.desenhos };
  if (desenho === undefined) delete desenhos[familiaId];
  else desenhos[familiaId] = desenho;
  return { ...c, desenhos };
}

/** Desenho com o primitivo de posição `indice` trocado; fora da faixa devolve o mesmo desenho. */
export function comPrimitivo(d: DesenhoSimbolo, indice: number, primitivo: PrimitivoDesenhoSimbolo): DesenhoSimbolo {
  if (!Number.isInteger(indice) || indice < 0 || indice >= d.primitivos.length) return d;
  const primitivos = [...d.primitivos];
  primitivos[indice] = primitivo;
  return { ...d, primitivos };
}

/** Desenho acrescentando um primitivo no fim (respeita o limite). */
export function comPrimitivoNovo(d: DesenhoSimbolo, primitivo: PrimitivoDesenhoSimbolo): DesenhoSimbolo {
  if (d.primitivos.length >= LIMITES_CONJUNTO_SIMBOLOS.primitivos) return d;
  return { ...d, primitivos: [...d.primitivos, primitivo] };
}

/** Desenho sem o primitivo de posição `indice`; o último primitivo não sai (o desenho precisa de ao menos um). */
export function semPrimitivo(d: DesenhoSimbolo, indice: number): DesenhoSimbolo {
  if (d.primitivos.length <= 1 || !Number.isInteger(indice) || indice < 0 || indice >= d.primitivos.length) return d;
  return { ...d, primitivos: d.primitivos.filter((_, k) => k !== indice) };
}

/** Primitivo de exemplo por tipo, com medidas em milímetros. */
export function primitivoPadrao(tipo: PrimitivoDesenhoSimbolo['tipo']): PrimitivoDesenhoSimbolo {
  switch (tipo) {
    case 'linha': return { tipo, de: [-40, 0], ate: [40, 0] };
    case 'polilinha': return { tipo, pontos: [[-40, -20], [0, 20], [40, -20]] };
    case 'retangulo': return { tipo, de: [-30, -20], ate: [30, 20] };
    case 'circulo': return { tipo, centro: [0, 0], raio: 30 };
    case 'arco': return { tipo, centro: [0, 0], raio: 40, deGraus: 0, ateGraus: 180 };
    case 'elipse': return { tipo, centro: [0, 0], raioX: 40, raioY: 20 };
    case 'poligono': return { tipo, pontos: [[-20, -20], [20, -20], [0, 20]] };
    case 'texto': return { tipo, posicao: [0, 0], texto: 'A', altura: 5 };
    case 'preenchimento': return { tipo, pontos: [[-20, -20], [20, -20], [0, 20]] };
    case 'hachura': return { tipo, pontos: [[-20, -20], [20, -20], [20, 20], [-20, 20]], espacamento: 4, anguloGraus: 45 };
  }
}

/** Nome padrão de um conjunto novo (a interface troca pelo texto traduzido). */
export function nomeSugeridoDeConjunto(existentes: readonly ConjuntoSimbolos[]): string {
  let n = 1;
  const nomes = new Set(existentes.map((c) => c.nome.trim()));
  while (nomes.has(`Conjunto ${n}`)) n += 1;
  return `Conjunto ${n}`;
}

export interface ArquivoConjuntoSimbolos {
  formato: typeof FORMATO_ARQUIVO_CONJUNTO;
  versao: typeof VERSAO_ARQUIVO_CONJUNTO;
  conjunto: ConjuntoSimbolos;
}

/** Texto JSON do conjunto (exportar como arquivo). O virtual do programa sai como cópia do escritório, com os desenhos. */
export function exportarConjuntoSimbolos(c: ConjuntoSimbolos): string {
  const base = normalizarConjunto(c) ?? conjuntoPadraoDoPrograma();
  const normalizado: ConjuntoSimbolos = base.origem === 'programa'
    ? { ...base, id: 'programa_exportado', origem: 'escritorio' }
    : base;
  const arquivo: ArquivoConjuntoSimbolos = { formato: FORMATO_ARQUIVO_CONJUNTO, versao: VERSAO_ARQUIVO_CONJUNTO, conjunto: normalizado };
  return `${JSON.stringify(arquivo, null, 2)}\n`;
}

export type ResultadoImportacaoConjunto =
  | { ok: true; conjunto: ConjuntoSimbolos }
  | { ok: false; erro: 'json' | 'formato' | 'versao' | 'conteudo' };

/**
 * Lê o arquivo exportado. Aceita também um conjunto "solto" (sem envelope) para arquivos feitos à mão. Id reservado
 * do programa é recusado; o restante é normalizado como na leitura do projeto.
 */
export function importarConjuntoSimbolos(texto: string): ResultadoImportacaoConjunto {
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return { ok: false, erro: 'json' };
  }
  if (bruto === null || typeof bruto !== 'object' || Array.isArray(bruto)) return { ok: false, erro: 'conteudo' };
  const obj = bruto as Record<string, unknown>;
  const temEnvelope = obj.formato !== undefined || obj.versao !== undefined || obj.conjunto !== undefined;
  if (temEnvelope) {
    if (obj.formato !== FORMATO_ARQUIVO_CONJUNTO) return { ok: false, erro: 'formato' };
    if (obj.versao !== VERSAO_ARQUIVO_CONJUNTO) return { ok: false, erro: 'versao' };
  }
  const conjunto = normalizarConjunto(temEnvelope ? obj.conjunto : obj);
  if (!conjunto || conjunto.origem === 'programa' || conjunto.id === CONJUNTO_PADRAO_ID) return { ok: false, erro: 'conteudo' };
  return { ok: true, conjunto };
}

/** Prefixos usados pela interface para não repetir id ao importar/criar. */
export function idLivreDeConjunto(base: string, usados: readonly string[]): string {
  const limpo = base.trim() === '' ? 'conjunto' : base.trim();
  const ocupados = new Set(usados);
  if (!ocupados.has(limpo)) return limpo;
  let n = 2;
  while (ocupados.has(`${limpo}_${n}`)) n += 1;
  return `${limpo}_${n}`;
}
