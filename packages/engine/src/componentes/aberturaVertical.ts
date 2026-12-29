import { difference, pointInMulti, union, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { levelElevation, type Component, type Familia, type Project } from '@hestia/model';
import { resolverComponente } from './instancia.ts';
import type { CorpoResolvido, PerfilResolvido } from './corposTipos.ts';

/*
 * Abertura vertical automática das famílias (0.2.9): o componente com `Familia.aberturaVertical` recorta lajes, pisos,
 * forros e telhados que atravessa. A seção horizontal é a do próprio componente na cota do hospedeiro (peças e corpos
 * resolvidos) mais a folga lateral da família; o resultado é derivado, como o recorte da piscina, e não grava furos no
 * elemento hospedeiro. `Component.cutHost === false` desliga o recorte desta instância.
 */

const EPS = 1e-6;

function valorDoParametro(familia: Familia, c: Component, id: string): unknown {
  const p = familia.parametros.find((q) => q.id === id);
  if (!p) return undefined;
  const tipo = c.typeId === null ? undefined : familia.tipos.find((t) => t.id === c.typeId);
  return c.values?.[id] ?? tipo?.valores[id] ?? p.padrao;
}

/** Família e instância com abertura vertical ativa (respeita `aberturaVertical.ativaParametro` e `cutHost`). */
export function componenteAbreVertical(p: Project, c: Component): boolean {
  if (c.cutHost === false) return false;
  const familia = p.componentFamilies?.[c.familyId];
  const abertura = familia?.aberturaVertical;
  if (!familia || !abertura) return false;
  if (abertura.ativaParametro !== undefined && valorDoParametro(familia, c, abertura.ativaParametro) !== abertura.ativaValor) return false;
  return true;
}

/** Folga da abertura em metros (por lado): valor do parâmetro em mm ou `folgaMm` (padrão 0). */
export function folgaDaAbertura(familia: Familia, c: Component): number {
  const abertura = familia.aberturaVertical;
  if (!abertura) return 0;
  const bruto = abertura.folgaParametro === undefined ? undefined : valorDoParametro(familia, c, abertura.folgaParametro);
  const n = typeof bruto === 'number' ? bruto : typeof bruto === 'string' && bruto.trim() !== '' ? Number(bruto) : Number.NaN;
  return (Number.isFinite(n) ? n : abertura.folgaMm ?? 0) / 1000;
}

function bboxDoPerfil(perfil: PerfilResolvido): { minX: number; maxX: number; minY: number; maxY: number } | null {
  const p = perfil.externo;
  if (p.length < 6) return null;
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) {
    minX = Math.min(minX, p[i]!); maxX = Math.max(maxX, p[i]!);
    minY = Math.min(minY, p[i + 1]!); maxY = Math.max(maxY, p[i + 1]!);
  }
  return { minX, maxX, minY, maxY };
}

function perfilInterpolado(a: PerfilResolvido, b: PerfilResolvido, t: number): { minX: number; maxX: number; minY: number; maxY: number } | null {
  const ba = bboxDoPerfil(a);
  const bb = bboxDoPerfil(b);
  if (!ba || !bb) return null;
  const lerp = (x: number, y: number): number => x + (y - x) * t;
  return { minX: lerp(ba.minX, bb.minX), maxX: lerp(ba.maxX, bb.maxX), minY: lerp(ba.minY, bb.minY), maxY: lerp(ba.maxY, bb.maxY) };
}

/** Aplica a rotação 3×3 do corpo (linha por linha) e a origem, no sistema local da família. */
function pontoDoCorpo(corpo: CorpoResolvido, x: number, y: number, z: number): [number, number, number] {
  const r = corpo.rotacao;
  return [
    (r[0] ?? 1) * x + (r[1] ?? 0) * y + (r[2] ?? 0) * z + corpo.origem[0],
    (r[3] ?? 0) * x + (r[4] ?? 1) * y + (r[5] ?? 0) * z + corpo.origem[1],
    (r[6] ?? 0) * x + (r[7] ?? 0) * y + (r[8] ?? 1) * z + corpo.origem[2],
  ];
}

function anelRetanguloLocal(x0: number, y0: number, x1: number, y1: number): Vec2[] {
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

/** Retângulos (locais da família) da seção horizontal em `zLocal`, sem folga. */
function secoesLocais(res: ReturnType<typeof resolverComponente>, zLocal: number): Vec2[][] {
  const out: Vec2[][] = [];
  for (const peca of res.pecas) {
    if (peca.vazio) continue;
    const z0 = peca.origem[2];
    const z1 = z0 + peca.extensao[2];
    if (zLocal < z0 - EPS || zLocal > z1 + EPS) continue;
    const [x = 0, y = 0] = peca.origem;
    const [ex, ey] = peca.extensao;
    if (ex <= EPS || ey <= EPS) continue;
    out.push(anelRetanguloLocal(x, y, x + ex, y + ey));
  }
  for (const corpo of res.corpos ?? []) {
    if (corpo.vazio) continue;
    const forma = corpo.forma;
    const bbox: { minX: number; maxX: number; minY: number; maxY: number } | null = (() => {
      if (forma.tipo === 'transicao') {
        const oz = corpo.origem[2];
        if (zLocal < oz - EPS || zLocal > oz + forma.comprimento + EPS) return null;
        const t = forma.comprimento <= EPS ? 0 : Math.min(1, Math.max(0, (zLocal - oz) / forma.comprimento));
        const b = perfilInterpolado(forma.perfilA, forma.perfilB, t);
        if (!b) return null;
        const dx = forma.desvio[0] * t;
        const dy = forma.desvio[1] * t;
        return { minX: b.minX + dx, maxX: b.maxX + dx, minY: b.minY + dy, maxY: b.maxY + dy };
      }
      if (forma.tipo === 'extrusao') {
        const oz = corpo.origem[2];
        if (zLocal < oz - EPS || zLocal > oz + forma.comprimento + EPS) return null;
        return bboxDoPerfil(forma.perfil);
      }
      if (forma.tipo === 'malha') {
        return { minX: 0, maxX: forma.largura, minY: 0, maxY: forma.profundidade };
      }
      return null;
    })();
    if (!bbox) continue;
    const cantos = [
      pontoDoCorpo(corpo, bbox.minX, bbox.minY, 0),
      pontoDoCorpo(corpo, bbox.maxX, bbox.minY, 0),
      pontoDoCorpo(corpo, bbox.maxX, bbox.maxY, 0),
      pontoDoCorpo(corpo, bbox.minX, bbox.maxY, 0),
    ];
    out.push(cantos.map(([x, y]) => ({ x, y })));
  }
  return out;
}

function mundoDoComponente(c: Component, p: Vec2): Vec2 {
  const cos = Math.cos(c.rotation);
  const sen = Math.sin(c.rotation);
  const sx = c.mirrored ? -p.x : p.x;
  return { x: c.x + sx * cos - p.y * sen, y: c.y + sx * sen + p.y * cos };
}

function expandirAnel(anel: Vec2[], folga: number): Vec2[] {
  if (folga <= 0) return anel;
  const xs = anel.map((q) => q.x);
  const ys = anel.map((q) => q.y);
  const x0 = Math.min(...xs) - folga;
  const x1 = Math.max(...xs) + folga;
  const y0 = Math.min(...ys) - folga;
  const y1 = Math.max(...ys) + folga;
  return anelRetanguloLocal(x0, y0, x1, y1);
}

/**
 * Seção horizontal (mundo) do componente na cota absoluta `zAbs`, sem união: retângulos das peças e corpos sólidos que
 * cruzam essa cota, opcionalmente expandidos pela folga (m, por lado). Vazio quando o componente não chega ali.
 */
export function secoesDoComponenteNoZ(p: Project, c: Component, zAbs: number, folga = 0): Vec2[][] {
  const res = resolverComponente(p, c);
  const baseZ = levelElevation(p, c.levelId) + c.z;
  return secoesLocais(res, zAbs - baseZ)
    .map((a) => expandirAnel(a, folga))
    .map((a) => a.map((q) => mundoDoComponente(c, q)));
}

/**
 * Aneis em planta (mundo) das aberturas verticais de todos os componentes atravessando a cota absoluta `zAbs`.
 * Quando `host` é dado, só entram os aneis inteiramente contidos no hospedeiro (como o poço do `openingShaft`).
 */
function unirAneis(expandidos: Vec2[][]): Vec2[][] {
  if (expandidos.length === 0) return [];
  if (expandidos.length === 1) return [expandidos[0]!];
  const m = union(...expandidos.map((r): MultiPolygon => [[r]]));
  return m.map((poly) => poly[0]).filter((r): r is Vec2[] => r !== undefined && r.length >= 3);
}

/** Aneis de abertura de um componente numa cota: seção no z pedido; se vazia e a peça cruza a faixa, seção no meio da faixa. */
function aneisDoComponenteNaFaixa(p: Project, c: Component, zAbs: number, zBaixo: number | undefined, folga: number): Vec2[][] {
  const emCota = secoesDoComponenteNoZ(p, c, zAbs, folga);
  if (emCota.length > 0 || zBaixo === undefined) return emCota;
  const ext = extensaoVerticalDoComponente(p, c);
  if (!ext) return [];
  const lo = Math.max(ext.z0, zBaixo);
  const hi = Math.min(ext.z1, zAbs);
  if (!(hi > lo + EPS)) return [];
  return secoesDoComponenteNoZ(p, c, (lo + hi) / 2, folga);
}

export function aberturasVerticaisNoZ(p: Project, zAbs: number, host?: MultiPolygon): Vec2[][] {
  return aberturasVerticaisNaFaixa(p, zAbs, undefined, host);
}

/**
 * Aneis das aberturas verticais de todos os componentes que cruzam a faixa [zBaixo, zAbs].
 * Embutidos no forro cujo corpo não chega ao topo do forro também abrem o vão (seção no meio da faixa).
 */
export function aberturasVerticaisNaFaixa(p: Project, zAbs: number, zBaixo: number | undefined, host?: MultiPolygon): Vec2[][] {
  const out: Vec2[][] = [];
  const lista = componentesComAberturaVertical(p);
  if (lista.length === 0) return out;
  for (const c of lista) {
    const familia = p.componentFamilies?.[c.familyId];
    if (!familia) continue;
    const expandidos = aneisDoComponenteNaFaixa(p, c, zAbs, zBaixo, folgaDaAbertura(familia, c));
    const uniao = unirAneis(expandidos);
    for (const anel of uniao) {
      if (host && !anel.every((q) => pointInMulti(q, host))) continue;
      out.push(anel);
    }
  }
  return out;
}

/** Faixa vertical (mundo) ocupada pelas peças e corpos sólidos do componente; `null` sem geometria. */
export function extensaoVerticalDoComponente(p: Project, c: Component, res: ReturnType<typeof resolverComponente> = resolverComponente(p, c)): { z0: number; z1: number } | null {
  const baseZ = levelElevation(p, c.levelId) + c.z;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const peca of res.pecas) {
    if (peca.vazio) continue;
    minZ = Math.min(minZ, peca.origem[2]);
    maxZ = Math.max(maxZ, peca.origem[2] + peca.extensao[2]);
  }
  for (const corpo of res.corpos ?? []) {
    if (corpo.vazio) continue;
    const oz = corpo.origem[2];
    const h = corpo.forma.tipo === 'transicao' || corpo.forma.tipo === 'extrusao'
      ? corpo.forma.comprimento
      : corpo.forma.tipo === 'malha' ? corpo.forma.altura : 0;
    minZ = Math.min(minZ, oz);
    maxZ = Math.max(maxZ, oz + h);
  }
  if (!Number.isFinite(minZ) || !Number.isFinite(maxZ)) return null;
  return { z0: baseZ + minZ, z1: baseZ + maxZ };
}

/** Componente atravessa a cota absoluta `zAbs` (para projetá-lo na planta dos pavimentos de cima)? */
export function componenteAtravessaCota(p: Project, c: Component, zAbs: number): boolean {
  const ext = extensaoVerticalDoComponente(p, c);
  if (!ext) return false;
  return ext.z0 <= zAbs + EPS && zAbs <= ext.z1 - EPS;
}

/**
 * Memória por `p.elements` + biblioteca de famílias: a prancha e a resolução chamam isto várias vezes no mesmo projeto
 * imutável, e a varredura de todos os elementos não precisa se repetir. Trocar uma família invalida pela identidade
 * (`componentFamilies`), como uma edição imutável do projeto cria um objeto novo.
 */
const PROJETO_COM_ABERTURA = new WeakMap<Project['elements'], { families: Project['componentFamilies']; lista: Component[] }>();

/** Lista indexada dos componentes com abertura vertical no projeto (evita varrer todos os elementos por hospedeiro). */
export function componentesComAberturaVertical(p: Project): readonly Component[] {
  const guardado = PROJETO_COM_ABERTURA.get(p.elements);
  if (guardado && guardado.families === p.componentFamilies) return guardado.lista;
  const lista: Component[] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind === 'component' && componenteAbreVertical(p, e)) lista.push(e);
  }
  PROJETO_COM_ABERTURA.set(p.elements, { families: p.componentFamilies, lista });
  return lista;
}

/** Há ao menos um componente com abertura vertical no projeto (para escolher o caminho TS sem despacho do kernel). */
export function projetoComAberturaVertical(p: Project): boolean {
  return componentesComAberturaVertical(p).length > 0;
}

/** Hospedeiro horizontal (piso, laje, forro ou telhado) recortado pelos anéis dados. */
export function recortarHospedeiroPorAberturas(host: MultiPolygon, aneis: readonly Vec2[][]): MultiPolygon {
  if (aneis.length === 0) return host;
  return difference(host, ...aneis.map((r): MultiPolygon => [[r]]));
}
