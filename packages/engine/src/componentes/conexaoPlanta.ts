import { closeGaps, orientedRect, ringArea, union, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { matrizDoComponente, type Component, type Project } from '@hestia/model';
import type { CorpoResolvido, FormaCorpoResolvida, PerfilResolvido } from './corposTipos.ts';
import { resolverComponente } from './instancia.ts';
import { ligacoesDoComponenteNoMundo, type LigacaoNoMundo } from './ligacoesEncaixe.ts';
import type { ResolucaoFamilia } from './pecas.ts';
import { corpoNaPlanta, projetarCorposPlanta } from './projecaoCorposPlanta.ts';

/*
 * Desenho em planta das conexões de tubo (031): um só gerador para tela, folha e exportação. A forma sai das BOCAS (ligações
 * resolvidas no mundo) e dos corpos da família: joelho segue o caminho real da varredura e ganha as bolsas nas pontas; redução
 * afunila de uma boca à outra (excêntrica com um lado reto); tê e junção têm a corrida passante e a saída no ângulo real. Cada
 * conexão devolve UM contorno fechado, com as faces das bocas nos pontos das ligações (onde os tubos encostam). Casos especiais
 * (ramal fechado sem ligação, peça fora do plano) caem na silhueta dos corpos. Tudo em metros, no mundo (x, y).
 */

export interface BocaConexaoPlanta {
  id: string;
  nome: string;
  /** Centro da boca (m, mundo XY): coincide com o ponto da ligação. */
  ponto: Vec2;
  /** Direção unitária para fora no plano; [0, 0] quando a boca está no eixo vertical. */
  direcao: Vec2;
  /** Diâmetro da boca (m). */
  diametro: number;
  bolsa: boolean;
  profundidadeBolsa: number;
}

export interface GeometriaConexaoPlanta {
  /** Contorno único fechado (anti-horário) ou null quando a peça não tem geometria de conexão. */
  contorno: Ring | null;
  bocas: BocaConexaoPlanta[];
  /** Eixo simplificado (linha do tubo em escala pequena). */
  eixo: Vec2[];
  /** Maior diâmetro da peça (m), para o limiar de simplificação por zoom. */
  diametroReferencia: number;
}

const estatisticas = { calculos: 0, acertos: 0 };

/** Contadores do gerador de conexões na planta (cache por instância + transformação). */
export function estatisticasConexoesPlanta(): { calculos: number; acertos: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasConexoesPlanta(): void {
  estatisticas.calculos = 0;
  estatisticas.acertos = 0;
}

const ID_OBJETOS = new WeakMap<object, number>();
let proximoIdObjetos = 1;

function idDeObjeto(v: object | undefined): string {
  if (!v) return '';
  let id = ID_OBJETOS.get(v);
  if (id === undefined) {
    id = proximoIdObjetos++;
    ID_OBJETOS.set(v, id);
  }
  return String(id);
}

function chaveDoComponente(c: Component): string {
  const [inc, giro] = c.inclinacao ?? [0, 0];
  return [
    c.x, c.y, c.z, c.rotation, c.mirrored ? 1 : 0, inc, giro, c.typeId ?? '',
    idDeObjeto(c.values), idDeObjeto(c.ligacoes),
  ].join('|');
}

interface CacheConexao {
  familias: unknown;
  familia: unknown;
  chave: string;
  res: unknown;
  valor: GeometriaConexaoPlanta | null;
}

const CACHE = new WeakMap<Component, CacheConexao>();

/**
 * Geometria de planta da conexão `c` (ou null quando não é conexão de tubulação). Guarda por instância: mover uma peça só
 * recalcula a própria; as demais continuam vindas do cache.
 */
export function geometriaConexaoPlanta(p: Project, c: Component, res?: ResolucaoFamilia): GeometriaConexaoPlanta | null {
  const familias = p.componentFamilies;
  const familia = p.componentFamilies?.[c.familyId];
  const resolucao = res ?? resolverComponente(p, c);
  const chave = chaveDoComponente(c);
  const guardado = CACHE.get(c);
  if (guardado && guardado.familias === familias && guardado.familia === familia && guardado.chave === chave && guardado.res === resolucao) {
    estatisticas.acertos++;
    return guardado.valor;
  }
  estatisticas.calculos++;
  const valor = construirGeometria(c, resolucao);
  CACHE.set(c, { familias, familia, chave, res: resolucao, valor });
  return valor;
}

function unidade(v: Vec2): Vec2 {
  const l = Math.hypot(v.x, v.y);
  return l > 1e-12 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
}

const normal = (u: Vec2): Vec2 => ({ x: -u.y, y: u.x });
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const pontoMedio = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function orientarCcw(ring: Ring): Ring {
  return ringArea(ring) < 0 ? [...ring].reverse() : ring;
}

/** Raio externo de um perfil resolvido (centrado na origem da seção). */
function raioDoPerfil(perfil: PerfilResolvido): number {
  let max = 0;
  for (let i = 0; i + 1 < perfil.externo.length; i += 2) {
    const d = Math.hypot(perfil.externo[i] ?? 0, perfil.externo[i + 1] ?? 0);
    if (d > max) max = d;
  }
  return max;
}

function diametroDoCorpo(corpo: CorpoResolvido): number {
  const f = corpo.forma;
  if (f.tipo === 'extrusao' || f.tipo === 'varredura') return 2 * raioDoPerfil(f.perfil);
  if (f.tipo === 'transicao') return 2 * Math.max(raioDoPerfil(f.perfilA), raioDoPerfil(f.perfilB));
  if (f.tipo === 'varreduraMesclada') return 2 * Math.max(raioDoPerfil(f.perfilA), raioDoPerfil(f.perfilB));
  return 0;
}

function diametroDosCorpos(corpos: readonly CorpoResolvido[]): number {
  let max = 0;
  for (const q of corpos) max = Math.max(max, diametroDoCorpo(q));
  return max;
}

/** Ponto local do corpo no mundo XY (mesma transformação de `matrizDoComponente`). */
function corpoNoMundo(m: readonly number[], corpo: CorpoResolvido, x: number, y: number, z: number): Vec2 {
  const r = corpo.rotacao;
  const fx = (r[0] ?? 1) * x + (r[1] ?? 0) * y + (r[2] ?? 0) * z + corpo.origem[0];
  const fy = (r[3] ?? 0) * x + (r[4] ?? 1) * y + (r[5] ?? 0) * z + corpo.origem[1];
  const fz = (r[6] ?? 0) * x + (r[7] ?? 0) * y + (r[8] ?? 1) * z + corpo.origem[2];
  return {
    x: (m[0] ?? 0) * fx + (m[4] ?? 0) * fy + (m[8] ?? 0) * fz + (m[12] ?? 0),
    y: (m[1] ?? 0) * fx + (m[5] ?? 0) * fy + (m[9] ?? 0) * fz + (m[13] ?? 0),
  };
}

/** Caminho 3D de uma varredura projetado em planta (XY), sem pontos consecutivos repetidos. */
function caminhoDaVarredura(m: readonly number[], corpos: readonly CorpoResolvido[]): Vec2[] | null {
  const corpo = corpos.find((q) => q.forma.tipo === 'varredura');
  if (!corpo || corpo.forma.tipo !== 'varredura') return null;
  const pts: Vec2[] = [];
  const p = corpo.forma.caminho.pontos;
  for (let i = 0; i + 2 < p.length; i += 3) {
    const q = corpoNoMundo(m, corpo, p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0);
    const ult = pts[pts.length - 1];
    if (!ult || dist(q, ult) > 1e-7) pts.push(q);
  }
  return pts.length >= 2 ? pts : null;
}

/** Segmentos de eixo dos corpos (para reconhecer ramal sem ligação na silhueta). */
function eixosDosCorpos(m: readonly number[], corpos: readonly CorpoResolvido[]): Array<{ a: Vec2; b: Vec2 }> {
  const out: Array<{ a: Vec2; b: Vec2 }> = [];
  for (const corpo of corpos) {
    const f: FormaCorpoResolvida = corpo.forma;
    if (f.tipo === 'extrusao' || f.tipo === 'transicao') {
      const comp = f.tipo === 'extrusao' ? f.comprimento : f.comprimento;
      out.push({ a: corpoNoMundo(m, corpo, 0, 0, 0), b: corpoNoMundo(m, corpo, 0, 0, comp) });
    } else if (f.tipo === 'varredura') {
      const path = caminhoDaVarredura(m, [corpo]);
      if (path) for (let i = 1; i < path.length; i++) out.push({ a: path[i - 1]!, b: path[i]! });
    }
  }
  return out;
}

/** Há corpo saindo fora do eixo da corrida (ramal fechado sem ligação, como o tê de inspeção)? */
function temRamalForaDoEixo(m: readonly number[], corpos: readonly CorpoResolvido[], a: Vec2, u: Vec2, raioMax: number): boolean {
  const n = normal(u);
  for (const seg of eixosDosCorpos(m, corpos)) {
    const len = dist(seg.a, seg.b);
    if (len < 1e-5) continue;
    const d = unidade({ x: seg.b.x - seg.a.x, y: seg.b.y - seg.a.y });
    const paralelo = Math.abs(d.x * u.x + d.y * u.y);
    if (len > raioMax * 0.4 && paralelo < 0.96) return true;
    for (const q of [seg.a, seg.b, pontoMedio(seg.a, seg.b)]) {
      const perp = Math.abs((q.x - a.x) * n.x + (q.y - a.y) * n.y);
      if (perp > raioMax * 1.8) return true;
    }
  }
  return false;
}

/** Paralelas à polilinha à distância `d` (positiva à esquerda), com quina em esquadro (miter limitado). */
function paralela(pts: readonly Vec2[], d: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const ant = i > 0 ? unidade({ x: pts[i]!.x - pts[i - 1]!.x, y: pts[i]!.y - pts[i - 1]!.y }) : null;
    const pro = i < pts.length - 1 ? unidade({ x: pts[i + 1]!.x - pts[i]!.x, y: pts[i + 1]!.y - pts[i]!.y }) : null;
    const t = ant && pro ? unidade({ x: ant.x + pro.x, y: ant.y + pro.y }) : (ant ?? pro)!;
    const nx = -t.y;
    const ny = t.x;
    const ref = ant ?? pro!;
    const cos = Math.max(0.35, nx * -ref.y + ny * ref.x);
    out.push({ x: pts[i]!.x + (nx * d) / cos, y: pts[i]!.y + (ny * d) / cos });
  }
  return out;
}

/** Faixa em torno da polilinha, com pontas planas perpendiculares à direção de cada ponta. */
function faixaDaPolilinha(pts: readonly Vec2[], meio: number): Ring {
  const esq = paralela(pts, meio);
  const dir = paralela(pts, -meio).reverse();
  return [...esq, ...dir];
}

/** Retângulo entre duas seções perpendiculares à direção `eixo`, com raios possivelmente diferentes. */
function entreSecoes(a: Vec2, b: Vec2, eixo: Vec2, raioA: number, raioB: number): Ring {
  const n = normal(eixo);
  return [
    { x: a.x + n.x * raioA, y: a.y + n.y * raioA },
    { x: b.x + n.x * raioB, y: b.y + n.y * raioB },
    { x: b.x - n.x * raioB, y: b.y - n.y * raioB },
    { x: a.x - n.x * raioA, y: a.y - n.y * raioA },
  ];
}

function luvaDaBoca(boca: BocaConexaoPlanta, raio: number): Ring | null {
  if (boca.profundidadeBolsa <= 1e-6 || Math.hypot(boca.direcao.x, boca.direcao.y) < 0.5) return null;
  const d = unidade(boca.direcao);
  const centro = { x: boca.ponto.x - d.x * (boca.profundidadeBolsa / 2), y: boca.ponto.y - d.y * (boca.profundidadeBolsa / 2) };
  return orientedRect(centro.x, centro.y, d.x, d.y, boca.profundidadeBolsa / 2, raio);
}

function maiorPoligono(m: MultiPolygon): Ring | null {
  let melhor: Ring | null = null;
  let area = 0;
  for (const poly of m) {
    const ring = poly[0];
    if (!ring || ring.length < 3) continue;
    const a = Math.abs(ringArea(ring));
    if (a > area) {
      area = a;
      melhor = ring;
    }
  }
  return melhor;
}

function unirPoligonos(polys: readonly Ring[]): Ring | null {
  const validos = polys.filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 1e-12);
  if (validos.length === 0) return null;
  if (validos.length === 1) return orientarCcw(validos[0]!);
  let m = union(...validos.map((r) => [[r]] as MultiPolygon));
  if (m.length > 1) {
    const fechado = closeGaps(m, 0.002);
    if (fechado.length > 0) m = fechado;
  }
  const ring = maiorPoligono(m);
  return ring ? orientarCcw(ring) : null;
}

/** Ponto de interseção da reta da boca (entrando na peça) com a reta da corrida. */
function cruzarComCorrida(boca: BocaConexaoPlanta, a: Vec2, u: Vec2): Vec2 | null {
  const db = unidade(boca.direcao);
  if (Math.hypot(db.x, db.y) < 0.5) return null;
  const rx = -db.x, ry = -db.y;
  const den = rx * u.y - ry * u.x;
  if (Math.abs(den) < 1e-6) return null;
  const dx = a.x - boca.ponto.x, dy = a.y - boca.ponto.y;
  const t = (dx * u.y - dy * u.x) / den;
  return { x: boca.ponto.x + rx * t, y: boca.ponto.y + ry * t };
}

function silhuetaDosCorpos(c: Component, corpos: readonly CorpoResolvido[]): Ring | null {
  const polys = projetarCorposPlanta([...corpos], 'medium', matrizDoComponente(c));
  const rings: Ring[] = [];
  for (const flat of polys) {
    const ring: Ring = [];
    for (let i = 0; i + 1 < flat.length; i += 2) ring.push({ x: flat[i]!, y: flat[i + 1]! });
    if (ring.length >= 3 && Math.abs(ringArea(ring)) > 1e-12) rings.push(ring);
  }
  return unirPoligonos(rings);
}

function construirGeometria(c: Component, res: ResolucaoFamilia): GeometriaConexaoPlanta | null {
  const corpos = (res.corpos ?? []).filter((q) => corpoNaPlanta(q, 'medium'));
  if (corpos.length === 0) return null;
  const papeis = new Set(corpos.map((q) => q.papel));
  const ehConexao = res.categoria === 'conexao_tubo' || papeis.has('conexao') || papeis.has('tampa');
  if (!ehConexao) return null;

  const m = matrizDoComponente(c);
  const ligacoes = ligacoesDoComponenteNoMundo(res, c);
  const bocas: BocaConexaoPlanta[] = ligacoes.map((l: LigacaoNoMundo) => {
    const dx = l.direcaoMundo[0], dy = l.direcaoMundo[1];
    const l2 = Math.hypot(dx, dy);
    const dir = l2 > 1e-8 ? { x: dx / l2, y: dy / l2 } : { x: 0, y: 0 };
    const bolsa = l.encaixe?.tipo === 'bolsa';
    return {
      id: l.id,
      nome: l.nome,
      ponto: { x: l.posicaoMundo[0], y: l.posicaoMundo[1] },
      direcao: dir,
      diametro: l.secao === 'redonda' ? l.diametro : 0,
      bolsa,
      profundidadeBolsa: bolsa ? (l.encaixe?.profundidade ?? 0) : 0,
    };
  });
  const diamCorpo = diametroDosCorpos(corpos);
  const diamRef = Math.max(diamCorpo, ...bocas.map((b) => b.diametro));

  if (bocas.length === 0 || bocas.some((b) => Math.hypot(b.direcao.x, b.direcao.y) < 0.2 || b.diametro <= 0)) {
    const contorno = silhuetaDosCorpos(c, corpos);
    const eixo = contorno ? [contorno[0]!, contorno[Math.floor(contorno.length / 2)]!] : [];
    return { contorno, bocas, eixo, diametroReferencia: diamRef };
  }

  let contorno: Ring | null = null;
  let eixo: Vec2[] = [];

  if (bocas.length === 2) {
    const [a, b] = [bocas[0]!, bocas[1]!];
    const dot = a.direcao.x * b.direcao.x + a.direcao.y * b.direcao.y;
    if (dot < -0.95) {
      const u = unidade({ x: b.direcao.x - a.direcao.x, y: b.direcao.y - a.direcao.y });
      const raioMax = Math.max(a.diametro, b.diametro, diamCorpo) / 2;
      if (temRamalForaDoEixo(m, corpos, a.ponto, u, raioMax)) {
        contorno = silhuetaDosCorpos(c, corpos);
      } else if (Math.abs(a.diametro - b.diametro) > Math.max(a.diametro, b.diametro) * 0.02) {
        // Redução: trapézio entre as duas bocas; o deslocamento das ligações deixa um dos lados reto na excêntrica.
        contorno = unirPoligonos([entreSecoes(a.ponto, b.ponto, u, a.diametro / 2, b.diametro / 2)]);
      } else {
        const central = Math.min(a.diametro, b.diametro, diamCorpo > 0 ? diamCorpo : Infinity) / 2;
        const partes: Ring[] = [entreSecoes(a.ponto, b.ponto, u, central, central)];
        if (diamCorpo > a.diametro + 1e-4) {
          for (const boca of [a, b]) {
            const luva = luvaDaBoca(boca, diamCorpo / 2);
            if (luva) partes.push(luva);
          }
        }
        contorno = unirPoligonos(partes);
      }
      eixo = [a.ponto, b.ponto];
    } else {
      const path = caminhoDaVarredura(m, corpos);
      const tol = Math.max(0.003, Math.max(a.diametro, b.diametro) * 0.15);
      if (path && path.length >= 2) {
        const inicio = path[0]!, fim = path[path.length - 1]!;
        const ordenado = [...path];
        if (dist(inicio, a.ponto) <= tol && dist(fim, b.ponto) <= tol) {
          ordenado[0] = a.ponto;
          ordenado[ordenado.length - 1] = b.ponto;
        } else if (dist(inicio, b.ponto) <= tol && dist(fim, a.ponto) <= tol) {
          ordenado.reverse();
          ordenado[0] = a.ponto;
          ordenado[ordenado.length - 1] = b.ponto;
        }
        const pontasOk = dist(ordenado[0]!, a.ponto) <= tol && dist(ordenado[ordenado.length - 1]!, b.ponto) <= tol;
        if (pontasOk) {
          const central = Math.min(a.diametro, b.diametro, diamCorpo > 0 ? diamCorpo : Infinity) / 2;
          const partes: Ring[] = [faixaDaPolilinha(ordenado, central)];
          if (diamCorpo > Math.max(a.diametro, b.diametro) + 1e-4) {
            for (const boca of [a, b]) {
              const luva = luvaDaBoca(boca, diamCorpo / 2);
              if (luva) partes.push(luva);
            }
          }
          contorno = unirPoligonos(partes);
          eixo = ordenado;
        }
      }
      if (!contorno) contorno = silhuetaDosCorpos(c, corpos);
      if (eixo.length === 0) eixo = [a.ponto, b.ponto];
    }
  } else if (bocas.length >= 3) {
    let iA = -1, iB = -1, melhor = 0.8;
    for (let i = 0; i < bocas.length; i++) {
      for (let j = i + 1; j < bocas.length; j++) {
        const dot = bocas[i]!.direcao.x * bocas[j]!.direcao.x + bocas[i]!.direcao.y * bocas[j]!.direcao.y;
        if (-dot > melhor) {
          melhor = -dot;
          iA = i;
          iB = j;
        }
      }
    }
    if (iA >= 0 && iB >= 0) {
      const a = bocas[iA]!, b = bocas[iB]!;
      const u = unidade({ x: b.direcao.x - a.direcao.x, y: b.direcao.y - a.direcao.y });
      const partes: Ring[] = [entreSecoes(a.ponto, b.ponto, u, a.diametro / 2, b.diametro / 2)];
      let ok = true;
      for (let k = 0; k < bocas.length; k++) {
        if (k === iA || k === iB) continue;
        const ramal = bocas[k]!;
        const cruz = cruzarComCorrida(ramal, a.ponto, u);
        if (!cruz) {
          ok = false;
          break;
        }
        const dRamal = unidade(ramal.direcao);
        const r = ramal.diametro / 2;
        partes.push(entreSecoes(ramal.ponto, cruz, { x: -dRamal.x, y: -dRamal.y }, r, r));
      }
      if (ok) contorno = unirPoligonos(partes);
      eixo = [a.ponto, b.ponto];
    }
    if (!contorno) contorno = silhuetaDosCorpos(c, corpos);
  } else {
    contorno = silhuetaDosCorpos(c, corpos);
    if (contorno) eixo = [contorno[0]!, contorno[Math.floor(contorno.length / 2)]!];
  }

  if (!contorno) return { contorno: null, bocas, eixo, diametroReferencia: diamRef };
  return { contorno: orientarCcw(contorno), bocas, eixo, diametroReferencia: diamRef };
}
