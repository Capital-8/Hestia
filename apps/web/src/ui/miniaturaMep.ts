import { corDoMaterialInstalacao, destinoDaFamilia, DISCIPLINA_DA_CATEGORIA, familiaDaBiblioteca, MAPA_ACABAMENTOS, MATERIAL_NEUTRO, resolverMaterialVisualCorpo, type Familia } from '@hestia/model';
import { malhaDasPecas, malhaDosCorpos, resolverFamilia, type Malha } from '@hestia/engine';

/*
 * Miniatura MEP por silhueta real (ficha B7). As famílias de tubulação, conexão, caixa e dispositivo guardam a geometria em
 * CORPOS (extrusão, revolução, varredura), não em peças de mobiliário; a miniatura de frente só desenhava peças e saía cinza.
 * Aqui os sólidos (peças e corpos, com o tipo padrão) viram triângulos numa vista isométrica fixa, pintados com a cor do
 * material de cada um. Nada de renderizador novo: a geometria vem de `resolverFamilia` e das malhas do motor.
 */

export interface TrianguloSilhueta {
  /** Caminho SVG do triângulo (`M x y L x y L x y Z`), em unidades do viewBox. */
  d: string;
  /** Cor de preenchimento já sombreada ("rgb(r,g,b)"). */
  cor: string;
}

export interface SilhuetaMep {
  largura: number;
  altura: number;
  /** Do fundo para a frente: pintar nesta ordem produz o desenho certo. */
  triangulos: TrianguloSilhueta[];
  /**
   * Contorno do sólido: só as arestas de silhueta e de quina (faces de tons diferentes), num caminho SVG. As diagonais das faces
   * (a malha é de triângulos) ficam de fora. Sem ele, uma caixa sai como um retângulo chapado.
   */
  arestas: string;
}

/** Painéis de sistema (ficha J1): as famílias desses painéis são as MEP que usam esta miniatura. */
const PAINEIS_MEP: ReadonlySet<string> = new Set(['hidraulica', 'eletrico', 'hvac']);

/** Cor de reserva para material sem cor conhecida: o mesmo cinza neutro do 3D. */
const COR_NEUTRA = corDoMaterialInstalacao(MATERIAL_NEUTRO) ?? '#a9adb2';

/** Margem livre entre o desenho e a borda, em unidades do SVG. */
const MARGEM = 4;

/**
 * Acima deste número de triângulos, os de mesma cor e faixa de profundidade viram um único `path` (ficha h-busca). Um tê
 * de catálogo chega a ~4.500 triângulos; sem agrupar, cada cartão criava milhares de elementos SVG e a busca travava.
 */
export const LIMITE_TRIANGULOS_DESENHO = 120;

/** Faixas de profundidade do agrupamento: preservam a ordem de pintura sem manter um `path` por triângulo. */
const FAIXAS_PROFUNDIDADE = 24;

/** Área mínima (px²) de um triângulo projetado: abaixo disso ele não muda a miniatura de 120×64. */
const AREA_MINIMA_PX = 0.25;

/** Níveis de sombreado por face: cores iguais voltam a se agrupar num só `path`. */
const NIVEIS_SOMBRA = 12;

/** Isométrica: a horizontal (x, y) gira 30° e o eixo vertical (z) fica na vertical da tela. */
const COS30 = Math.cos(Math.PI / 6);
const SEN30 = 0.5;

/** Direção do observador (1, 1, 1): só as faces com normal voltada para ele entram. */
const RAIZ3 = Math.sqrt(3);

/** Direção da luz (vem de cima e da frente): dá o contraste entre as faces. */
const LUZ = normalizar([-0.4, 0.5, 0.8]);

const cache = new Map<string, SilhuetaMep | null>();
let versaoCache = 0;
const ouvintes = new Set<() => void>();

function avisarCache(): void {
  versaoCache += 1;
  for (const ouvinte of [...ouvintes]) ouvinte();
}

/** Assina as mudanças do cache (o cartão atualiza a miniatura quando o pré-aquecimento termina). */
export function inscreverSilhuetasMep(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => { ouvintes.delete(ouvinte); };
}

/** Versão do cache (para `useSyncExternalStore`). */
export function versaoSilhuetasMep(): number {
  return versaoCache;
}

/** Esvazia o cache das silhuetas (testes e mudança de conteúdo da família). */
export function limparCacheSilhuetasMep(): void {
  cache.clear();
  avisarCache();
}

/** A silhueta desta família/tamanho já está no cache? (o cartão usa isto para não calcular no caminho do clique). */
export function silhuetaMepEmCache(familia: Familia, largura = 120, altura = 64): boolean {
  return cache.has(`${familia.id}|${largura}|${altura}`);
}

/** Família de tubulação, conexão, caixa, eletroduto, dispositivo, duto, terminal, equipamento ou aparelho com corpos das disciplinas MEP. */
export function ehFamiliaMep(familia: Familia): boolean {
  if (PAINEIS_MEP.has(destinoDaFamilia(familia.categoria)?.painel ?? '')) return true;
  if ((familia.corpos?.length ?? 0) === 0) return false;
  // Aparelhos sanitários e afins ficam na categoria de arquitetura (louças), mas têm corpos 3D reais: a silhueta isométrica
  // é a imagem da miniatura (antes caíam no retângulo de peças, cinza).
  const disciplina = familia.disciplina ?? DISCIPLINA_DA_CATEGORIA[familia.categoria];
  return disciplina === 'hidrossanitario' || disciplina === 'eletrico' || disciplina === 'hvac';
}

/** Cor base "#rrggbb" do material de um corpo ou peça (id do projeto, catálogo, apelido `mat_*` ou cinza neutro; nunca madeira). */
export function corBaseDoMaterial(material: string | null): string {
  const id = resolverMaterialVisualCorpo(material, {}, (x) => MAPA_ACABAMENTOS[x] !== undefined);
  return corDoMaterialInstalacao(id) ?? MAPA_ACABAMENTOS[id]?.cor ?? COR_NEUTRA;
}

/**
 * Silhueta isométrica do tipo padrão da família, ou `null` quando ela não tem nenhum sólido (aí a Miniatura usa o
 * retângulo de sempre). Determinística: a mesma família dá o mesmo resultado.
 */
export function silhuetaMep(familia: Familia, largura = 120, altura = 64): SilhuetaMep | null {
  const chave = `${familia.id}|${largura}|${altura}`;
  if (cache.has(chave)) return cache.get(chave) ?? null;
  const res = resolverFamilia(familia, { biblioteca: familiaDaBiblioteca });
  const pecas = res.pecas;
  const corpos = res.corpos ?? [];
  const fontes: Fonte[] = [
    { malha: malhaDasPecas(pecas).solidas, corDe: (i) => corBaseDoMaterial(pecas[i]?.material ?? null) },
    { malha: malhaDosCorpos(corpos).solidas, corDe: (i) => corBaseDoMaterial(corpos[i]?.material ?? null) },
  ];
  const silhueta = projetar(fontes, largura, altura);
  cache.set(chave, silhueta);
  avisarCache();
  return silhueta;
}

interface Fonte {
  malha: Malha;
  /** Cor base do sólido de índice `i` (índice da peça ou do corpo na entrada). */
  corDe: (i: number) => string;
}

interface TrianguloProjetado {
  /** Vértices em (sx, sy) antes de caber no quadro. */
  pontos: [number, number][];
  /** Profundidade para a ordenação: maior fica mais perto do observador. */
  prof: number;
  cor: string;
}

/** Triângulo já no quadro do SVG, com a profundidade para o agrupamento por faixa. */
export interface TrianguloComProfundidade extends TrianguloSilhueta {
  prof: number;
}

/**
 * Junta triângulos de mesma cor dentro da mesma faixa de profundidade num só caminho SVG. Mantém a ordem de pintura
 * (faixa a faixa, do fundo para a frente) e reduz de milhares de elementos para dezenas. Listas pequenas ficam como
 * estão (o desenho simples não ganha nada em agrupar).
 */
export function agruparTriangulos(tris: readonly TrianguloComProfundidade[], limite = LIMITE_TRIANGULOS_DESENHO): TrianguloSilhueta[] {
  if (tris.length <= limite) return tris.map((t) => ({ d: t.d, cor: t.cor }));
  let minProf = Infinity;
  let maxProf = -Infinity;
  for (const t of tris) {
    minProf = Math.min(minProf, t.prof);
    maxProf = Math.max(maxProf, t.prof);
  }
  const faixa = maxProf - minProf;
  const baldes = new Map<number, Map<string, string[]>>();
  for (const t of tris) {
    const b = faixa > 0 ? Math.min(FAIXAS_PROFUNDIDADE - 1, Math.floor(((t.prof - minProf) / faixa) * FAIXAS_PROFUNDIDADE)) : 0;
    let porCor = baldes.get(b);
    if (!porCor) baldes.set(b, (porCor = new Map()));
    let ds = porCor.get(t.cor);
    if (!ds) porCor.set(t.cor, (ds = []));
    ds.push(t.d);
  }
  const saida: TrianguloSilhueta[] = [];
  for (const b of [...baldes.keys()].sort((a, c) => a - c)) {
    for (const [cor, ds] of baldes.get(b)!) saida.push({ cor, d: ds.join(' ') });
  }
  return saida;
}

function normalizar(v: readonly number[]): number[] {
  const m = Math.hypot(...v);
  return m > 0 ? v.map((x) => x / m) : [0, 0, 0];
}

function sombrear(hex: string, k: number): string {
  const ok = /^#[0-9a-f]{6}$/i.test(hex);
  const n = parseInt(ok ? hex.slice(1) : COR_NEUTRA.slice(1), 16);
  // Quantiza o sombreado: faces quase iguais ficam com a mesma cor e entram no mesmo `path` na hora de desenhar.
  const kq = Math.round(k * NIVEIS_SOMBRA) / NIVEIS_SOMBRA;
  const canais = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c * kq));
  return `rgb(${canais.join(',')})`;
}

function coletar(fontes: readonly Fonte[]): TrianguloProjetado[] {
  const saida: TrianguloProjetado[] = [];
  for (const { malha, corDe } of fontes) {
    for (let t = 0; t + 2 < malha.indices.length; t += 3) {
      const vertices = [malha.indices[t], malha.indices[t + 1], malha.indices[t + 2]];
      if (vertices.some((v) => v === undefined)) continue;
      const [ia, ib, ic] = vertices as [number, number, number];
      const n = [0, 1, 2].map((k) => malha.normals[ia * 3 + k] ?? 0);
      // Face de trás (normal para longe do observador): fica escondida pelo sólido, não entra.
      if ((n[0] ?? 0) + (n[1] ?? 0) + (n[2] ?? 0) <= 0) continue;
      const iluminacao = (n[0] ?? 0) * LUZ[0]! + (n[1] ?? 0) * LUZ[1]! + (n[2] ?? 0) * LUZ[2]!;
      // Sombreado por face mais contrastado (0,5 na face oposta à luz, 1,0 na voltada para ela): a face de cima e as laterais separam-se.
      const k = 0.5 + 0.5 * Math.max(0, iluminacao);
      const xyz = [ia, ib, ic].map((v) => [0, 1, 2].map((c) => malha.positions[v * 3 + c] ?? 0));
      const pontos = xyz.map(([x, y, z]): [number, number] => [(x! - y!) * COS30, (x! + y!) * SEN30 - z!]);
      const prof = xyz.reduce((acc, [x, y, z]) => acc + (x! + y! + z!), 0) / (3 * RAIZ3);
      saida.push({ pontos, prof, cor: sombrear(corDe(malha.pecaDoTriangulo[t / 3] ?? -1), k) });
    }
  }
  return saida.sort((a, b) => a.prof - b.prof);
}

function projetar(fontes: readonly Fonte[], largura: number, altura: number): SilhuetaMep | null {
  const tris = coletar(fontes);
  const xs = tris.flatMap((t) => t.pontos.map((p) => p[0]));
  const ys = tris.flatMap((t) => t.pontos.map((p) => p[1]));
  if (xs.length === 0) return null;
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const kx = spanX > 0 ? (largura - 2 * MARGEM) / spanX : Infinity;
  const ky = spanY > 0 ? (altura - 2 * MARGEM) / spanY : Infinity;
  const escala = Math.min(kx, ky);
  if (!Number.isFinite(escala) || escala <= 0) return null;
  const dx = (largura - spanX * escala) / 2 - minX * escala;
  const dy = (altura - spanY * escala) / 2 - minY * escala;
  const f = (v: number): string => String(Math.round(v * 100) / 100);
  // Triângulos menores que um pixel não mudam a miniatura; ficam de fora do desenho e do contorno. Num sólido muito
  // esguio e subdividido (eletroduto corrugado longo), todos podem cair abaixo do limiar: aí entram todos os visíveis
  // para a silhueta não sair vazia.
  const projetados: Array<TrianguloComProfundidade & { area: number }> = [];
  for (const t of tris) {
    const pontos = t.pontos.map(([x, y]): [number, number] => [x * escala + dx, y * escala + dy]);
    const a = pontos[0]!;
    const b = pontos[1]!;
    const c = pontos[2]!;
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    if (!(area > 0)) continue;
    projetados.push({
      d: `M${f(a[0])} ${f(a[1])} L${f(b[0])} ${f(b[1])} L${f(c[0])} ${f(c[1])} Z`,
      cor: t.cor,
      prof: t.prof,
      area,
    });
  }
  const visiveis = projetados.filter((t) => t.area >= AREA_MINIMA_PX);
  const triangulos = agruparTriangulos(visiveis.length > 0 ? visiveis : projetados);
  const arestas = contornoDasFaces(tris.map((t) => ({ cor: t.cor, pontos: t.pontos.map(([x, y]): [number, number] => [x * escala + dx, y * escala + dy]) })), f);
  return { largura, altura, triangulos, arestas };
}

/**
 * Arestas do contorno: a aresta de um só triângulo (borda do sólido visto) ou entre dois triângulos de tons diferentes (quina).
 * A aresta entre dois triângulos do mesmo tom é a diagonal de uma face plana e não entra. Os vértices são comparados já arredondados.
 */
function contornoDasFaces(tris: readonly { cor: string; pontos: [number, number][] }[], f: (v: number) => string): string {
  const chave = (p: [number, number]): string => `${f(p[0])},${f(p[1])}`;
  const mapa = new Map<string, { a: [number, number]; b: [number, number]; cores: string[] }>();
  for (const t of tris) {
    for (let i = 0; i < 3; i++) {
      const p = t.pontos[i]!;
      const q = t.pontos[(i + 1) % 3]!;
      const ka = chave(p);
      const kb = chave(q);
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const e = mapa.get(k) ?? { a: p, b: q, cores: [] };
      e.cores.push(t.cor);
      mapa.set(k, e);
    }
  }
  let d = '';
  for (const e of mapa.values()) {
    if (e.cores.length === 1 || new Set(e.cores).size > 1) d += `M${f(e.a[0])} ${f(e.a[1])} L${f(e.b[0])} ${f(e.b[1])} `;
  }
  return d.trim();
}
