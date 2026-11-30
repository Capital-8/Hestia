import { validarFamilia, type Familia, type Vao } from '@hestia/model';
import { diagnosticoDeGeometria, type ProblemaGeometria } from './alertaGeometria.ts';
import type { PecaResolvida } from './pecas.ts';

/*
 * CONFERÊNCIA AUTOMÁTICA DO MÓVEL (E6), pura e sem interface: junta num só lugar o que pode dar errado no móvel e
 * devolve uma lista clicável. Cada achado aponta a peça (ou o espaço/parte da fachada) para a tela selecionar e destacar.
 *
 * Tipos:
 * - fora_do_contorno / atravessa: geometria (reaproveita `diagnosticoDeGeometria`, com a folga própria de portas,
 *   frentes, tampo e laterais de acabamento);
 * - porta_cobre_gaveta: uma porta ocupa o mesmo plano de uma frente de gaveta (o móvel teria duas frentes no mesmo lugar);
 * - gaveta_colide: a caixa de uma gaveta atravessa outra peça que não é gaveta;
 * - gaveta_sem_espaco: a caixa compilada ficou sem altura ou sem profundidade (o espaço não comporta a gaveta);
 * - gaveta_medida: a frente da gaveta saiu da faixa usual de 264 a 1200 mm (aviso, não erro);
 * - porta_bate: a folha de giro, ao abrir 90°, encontra outra folha ou uma peça que avança à frente do corpo
 *   (lateral de acabamento com avanço, tampo com avanço);
 * - medida_invalida: problemas de `validarFamilia` e erros da resolução (medidas, fórmulas, referências).
 *
 * Tudo em milímetros; a resolução entrega metros e a conversão acontece aqui. As caixas são alinhadas aos eixos
 * (x = largura, y = profundidade, z = altura), com a frente em y = 0 e o fundo em y = P. A tolerância de 1 mm absorve
 * arredondamento.
 */

export type TipoAchadoConferencia =
  | 'fora_do_contorno'
  | 'atravessa'
  | 'porta_bate'
  | 'gaveta_sem_espaco'
  | 'gaveta_colide'
  | 'gaveta_medida'
  | 'porta_cobre_gaveta'
  | 'medida_invalida';

export interface AchadoConferencia {
  /** Id estável do achado (tipo + peças), para a lista do React. */
  id: string;
  tipo: TipoAchadoConferencia;
  gravidade: 'erro' | 'aviso';
  /** Peças envolvidas, no id canônico da resolução (`cx_x` ou `cx_x#2` quando repetida). */
  pecas: string[];
  /** Índices em `pecas` da resolução (para destaque por índice no 3D, quando o consumidor quiser). */
  indices: number[];
  /** Peça a selecionar ao clicar (id base, sem o `#indice`). */
  pecaId?: string;
  /** Espaço a selecionar ao clicar, quando o achado é de um espaço. */
  vaoId?: string;
  /** Parte da fachada a selecionar ao clicar (id da frente ou da célula aberta). */
  parteId?: string;
  /** Medida do problema (mm): excesso, sobreposição ou largura fora da faixa. */
  mm?: number;
  /** Texto já pronto do validador/resolução (só em `medida_invalida`). */
  detalhe?: string;
}

export interface ResultadoConferencia {
  achados: AchadoConferencia[];
  contagem: Record<TipoAchadoConferencia, number>;
  total: number;
  /** Todos os índices de peça com achado, sem repetição e em ordem. */
  indices: number[];
  /** Quantas peças foram conferidas (para o texto "sem problemas: N peças"). */
  pecasConferidas: number;
  /** Nome de cada peça pelo id canônico (para os textos da tela). */
  nomes: Record<string, string>;
}

export interface EntradaConferencia {
  familia: Familia;
  pecas: readonly PecaResolvida[];
  env: Readonly<Record<string, unknown>>;
  /** Erros da resolução corrente (`resolucao.erros`); opcional. */
  errosResolucao?: readonly { onde: string; mensagem: string }[];
}

/** Tolerância (mm) dos contatos: encostar não é bater/atravessar. */
export const TOLERANCIA_CONFERENCIA_MM = 1;
/** Menor e maior largura usual de frente de gaveta (mm). */
export const LARGURA_GAVETA_MIN_MM = 264;
export const LARGURA_GAVETA_MAX_MM = 1200;
/** Caixa de gaveta abaixo disto não tem espaço útil (mm): a compilação já reserva 40 mm de frente. */
export const ALTURA_MINIMA_CAIXA_GAVETA_MM = 40;
export const PROFUNDIDADE_MINIMA_CAIXA_GAVETA_MM = 100;
/** Passo (graus) do giro simulado da porta. */
const PASSO_GIRO_GRAUS = 2;
/** Abertura máxima conferida (graus): 90° já mostra a folha para fora do móvel. */
const GIRO_MAXIMO_GRAUS = 90;

const TIPOS: readonly TipoAchadoConferencia[] = [
  'fora_do_contorno',
  'atravessa',
  'porta_bate',
  'gaveta_sem_espaco',
  'gaveta_colide',
  'gaveta_medida',
  'porta_cobre_gaveta',
  'medida_invalida',
];

/** Mesma limpeza de id usada pela compilação da caixaria (`limparId`), para casar o id da peça com o da frente/vão. */
function limparId(id: string): string {
  const limpo = id.replace(/[^A-Za-z0-9_]/g, '_');
  return limpo === '' ? 'x' : limpo;
}

const arredondar = (v: number): number => {
  const r = Math.round(v * 10) / 10;
  return r === 0 ? 0 : r;
};

const chaveDaPeca = (p: PecaResolvida): string => (p.indice > 1 ? `${p.id}#${p.indice}` : p.id);
const idBase = (id: string): string => id.split('#')[0]!;

/** Índices das peças (na resolução) a partir dos ids canônicos, sem os que não existem. */
const indicesDe = (mapa: ReadonlyMap<string, number>, ids: readonly string[]): number[] =>
  ids.map((id) => mapa.get(id)).filter((i): i is number => i !== undefined);

const ehPorta = (p: PecaResolvida): boolean => p.papel === 'porta';
const ehFrenteGaveta = (p: PecaResolvida): boolean => p.papel === 'frente_gaveta';
const ehCaixaGaveta = (p: PecaResolvida): boolean => /^cx_gav_(latE|latD|tras|fundo)_/.test(p.id);

/** Chave de um par de peças, sem ordem: usada para não repetir o mesmo problema em dois tipos. */
const chaveDoPar = (a: string, b: string): string => [a, b].sort().join('|');

// ───────────────────────── giro da porta ─────────────────────────

type Lado = 'esquerda' | 'direita';
type Ponto = { x: number; y: number };

interface FolhaGiro {
  id: string;
  lado: Lado;
  /** Canto mínimo e máximo da folha (mm). */
  min: [number, number, number];
  max: [number, number, number];
}

/** Folhas de giro da família, com o lado da dobradiça que a compilação usa. */
function folhasDeGiro(familia: Familia, pecas: readonly PecaResolvida[]): FolhaGiro[] {
  const saida: FolhaGiro[] = [];

  const adicionar = (base: string, grupo: string, lados: readonly Lado[]): void => {
    const achadas = pecas
      .filter((p) => ehPorta(p) && p.grupo === grupo && (p.id === base || p.id.startsWith(`${base}_`)))
      .sort((a, b) => a.origem[0] - b.origem[0]);
    achadas.forEach((p, k) => {
      const lado = lados[k];
      if (lado === undefined) return;
      saida.push({
        id: chaveDaPeca(p),
        lado,
        min: [p.origem[0] * 1000, p.origem[1] * 1000, p.origem[2] * 1000],
        max: [(p.origem[0] + p.extensao[0]) * 1000, (p.origem[1] + p.extensao[1]) * 1000, (p.origem[2] + p.extensao[2]) * 1000],
      });
    });
  };

  // Fachada (frentes por área): a mesma regra da compilação em `caixariaFrentesCompilar.ts`.
  for (const frente of familia.caixaria?.frentes?.frentes ?? []) {
    if (frente.tipo !== 'porta' || frente.correr === true) continue;
    const folhas = frente.folhas ?? 1;
    const lados: Lado[] = folhas <= 1
      ? [frente.abre === 'direita' ? 'direita' : 'esquerda']
      : Array.from({ length: folhas }, (_, k) => (folhas === 2 ? (k === 0 ? 'esquerda' : 'direita') : k < folhas / 2 ? 'esquerda' : 'direita'));
    adicionar(`cx_frente_${limparId(frente.id)}`, frente.area.id, lados);
  }

  // Portas por espaço (sistema antigo): a mesma regra de `caixariaPreenchimentos.ts`.
  const visitar = (vao: Vao): void => {
    const p = vao.preenchimento;
    if (p?.tipo === 'porta' && (p.estilo === 'giro_1' || p.estilo === 'giro_2' || p.estilo === 'giro_n')) {
      const lados: Lado[] = p.estilo === 'giro_1'
        ? [p.dobradicaLado === 'direita' ? 'direita' : 'esquerda']
        : p.estilo === 'giro_2'
          ? ['esquerda', 'direita']
          : (() => {
              const n = Math.max(2, Math.min(12, Math.round(p.folhas ?? 2)));
              return Array.from({ length: n }, (_, k): Lado => (k < n / 2 ? 'esquerda' : 'direita'));
            })();
      adicionar(`cx_porta_${limparId(vao.id)}`, vao.id, lados);
    }
    for (const filho of vao.filhos ?? []) visitar(filho);
  };
  if (familia.caixaria !== undefined) visitar(familia.caixaria.raiz);

  // Uma folha só pode aparecer uma vez (frente e vão com ids vizinhos não devem duplicar).
  const vistos = new Set<string>();
  return saida.filter((f) => (vistos.has(f.id) ? false : (vistos.add(f.id), true)));
}

/**
 * Contorno da folha no plano (x, y) para a abertura `graus`. A dobradiça é o eixo vertical no canto da FRENTE do lado
 * da dobradiça (é onde fica o copo da dobradiça): a folha gira para fora (y diminui), como numa porta de armário.
 */
function poligonoDaFolha(f: FolhaGiro, graus: number): Ponto[] {
  const rad = (graus * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const w = f.max[0] - f.min[0];
  const t = f.max[1] - f.min[1];
  const sinal = f.lado === 'esquerda' ? 1 : -1;
  const xh = f.lado === 'esquerda' ? f.min[0] : f.max[0];
  const frente = f.min[1];
  const pontos: Ponto[] = [];
  for (const u of [0, w]) {
    for (const b of [0, t]) {
      pontos.push({ x: xh + sinal * (u * cos + b * sin), y: frente - u * sin + b * cos });
    }
  }
  return pontos;
}

function eixosDoPoligono(p: readonly Ponto[]): Ponto[] {
  const eixos: Ponto[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    const ex = -(b.y - a.y);
    const ey = b.x - a.x;
    const norma = Math.hypot(ex, ey);
    if (norma > 1e-9) eixos.push({ x: ex / norma, y: ey / norma });
  }
  return eixos;
}

function intervaloNoEixo(p: readonly Ponto[], eixo: Ponto): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const ponto of p) {
    const v = ponto.x * eixo.x + ponto.y * eixo.y;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return [min, max];
}

/** Sobreposição (mm) de dois polígonos convexos; 0 quando separados ou encostados dentro da tolerância. */
function sobreposicaoDePoligonos(a: readonly Ponto[], b: readonly Ponto[], tolerancia: number): number {
  let menor = Number.POSITIVE_INFINITY;
  for (const eixo of [...eixosDoPoligono(a), ...eixosDoPoligono(b)]) {
    const [a0, a1] = intervaloNoEixo(a, eixo);
    const [b0, b1] = intervaloNoEixo(b, eixo);
    const s = Math.min(a1, b1) - Math.max(a0, b0);
    if (s <= tolerancia) return 0;
    if (s < menor) menor = s;
  }
  return Number.isFinite(menor) ? menor : 0;
}

const retangulo = (p: PecaResolvida): Ponto[] => {
  const x0 = p.origem[0] * 1000;
  const x1 = (p.origem[0] + p.extensao[0]) * 1000;
  const y0 = p.origem[1] * 1000;
  const y1 = (p.origem[1] + p.extensao[1]) * 1000;
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
};

/** Menor sobreposição entre uma folha em giro e uma peça parada (só peças que avançam à frente do corpo). */
function colisaoComPeca(folha: FolhaGiro, peca: PecaResolvida, tolerancia: number): number {
  const z = Math.min(folha.max[2], (peca.origem[2] + peca.extensao[2]) * 1000) - Math.max(folha.min[2], peca.origem[2] * 1000);
  if (z <= tolerancia) return 0;
  const alvo = retangulo(peca);
  for (let graus = 0; graus <= GIRO_MAXIMO_GRAUS; graus += PASSO_GIRO_GRAUS) {
    const s = sobreposicaoDePoligonos(poligonoDaFolha(folha, graus), alvo, tolerancia);
    if (s > 0) return s;
  }
  return 0;
}

/** Menor sobreposição entre duas folhas girando juntas (as duas abertas no mesmo ângulo). */
function colisaoEntreFolhas(a: FolhaGiro, b: FolhaGiro, tolerancia: number): number {
  const z = Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]);
  if (z <= tolerancia) return 0;
  for (let graus = 0; graus <= GIRO_MAXIMO_GRAUS; graus += PASSO_GIRO_GRAUS) {
    const s = sobreposicaoDePoligonos(poligonoDaFolha(a, graus), poligonoDaFolha(b, graus), tolerancia);
    if (s > 0) return s;
  }
  return 0;
}

// ───────────────────────── conferência ─────────────────────────

function textoDoProblema(p: ProblemaGeometria): string {
  return `${p.tipo}:${p.ids.join('|')}`;
}

/**
 * Confere a família resolvida e devolve a lista de achados, a contagem por tipo e os índices das peças para destaque.
 * Não altera nada e nunca lança com a entrada normal do editor.
 */
export function conferirFamilia(entrada: EntradaConferencia): ResultadoConferencia {
  const { familia, pecas } = entrada;
  const tolerancia = TOLERANCIA_CONFERENCIA_MM;
  const geometria = diagnosticoDeGeometria(pecas, entrada.env);

  const porChave = new Map<string, PecaResolvida>();
  const indicePorChave = new Map<string, number>();
  const nomes: Record<string, string> = { ...geometria.nomes };
  pecas.forEach((p, i) => {
    const chave = chaveDaPeca(p);
    porChave.set(chave, p);
    indicePorChave.set(chave, i);
    nomes[chave] = nomes[chave] ?? p.nome;
  });

  const achados: AchadoConferencia[] = [];
  const paresJaAchados = new Set<string>();
  const vaoDoGrupo = (grupo: string | null): string | undefined => {
    if (grupo === null || familia.caixaria === undefined) return undefined;
    const achar = (vao: Vao): boolean => vao.id === grupo || (vao.filhos ?? []).some(achar);
    return achar(familia.caixaria.raiz) ? grupo : undefined;
  };

  for (const problema of geometria.problemas) {
    const a = porChave.get(problema.ids[0]!);
    const b = problema.ids[1] === undefined ? undefined : porChave.get(problema.ids[1]!);
    let tipo: TipoAchadoConferencia = problema.tipo;
    let principal: PecaResolvida | undefined = a;
    if (problema.tipo === 'atravessa' && a !== undefined && b !== undefined) {
      const porta = ehPorta(a) ? a : ehPorta(b) ? b : undefined;
      const gaveta = ehFrenteGaveta(a) ? a : ehFrenteGaveta(b) ? b : undefined;
      if (porta !== undefined && gaveta !== undefined) {
        tipo = 'porta_cobre_gaveta';
        principal = porta;
      } else if ((ehCaixaGaveta(a) || ehCaixaGaveta(b)) && !(ehCaixaGaveta(a) && ehCaixaGaveta(b))) {
        tipo = 'gaveta_colide';
        principal = ehCaixaGaveta(a) ? a : b;
      }
      paresJaAchados.add(chaveDoPar(problema.ids[0]!, problema.ids[1]!));
    }
    const ids = problema.ids;
    achados.push({
      id: textoDoProblema(problema),
      tipo,
      gravidade: 'aviso',
      pecas: ids,
      indices: indicesDe(indicePorChave, ids),
      ...(principal === undefined ? {} : { pecaId: principal.id }),
      ...(tipo === 'gaveta_colide' && principal?.grupo ? { vaoId: vaoDoGrupo(principal.grupo) } : {}),
      mm: problema.mm,
    });
  }

  // Gavetas: a caixa compilada e a largura da frente. As peças de uma gaveta compartilham o sufixo do id
  // (`cx_gav_latE_<sufixo>` ↔ `cx_gav_frente_<sufixo>`); `indice` separa as gavetas repetidas.
  const grupos = new Map<string, { frente?: PecaResolvida; lateral?: PecaResolvida }>();
  for (const p of pecas) {
    const m = /^cx_gav_(latE|latD|tras|fundo|frente)_(.+)$/.exec(p.id);
    if (m === null) continue;
    const chave = `${m[2]!}|${p.indice}`;
    const grupo = grupos.get(chave) ?? {};
    if (m[1] === 'frente') grupo.frente ??= p;
    if (m[1] === 'latE' || m[1] === 'latD') grupo.lateral ??= p;
    grupos.set(chave, grupo);
  }
  for (const [chave, grupo] of grupos) {
    const frente = grupo.frente;
    if (frente === undefined) continue;
    const chaveFrente = chaveDaPeca(frente);
    const largura = arredondar(frente.extensao[0] * 1000);
    if (largura > 0 && (largura < LARGURA_GAVETA_MIN_MM || largura > LARGURA_GAVETA_MAX_MM)) {
      achados.push({
        id: `gaveta_medida:${chave}`,
        tipo: 'gaveta_medida',
        gravidade: 'aviso',
        pecas: [chaveFrente],
        indices: indicesDe(indicePorChave, [chaveFrente]),
        pecaId: frente.id,
        mm: largura,
      });
    }
    const lateral = grupo.lateral;
    if (lateral === undefined) continue;
    const altura = arredondar(lateral.extensao[2] * 1000);
    const profundidade = arredondar(lateral.extensao[1] * 1000);
    if (altura < ALTURA_MINIMA_CAIXA_GAVETA_MM || profundidade < PROFUNDIDADE_MINIMA_CAIXA_GAVETA_MM) {
      const chaveLateral = chaveDaPeca(lateral);
      achados.push({
        id: `gaveta_sem_espaco:${chave}`,
        tipo: 'gaveta_sem_espaco',
        gravidade: 'aviso',
        pecas: [chaveFrente, chaveLateral],
        indices: indicesDe(indicePorChave, [chaveFrente, chaveLateral]),
        pecaId: frente.id,
        ...(frente.grupo === null ? {} : { vaoId: vaoDoGrupo(frente.grupo) }),
        mm: arredondar(Math.min(altura, profundidade)),
      });
    }
  }

  // Caixa que nem chegou a resolver (dimensão ≤ 0): o erro da resolução da peça `cx_gav_*` vira "gaveta sem espaço",
  // com a frente como alvo do clique, e não uma "medida inválida" genérica. Um achado por gaveta (sufixo).
  const errosDeCaixa = new Set<string>();
  const frenteDoSufixo = (sufixo: string): PecaResolvida | undefined =>
    pecas.find((p) => p.papel === 'frente_gaveta' && p.id === `cx_gav_frente_${sufixo}`)
    ?? pecas.find((p) => p.papel === 'frente_gaveta' && p.id.startsWith(`cx_gav_frente_${sufixo}_`));
  for (const erro of entrada.errosResolucao ?? []) {
    const m = /^peca:(cx_gav_(?:latE|latD|tras|fundo|frente)_(.+))\.dimensao$/.exec(erro.onde);
    if (m === null) continue;
    errosDeCaixa.add(`${erro.onde}|${erro.mensagem}`);
    const sufixo = m[2]!;
    const chaveAchado = `gaveta_sem_espaco:${sufixo}`;
    if (achados.some((a) => a.tipo === 'gaveta_sem_espaco' && a.id.startsWith(chaveAchado))) continue;
    const frente = frenteDoSufixo(sufixo);
    const chaveFrente = frente === undefined ? undefined : chaveDaPeca(frente);
    achados.push({
      id: chaveAchado,
      tipo: 'gaveta_sem_espaco',
      gravidade: 'aviso',
      pecas: chaveFrente === undefined ? [m[1]!] : [chaveFrente, m[1]!],
      indices: chaveFrente === undefined ? [] : indicesDe(indicePorChave, [chaveFrente]),
      pecaId: frente?.id ?? m[1]!,
      ...(frente?.grupo ? { vaoId: vaoDoGrupo(frente.grupo) } : {}),
      mm: 0,
    });
  }

  // Giro: a folha aberta bate em outra folha ou numa peça que avança à frente do corpo (lateral de acabamento com
  // avanço, tampo com avanço). Peças que encostam no plano da frente não entram; pares já acusados pela geometria
  // (portas sobrepostas no mesmo lugar, por exemplo) não são repetidos.
  const folhas = folhasDeGiro(familia, pecas);
  if (folhas.length > 0) {
    const idsDeFolhas = new Set(folhas.map((f) => f.id));
    for (const folha of folhas) {
      for (const peca of pecas) {
        if (peca.vazio || idsDeFolhas.has(chaveDaPeca(peca))) continue;
        // Ferragens de superfície/folga (puxador acompanha a porta/gaveta; corrediça fica no interior).
        if (peca.id.startsWith('cx_pux_') || peca.id.startsWith('cx_cor_')) continue;
        // Frente de gaveta tem o seu próprio achado (porta cobre gaveta). Porta de correr/basculante não gira: entra
        // como peça parada, porque pode estar no caminho da folha de giro.
        if (ehFrenteGaveta(peca)) continue;
        if (peca.origem[1] * 1000 >= -tolerancia) continue; // só peças que avançam à frente do corpo
        if (paresJaAchados.has(chaveDoPar(folha.id, chaveDaPeca(peca)))) continue;
        const s = colisaoComPeca(folha, peca, tolerancia);
        if (s <= 0) continue;
        achados.push({
          id: `porta_bate:${folha.id}|${chaveDaPeca(peca)}`,
          tipo: 'porta_bate',
          gravidade: 'aviso',
          pecas: [folha.id, chaveDaPeca(peca)],
          indices: indicesDe(indicePorChave, [folha.id, chaveDaPeca(peca)]),
          pecaId: idBase(folha.id),
          mm: arredondar(s),
        });
      }
    }
    for (let i = 0; i < folhas.length; i++) {
      for (let j = i + 1; j < folhas.length; j++) {
        const a = folhas[i]!;
        const b = folhas[j]!;
        if (paresJaAchados.has(chaveDoPar(a.id, b.id))) continue;
        const s = colisaoEntreFolhas(a, b, tolerancia);
        if (s <= 0) continue;
        achados.push({
          id: `porta_bate:${a.id}|${b.id}`,
          tipo: 'porta_bate',
          gravidade: 'aviso',
          pecas: [a.id, b.id],
          indices: indicesDe(indicePorChave, [a.id, b.id]),
          pecaId: idBase(a.id),
          mm: arredondar(s),
        });
      }
    }
  }

  // Medidas inválidas: validador estrutural + erros da resolução corrente.
  const jaInvalidos = new Set<string>();
  const adicionarInvalido = (nivel: 'erro' | 'aviso', onde: string, mensagem: string): void => {
    const chave = `${onde}|${mensagem}`;
    if (jaInvalidos.has(chave)) return;
    jaInvalidos.add(chave);
    const m = /^peca:([^.]+)/.exec(onde);
    const pecaId = m?.[1];
    const chavePeca = pecaId === undefined ? undefined : [...porChave.keys()].find((k) => idBase(k) === pecaId);
    achados.push({
      id: `medida_invalida:${chave}`,
      tipo: 'medida_invalida',
      gravidade: nivel,
      pecas: chavePeca === undefined ? [] : [chavePeca],
      indices: chavePeca === undefined ? [] : indicesDe(indicePorChave, [chavePeca]),
      ...(pecaId === undefined ? {} : { pecaId }),
      detalhe: `${onde}: ${mensagem}`,
    });
  };
  for (const problema of validarFamilia(familia)) adicionarInvalido(problema.nivel, problema.onde, problema.mensagem);
  for (const erro of entrada.errosResolucao ?? []) {
    if (errosDeCaixa.has(`${erro.onde}|${erro.mensagem}`)) continue;
    adicionarInvalido('erro', erro.onde, erro.mensagem);
  }

  // Contagem e ordem: erros primeiro, depois a ordem dos tipos e o id das peças.
  const contagem: Record<TipoAchadoConferencia, number> = {
    fora_do_contorno: 0,
    atravessa: 0,
    porta_bate: 0,
    gaveta_sem_espaco: 0,
    gaveta_colide: 0,
    gaveta_medida: 0,
    porta_cobre_gaveta: 0,
    medida_invalida: 0,
  };
  const ordemTipo = new Map(TIPOS.map((t, i) => [t, i] as const));
  achados.sort((a, b) =>
    (a.gravidade === b.gravidade ? 0 : a.gravidade === 'erro' ? -1 : 1)
    || (ordemTipo.get(a.tipo)! - ordemTipo.get(b.tipo)!)
    || (a.pecas[0] ?? '').localeCompare(b.pecas[0] ?? ''));
  for (const a of achados) contagem[a.tipo] += 1;
  const indices = [...new Set(achados.flatMap((a) => a.indices))].sort((a, b) => a - b);
  return { achados, contagem, total: achados.length, indices, pecasConferidas: pecas.length, nomes };
}
