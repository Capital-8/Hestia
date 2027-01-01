import { ehMaterialMetal, GRUPO_FERRAGENS, type Catalogo } from '@hestia/model';
import { areaFace } from './medidas.ts';
import { malhaDosCorpos } from './corposMalha.ts';
import type { CorpoResolvido } from './corposTipos.ts';
import type { FerragemResolvida, PecaResolvida, UsinagemResolvida } from './pecas.ts';
import { numeroComCasas, numeroSemZeros, paraMilimetros } from './listaPecasNumero.ts';
import { contornoDaPecaNaLista } from './listaPecasContorno.ts';

/*
 * Lista de peças de fábrica (ADR 0049 §3.3): medidas em MILÍMETROS (arredondadas a 3 casas) e áreas em m2. O texto da
 * família é em mm e as peças resolvidas em metros: converta aqui. Testes em `listaPecas.test.ts`.
 */

export type VeioNaLista = 'comprimento' | 'largura' | 'livre' | null;
export type LadoFita = 'c1' | 'c2' | 'l1' | 'l2';

/**
 * Grupos de peças que são SEMPRE ferragem e têm lista própria: puxador e corrediça (`ferragens`). Elas continuam no 3D,
 * mas não entram na lista de peças nem nos totais por chapa e espessura. Os pés (`pes`) dependem do material: metal é
 * ferragem, madeira/MDF/maciço (não metálico) é peça (ver `pecaEhFerragem`).
 */
export const GRUPOS_FERRAGEM: readonly string[] = [GRUPO_FERRAGENS];
const GRUPOS_FERRAGEM_SET: ReadonlySet<string> = new Set(GRUPOS_FERRAGEM);

/** O cabideiro da caixaria guarda o vão em `grupo` (para editar o espaço), então é reconhecido pelo id. */
const ID_CABIDEIRO = /^cx_cabideiro_/;

/** Sobra padrão (mm) de fita por aresta curva, usada quando a peça/lista não informa outra. */
export const SOBRA_FITA_CURVA_PADRAO_MM = 50;

/**
 * Materiais metálicos que a classificação central (`ehMaterialMetal`, por categoria/id) ainda não reconhece pelo id.
 * Texto normalizado (minúsculas e sem acento): cobre `mat_ferro`, `mat_latao` etc.
 */
const MATERIAL_METAL_EXTRA = /ferro|latao|zamac|titanio/;

/** `true` quando o material do pé é metálico → o pé é ferragem; madeira/MDF/maciço/desconhecido → peça. */
function materialDePeEhMetal(material: string | null): boolean {
  if (material === null || material.trim() === '') return false;
  if (ehMaterialMetal({ id: material, name: '' })) return true;
  const normalizado = material.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return MATERIAL_METAL_EXTRA.test(normalizado);
}

/**
 * Peça que sai da lista de peças e vai para a lista de ferragens: puxador/corrediça, cabideiro e pé de METAL.
 * Pé de madeira/MDF (ou qualquer material não metálico) continua peça.
 */
function pecaEhFerragem(p: PecaResolvida): boolean {
  if (GRUPOS_FERRAGEM_SET.has(p.grupo ?? '') || ID_CABIDEIRO.test(p.id)) return true;
  return p.grupo === 'pes' && materialDePeEhMetal(p.material);
}

/** Dados da peça curva (laminada/MDF flexível) na lista de produção (medidas em mm, ângulo em graus). */
export interface CurvaNaLista {
  /** Raio da linha neutra (mm). */
  raio: number;
  /** Ângulo total do arco (graus). */
  angulo: number;
  /** Desenvolvimento do arco (mm): é o comprimento de produção da peça curva. */
  arco: number;
  /** Sobra de fita por aresta curva (mm); `null` = usar a sobra padrão configurada na lista. */
  sobraFita: number | null;
}

export interface LinhaLista {
  /** Nome da primeira peça do grupo e todos os nomes distintos, na ordem em que aparecem. */
  nome: string;
  nomes: string[];
  papel: string;
  /** Quantas peças idênticas o grupo reúne. */
  quantidade: number;
  /** Maior e menor dimensão da chapa (mm); espessura (mm). */
  comprimento: number;
  largura: number;
  espessura: number;
  chapa: string | null;
  material: string | null;
  veio: VeioNaLista;
  /** Fita por lado: c1 e c2 são os lados de COMPRIMENTO, l1 e l2 os de LARGURA (id da fita ou `null`). */
  fita: Record<LadoFita, string | null>;
  /** Eixo da espessura da primeira peça do grupo: diz às telas qual borda é a frente do móvel. Ausente = não informado. */
  eixo?: PecaResolvida['eixo'];
  /** Fita nos lados do plano da própria peça (norte, sul, leste, oeste), sem a rotação da lista. */
  fitaLados?: Record<'n' | 's' | 'l' | 'o', string | null>;
  /** Usinagens por peça. */
  furos: number;
  rasgos: number;
  recortes: number;
  /** Área de UMA peça (m2), com contorno quando há. */
  area: number;
  /** Contorno real da peça em mm (pares x,y, comprimento em X e largura em Y, origem no canto mínimo); só em peças livres. */
  contorno?: number[] | null;
  /** Dados da peça curva; ausente = peça plana/maciça como antes. */
  curva?: CurvaNaLista;
  /** Ids das peças originais agrupadas (com repetição quando o id repete). */
  ids: string[];
}

interface PecaOrientada {
  comprimento: number;
  largura: number;
  espessura: number;
  fita: Record<LadoFita, string | null>;
  veio: VeioNaLista;
  /** Peça maciça (bloco): a menor das três medidas é a espessura, não o eixo da chapa. */
  macica: boolean;
}

interface UsinagemChave {
  tipo: string;
  face: string;
  u: number;
  v: number;
  diametro: number;
  largura: number;
  comprimento: number;
  profundidade: number;
}

function ladoDaFita(p: PecaResolvida, lado: 'n' | 's' | 'l' | 'o'): string | null {
  return p.fita?.[lado] ?? null;
}

function fitaDosLadosDaPeca(p: PecaResolvida): Record<'n' | 's' | 'l' | 'o', string | null> {
  return {
    n: ladoDaFita(p, 'n'),
    s: ladoDaFita(p, 's'),
    l: ladoDaFita(p, 'l'),
    o: ladoDaFita(p, 'o'),
  };
}

/**
 * Reposiciona a peça na orientação da lista: comprimento = maior dimensão, largura = menor.
 * Peça maciça (sem chapa e com o eixo da espessura maior que uma das medidas do plano, como a perna 40 × 40 × 420):
 * as três medidas entram na ordem comprimento > largura > espessura, então a espessura é o menor lado (40), nunca a altura.
 */
function orientar(p: PecaResolvida): PecaOrientada {
  const [a, b] = p.tamanho;
  const maiorNoComprimento = a >= b;
  const fita: Record<LadoFita, string | null> = maiorNoComprimento
    ? { c1: ladoDaFita(p, 's'), c2: ladoDaFita(p, 'n'), l1: ladoDaFita(p, 'o'), l2: ladoDaFita(p, 'l') }
    : { c1: ladoDaFita(p, 'o'), c2: ladoDaFita(p, 'l'), l1: ladoDaFita(p, 's'), l2: ladoDaFita(p, 'n') };
  const macica = p.chapa === null && p.espessura > Math.min(a, b);
  if (macica) {
    const ordenadas = [a, b, p.espessura].sort((x, y) => y - x);
    return {
      comprimento: paraMilimetros(ordenadas[0]!),
      largura: paraMilimetros(ordenadas[1]!),
      espessura: paraMilimetros(ordenadas[2]!),
      fita,
      veio: orientarVeio(p.veio, maiorNoComprimento),
      macica: true,
    };
  }
  return {
    comprimento: paraMilimetros(maiorNoComprimento ? a : b),
    largura: paraMilimetros(maiorNoComprimento ? b : a),
    espessura: paraMilimetros(p.espessura),
    fita,
    veio: orientarVeio(p.veio, maiorNoComprimento),
    macica: false,
  };
}

function orientarVeio(veio: PecaResolvida['veio'], maiorNoComprimento: boolean): VeioNaLista {
  if (veio === null) return null;
  if (veio === 'livre') return 'livre';
  if (veio === 'a') return maiorNoComprimento ? 'comprimento' : 'largura';
  return maiorNoComprimento ? 'largura' : 'comprimento';
}

function usinagensParaChave(usinagens: readonly UsinagemResolvida[]): UsinagemChave[] {
  return usinagens.map((u) => ({
    tipo: u.tipo,
    face: u.face,
    u: paraMilimetros(u.u),
    v: paraMilimetros(u.v),
    diametro: paraMilimetros(u.diametro),
    largura: paraMilimetros(u.largura),
    comprimento: paraMilimetros(u.comprimento),
    profundidade: paraMilimetros(u.profundidade),
  }));
}

function contarUsinagens(usinagens: readonly UsinagemResolvida[]): { furos: number; rasgos: number; recortes: number } {
  const contagem = { furos: 0, rasgos: 0, recortes: 0 };
  for (const u of usinagens) {
    if (u.tipo === 'furo') contagem.furos++;
    else if (u.tipo === 'rasgo') contagem.rasgos++;
    else contagem.recortes++;
  }
  return contagem;
}

/**
 * Corpo de forma livre (extrusão, revolução, varredura, transição, malha) como peça da lista: caixa envolvente da malha
 * resolvida, com material e as três medidas. A menor medida é a espessura e as outras duas viram comprimento e largura.
 * Corpo vazio ou sem malha válida fica de fora. Não entra no plano de chapa (`chapa` é `null`).
 */
function corpoComoPeca(corpo: CorpoResolvido): PecaResolvida | null {
  if (corpo.vazio) return null;
  const { positions } = malhaDosCorpos([corpo], { semCortes: true }).solidas;
  if (positions.length < 3) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    for (let eixo = 0; eixo < 3; eixo++) {
      const valor = positions[i + eixo]!;
      if (valor < min[eixo]!) min[eixo] = valor;
      if (valor > max[eixo]!) max[eixo] = valor;
    }
  }
  const dims: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  if (!(dims[0] > 0 && dims[1] > 0 && dims[2] > 0)) return null;
  const eixo = dims[0] <= dims[1] && dims[0] <= dims[2] ? 'x' : dims[1] <= dims[2] ? 'y' : 'z';
  const indiceDoEixo = eixo === 'x' ? 0 : eixo === 'y' ? 1 : 2;
  const outros = [0, 1, 2].filter((i) => i !== indiceDoEixo);
  return {
    id: `corpo:${corpo.id}:${corpo.indice}`,
    nome: corpo.nome,
    indice: corpo.indice,
    papel: 'bloco',
    eixo,
    vazio: false,
    origem: min,
    tamanho: [dims[outros[0]!]!, dims[outros[1]!]!],
    espessura: dims[indiceDoEixo]!,
    extensao: dims,
    contorno: null,
    material: corpo.material,
    fita: null,
    veio: null,
    grupo: corpo.grupo,
    chapa: null,
    usinagens: [],
    deAninhado: null,
  };
}

function curvaDaLinha(p: PecaResolvida): CurvaNaLista | undefined {
  if (p.curva === undefined) return undefined;
  return {
    raio: paraMilimetros(p.curva.raio),
    angulo: Math.round(((p.curva.angulo * 180) / Math.PI) * 1e3) / 1e3,
    arco: paraMilimetros(p.curva.arco),
    sobraFita: p.curva.sobraFita === undefined ? null : paraMilimetros(p.curva.sobraFita),
  };
}

function chaveDoGrupo(p: PecaResolvida, o: PecaOrientada, usinagens: readonly UsinagemChave[], contorno: number[] | null, curva: CurvaNaLista | undefined): string {
  return JSON.stringify([
    p.chapa ?? p.material,
    o.espessura,
    o.comprimento,
    o.largura,
    o.veio,
    o.fita.c1,
    o.fita.c2,
    o.fita.l1,
    o.fita.l2,
    fitaDosLadosDaPeca(p),
    usinagens,
    contorno,
    curva ?? null,
  ]);
}

function compararLinhas(a: LinhaLista, b: LinhaLista): number {
  const chaveA = a.chapa ?? a.material ?? '';
  const chaveB = b.chapa ?? b.material ?? '';
  if (chaveA !== chaveB) return chaveA < chaveB ? -1 : 1;
  if (a.espessura !== b.espessura) return b.espessura - a.espessura;
  if (a.comprimento !== b.comprimento) return b.comprimento - a.comprimento;
  if (a.largura !== b.largura) return b.largura - a.largura;
  return a.nome.localeCompare(b.nome);
}

/**
 * Agrupa as peças NÃO vazias em linhas. Orientação: seja `[a, b] = tamanho`. Se `a >= b`: comprimento = a (ao longo de u), largura = b; os lados de comprimento
 * são `s` (c1) e `n` (c2) e os de largura `o` (l1) e `l` (l2). Se `a < b`: comprimento = b (ao longo de v), largura = a; c1 = `o`, c2 = `l`, l1 = `s`, l2 = `n`.
 * `fita` vem de `PecaResolvida.fita` (chaves n, s, l, o) reposicionada nesses 4 lados. `veio`: `PecaResolvida.veio` 'a' (ao longo de u) ou 'b' (ao longo
 * de v) vira 'comprimento' ou 'largura' conforme a orientação; 'livre' → 'livre'; `null` → `null`.
 * Grupo = mesma chave de: chapa (ou material), espessura, comprimento, largura, veio, os 4 lados de fita, e a lista de usinagens (tipo, face, u, v, diametro, largura,
 * comprimento, profundidade, na ordem). Peças idênticas viram uma linha com `quantidade` somada. Ordem das linhas: por `chapa ?? material ?? ''`, depois
 * `espessura` decrescente, `comprimento` decrescente, `largura` decrescente e `nome`. Não altera a entrada.
 * Peças de ferragem (`GRUPOS_FERRAGEM`, o cabideiro `cx_cabideiro_*` ou o pé de material metálico) ficam fora: elas têm a
 * lista de ferragens própria.
 * `corpos` (opcional) são os corpos de forma livre da família: entram como linhas maciças com material e caixa envolvente.
 */
export function listaDePecas(pecas: readonly PecaResolvida[], corpos: readonly CorpoResolvido[] = []): LinhaLista[] {
  const grupos = new Map<string, LinhaLista>();
  // O corpo de estofado é uma peça não cortada: entra na lista como papel "estofado" e sem chapa.
  const daLista: Array<{ p: PecaResolvida; papel: string }> = pecas.map((p) => ({ p, papel: p.papel }));
  for (const corpo of corpos) {
    const p = corpoComoPeca(corpo);
    if (p !== null) daLista.push({ p, papel: corpo.papel === 'estofado' ? 'estofado' : p.papel });
  }
  for (const { p, papel } of daLista) {
    if (p.vazio || pecaEhFerragem(p)) continue;
    const o = orientar(p);
    const curva = curvaDaLinha(p);
    const usinagens = usinagensParaChave(p.usinagens);
    const contorno = contornoDaPecaNaLista(p);
    const chave = chaveDoGrupo(p, o, usinagens, contorno, curva);
    const existente = grupos.get(chave);
    if (existente !== undefined) {
      existente.quantidade++;
      if (!existente.nomes.includes(p.nome)) existente.nomes.push(p.nome);
      existente.ids.push(p.id);
      continue;
    }
    const contagem = contarUsinagens(p.usinagens);
    const comprimento = curva !== undefined ? curva.arco : o.comprimento;
    const larguraMm = curva !== undefined ? paraMilimetros(p.curva!.largura) : o.largura;
    grupos.set(chave, {
      nome: p.nome,
      nomes: [p.nome],
      papel,
      quantidade: 1,
      comprimento,
      largura: larguraMm,
      espessura: o.espessura,
      chapa: p.chapa,
      material: p.material,
      veio: o.veio,
      fita: o.fita,
      eixo: p.eixo,
      fitaLados: fitaDosLadosDaPeca(p),
      furos: contagem.furos,
      rasgos: contagem.rasgos,
      recortes: contagem.recortes,
      area: curva !== undefined ? (curva.arco * larguraMm) / 1e6 : o.macica ? (o.comprimento * o.largura) / 1e6 : areaFace(p),
      ...(contorno !== null ? { contorno } : {}),
      ...(curva !== undefined ? { curva } : {}),
      ids: [p.id],
    });
  }
  return [...grupos.values()].sort(compararLinhas);
}

export interface ResumoLista {
  totalPecas: number;
  /** m2 somados (quantidade × área). */
  areaM2: number;
  /** Por chapa (id ou `null`) ou material (id quando não há chapa) e espessura (mm), ordenado por id (nulo por último) e espessura. */
  porChapa: Array<{ chapa: string | null; material: string | null; espessura: number; area: number; pecas: number }>;
  /** Metros de cada fita, ordenado por id: soma de quantidade × comprimento (ou largura) dos lados com fita. */
  fitaMetros: Array<{ fita: string; metros: number }>;
  usinagens: { furos: number; rasgos: number; recortes: number };
}

function compararChapa(
  a: { chapa: string | null; espessura: number },
  b: { chapa: string | null; espessura: number },
): number {
  if (a.chapa !== null && b.chapa !== null && a.chapa !== b.chapa) return a.chapa < b.chapa ? -1 : 1;
  if (a.chapa === null && b.chapa !== null) return 1;
  if (a.chapa !== null && b.chapa === null) return -1;
  return a.espessura - b.espessura;
}

const LADOS: readonly LadoFita[] = ['c1', 'c2', 'l1', 'l2'];

export function resumirLista(linhas: readonly LinhaLista[], opcoes: { sobraFitaMm?: number } = {}): ResumoLista {
  let totalPecas = 0;
  let areaM2 = 0;
  const porChapa = new Map<string, ResumoLista['porChapa'][number]>();
  const fitas = new Map<string, number>();
  const usinagens = { furos: 0, rasgos: 0, recortes: 0 };
  for (const l of linhas) {
    const area = l.quantidade * l.area;
    totalPecas += l.quantidade;
    areaM2 += area;
    const chave = JSON.stringify([l.chapa, l.material, l.espessura]);
    const item = porChapa.get(chave);
    if (item !== undefined) {
      item.area += area;
      item.pecas += l.quantidade;
    } else {
      porChapa.set(chave, { chapa: l.chapa, material: l.material, espessura: l.espessura, area, pecas: l.quantidade });
    }
    for (const lado of LADOS) {
      const fita = l.fita[lado];
      if (fita === null) continue;
      const comprimentoLado = lado === 'c1' || lado === 'c2';
      const medida = comprimentoLado ? l.comprimento : l.largura;
      const sobra = comprimentoLado && l.curva !== undefined ? (l.curva.sobraFita ?? opcoes.sobraFitaMm ?? SOBRA_FITA_CURVA_PADRAO_MM) : 0;
      fitas.set(fita, (fitas.get(fita) ?? 0) + (l.quantidade * (medida + sobra)) / 1000);
    }
    usinagens.furos += l.furos * l.quantidade;
    usinagens.rasgos += l.rasgos * l.quantidade;
    usinagens.recortes += l.recortes * l.quantidade;
  }
  return {
    totalPecas,
    areaM2,
    porChapa: [...porChapa.values()].sort(compararChapa),
    fitaMetros: [...fitas.entries()]
      .map(([fita, metros]) => ({ fita, metros }))
      .sort((a, b) => a.fita.localeCompare(b.fita)),
    usinagens,
  };
}

/** Metros de fita agrupados por material (ou pelo nome, quando a fita do catálogo não declara material). */
export interface FitaPorMaterial {
  material: string;
  metros: number;
  /** Nomes das fitas do catálogo que entraram no grupo, na ordem do catálogo. */
  fitas: string[];
}

/**
 * Agrupa os metros de fita por material do catálogo (`material`; ausente = `nome`; fita fora do catálogo = o id).
 * Ordem alfabética do material. Não altera a entrada.
 */
export function fitasPorMaterial(fitaMetros: readonly { fita: string; metros: number }[], catalogo: Catalogo): FitaPorMaterial[] {
  const grupos = new Map<string, FitaPorMaterial>();
  for (const item of fitaMetros) {
    const daFita = catalogo.fitas.find((f) => f.id === item.fita);
    const material = daFita?.material?.trim() || daFita?.nome || item.fita;
    const nome = daFita?.nome ?? item.fita;
    const grupo = grupos.get(material);
    if (grupo === undefined) grupos.set(material, { material, metros: item.metros, fitas: [nome] });
    else {
      grupo.metros += item.metros;
      if (!grupo.fitas.includes(nome)) grupo.fitas.push(nome);
    }
  }
  return [...grupos.values()].sort((a, b) => a.material.localeCompare(b.material));
}

export interface CustoEstimado {
  chapas: number;
  fitas: number;
  ferragens: number;
  total: number;
}

function arredondar2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Custo estimado em reais. Chapas: área por chapa × (1 + `perdaChapa`) × `custoM2` do catálogo (chapa sem custo ou fora do catálogo não custa). Fitas: metros × (1 + `perdaFita`) × `custoM`.
 * Ferragens: quantidade × (`custo` da própria ferragem, senão `custo` do catálogo com o mesmo id, senão o do catálogo com id igual ao `codigo` da ferragem, senão 0). Padrões: perdaChapa 0.15, perdaFita 0.10.
 * Arredonde cada parcela a 2 casas e some as parcelas arredondadas em `total`.
 */
export function custoEstimado(resumo: ResumoLista, catalogo: Catalogo, ferragens: readonly FerragemResolvida[], perdas: { perdaChapa?: number; perdaFita?: number } = {}): CustoEstimado {
  const perdaChapa = perdas.perdaChapa ?? 0.15;
  const perdaFita = perdas.perdaFita ?? 0.1;
  let chapas = 0;
  for (const item of resumo.porChapa) {
    if (item.chapa === null) continue;
    const chapa = catalogo.chapas.find((ch) => ch.id === item.chapa);
    if (chapa?.custoM2 === undefined) continue;
    chapas += item.area * (1 + perdaChapa) * chapa.custoM2;
  }
  let fitas = 0;
  for (const item of resumo.fitaMetros) {
    const fita = catalogo.fitas.find((f) => f.id === item.fita);
    if (fita?.custoM === undefined) continue;
    fitas += item.metros * (1 + perdaFita) * fita.custoM;
  }
  let custoFerragens = 0;
  for (const ferragem of ferragens) {
    const doCatalogo = catalogo.ferragens.find((f) => f.id === ferragem.id)
      ?? (ferragem.codigo === null ? undefined : catalogo.ferragens.find((f) => f.id === ferragem.codigo));
    custoFerragens += ferragem.quantidade * (ferragem.custo ?? doCatalogo?.custo ?? 0);
  }
  const parcelas = { chapas: arredondar2(chapas), fitas: arredondar2(fitas), ferragens: arredondar2(custoFerragens) };
  return { ...parcelas, total: arredondar2(parcelas.chapas + parcelas.fitas + parcelas.ferragens) };
}

const CABECALHO_CSV = 'Qtd;Peça;Papel;Chapa;Material;Comprimento;Largura;Espessura;Veio;Fita C1;Fita C2;Fita L1;Fita L2;Furos;Rasgos;Recortes;Área';

function campoCsv(valor: string): string {
  if (!/[;"\n\r]/.test(valor)) return valor;
  return `"${valor.replace(/"/g, '""')}"`;
}

/**
 * CSV da lista para o otimizador de corte e a planilha: separador `;`, decimal com vírgula, quebra de linha `\n`, texto entre aspas duplas quando contém `;`, `"` ou
 * quebra (aspas duplicadas). Cabeçalho (nesta ordem): Qtd;Peça;Papel;Chapa;Material;Comprimento;Largura;Espessura;Veio;Fita C1;Fita C2;Fita L1;Fita L2;Furos;Rasgos;Recortes;Área.
 * Números: medidas em mm com até 3 casas sem zeros à toa ("764", "12,5"), área em m2 com 4 casas ("0,3920"). `null` vira vazio. Uma linha por `LinhaLista`.
 */
export function listaPecasCsv(linhas: readonly LinhaLista[]): string {
  const corpo = linhas.map((l) => {
    const campos = [
      String(l.quantidade),
      l.nomes.join(' / '),
      l.papel,
      l.chapa ?? '',
      l.material ?? '',
      numeroSemZeros(l.comprimento, 3),
      numeroSemZeros(l.largura, 3),
      numeroSemZeros(l.espessura, 3),
      l.veio ?? '',
      l.fita.c1 ?? '',
      l.fita.c2 ?? '',
      l.fita.l1 ?? '',
      l.fita.l2 ?? '',
      String(l.furos),
      String(l.rasgos),
      String(l.recortes),
      numeroComCasas(l.area, 4),
    ];
    return campos.map(campoCsv).join(';');
  });
  return [CABECALHO_CSV, ...corpo].join('\n');
}

/**
 * Etiqueta de uma linha para impressão: texto de 3 linhas — `"<nome>"`, `"<comprimento> x <largura> x <espessura> mm  |  <chapa ou material>"` e
 * `"Fita: C1 <x> C2 <x> L1 <x> L2 <x>  |  Veio: <x>"` (vazio = "-"); medidas sem zeros à toa. `rotulo` (opcional) troca os ids de chapa,
 * material e fita por nomes legíveis; sem ele a etiqueta mantém os ids (planilha e conferência).
 */
export function etiquetaDaLinha(l: LinhaLista, rotulo?: (id: string) => string): string[] {
  const nome = (id: string | null): string => (id === null ? '-' : rotulo?.(id) ?? id);
  const dimensoes = `${numeroSemZeros(l.comprimento, 3)} x ${numeroSemZeros(l.largura, 3)} x ${numeroSemZeros(l.espessura, 3)} mm  |  ${nome(l.chapa ?? l.material)}`;
  const fita = `Fita: C1 ${nome(l.fita.c1)} C2 ${nome(l.fita.c2)} L1 ${nome(l.fita.l1)} L2 ${nome(l.fita.l2)}`;
  const veio = `Veio: ${l.veio ?? '-'}`;
  return [l.nome, dimensoes, `${fita}  |  ${veio}`];
}
