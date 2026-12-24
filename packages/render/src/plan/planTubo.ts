import { ringArea, union, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { corpoNaPlanta, dominioDaFamiliaDeTubo, geometriaConexaoPlanta, type CorpoResolvido, type DetalhePlanta, type ResolucaoFamilia } from '@hestia/engine';
import { classeDoEletroduto, matrizDoComponente, type Component, type ConjuntoSimbolos, type Id, type Lang, type ModoPlantaPlaca, type Project } from '@hestia/model';
import { estiloDoSistema } from './planEstiloSistema.ts';
export { estiloDoSistema } from './planEstiloSistema.ts';
import { mix } from './color.ts';
import { corDoPapel } from './planComponentsGeo.ts';
import type { Espessura, FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { algumaEtiquetaLigada, type EtiquetasMep } from '@hestia/model';
import { ancoraEtiquetaTubo, PRIORIDADE_ETIQUETA, textoEtiquetaTubo, type EtiquetaMep } from './planEtiquetasMep.ts';

/*
 * Tubos e conexões MEP na planta (ficha D1, Q1 a Q3). A representação sai dos CORPOS reais da família (extrusão e varredura de
 * perfil circular), sem tabela de diâmetros: o raio é o do contorno externo do perfil resolvido.
 *  - corpo de papel `tubo`: duas linhas paralelas a ±raio do eixo (vertical = anel); sem tampa nas pontas.
 *  - corpo de papel `conexao`: contorno da UNIÃO das pegadas (bolsa = degrau do contorno; tê e luva sem linhas internas; curva =
 *    faixa de arcos concêntricos, pelo caminho da varredura).
 *  - escala pequena (largura do tubo < `LARGURA_MIN_PX`): só o eixo (linha simples), como a parede vira linha abaixo de 5 px.
 *  - eletroduto elétrico (elétrica, lógica/telefone) abaixo ou no nível do piso do pavimento: traço tracejado, por trecho;
 *    teto, forro, parede e prumada continuam contínuos. Tubos de água, esgoto, gás e incêndio não mudam.
 * Componente que não é só de corpos circulares tubo/conexão devolve `null` e segue pelo desenho de antes.
 */

/** Abaixo desta largura de tela (px) o tubo vira linha simples; é uma regra de desenho, não de norma. */
export const LARGURA_MIN_PX = 4;
/** A partir desta largura (px) o eixo tracejado aparece entre as duas linhas. */
const LARGURA_EIXO_PX = 16;
const LADOS_CIRCULO = 24;
const TRACO_ELETRODUTO_MM = 0.3;
/** Traçado do eletroduto no piso na planta, na prancha e na impressão (exportado como DASHED no DXF da prancha). */
export const TRACEJADO_ELETRODUTO_PISO: [number, number] = [4, 3];

export interface OpcoesTubo {
  /** Zoom da vista (px/m); ausente = escala adequada (duas linhas, sem eixo). */
  zoom?: number;
  /** Registra o limiar de zoom consultado (a chave da geometria passa a depender dele). */
  limiar?: (z: number) => void;
  /** Rótulo curto (DN e declividade) sobre o tubo. Desligado por padrão. */
  rotulo?: boolean;
  /** Etiquetas MEP ligadas (ficha F8). Com alguma ligada, o `rotulo` antigo não vale. */
  etiquetas?: EtiquetasMep;
  /** Escala do papel (1:N) para o texto da etiqueta em mm de papel. */
  escala?: number;
  /** Nome do sistema do tubo (árvore de sistemas), quando há. */
  sistema?: string;
  /** Onde as etiquetas entram (a colisão é resolvida por quem junta a planta); ausente = saem em `labels`. */
  sink?: EtiquetaMep[];
  /** Conjunto de símbolos ativo desta vista; ausente = os símbolos das famílias. */
  conjuntoSimbolos?: ConjuntoSimbolos;
  /** Planta da vista (para o número da chamada da placa seguir a legenda da mesma vista). */
  planId?: Id;
  /** Opção da vista para as placas: face rebatida no plano (padrão) ou símbolo com código. */
  modoPlaca?: ModoPlantaPlaca;
  /** Idioma dos textos padrão das placas e das chamadas. */
  lang?: Lang;
  /** Prancha/PDF: placas sempre completas, sem a versão simplificada da tela afastada. */
  placaCompleta?: boolean;
  /** Família é eletroduto elétrico (categoria `eletroduto` na disciplina elétrica); ausente = deduz pela categoria resolvida. */
  eletrodutoEletrico?: boolean;
  /** Quadro da vista em metros do modelo (prancha/PDF): a anotação procura área livre já dentro dele. */
  quadro?: { minX: number; minY: number; maxX: number; maxY: number };
  /** Espessura e cor da linha das instalações na tabela de penas; ausente = projeto sem a tabela. */
  penaRede?: Espessura & { color?: string };
  /** Projeto da vista (para a geometria compartilhada das conexões); ausente = só tubos pelo caminho de corpos. */
  projeto?: Project;
  /** Trecho secundário de um percurso já anotado: não repete o rótulo do tubo (um por percurso). */
  semEtiquetaTubo?: boolean;
  /** Planta elétrica: textos dos pontos, diâmetro e fiação posicionados sem sobreposição. */
  eletricaLegivel?: boolean;
}

type Forma =
  | { tipo: 'reta'; a: Vec2; b: Vec2; dz: number; za: number }
  | { tipo: 'caminho'; pts: Vec2[]; zMin: number; zMax: number }
  | { tipo: 'vertical'; c: Vec2; za: number; dz: number };
interface Parte { corpo: CorpoResolvido; forma: Forma; raio: number; furo: number }
function dominioDoTubo(c: Component, res: { ligacoes?: ResolucaoFamilia['ligacoes'] }, projeto?: Project): string | undefined {
  const daLig = res.ligacoes?.find((l) => typeof l.dominio === 'string')?.dominio;
  if (daLig) return daLig;
  return projeto ? (dominioDaFamiliaDeTubo(c.familyId, projeto) ?? undefined) : undefined;
}


const noMundo = (m: number[], c: CorpoResolvido, x: number, y: number, z: number): [number, number, number] => {
  const r = c.rotacao;
  const fx = r[0]! * x + r[1]! * y + r[2]! * z + c.origem[0];
  const fy = r[3]! * x + r[4]! * y + r[5]! * z + c.origem[1];
  const fz = r[6]! * x + r[7]! * y + r[8]! * z + c.origem[2];
  return [m[0]! * fx + m[4]! * fy + m[8]! * fz + m[12]!, m[1]! * fx + m[5]! * fy + m[9]! * fz + m[13]!, m[2]! * fx + m[6]! * fy + m[10]! * fz + m[14]!];
};

/** Raio do perfil se for circular (todos os pontos à mesma distância do centro, ±3%); senão `null`. */
function raioCircular(externo: number[]): number | null {
  if (externo.length < 16) return null;
  let max = 0, min = Infinity;
  for (let i = 0; i + 1 < externo.length; i += 2) { const d = Math.hypot(externo[i]!, externo[i + 1]!); if (d > max) max = d; if (d < min) min = d; }
  return max > 1e-6 && min >= max * 0.97 ? max : null;
}

function raioDoFuro(furos: number[][]): number {
  const f = furos[0];
  if (!f || f.length < 6) return 0;
  let m = 0;
  for (let i = 0; i + 1 < f.length; i += 2) m = Math.max(m, Math.hypot(f[i]!, f[i + 1]!));
  return m;
}

/** Linha no meio do lado comprido da caixa do contorno; vazio quando ele é quase quadrado (peça vista de topo). */
function eixoDoContorno(contorno: readonly Vec2[]): Vec2[] {
  const xs = contorno.map((q) => q.x);
  const ys = contorno.map((q) => q.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [w, h] = [x1 - x0, y1 - y0];
  if (Math.max(w, h) < 1.5 * Math.min(w, h)) return [];
  return w > h ? [{ x: x0, y: (y0 + y1) / 2 }, { x: x1, y: (y0 + y1) / 2 }] : [{ x: (x0 + x1) / 2, y: y0 }, { x: (x0 + x1) / 2, y: y1 }];
}

function parteDoCorpo(c: CorpoResolvido, m: number[]): Parte | null {
  const f = c.forma;
  if (f.tipo !== 'extrusao' && f.tipo !== 'varredura') return null;
  const raio = raioCircular(f.perfil.externo);
  if (raio === null) return null;
  const furo = raioDoFuro(f.perfil.furos);
  if (f.tipo === 'extrusao') {
    const p0 = noMundo(m, c, 0, 0, 0), p1 = noMundo(m, c, 0, 0, f.comprimento);
    const a = { x: p0[0], y: p0[1] }, b = { x: p1[0], y: p1[1] };
    const dz = p1[2] - p0[2];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) return { corpo: c, forma: { tipo: 'vertical', c: a, za: p0[2], dz }, raio, furo };
    return { corpo: c, forma: { tipo: 'reta', a, b, dz, za: p0[2] }, raio, furo };
  }
  const pts: Vec2[] = [];
  let zA = 0;
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i + 2 < f.caminho.pontos.length; i += 3) {
    const w = noMundo(m, c, f.caminho.pontos[i]!, f.caminho.pontos[i + 1]!, f.caminho.pontos[i + 2]!);
    if (i === 0) zA = w[2];
    if (w[2] < zMin) zMin = w[2];
    if (w[2] > zMax) zMax = w[2];
    const ult = pts[pts.length - 1];
    if (!ult || Math.hypot(w[0] - ult.x, w[1] - ult.y) > 1e-6) pts.push({ x: w[0], y: w[1] });
  }
  if (pts.length < 2) {
    return pts.length === 1 ? { corpo: c, forma: { tipo: 'vertical', c: pts[0]!, za: zA, dz: 0 }, raio, furo } : null;
  }
  return { corpo: c, forma: { tipo: 'caminho', pts, zMin: Number.isFinite(zMin) ? zMin : zA, zMax: Number.isFinite(zMax) ? zMax : zA }, raio, furo };
}

const unit = (dx: number, dy: number): Vec2 => { const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };

/** Paralelas à polilinha a distância `d` (positiva à esquerda), com quina em esquadro (miter limitado) nos vértices. */
function paralela(pts: readonly Vec2[], d: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const ant = i > 0 ? unit(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y) : null;
    const pro = i < pts.length - 1 ? unit(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y) : null;
    const t = ant && pro ? unit(ant.x + pro.x, ant.y + pro.y) : (ant ?? pro)!;
    const nx = -t.y, ny = t.x;
    const ref = ant ?? pro!;
    const cos = Math.max(0.35, nx * -ref.y + ny * ref.x);
    out.push({ x: pts[i]!.x + (nx * d) / cos, y: pts[i]!.y + (ny * d) / cos });
  }
  return out;
}

function circulo(c: Vec2, r: number): Ring {
  const ring: Ring = [];
  for (let i = 0; i < LADOS_CIRCULO; i++) { const a = (2 * Math.PI * i) / LADOS_CIRCULO; ring.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }); }
  return ring;
}

const eixoDe = (f: Forma): Vec2[] => (f.tipo === 'reta' ? [f.a, f.b] : f.tipo === 'caminho' ? f.pts : [f.c]);

function pegada(p: Parte): Ring {
  const f = p.forma;
  if (f.tipo === 'vertical') return circulo(f.c, p.raio);
  const pts = eixoDe(f);
  const ring = [...paralela(pts, p.raio), ...paralela(pts, -p.raio).reverse()];
  return ringArea(ring) < 0 ? ring.reverse() : ring;
}

/** Rótulo curto: DN do componente e, se inclinado, a declividade (tan da inclinação) em %. */
function rotuloDoTubo(c: Component, partes: Parte[]): LabelOp | null {
  const alvo = partes.find((p) => p.corpo.papel === 'tubo' && p.forma.tipo === 'reta');
  if (!alvo || alvo.forma.tipo !== 'reta') return null;
  const dn = c.values?.DN;
  const partesTxt: string[] = [];
  if (typeof dn === 'number') partesTxt.push(`DN ${Math.round(dn)}`);
  const { a, b, dz } = alvo.forma;
  const decl = Math.abs(dz) / Math.hypot(b.x - a.x, b.y - a.y);
  if (decl > 1e-4) partesTxt.push(`${(decl * 100).toFixed(1).replace('.', ',')}%`); // units-ok: declividade em porcentagem, não é medida de projeto
  if (partesTxt.length === 0) return null;
  let ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (ang > 90) ang -= 180;
  if (ang < -90) ang += 180;
  return { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, text: partesTxt.join('  '), tone: 'soft', fontPx: 10, rotation: -ang, center: true };
}

/** Etiquetas (ficha F8) de cada trecho reto ou prumada do tubo; o texto vem de `textoEtiquetaTubo`, vazio = sem etiqueta. */
function etiquetasDoTubo(c: Component, partes: Parte[], opc: OpcoesTubo): LabelOp[] {
  const out: LabelOp[] = [];
  const dn = c.values?.DN;
  for (const p of partes) {
    if (p.corpo.papel !== 'tubo' || (p.forma.tipo !== 'reta' && p.forma.tipo !== 'vertical')) continue;
    const f = p.forma;
    const reta = f.tipo === 'reta';
    const comp = reta ? Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y) : 0;
    const texto = textoEtiquetaTubo({
      dn: typeof dn === 'number' ? dn : undefined,
      zInicio: f.za,
      zFim: f.za + f.dz,
      vertical: !reta,
      declividade: reta && comp > 1e-6 ? Math.abs(f.dz) / comp : 0,
      sistema: opc.sistema,
    }, opc.etiquetas!);
    if (!texto) continue;
    const ancora = reta ? ancoraEtiquetaTubo(f.a, f.b, p.raio, opc.escala!) : ancoraEtiquetaTubo(f.c, undefined, p.raio, opc.escala!);
    out.push({ at: ancora.at, text: texto, tone: 'soft', center: true, rotation: ancora.rotation, papel: ancora.papel });
  }
  return out;
}

/** Resultado do desenho do tubo guardado no mesmo cálculo em cache; `limiares` reexecuta o registro de zoom em acertos. */
interface ResultadoTuboPlanta {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
  limiares: number[];
}

const CACHE_TUBO_PLANTA = new WeakMap<Component, { res: unknown; porChave: Map<string, ResultadoTuboPlanta> }>();
const TETO_CACHE_TUBO_PLANTA = 8;
const estatisticasTubo = { calculos: 0, acertos: 0 };
const ID_VALORES_TUBO = new WeakMap<object, number>();
let proximoIdValoresTubo = 1;

/** Contadores para os testes de fluidez: cálculos e acertos do desenho do tubo (classificação inclusa no mesmo cálculo). */
export function estatisticasTuboPlanta(): { calculos: number; acertos: number } {
  return { ...estatisticasTubo };
}

export function zerarEstatisticasTuboPlanta(): void {
  estatisticasTubo.calculos = 0;
  estatisticasTubo.acertos = 0;
}

function idDosValoresDoTubo(v: object | undefined): string {
  if (!v) return '';
  let id = ID_VALORES_TUBO.get(v);
  if (id === undefined) {
    id = proximoIdValoresTubo++;
    ID_VALORES_TUBO.set(v, id);
  }
  return String(id);
}

function chaveDoTubo(c: Component, theme: PlanTheme, detalhe: DetalhePlanta, sombreado: boolean, aramado: boolean, opc: OpcoesTubo, eletrico: boolean, categoria: string, dominio = ''): string {
  const [inc, giro] = c.inclinacao ?? [0, 0];
  return [
    theme.inkSoft, theme.bg, detalhe, sombreado ? 1 : 0, aramado ? 1 : 0,
    opc.zoom ?? '', opc.rotulo === true ? 1 : 0, opc.escala ?? '', opc.sistema ?? '',
    JSON.stringify(opc.etiquetas ?? null), eletrico ? 1 : 0, categoria, dominio, opc.semEtiquetaTubo === true ? 1 : 0, opc.eletricaLegivel === true ? 1 : 0,
    c.x, c.y, c.z, c.rotation, c.mirrored ? 1 : 0, inc, giro, c.typeId ?? '', idDosValoresDoTubo(c.values), idDosValoresDoTubo(c.ligacoes),
  ].join('|');
}

function classificarParte(p: Parte, eletrico: boolean): boolean {
  if (!eletrico) return false;
  const f = p.forma;
  if (f.tipo === 'vertical') return false;
  if (f.tipo === 'reta') return classeDoEletroduto(f.za, f.za + f.dz) === 'piso';
  return classeDoEletroduto(f.zMin, f.zMax) === 'piso';
}

/** Faixa de cota (z do mundo, como `noMundo`) dos corpos visíveis da conexão, para o tracejado do eletroduto no piso. */
function zDosCorposDaConexao(c: Component, corpos: readonly CorpoResolvido[]): { zMin: number; zMax: number } {
  const m = matrizDoComponente(c);
  let zMin = Infinity;
  let zMax = -Infinity;
  const ver = (q: number[]): void => {
    if (q[2]! < zMin) zMin = q[2]!;
    if (q[2]! > zMax) zMax = q[2]!;
  };
  for (const corpo of corpos) {
    const f = corpo.forma;
    if (f.tipo === 'extrusao' || f.tipo === 'transicao' || f.tipo === 'varreduraMesclada') {
      ver(noMundo(m, corpo, 0, 0, 0));
      if (f.tipo !== 'varreduraMesclada') ver(noMundo(m, corpo, 0, 0, f.comprimento));
    } else if (f.tipo === 'varredura') {
      for (let i = 0; i + 2 < f.caminho.pontos.length; i += 3) ver(noMundo(m, corpo, f.caminho.pontos[i]!, f.caminho.pontos[i + 1]!, f.caminho.pontos[i + 2]!));
    }
  }
  return Number.isFinite(zMin) && Number.isFinite(zMax) ? { zMin, zMax } : { zMin: 0, zMax: 0 };
}

/** Conexão de tubo na planta: um contorno único do gerador compartilhado (tela, folha e exportação). */
function desenharConexaoNaPlanta(
  c: Component,
  res: ResolucaoFamilia,
  corpos: readonly CorpoResolvido[],
  theme: PlanTheme,
  sombreado: boolean,
  aramado: boolean,
  opc: OpcoesTubo,
  eletrico: boolean,
  dominio?: string,
): ResultadoTuboPlanta | null {
  const projeto = opc.projeto;
  const geo = projeto ? geometriaConexaoPlanta(projeto, c, res) : null;
  if (!geo || !geo.contorno) return null;
  const estiloSis = estiloDoSistema(dominio);
  const cor = estiloSis.color ?? theme.inkSoft;
  const fills: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  const limiares: number[] = [];
  const zr = zDosCorposDaConexao(c, corpos);
  const dash = eletrico && classeDoEletroduto(zr.zMin, zr.zMax) === 'piso' ? { dash: TRACEJADO_ELETRODUTO_PISO } : estiloSis.dash ? { dash: estiloSis.dash } : {};
  const maiorDe = Math.max(geo.diametroReferencia, 1e-6);
  const zoom = opc.zoom;
  const registrarLimiar = (z: number): void => { limiares.push(z); opc.limiar?.(z); };
  if (zoom !== undefined) registrarLimiar(LARGURA_MIN_PX / maiorDe);
  // Planta elétrica: o eletroduto é uma linha só, como o fio do desenho.
  const unifilar = opc.eletricaLegivel === true && eletrico;
  const simples = unifilar || (zoom !== undefined && maiorDe * zoom < LARGURA_MIN_PX);
  const peso = unifilar && opc.escala !== undefined ? { papel: { mm: TRACO_ELETRODUTO_MM, escala: opc.escala } } : {};
  if (simples) {
    // Curva em plano vertical não tem eixo: na planta elétrica segue o comprimento do contorno, para a linha não falhar.
    const pts = geo.eixo.length >= 2 ? geo.eixo : unifilar ? eixoDoContorno(geo.contorno) : geo.contorno.slice(0, 2);
    // Toco menor que meio milímetro no papel (curva vista de topo) só suja o desenho.
    const curto = unifilar && opc.escala !== undefined && pts.length === 2 && Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y) < (0.5 * opc.escala) / 1000;
    if (pts.length >= 2 && !curto) strokes.push({ pts, closed: false, widthPx: 1, color: cor, alpha: 1, ...dash, ...peso });
  } else {
    if (!aramado) {
      const corFill = sombreado ? corDoPapel(c, 'lateral') : undefined;
      fills.push({ polygons: [[geo.contorno]], color: corFill ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: corFill ? 1 : 0.85 });
    }
    strokes.push({ pts: geo.contorno, closed: true, widthPx: 1, color: cor, alpha: 1, ...dash });
    // O limiar do eixo vale nos dois sentidos: registrado também abaixo dele, para a aproximação refazer o desenho.
    if (zoom !== undefined) registrarLimiar(LARGURA_EIXO_PX / maiorDe);
    if (zoom !== undefined && maiorDe * zoom >= LARGURA_EIXO_PX) {
      if (geo.eixo.length >= 2) strokes.push({ pts: geo.eixo, closed: false, widthPx: 1, color: cor, alpha: 0.5, dash: [8, 3] });
    }
  }
  return { fills, strokes, labels, limiares };
}

/**
 * Fills, traços e textos do tubo/conexão na planta, ou `null` se o componente não é de corpos circulares tubo/conexão
 * (sem peças de marcenaria, sem corpo fora desses papéis). A classificação do eletroduto no piso entra no mesmo cálculo
 * guardado em cache do desenho.
 */
export function tuboNaPlanta(
  c: Component,
  res: Pick<ResolucaoFamilia, 'corpos' | 'pecas' | 'ligacoes'> & { categoria?: string },
  theme: PlanTheme,
  detalhe: DetalhePlanta,
  sombreado: boolean,
  aramado: boolean,
  opc: OpcoesTubo = {},
): { fills: FillOp[]; strokes: StrokeOp[]; labels: LabelOp[] } | null {
  const corpos = (res.corpos ?? []).filter((q) => corpoNaPlanta(q, detalhe));
  if (corpos.length === 0 || res.pecas.length > 0 || detalhe === 'coarse') return null;
  const papeis = new Set(corpos.map((q) => q.papel));
  const soTuboOuConexao = [...papeis].every((q) => q === 'tubo' || q === 'conexao');
  const conexaoComTampa = res.categoria === 'conexao_tubo' && !papeis.has('tubo') && [...papeis].every((q) => q === 'conexao' || q === 'tampa');
  if (!soTuboOuConexao && !conexaoComTampa) return null;
  const eletrico = opc.eletrodutoEletrico ?? res.categoria === 'eletroduto';
  const categoria = res.categoria ?? '';
  const dominio = dominioDoTubo(c, res, opc.projeto);
  const chave = chaveDoTubo(c, theme, detalhe, sombreado, aramado, opc, eletrico, categoria, dominio ?? '');
  const guardado = CACHE_TUBO_PLANTA.get(c);
  if (guardado && guardado.res === res) {
    const entrada = guardado.porChave.get(chave);
    if (entrada) {
      estatisticasTubo.acertos += 1;
      for (const z of entrada.limiares) opc.limiar?.(z);
      if (opc.sink !== undefined && opc.etiquetas !== undefined && algumaEtiquetaLigada(opc.etiquetas) && opc.escala !== undefined) {
        for (const label of entrada.labels) opc.sink.push({ label, prioridade: PRIORIDADE_ETIQUETA.tubo });
        return { fills: entrada.fills, strokes: entrada.strokes, labels: [] };
      }
      return { fills: entrada.fills, strokes: entrada.strokes, labels: entrada.labels };
    }
  }
  estatisticasTubo.calculos += 1;

  const ehConexao = res.categoria === 'conexao_tubo' || (soTuboOuConexao ? !papeis.has('tubo') && papeis.has('conexao') : conexaoComTampa);
  if (ehConexao) {
    const daConexao = desenharConexaoNaPlanta(c, res as ResolucaoFamilia, corpos, theme, sombreado, aramado, opc, eletrico, dominio);
    if (daConexao) {
      const porChave = guardado && guardado.res === res ? guardado.porChave : new Map<string, ResultadoTuboPlanta>();
      if (!guardado || guardado.res !== res) CACHE_TUBO_PLANTA.set(c, { res: res as ResolucaoFamilia, porChave });
      porChave.set(chave, daConexao);
      if (porChave.size > TETO_CACHE_TUBO_PLANTA) {
        const maisAntiga = porChave.keys().next().value;
        if (maisAntiga !== undefined) porChave.delete(maisAntiga);
      }
      return { fills: daConexao.fills, strokes: daConexao.strokes, labels: daConexao.labels };
    }
    return null;
  }

  const m = matrizDoComponente(c);
  const partes: Parte[] = [];
  for (const q of corpos) {
    const p = parteDoCorpo(q, m);
    if (!p) return null;
    partes.push(p);
  }

  const estiloSis = estiloDoSistema(dominio);
  const cor = estiloSis.color ?? theme.inkSoft;
  const strokes: StrokeOp[] = [];
  const fills: FillOp[] = [];
  const linha = (pts: Vec2[], closed: boolean, extra: Partial<StrokeOp> = {}): void => { strokes.push({ pts, closed, widthPx: 1, color: cor, alpha: 1, ...(estiloSis.dash ? { dash: estiloSis.dash } : {}), ...extra }); };
  const labels: LabelOp[] = [];
  const limiares: number[] = [];
  const registrarLimiar = (z: number): void => { limiares.push(z); opc.limiar?.(z); };
  const dashPiso = (p: Parte): Partial<StrokeOp> => (classificarParte(p, eletrico) ? { dash: TRACEJADO_ELETRODUTO_PISO } : {});

  const maiorDe = Math.max(...partes.map((p) => 2 * p.raio));
  const zoom = opc.zoom;
  if (zoom !== undefined) registrarLimiar(LARGURA_MIN_PX / maiorDe);
  const unifilar = opc.eletricaLegivel === true && eletrico;
  const simples = unifilar || (zoom !== undefined && maiorDe * zoom < LARGURA_MIN_PX);
  const peso = unifilar && opc.escala !== undefined ? { papel: { mm: TRACO_ELETRODUTO_MM, escala: opc.escala } } : {};

  if (simples) {
    for (const p of partes) {
      const extra = { ...dashPiso(p), ...peso };
      // Na planta elétrica a subida ou descida não vira um ponto solto sobre a linha.
      if (p.forma.tipo === 'vertical') {
        if (!unifilar) linha(circulo(p.forma.c, p.raio), true, extra);
      } else linha(eixoDe(p.forma), false, extra);
    }
  } else {
    const aneis = partes.map(pegada);
    if (!aramado) {
      const corFill = sombreado ? corDoPapel(c, 'lateral') : undefined;
      fills.push({ polygons: aneis.map((r) => [r]), color: corFill ?? mix(theme.bg, theme.inkSoft, 0.07), alpha: corFill ? 1 : 0.85 });
    }
    const conexoes = partes.filter((p) => p.corpo.papel === 'conexao');
    const porTraco = new Map<boolean, Parte[]>();
    for (const p of conexoes) {
      const tracejada = classificarParte(p, eletrico);
      const grupo = porTraco.get(tracejada);
      if (grupo) grupo.push(p);
      else porTraco.set(tracejada, [p]);
    }
    for (const [tracejada, grupo] of porTraco) {
      const solido: MultiPolygon = grupo.length > 0 ? union(...grupo.map((p): MultiPolygon => [[pegada(p)]])) : [];
      for (const poly of solido) for (const ring of poly) linha(ring, true, tracejada ? { dash: TRACEJADO_ELETRODUTO_PISO } : {});
    }
    for (const p of partes) {
      if (p.corpo.papel !== 'tubo') continue;
      const f = p.forma;
      if (f.tipo === 'vertical') {
        linha(circulo(f.c, p.raio), true);
        if (p.furo > 0) linha(circulo(f.c, p.furo), true, { alpha: 0.6 });
      } else {
        const pts = eixoDe(f);
        const extra = dashPiso(p);
        linha(paralela(pts, p.raio), false, extra);
        linha(paralela(pts, -p.raio), false, extra);
      }
    }
    if (zoom !== undefined) registrarLimiar(LARGURA_EIXO_PX / maiorDe);
    if (zoom !== undefined && maiorDe * zoom >= LARGURA_EIXO_PX) {
      for (const p of partes) if (p.forma.tipo !== 'vertical') linha(eixoDe(p.forma), false, { alpha: 0.5, dash: [8, 3] });
    }
  }
  // Seta de fluxo do esgoto inclinado: aponta para a cota menor (sentido da queda), na cor do sistema.
  if (dominio === 'esgoto') {
    for (const p of partes) {
      const f = p.forma;
      if (f.tipo !== 'reta' || Math.abs(f.dz) < 0.002) continue;
      const dx = f.b.x - f.a.x, dy = f.b.y - f.a.y;
      const L = Math.hypot(dx, dy);
      if (L < 0.1) continue;
      const dir = f.dz < 0 ? 1 : -1;
      const mx = (f.a.x + f.b.x) / 2, my = (f.a.y + f.b.y) / 2;
      const ux = (dx / L) * dir, uy = (dy / L) * dir;
      const ah = Math.max(p.raio * 2.2, 0.05);
      const nx = -uy, ny = ux;
      const ponta = { x: mx + ux * ah, y: my + uy * ah };
      linha([{ x: mx - ux * ah, y: my - uy * ah }, ponta], false, { widthPx: 1 });
      linha([ponta, { x: ponta.x - ux * ah * 0.7 + nx * ah * 0.45, y: ponta.y - uy * ah * 0.7 + ny * ah * 0.45 }], false, { widthPx: 1 });
      linha([ponta, { x: ponta.x - ux * ah * 0.7 - nx * ah * 0.45, y: ponta.y - uy * ah * 0.7 - ny * ah * 0.45 }], false, { widthPx: 1 });
      break;
    }
  }
  const etiquetasLigadas = opc.etiquetas !== undefined && algumaEtiquetaLigada(opc.etiquetas) && opc.escala !== undefined;
  if (opc.semEtiquetaTubo !== true) {
    if (etiquetasLigadas) {
      labels.push(...etiquetasDoTubo(c, partes, opc));
    } else if (opc.rotulo) {
      const rot = rotuloDoTubo(c, partes);
      if (rot) labels.push(rot);
    }
  }
  const resultado: ResultadoTuboPlanta = { fills, strokes, labels, limiares };
  const porChave = guardado && guardado.res === res ? guardado.porChave : new Map<string, ResultadoTuboPlanta>();
  if (!guardado || guardado.res !== res) CACHE_TUBO_PLANTA.set(c, { res, porChave });
  porChave.set(chave, resultado);
  if (porChave.size > TETO_CACHE_TUBO_PLANTA) {
    const maisAntiga = porChave.keys().next().value;
    if (maisAntiga !== undefined) porChave.delete(maisAntiga);
  }
  if (opc.sink !== undefined && etiquetasLigadas) {
    for (const label of resultado.labels) opc.sink.push({ label, prioridade: PRIORIDADE_ETIQUETA.tubo });
    return { fills: resultado.fills, strokes: resultado.strokes, labels: [] };
  }
  return { fills: resultado.fills, strokes: resultado.strokes, labels: resultado.labels };
}
