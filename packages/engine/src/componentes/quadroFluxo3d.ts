import {
  ID_QUADRO_ELETRICO,
  circuitoDoFio,
  fiosEfetivosDoQuadro,
  pontosDeConexaoDoQuadro,
  levelElevation,
  resolverFluxoDoQuadro,
  valoresDaPortaDoQuadro,
  type Component,
  type Corpo,
  type Ponto3,
  type Project,
} from '@hestia/model';

/*
 * Geometria 3D do FLUXO dos circuitos do quadro (ficha elet-quadro-fluxo): para cada circuito com módulo atribuído,
 * três condutores finos (fase, neutro e terra), nas cores do isolamento, do borne inferior do módulo até a entrada de
 * eletroduto escolhida e daí, pelas ligações existentes, até o primeiro ponto do circuito. A geometria é própria,
 * paramétrica e local à família do quadro (metros); o render multiplica pela matriz da instância e pela cota do nível.
 * Só é construída com o interior aberto (porta aberta ou `mostrarInterior`) e a opção `mostrarFiacao` ligada. O cache
 * do cálculo é por circuito (modelo) e esta conversão só gera malha para os fluxos já resolvidos. O condutor interno que
 * a fiação física do quadro já desenha (mesmo circuito e função) não é repetido aqui, para não haver cabo sobre cabo.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const FACE: Ponto3 = ['0', '0', '0'];

export interface DiagnosticoFluxo3d {
  calculos: number;
  acertos: number;
  corpos: number;
  reset(): void;
}

export const diagnosticoFluxo3d: DiagnosticoFluxo3d = {
  calculos: 0,
  acertos: 0,
  corpos: 0,
  reset(): void {
    this.calculos = 0;
    this.acertos = 0;
    this.corpos = 0;
  },
};

interface AcumuladorMalha {
  posicoes: number[];
  indices: number[];
}

function normalizar(v: readonly [number, number, number]): [number, number, number] {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n < 1e-12 ? [1, 0, 0] : [v[0] / n, v[1] / n, v[2] / n];
}
function cruz(a: readonly [number, number, number], b: readonly [number, number, number]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function sub(a: readonly [number, number, number], b: readonly [number, number, number]): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function add(a: readonly [number, number, number], b: readonly [number, number, number], k = 1): [number, number, number] {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}
function mul(a: readonly [number, number, number], k: number): [number, number, number] {
  return [a[0] * k, a[1] * k, a[2] * k];
}
const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;

type V3 = [number, number, number];

/** Tubo fino de seção circular (lados), em metros no sistema local da família, com cantos suavizados. */
function adicionarTubo(acc: AcumuladorMalha, pontosM: readonly V3[], diametroMm: number, lados = 5): void {
  if (pontosM.length < 2) return;
  const raio = Math.max(0.00015, diametroMm / 2000);
  const limpos: V3[] = [];
  for (const q of pontosM) {
    const u = limpos[limpos.length - 1];
    if (u && Math.hypot(q[0] - u[0], q[1] - u[1], q[2] - u[2]) < 1e-6) continue;
    limpos.push(q);
  }
  if (limpos.length < 2) return;
  const centro: V3[] = [limpos[0]!];
  for (let i = 1; i < limpos.length - 1; i++) {
    const a = limpos[i - 1]!;
    const b = limpos[i]!;
    const c = limpos[i + 1]!;
    const d1 = sub(b, a);
    const d2 = sub(c, b);
    const l1 = Math.hypot(d1[0], d1[1], d1[2]);
    const l2 = Math.hypot(d2[0], d2[1], d2[2]);
    if (l1 > 1e-7 && l2 > 1e-7) {
      const u1 = mul(d1, 1 / l1);
      const u2 = mul(d2, 1 / l2);
      const t = Math.min(Math.max(raio * 1.5, 0.001), l1 * 0.35, l2 * 0.35);
      const p0 = sub(b, mul(u1, t));
      const p2 = add(b, u2, t);
      const ante = centro[centro.length - 1]!;
      if (Math.hypot(p0[0] - ante[0], p0[1] - ante[1], p0[2] - ante[2]) > 1e-6) centro.push(p0);
      for (let s = 1; s <= 2; s++) {
        const u = s / 2;
        const a1 = add(mul(p0, (1 - u) * (1 - u)), mul(b, 2 * (1 - u) * u));
        centro.push(add(a1, mul(p2, u * u)));
      }
    } else centro.push(b);
  }
  centro.push(limpos[limpos.length - 1]!);
  const pts: V3[] = [];
  for (const p of centro) {
    const u = pts[pts.length - 1];
    if (u && Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) < 1e-6) continue;
    pts.push(p);
  }
  if (pts.length < 2) return;
  const baseDe = acc.posicoes.length / 3;
  let normalAnterior: V3 | null = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const anterior = pts[Math.max(0, i - 1)]!;
    const proximo = pts[Math.min(pts.length - 1, i + 1)]!;
    const tangente = normalizar(sub(proximo, anterior));
    const ref: V3 = Math.abs(tangente[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    let nrm = normalizar(cruz(tangente, ref));
    if (normalAnterior) {
      const proj = add(normalAnterior, mul(tangente, -(normalAnterior[0] * tangente[0] + normalAnterior[1] * tangente[1] + normalAnterior[2] * tangente[2])));
      if (Math.hypot(proj[0], proj[1], proj[2]) > 1e-5) nrm = normalizar(proj);
    }
    normalAnterior = nrm;
    const bin = normalizar(cruz(tangente, nrm));
    for (let s = 0; s < lados; s++) {
      const ang = (s / lados) * Math.PI * 2;
      const dx = Math.cos(ang) * raio;
      const dy = Math.sin(ang) * raio;
      acc.posicoes.push(r6(p[0] + dx * nrm[0] + dy * bin[0]), r6(p[1] + dx * nrm[1] + dy * bin[1]), r6(p[2] + dx * nrm[2] + dy * bin[2]));
    }
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const r0 = baseDe + i * lados;
    const r1 = baseDe + (i + 1) * lados;
    for (let s = 0; s < lados; s++) {
      const a = r0 + s;
      const b = r0 + ((s + 1) % lados);
      const c = r1 + s;
      const d = r1 + ((s + 1) % lados);
      acc.indices.push(a, c, b, b, c, d);
    }
  }
}

function idSeguro(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function corpoDeMalha(
  id: string,
  nome: string,
  material: string,
  grupo: string,
  acc: AcumuladorMalha,
): Corpo {
  return {
    id,
    nome,
    papel: 'tubo',
    forma: {
      tipo: 'malha',
      largura: '1000',
      profundidade: '1000',
      altura: '1000',
      posicoes: acc.posicoes,
      indices: acc.indices,
      dimensaoBase: [1, 1, 1],
    },
    quadro: { origem: FACE },
    material,
    grupo,
    detalhe3d: MEDIO_FINO,
  };
}

function mundoParaLocalDoQuadro(p: Project, q: Component, pt: readonly [number, number, number]): V3 {
  const elev = levelElevation(p, q.levelId);
  const dx = pt[0] - q.x;
  const dy = pt[1] - q.y;
  const dz = pt[2] - (elev + q.z);
  const cos = Math.cos(q.rotation);
  const sen = Math.sin(q.rotation);
  let lx = dx * cos + dy * sen;
  const ly = -dx * sen + dy * cos;
  if (q.mirrored) lx = -lx;
  return [lx, ly, dz];
}

function opcaoMostrarFiacao(p: Project, c: Component): boolean {
  const f = p.componentFamilies?.[c.familyId];
  const tipo = f?.tipos.find((t) => t.id === (c.typeId ?? f.tipoPadrao));
  const bruto = c.values?.mostrarFiacao ?? tipo?.valores?.mostrarFiacao ?? f?.parametros.find((x) => x.id === 'mostrarFiacao')?.padrao;
  return bruto !== false && bruto !== 'false' && bruto !== 0;
}

export interface Fluxo3dDoComponente {
  corpos: Corpo[];
  chave: string;
}

const rotuloPapel: Record<string, string> = { fase: 'fase', neutro: 'neutro', terra: 'terra' };

/** `circuito|papel` dos condutores internos já desenhados pela fiação física. */
function condutoresCabeados(p: Project, c: Component): Set<string> {
  const fios = fiosEfetivosDoQuadro(p, c);
  if (fios.length === 0) return new Set();
  const pontos = new Map(pontosDeConexaoDoQuadro(p, c).map((pt) => [pt.id, pt] as const));
  const out = new Set<string>();
  for (const fio of fios) {
    const circuitoId = circuitoDoFio(fio, c, pontos);
    if (circuitoId !== undefined) out.add(`${circuitoId}|${fio.funcao.startsWith('fase') ? 'fase' : fio.funcao}`);
  }
  return out;
}

/** Corpos 3D do fluxo dos circuitos da instância do quadro (interior aberto + `mostrarFiacao`). Vazio fora disso. */
export function fluxoDoComponente3d(p: Project, c: Component): Fluxo3dDoComponente {
  if (c.familyId !== ID_QUADRO_ELETRICO) return { corpos: [], chave: '' };
  if (!p.circuitosEletricos || Object.keys(p.circuitosEletricos).length === 0) return { corpos: [], chave: '' };
  if (!c.modulos || c.modulos.length === 0) return { corpos: [], chave: '' };
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia) return { corpos: [], chave: '' };
  const porta = valoresDaPortaDoQuadro(p, c);
  const interiorAberto = porta.mostrarInterior || porta.anguloPorta > 0;
  if (!interiorAberto) return { corpos: [], chave: '' };
  if (!opcaoMostrarFiacao(p, c)) return { corpos: [], chave: '' };
  const res = resolverFluxoDoQuadro(p, c.id);
  if (res.circuitos.length === 0) return { corpos: [], chave: '' };
  diagnosticoFluxo3d.calculos += 1;
  const corpos: Corpo[] = [];
  const cabeados = condutoresCabeados(p, c);
  const chavePartes: string[] = [...cabeados].sort();
  for (const fluxo of res.circuitos) {
    chavePartes.push(fluxo.chave || fluxo.circuitoId);
    const idCir = idSeguro(fluxo.circuitoId);
    const nomeCir = fluxo.circuitoNome || fluxo.circuitoId;
    // Circuito que a fiação física já liga não ganha condutor a mais por dentro (nem o neutro que ele não usa).
    const naFiacaoFisica = [...cabeados].some((k) => k.startsWith(`${fluxo.circuitoId}|`));
    if (fluxo.condutores.length > 0 && !naFiacaoFisica) {
      for (let i = 0; i < fluxo.condutores.length; i++) {
        const cond = fluxo.condutores[i]!;
        if (cond.pontosLocais.length < 2 || cabeados.has(`${fluxo.circuitoId}|${cond.papel}`)) continue;
        const pts: V3[] = cond.pontosLocais.map((q) => [q[0] / 1000, q[1] / 1000, q[2] / 1000]);
        const acc: AcumuladorMalha = { posicoes: [], indices: [] };
        adicionarTubo(acc, pts, cond.diametroMm, 5);
        if (acc.indices.length === 0) continue;
        corpos.push(corpoDeMalha(
          `qfluxo_int_${idCir}_${cond.papel}`,
          `Cabo interno do circuito ${nomeCir} — ${rotuloPapel[cond.papel] ?? cond.papel} (${cond.cor})`,
          cond.material,
          `fluxo_int_${idCir}_${cond.papel}`,
          acc,
        ));
      }
    }
    if (!fluxo.semCaminho && fluxo.trajetoExterno.length >= 2) {
      const locais = fluxo.trajetoExterno.map((pt) => mundoParaLocalDoQuadro(p, c, pt));
      // Separa os três condutores do trajeto externo lado a lado (3 mm) para as cores ficarem legíveis.
      for (let i = 0; i < 3; i++) {
        const papel: 'fase' | 'neutro' | 'terra' = i === 0 ? 'fase' : i === 1 ? 'neutro' : 'terra';
        const modeloCond = fluxo.condutores.find((x) => x.papel === papel);
        const meta = modeloCond ?? {
          material: papel === 'fase' ? 'comp_terminal_fase_vermelho' : papel === 'neutro' ? 'comp_fio_neutro_azul_claro' : 'comp_fio_terra_verde_amarelo',
          cor: papel,
          diametroMm: 2.6,
          papel,
        };
        const desloc = (i - 1) * 0.003;
        const pts: V3[] = locais.map((q) => [q[0] + desloc, q[1], q[2]]);
        const acc: AcumuladorMalha = { posicoes: [], indices: [] };
        adicionarTubo(acc, pts, Math.max(1.8, meta.diametroMm * 0.85), 5);
        if (acc.indices.length === 0) continue;
        corpos.push(corpoDeMalha(
          `qfluxo_ext_${idCir}_${papel}`,
          `Trajeto externo do circuito ${nomeCir} — ${rotuloPapel[papel]} (${meta.cor})`,
          meta.material,
          `fluxo_ext_${idCir}_${papel}`,
          acc,
        ));
      }
    }
  }
  diagnosticoFluxo3d.corpos += corpos.length;
  return { corpos, chave: chavePartes.join('|') };
}

/** Alias de leitura para testes e cenas: corpos 3D do fluxo do quadro. */
export function corposDoFluxoDoQuadro(p: Project, c: Component): Corpo[] {
  return fluxoDoComponente3d(p, c).corpos;
}
