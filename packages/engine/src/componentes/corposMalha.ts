import { LIMITES_CORPO } from '@hestia/model';
import type { Malha, MalhasDasPecas } from './malha.ts';
import type { CorpoResolvido } from './corposTipos.ts';
import { malhaVazia } from './corposMalhaApoio.ts';
import { malhaExtrusao } from './corposMalhaExtrusao.ts';
import { malhaRevolucao, posicionarPerfilRevolucao } from './corposMalhaRevolucao.ts';
import { malhaTransicao } from './corposMalhaTransicao.ts';
import { malhaVarredura } from './corposMalhaVarredura.ts';
import { malhaVarreduraMesclada } from './corposMalhaVarreduraMesclada.ts';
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

type Resultado = { ok: true; malha: Malha } | { ok: false; erro: string };

function malhaDoCorpo(corpo: CorpoResolvido): Resultado {
  const f = corpo.forma;
  switch (f.tipo) {
    case 'extrusao':
      return {
        ok: true,
        malha: malhaExtrusao(f.perfil, f.comprimento, {
          ...(f.arredondarArestas ? { arredondar: f.arredondarArestas } : {}),
          ...(f.chanfrarArestas ? { chanfrar: f.chanfrarArestas } : {}),
        }),
      };
    case 'revolucao': {
      const p = posicionarPerfilRevolucao(f.perfil, f.afastamento ?? 0, f.centradoNoEixo ?? false);
      if (!p.ok) return { ok: false, erro: p.erro };
      return { ok: true, malha: malhaRevolucao(p.perfil, f.angulo, f.segmentos) };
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
  }
}

/** Malha do corpo no quadro DELE (sem origem, rotação, deformadores nem cortes): a base da conversão para malha editável. */
export function malhaLocalDoCorpo(corpo: CorpoResolvido): Resultado {
  return malhaDoCorpo(corpo);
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
function vaosDoCorpo(corpo: CorpoResolvido): Malha[] {
  const f = corpo.forma;
  if (f.tipo !== 'extrusao') return [];
  return f.perfil.furos.map((furo) => {
    const pares: number[][] = [];
    for (let i = 0; i + 1 < furo.length; i += 2) pares.push([furo[i]!, furo[i + 1]!]);
    const externo = pares.reverse().flat();
    return noQuadro(malhaExtrusao({ externo, furos: [] }, f.comprimento), corpo);
  });
}

function cortarPor(base: Malha, cortadores: readonly Malha[]): Malha {
  let atual = base;
  for (const v of cortadores) {
    if (caixasSobrepoem(atual, v)) atual = subtrairMalha(atual, v);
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
export function recortarMalhaPorVazios(solidas: Malha, corpos: readonly CorpoResolvido[]): Malha {
  const vazios = corpos.filter((c) => c.vazio && c.vazioHospedeiro !== true);
  if (vazios.length === 0 || solidas.indices.length === 0) return solidas;
  const cortadores: Malha[] = [];
  for (const v of vazios) {
    const r = malhaDoCorpo(v);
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
}

export function malhaDosCorpos(corpos: CorpoResolvido[], opcoes: OpcoesMalhaDosCorpos = {}): MalhasDosCorpos {
  const solidas = malhaVazia();
  const vazios = malhaVazia();
  const erros: string[] = [];
  const itens: Array<{ corpo: CorpoResolvido; indice: number; quadro: Malha }> = [];
  const cortadores: Malha[] = [];
  const semCortes = opcoes.semCortes === true;

  corpos.forEach((corpo, indice) => {
    const r = malhaDoCorpo(corpo);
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
    if (corpo.forma.tipo === 'malha' && corpo.forma.normaisProntas === true && r.malha.uvs === undefined) {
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
        for (const vao of alvo ? vaosDoCorpo(alvo) : []) atual = subtrairMalha(atual, vao);
      }
      if (cortadores.length > 0) atual = cortarPor(atual, cortadores);
    }
    acrescentarNoQuadro(solidas, atual, indice);
  }
  return { solidas, vazios, erros };
}
