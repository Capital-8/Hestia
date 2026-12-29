import { LIMITES_CORPO } from '@hestia/model';
import type { Malha, MalhasDasPecas } from './malha.ts';
import type { CorpoResolvido } from './corposTipos.ts';
import { malhaVazia } from './corposMalhaApoio.ts';
import { malhaExtrusao } from './corposMalhaExtrusao.ts';
import { malhaRevolucao, posicionarPerfilRevolucao } from './corposMalhaRevolucao.ts';
import { malhaTransicao } from './corposMalhaTransicao.ts';
import { malhaVarredura } from './corposMalhaVarredura.ts';
import { malhaVarreduraMesclada } from './corposMalhaVarreduraMesclada.ts';
import { malhaSecoes } from './corposMalhaSecoes.ts';
import { malhaAletas } from './corposMalhaAletas.ts';
import { malhaImportada } from './corposMalhaImportada.ts';
import { caixasSobrepoem, subtrairMalha } from './corposCsg.ts';
import { uvProjecaoCaixa } from './uvCaixa.ts';
import { aplicarTransformacoesDoItem } from './transformacoesMalha.ts';

/*
 * Agregador das malhas dos corpos (CONTRATO.md §2.3 "Malha"): despacha as formas (extrusão, revolução, varredura,
 * varreduraMesclada, transição), aplica o quadro do corpo (`p_familia = R · p_corpo + origem`, `rotacao` em 9 números
 * por linha; as normais só giram) e separa `solidas` e `vazios`. `pecaDoTriangulo` aponta o ÍNDICE DO CORPO na lista
 * de entrada.
 *
 * Vazios (F2): qualquer corpo com `vazio: true` entra em `vazios` (fantasma no editor) E recorta via CSG (`subtrairMalha`)
 * todo sólido cuja caixa envolvente se sobrepõe ao vazio. Quando não há vazios, o caminho rápido não toca o CSG.
 *
 * Subtração (D2): `furar` lista ids de corpos de EXTRUSÃO cujo vão (furo do perfil) é subtraído deste corpo na malha;
 * aditivo ao recorte por `vazio`.
 */

export interface MalhasDosCorpos extends MalhasDasPecas {
  erros: string[];
}

/** Corpos de famílias elétricas/preventivo/quadro que aceitam a redução de detalhe de peças pequenas (a malha de móveis fica exata). */
const CORPOS_COM_DETALHE_REDUZIDO = new WeakSet<object>();

/** Marca os corpos resolvidos de uma família elegível à redução de detalhe pequeno (sem alterar os dados do corpo). */
export function marcarDetalhePequenoReduzido(corpos: readonly CorpoResolvido[]): void {
  for (const c of corpos) CORPOS_COM_DETALHE_REDUZIDO.add(c);
}

type Resultado = { ok: true; malha: Malha } | { ok: false; erro: string };

/*
 * Malha local do corpo resolvido, guardada por objeto: a resolução da família já monta a malha para medir a caixa dos corpos e o
 * desenho monta a MESMA lista logo depois; sem isto cada corpo era triangulado duas vezes. O corpo resolvido não muda depois de
 * criado; a malha guardada só é lida (`noQuadro` copia) e a chave inclui a redução de detalhe, que muda a malha.
 */
const MALHA_LOCAL_DO_CORPO = new WeakMap<object, { reduzido: boolean; resultado: Resultado }>();

function malhaDoCorpoGuardada(corpo: CorpoResolvido, reduzirPequenos: boolean): Resultado {
  const guardada = MALHA_LOCAL_DO_CORPO.get(corpo);
  if (guardada !== undefined && guardada.reduzido === reduzirPequenos) return guardada.resultado;
  const resultado = malhaDoCorpo(corpo, reduzirPequenos);
  MALHA_LOCAL_DO_CORPO.set(corpo, { reduzido: reduzirPequenos, resultado });
  return resultado;
}

function malhaDoCorpo(corpo: CorpoResolvido, reduzirPequenos: boolean): Resultado {
  const f = corpo.forma;
  switch (f.tipo) {
    case 'extrusao':
      return {
        ok: true,
        malha: malhaExtrusao(reduzirPequenos ? perfilPequenoReduzido(f.perfil) : f.perfil, f.comprimento, {
          ...(f.arredondarArestas ? { arredondar: f.arredondarArestas } : {}),
          ...(f.chanfrarArestas ? { chanfrar: f.chanfrarArestas } : {}),
          reduzirPequenos,
        }),
      };
    case 'revolucao': {
      const p = posicionarPerfilRevolucao(f.perfil, f.afastamento ?? 0, f.centradoNoEixo ?? false);
      if (!p.ok) return { ok: false, erro: p.erro };
      const segmentos = reduzirPequenos ? segmentosRevolucaoPequena(p.perfil, f.segmentos) : f.segmentos;
      return { ok: true, malha: malhaRevolucao(p.perfil, f.angulo, segmentos) };
    }
    case 'varredura':
      return { ok: true, malha: malhaVarredura(f.perfil, f.caminho) };
    case 'varreduraMesclada':
      if (f.perfilA.furos.length > 0 || f.perfilB.furos.length > 0) return { ok: false, erro: 'varredura mesclada não aceita perfil com furos' };
      return { ok: true, malha: malhaVarreduraMesclada(f.perfilA, f.perfilB, f.caminho) };
    case 'transicao':
      if (f.perfilA.furos.length > 0 || f.perfilB.furos.length > 0) return { ok: false, erro: 'transição não aceita perfil com furos' };
      return { ok: true, malha: malhaTransicao(f.perfilA, f.perfilB, f.comprimento, f.desvio) };
    case 'malha':
      return { ok: true, malha: malhaImportada(f) };
    case 'secoes':
      return { ok: true, malha: malhaSecoes(f) };
    case 'aletas':
      return { ok: true, malha: malhaAletas(f) };
  }
}



/**
 * Peças pequenas (contorno circular de até 25 mm de diâmetro) com muitos lados: reduz o anel para 8 lados. O volume e a
 * silhueta a 1 m continuam os mesmos; pinos, parafusos e nocautes deixam de gastar 12–16 lados. Perfis de porte (>= 25 mm)
 * e polígonos não circulares ficam intactos.
 */
function perfilPequenoReduzido(perfil: { externo: number[]; furos: number[][] }): { externo: number[]; furos: number[][] } {
  const n = perfil.externo.length / 2;
  if (n <= 8 || n % 2 !== 0) return perfil;
  const externo = perfil.externo;
  let rMin = Infinity;
  let rMax = 0;
  for (let i = 0; i < externo.length; i += 2) {
    const r = Math.hypot(externo[i]!, externo[i + 1]!);
    if (r < rMin) rMin = r;
    if (r > rMax) rMax = r;
  }
  if (!(rMax > 0) || rMax * 2 >= 0.025 || rMin / rMax < 0.97) return perfil;
  if (perfil.furos.some((f) => f.length !== externo.length)) return perfil;
  const alvo = 8;
  const passo = n / alvo;
  const reduzir = (plano: number[]): number[] => {
    const out: number[] = [];
    for (let k = 0; k < alvo; k++) {
      const i = Math.round(k * passo) % n;
      out.push(plano[i * 2]!, plano[i * 2 + 1]!);
    }
    return out;
  };
  const furos = perfil.furos.map((f) => {
    if (f.length !== externo.length) return f;
    let fMin = Infinity;
    let fMax = 0;
    for (let i = 0; i < f.length; i += 2) {
      const r = Math.hypot(f[i]!, f[i + 1]!);
      if (r < fMin) fMin = r;
      if (r > fMax) fMax = r;
    }
    if (!(fMax > 0) || fMin / fMax < 0.97) return f;
    return reduzir(f);
  });
  if (furos.some((f, i) => f !== perfil.furos[i] && f.length !== alvo * 2)) return perfil;
  return { ...perfil, externo: reduzir(externo), furos };
}

/** Peças de revolução pequenas (diâmetro até 80 mm) não precisam de mais de 12–16 passos: lâmpadas, pinos e roscas mantêm a forma. */
function segmentosRevolucaoPequena(perfil: { externo: number[] }, pedidos: number): number {
  let maxU = 0;
  for (let i = 0; i + 1 < perfil.externo.length; i += 2) maxU = Math.max(maxU, Math.abs(perfil.externo[i] ?? 0));
  const diametro = maxU * 2;
  if (diametro > 0 && diametro < 0.03) return Math.min(pedidos, 10);
  return pedidos;
}

/** Malha do corpo no quadro DELE (sem origem, rotação, deformadores nem cortes): a base da conversão para malha editável. */
export function malhaLocalDoCorpo(corpo: CorpoResolvido): Resultado {
  return malhaDoCorpo(corpo, CORPOS_COM_DETALHE_REDUZIDO.has(corpo));
}

function acrescentarNoQuadro(destino: Malha, m: Malha, indice: number): void {
  const base = destino.positions.length / 3;
  const pos = destino.positions;
  const nor = destino.normals;
  const mp = m.positions;
  const mn = m.normals;
  for (let i = 0; i < mp.length; i++) pos.push(mp[i]!);
  for (let i = 0; i < mn.length; i++) nor.push(mn[i]!);
  const ind = destino.indices;
  const mi = m.indices;
  for (let i = 0; i < mi.length; i++) ind.push(base + mi[i]!);
  const pdt = destino.pecaDoTriangulo;
  for (let t = 0; t < mi.length / 3; t++) pdt.push(indice);
  // UV só segue quando é consistente com os vértices; corpos sem UV recebem zeros para o atributo continuar casando.
  const uvValidos = m.uvs !== undefined && m.uvs.length === (m.positions.length / 3) * 2;
  if (uvValidos || destino.uvs !== undefined) {
    destino.uvs ??= new Array<number>(base * 2).fill(0);
    if (uvValidos) for (const u of m.uvs!) destino.uvs.push(u);
    else for (let i = 0; i < m.positions.length / 3; i++) destino.uvs.push(0, 0);
  }
}

function noQuadro(origem: Malha, corpo: CorpoResolvido): Malha {
  const r = corpo.rotacao;
  // Coeficientes da matriz do quadro, lidos uma vez (mesma ordem de operações que antes: `g(k)` por vértice).
  const g0 = r[0] ?? 1, g1 = r[1] ?? 0, g2 = r[2] ?? 0;
  const g3 = r[3] ?? 0, g4 = r[4] ?? 1, g5 = r[5] ?? 0;
  const g6 = r[6] ?? 0, g7 = r[7] ?? 0, g8 = r[8] ?? 1;
  const ox = corpo.origem[0], oy = corpo.origem[1], oz = corpo.origem[2];
  const saida = malhaVazia();
  const op = origem.positions;
  const on = origem.normals;
  const sp = saida.positions;
  const sn = saida.normals;
  for (let i = 0; i < op.length; i += 3) {
    const x = op[i]!;
    const y = op[i + 1]!;
    const z = op[i + 2]!;
    sp.push(g0 * x + g1 * y + g2 * z + ox, g3 * x + g4 * y + g5 * z + oy, g6 * x + g7 * y + g8 * z + oz);
    const nx = on[i]!;
    const ny = on[i + 1]!;
    const nz = on[i + 2]!;
    sn.push(g0 * nx + g1 * ny + g2 * nz, g3 * nx + g4 * ny + g5 * nz, g6 * nx + g7 * ny + g8 * nz);
  }
  saida.indices = origem.indices.slice();
  saida.pecaDoTriangulo = origem.pecaDoTriangulo.slice();
  if (origem.uvs !== undefined) saida.uvs = origem.uvs.slice();
  // Deformadores e cópia de matriz/espelho (0.2.9): a malha chega aqui no quadro do corpo, antes do CSG.
  aplicarTransformacoesDoItem(saida, 0, 0, corpo.transformacao, corpo.deformar);
  return saida;
}

/** Sólidos dos vãos (um por furo do perfil) de um corpo de extrusão, já no quadro da família. Outras formas: nenhum. */
function vaosDoCorpo(corpo: CorpoResolvido, reduzirPequenos: boolean): Malha[] {
  const f = corpo.forma;
  if (f.tipo !== 'extrusao') return [];
  return f.perfil.furos.map((furo) => {
    const pares: number[][] = [];
    for (let i = 0; i + 1 < furo.length; i += 2) pares.push([furo[i]!, furo[i + 1]!]);
    const externo = pares.reverse().flat();
    return noQuadro(malhaExtrusao({ externo, furos: [] }, f.comprimento, { reduzirPequenos }), corpo);
  });
}

const TETO_CACHE_CSG = 32;
const ASSINATURA_MALHA_CSG = new WeakMap<Malha, string>();
const CACHE_SUBTRAIR = new Map<string, Malha>();

function assinaturaDaMalha(m: Malha): string {
  const guardada = ASSINATURA_MALHA_CSG.get(m);
  if (guardada !== undefined) return guardada;
  // Hash FNV-1a de posições/normais/índices + tamanhos (evita reexecutar a subtração sobre malhas idênticas).
  let h = 2166136261 >>> 0;
  const misturar = (v: number): void => {
    const k = Math.round(v * 1e6) | 0;
    h ^= k;
    h = Math.imul(h, 16777619) >>> 0;
  };
  misturar(m.positions.length);
  misturar(m.normals.length);
  misturar(m.indices.length);
  for (let i = 0; i < m.positions.length; i++) misturar(m.positions[i]!);
  for (let i = 0; i < m.indices.length; i++) misturar(m.indices[i]!);
  const sig = `${h.toString(16)}:${m.positions.length}:${m.indices.length}`;
  ASSINATURA_MALHA_CSG.set(m, sig);
  return sig;
}

function subtrairMalhaGuardada(a: Malha, b: Malha): Malha {
  if (a.indices.length === 0 || b.indices.length === 0) return a;
  const chave = `${assinaturaDaMalha(a)}-${assinaturaDaMalha(b)}`;
  const hit = CACHE_SUBTRAIR.get(chave);
  if (hit) {
    CACHE_SUBTRAIR.delete(chave);
    CACHE_SUBTRAIR.set(chave, hit);
    return hit;
  }
  const r = subtrairMalha(a, b);
  CACHE_SUBTRAIR.set(chave, r);
  while (CACHE_SUBTRAIR.size > TETO_CACHE_CSG) {
    const antiga = CACHE_SUBTRAIR.keys().next().value;
    if (antiga === undefined) break;
    CACHE_SUBTRAIR.delete(antiga);
  }
  return r;
}

export function limparCacheCsgCorpos(): void {
  CACHE_SUBTRAIR.clear();
}

function cortarPor(base: Malha, cortadores: readonly Malha[]): Malha {
  let atual = base;
  for (const v of cortadores) {
    if (caixasSobrepoem(atual, v)) atual = subtrairMalhaGuardada(atual, v);
  }
  return atual;
}

/** Extrai submalha de triângulos pertencentes ao `indice` informado. */
function submalhaPorIndice(m: Malha, indice: number): Malha {
  const s = malhaVazia();
  for (let t = 0; t < m.pecaDoTriangulo.length; t++) {
    if (m.pecaDoTriangulo[t] !== indice) continue;
    const base = s.positions.length / 3;
    for (let k = 0; k < 3; k++) {
      const vi = m.indices[t * 3 + k]!;
      s.positions.push(m.positions[vi * 3]!, m.positions[vi * 3 + 1]!, m.positions[vi * 3 + 2]!);
      s.normals.push(m.normals[vi * 3]!, m.normals[vi * 3 + 1]!, m.normals[vi * 3 + 2]!);
      if (m.uvs !== undefined) (s.uvs ??= []).push(m.uvs[vi * 2] ?? 0, m.uvs[vi * 2 + 1] ?? 0);
    }
    s.indices.push(base, base + 1, base + 2);
    s.pecaDoTriangulo.push(indice);
    if (m.faceDoTriangulo !== undefined) (s.faceDoTriangulo ??= []).push(m.faceDoTriangulo[t]!);
  }
  return s;
}

/** Recorta uma malha composta de peças (em coordenadas locais da família) pelos corpos vazios; preserva `pecaDoTriangulo`. */
export function recortarMalhaPorVazios(solidas: Malha, corpos: readonly CorpoResolvido[], reduzirPequenos?: boolean): Malha {
  const vazios = corpos.filter((c) => c.vazio && c.vazioHospedeiro !== true);
  if (vazios.length === 0 || solidas.indices.length === 0) return solidas;
  const cortadores: Malha[] = [];
  for (const v of vazios) {
    const reduzir = reduzirPequenos === true || (reduzirPequenos !== false && CORPOS_COM_DETALHE_REDUZIDO.has(v));
    const r = malhaDoCorpo(v, reduzir);
    if (r.ok && r.malha.indices.length > 0) cortadores.push(noQuadro(r.malha, v));
  }
  if (cortadores.length === 0) return solidas;
  const indices = [...new Set(solidas.pecaDoTriangulo)];
  const saida = malhaVazia();
  for (const idx of indices) {
    const peca = submalhaPorIndice(solidas, idx);
    acrescentarNoQuadro(saida, cortarPor(peca, cortadores), idx);
  }
  return saida;
}

export interface OpcoesMalhaDosCorpos {
  /**
   * Só monta as malhas sólidas, sem o CSG de `vazio`/`furar`. Serve à caixa envolvente e às prévias grossas: um vazio ou
   * furo interno não muda os extremos do sólido, e o recorte é a parte cara (dezenas de ms por família realista). O
   * desenho fino continua usando o padrão (com corte).
   */
  semCortes?: boolean;
  /** Reduz o detalhe de peças pequenas (uso elétrico/preventivo/quadro); ausente segue a marca do corpo resolvido. */
  reduzirPequenos?: boolean;
}

export function malhaDosCorpos(corpos: CorpoResolvido[], opcoes: OpcoesMalhaDosCorpos = {}): MalhasDosCorpos {
  const solidas = malhaVazia();
  const vazios = malhaVazia();
  const erros: string[] = [];
  const itens: Array<{ corpo: CorpoResolvido; indice: number; quadro: Malha }> = [];
  const cortadores: Malha[] = [];
  const semCortes = opcoes.semCortes === true;
  const reduzirDe = (corpo: CorpoResolvido): boolean =>
    opcoes.reduzirPequenos === true || (opcoes.reduzirPequenos !== false && CORPOS_COM_DETALHE_REDUZIDO.has(corpo));

  corpos.forEach((corpo, indice) => {
    const r = malhaDoCorpoGuardada(corpo, reduzirDe(corpo));
    if (!r.ok) {
      erros.push(`corpos[${corpo.id}]: ${r.erro}`);
      return;
    }
    const triangulos = r.malha.indices.length / 3;
    if (triangulos > LIMITES_CORPO.triangulosPorCorpo) {
      erros.push(`corpos[${corpo.id}]: ${triangulos} triângulos passam do limite de ${LIMITES_CORPO.triangulosPorCorpo}`);
      return;
    }
    // Malha editável: UV de caixa no quadro do corpo (em metros), presa à peça e não ao mundo; vale para materiais em `uv-da-malha`.
    if (corpo.forma.tipo === 'malha' && (corpo.forma.normaisProntas === true || corpo.forma.uvCaixa === true) && r.malha.uvs === undefined) {
      r.malha.uvs = uvProjecaoCaixa(r.malha.positions, r.malha.normals);
    }
    const quadro = noQuadro(r.malha, corpo);
    if (corpo.vazioHospedeiro === true) {
      acrescentarNoQuadro(vazios, quadro, indice);
      return;
    }
    if (corpo.vazio) {
      acrescentarNoQuadro(vazios, quadro, indice);
      if (!semCortes && quadro.indices.length > 0) cortadores.push(quadro);
      return;
    }
    itens.push({ corpo, indice, quadro });
  });

  for (const { corpo, indice, quadro } of itens) {
    let atual = quadro;
    if (!semCortes) {
      for (const id of corpo.furar ?? []) {
        const alvo = corpos.find((c) => c.id === id && c !== corpo);
        for (const vao of alvo ? vaosDoCorpo(alvo, reduzirDe(alvo)) : []) atual = subtrairMalha(atual, vao);
      }
      if (cortadores.length > 0) atual = cortarPor(atual, cortadores);
    }
    acrescentarNoQuadro(solidas, atual, indice);
  }
  return { solidas, vazios, erros };
}
