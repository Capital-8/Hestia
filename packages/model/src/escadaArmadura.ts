/**
 * Armadura da escada a partir das regras do tipo: longitudinais de cada lance com a forma dos encontros (patamar, laje,
 * viga ou nada), transversais por dentro delas, malha do patamar pelo contorno real e armadura superior opcional nos
 * apoios. Sem cálculo estrutural nem verificação.
 */
import { apoiarTransversais, type BarraNaFila } from './escadaApoioTransversal.ts';
import type { Vec2 } from '@hestia/geom';
import { comprimentoRetoGanchoM, type ArmaduraDef } from './armadura.ts';
import { linhasDaPonta, pontaDaBarra, subidaNaViga, type DadosBarra, type PontoUZ } from './escadaBarras.ts';
import { alcanceComCobrimento, encontroDoLance, intervalosNoAnel, vigaNoCanto, vizinhosDaEscada, type Encontro } from './escadaEncontros.ts';
import { contornoDoPatamar, espessuraPatamar, lancesDaEscada, linhaDosDegraus, rampaDoFundo, type LanceEscada } from './escadaGeometria.ts';
import { stairBaseZ, stairTopZ } from './queries.ts';
import type { Stair, StairType } from './stairTypes.ts';
import type { Project } from './types.ts';

type P3 = [number, number, number];
type Face = 'inferior' | 'superior';

export type EmitirBarraEscada = (
  regra: ArmaduraDef,
  papel: ArmaduraDef['papel'],
  face: Face,
  pontos: P3[],
  opts: { espacamentoM?: number; lanceIndice?: number },
) => boolean;

/** Comprimento padrão (m) da ancoragem quando o usuário não informou o "prolongamento no apoio". */
export const ANCORAGEM_ESCADA_PADRAO_M = 0.4;

const transversal = (r: ArmaduraDef): boolean => r.direcao === 'y' || r.direcao === 'transversal';
const facesDe = (r: ArmaduraDef): Face[] =>
  r.face === 'ambas' || r.face === 'faces' ? ['inferior', 'superior'] : [r.face === 'superior' ? 'superior' : 'inferior'];
const ehMalha = (r: ArmaduraDef): boolean => r.papel === 'longitudinal' || r.papel === 'malha';

/** Maior bitola (m) das longitudinais de uma face: as transversais ficam por dentro dela. */
const bitolaLongitudinal = (regras: readonly ArmaduraDef[], face: Face): number =>
  Math.max(0, ...regras.filter((r) => ehMalha(r) && !transversal(r) && facesDe(r).includes(face)).map((r) => r.bitolaMm / 1000));

function comprimentoDoGancho(r: ArmaduraDef): number {
  if (r.dobraFimMm !== undefined && r.dobraFimMm > 0) return r.dobraFimMm / 1000;
  if (r.dobraFimDiametros !== undefined && r.dobraFimDiametros > 0) return (r.dobraFimDiametros * r.bitolaMm) / 1000;
  return comprimentoRetoGanchoM(r.bitolaMm, 90);
}

/** A barra de canto passa por dentro dos ganchos que a cruzam: recua a bitola do gancho além do cobrimento. */
const recuoDoCanto = (regras: readonly ArmaduraDef[]): number => Math.max(0, ...regras.filter(ehMalha).map((r) => r.bitolaMm / 1000));

/** Perna da transversal numa ponta: a do gancho da regra (90° quando ela não diz), limitada ao concreto. */
function pernaDaTransversal(r: ArmaduraDef, ponta: 'inicio' | 'fim', cabe: number): number {
  const gancho = (ponta === 'inicio' ? r.ganchoInicio : r.ganchoFim) ?? r.gancho;
  if (gancho === 0 || gancho === 'reta') return 0;
  return Math.max(0, Math.min(comprimentoDoGancho(r), cabe));
}

/** A transversal de `a` a `b` com as pernas que vão de cada ponta na direção `dir`. */
function comPernas(r: ArmaduraDef, a: P3, b: P3, dir: P3, cabe: number): P3[] {
  const ponta = (q: P3, g: number): P3 => [q[0] + dir[0] * g, q[1] + dir[1] * g, q[2] + dir[2] * g];
  const gi = pernaDaTransversal(r, 'inicio', cabe);
  const gf = pernaDaTransversal(r, 'fim', cabe);
  return [...(gi > 1e-3 ? [ponta(a, gi)] : []), a, b, ...(gf > 1e-3 ? [ponta(b, gf)] : [])];
}

/** Corta a polilinha (u, z) no comprimento pedido. */
function cortar(pts: readonly PontoUZ[], comp: number): PontoUZ[] {
  const out = [pts[0]!];
  let resta = comp;
  for (let i = 1; i < pts.length && resta > 1e-9; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.hypot(b.u - a.u, b.z - a.z);
    if (len <= 1e-9) continue;
    const t = Math.min(1, resta / len);
    out.push({ u: a.u + (b.u - a.u) * t, z: a.z + (b.z - a.z) * t });
    resta -= len;
  }
  return out;
}

export function gerarArmaduraDaEscada(
  project: Project,
  stair: Stair,
  tipo: StairType,
  regras: readonly ArmaduraDef[],
  cobrimento: (r: ArmaduraDef) => number,
  emitir: EmitirBarraEscada,
): void {
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  const lances = lancesDaEscada(stair, tipo, z0, z1);
  const viz = vizinhosDaEscada(project, stair, z0, z1);
  const bruto = stair.extensaoApoioM ?? tipo.extensaoApoioM;
  const ancoragem = typeof bruto === 'number' && Number.isFinite(bruto) && bruto >= 0 ? bruto : ANCORAGEM_ESCADA_PADRAO_M;
  const pontas = new Map<number, { ini: Encontro; fim: Encontro }>();
  for (const l of lances) {
    pontas.set(l.ci, {
      ini: encontroDoLance(stair, tipo, lances, viz, l, 'ini'),
      fim: encontroDoLance(stair, tipo, lances, viz, l, 'fim'),
    });
  }
  // Junta tudo antes de entregar: a transversal do patamar se ajeita depois que todas as longitudinais existem.
  const fila: BarraNaFila[] = [];
  let noPatamar = false;
  const entregar = emitir;
  // Toco reto de menos de 40 cm não é barra que se monte: as vizinhas cobrem o canto.
  emitir = (regra, papel, face, pts, opts) => {
    const toco = pts.length === 2 && Math.hypot(pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1], pts[1]![2] - pts[0]![2]) < 0.4;
    if (!toco) fila.push({ args: [regra, papel, face, pts, opts], longitudinal: ehMalha(regra) && !transversal(regra), apoiar: noPatamar && transversal(regra) });
    return true;
  };
  // A perna da transversal é a mesma na escada toda: cabe na peça mais fina (uma posição só).
  const patamarFino = stair.components.some((c) => c.kind === 'landing') && tipo.landingThickness > 0 ? [tipo.landingThickness] : [];
  const espMin = Math.min(...lances.map((l) => l.esp), ...patamarFino);
  for (let ci = 0; ci < stair.components.length; ci++) {
    const l = lances.find((x) => x.ci === ci);
    noPatamar = !l;
    if (l) armarLance(stair, tipo, l, pontas.get(ci)!, regras, cobrimento, ancoragem, espMin, emitir);
    else if (stair.components[ci]!.kind === 'landing') armarPatamar(stair, tipo, ci, lances, z0, z1, regras, cobrimento, espMin, emitir);
  }
  apoiarTransversais(fila);
  for (const b of fila) if (!entregar(...b.args)) return;
}

/** Ponto 3D de uma barra do lance: `u` medido para fora da ponta, na posição lateral `f`. */
const noEspaco = (l: LanceEscada, lado: 'ini' | 'fim', f: number, p: PontoUZ): P3 => {
  const q = l.ponto(lado === 'ini' ? -p.u : l.L + p.u, f);
  return [q.x, q.y, p.z];
};

function armarLance(
  stair: Stair,
  tipo: StairType,
  l: LanceEscada,
  pontas: { ini: Encontro; fim: Encontro },
  regras: readonly ArmaduraDef[],
  cobrimento: (r: ArmaduraDef) => number,
  ancoragem: number,
  espMin: number,
  emitir: EmitirBarraEscada,
): boolean {
  if (!apoioSuperior(stair, tipo, l, pontas, cobrimento, emitir)) return false;
  for (const regra of regras) {
    const espM = regra.espacamentoCm ? regra.espacamentoCm / 100 : 0.15;
    const d = regra.bitolaMm / 1000;
    const cov = cobrimento(regra) + d / 2;
    const opts = { espacamentoM: regra.espacamentoCm !== undefined ? espM : undefined, lanceIndice: l.indice };
    const quantas = (vao: number): number =>
      regra.quantidade !== undefined ? Math.max(1, Math.round(regra.quantidade)) : Math.max(2, Math.floor(Math.max(0, vao) / espM) + 1);
    const atravessada = (s: number, z: number, face: Face, folga: number, cabe = 0): boolean => {
      const a = l.ponto(s, folga / l.largura);
      const b = l.ponto(s, 1 - folga / l.largura);
      // As pernas saem perpendiculares à laje, para o lado da outra face.
      const sinal = face === 'superior' ? -1 : 1;
      const sen = l.tan * l.cos * sinal;
      const dir: P3 = [-l.eixo.x * sen, -l.eixo.y * sen, l.cos * sinal];
      return emitir(regra, regra.papel, face, comPernas(regra, [a.x, a.y, z], [b.x, b.y, z], dir, cabe), opts);
    };
    if (ehMalha(regra) && transversal(regra)) {
      // Junto de um patamar a última barra é a dele: a do lance começa um espaçamento adiante, sem duas coladas.
      // Numa ponta sem concreto além, a perna inclinada não pode passar da face.
      const margem = (e: Encontro): number =>
        e.tipo === 'patamar' ? Math.max(cov, espM - cov) : e.tipo === 'nada' ? cov + comprimentoDoGancho(regra) * l.tan * l.cos : cov;
      const de = margem(pontas.ini);
      const ate = l.L - margem(pontas.fim);
      const n = quantas(ate - de);
      for (const face of facesDe(regra)) {
        if (!(l.largura > 2 * cov + 0.01)) continue;
        const off = cov + bitolaLongitudinal(regras, face);
        for (let i = 0; i < n; i++) {
          const s = n === 1 ? l.L / 2 : de + ((ate - de) * i) / (n - 1);
          const covL = cobrimento(regra) + bitolaLongitudinal(regras, face) / 2;
          const subida = face === 'inferior' ? subidaNaViga(l, pontas.fim, pontas.fim.naLinha(0.5), covL) : null;
          let z = cotaDaTransversal(l, pontas, face, s, off);
          // Onde as longitudinais sobem para entrar na viga, a transversal sobe junto, apoiada nelas.
          if (subida && s - l.L > subida[0].u) {
            const [a, b] = subida;
            const t = Math.min(1, (s - l.L - a.u) / (b.u - a.u));
            z = Math.max(z, a.z + (b.z - a.z) * t + (off - covL) / l.cos);
          }
          if (!atravessada(s, z, face, cov, espMin - off - (cov - d / 2))) return false;
        }
      }
    } else if (ehMalha(regra)) {
      if (!(l.largura > 2 * cov + 0.01)) continue;
      const n = quantas(l.largura - 2 * cov);
      for (const face of facesDe(regra)) {
        const dados: DadosBarra = { face, cov, ancoragem, gancho: comprimentoDoGancho(regra) };
        for (let i = 0; i < n; i++) {
          const fMin = (cov + recuoDoCanto(regras)) / l.largura;
          const f = n === 1 ? 0.5 : fMin + ((1 - 2 * fMin) * i) / (n - 1);
          const a = pontaDaBarra(l, pontas.ini, pontas.ini.naLinha(f), dados);
          const b = pontaDaBarra(l, pontas.fim, pontas.fim.naLinha(f), dados);
          const principal = [...[...a.cauda].reverse().map((p) => noEspaco(l, 'ini', f, p)), ...b.cauda.map((p) => noEspaco(l, 'fim', f, p))];
          if (!emitir(regra, regra.papel, face, principal, opts)) return false;
          for (const [lado, extra] of [['ini', a.extra], ['fim', b.extra]] as const) {
            if (extra && !emitir(regra, regra.papel, face, extra.map((p) => noEspaco(l, lado, f, p)), opts)) return false;
          }
        }
      }
    } else if (regra.papel === 'estribo' || regra.papel === 'estriboVertical') {
      const n = regra.quantidade !== undefined ? Math.max(1, Math.round(regra.quantidade)) : Math.max(2, Math.floor(l.L / espM) + 1);
      const face: Face = regra.face === 'superior' ? 'superior' : 'inferior';
      for (let i = 0; i < n; i++) {
        const s = n === 1 ? l.L / 2 : (l.L * i) / (n - 1);
        if (!atravessada(s, cotaDaTransversal(l, pontas, face, s, cov), face, 0)) return false;
      }
    }
  }
  return true;
}

/** Cota de uma barra atravessada na posição `s`, a `off` (perpendicular) da face. */
function cotaDaTransversal(l: LanceEscada, pontas: { ini: Encontro; fim: Encontro }, face: Face, s: number, off: number): number {
  const emPlaca = (e: Encontro): boolean => e.tipo === 'patamar' || e.tipo === 'laje';
  if (face === 'superior') {
    const z = linhaDosDegraus(l, s) - off / l.cos;
    return emPlaca(pontas.fim) ? Math.min(z, pontas.fim.zTopo - off) : z;
  }
  let z = rampaDoFundo(l, s) + off / l.cos;
  if (emPlaca(pontas.fim)) z = Math.min(z, pontas.fim.zFundo + off);
  // Com viga na saída as longitudinais descem retas para dentro dela: as transversais acompanham.
  const naViga = pontas.ini.tipo === 'viga' || (pontas.ini.tipo === 'laje' && !!vigaNoCanto(pontas.ini.naLinha(0.5)));
  if (Number.isFinite(pontas.ini.zFundo) && !naViga) z = Math.max(z, pontas.ini.zFundo + off);
  return z;
}

/** Armadura superior opcional nos apoios (bitola, espaçamento e comprimento do usuário). */
function apoioSuperior(
  stair: Stair,
  tipo: StairType,
  l: LanceEscada,
  pontas: { ini: Encontro; fim: Encontro },
  cobrimento: (r: ArmaduraDef) => number,
  emitir: EmitirBarraEscada,
): boolean {
  const cfg = stair.armaduraApoioSuperior ?? tipo.armaduraApoioSuperior;
  if (!cfg || !(cfg.bitolaMm > 0) || !(cfg.espacamentoCm > 0) || !(cfg.comprimentoM > 0)) return true;
  const regra: ArmaduraDef = { papel: 'longitudinal', direcao: 'x', face: 'superior', bitolaMm: cfg.bitolaMm, espacamentoCm: cfg.espacamentoCm };
  const cov = cobrimento(regra) + regra.bitolaMm / 2000;
  const util = l.largura - 2 * cov;
  if (!(util > 0.02)) return true;
  const n = Math.max(2, Math.ceil(util / (cfg.espacamentoCm / 100)) + 1);
  const opts = { espacamentoM: cfg.espacamentoCm / 100, lanceIndice: l.indice };
  for (const e of [pontas.ini, pontas.fim]) {
    for (let i = 0; i < n; i++) {
      const f = cov / l.largura + ((util / l.largura) * i) / (n - 1);
      const viga = e.naLinha(f).longe;
      if (!viga) continue;
      const lin = linhasDaPonta(l, e, { face: 'superior', cov, ancoragem: 0, gancho: 0 });
      const far = viga.u1 - cov;
      const caminho = (z: number, u: number, linha: (u: number) => number): PontoUZ[] => [
        { u: far, z },
        ...(u < far ? [{ u, z }] : [{ u: far, z: linha(far) }]),
        { u: Math.min(u, far) - 50, z: linha(Math.min(u, far) - 50) },
      ];
      const barras = lin.reentrante
        ? [caminho(lin.zOposta, lin.uPropria(lin.zOposta), lin.propria), caminho(lin.zPropria, lin.uOposta(lin.zPropria), lin.oposta)]
        : [caminho(lin.zPropria, lin.uPropria(lin.zPropria), lin.propria)];
      for (const b of barras) {
        const pts = cortar(b, cfg.comprimentoM).map((p) => noEspaco(l, e.lado, f, p));
        if (!emitir(regra, 'longitudinal', 'superior', pts, opts)) return false;
      }
    }
  }
  return true;
}

/**
 * Malha do patamar pelo contorno real, nos eixos do lance vizinho. Onde as barras dos lances já atravessam o patamar
 * (mesma direção, dentro da largura do lance) a malha não repete a barra.
 */
function armarPatamar(
  stair: Stair,
  tipo: StairType,
  ci: number,
  lances: readonly LanceEscada[],
  z0: number,
  z1: number,
  regras: readonly ArmaduraDef[],
  cobrimento: (r: ArmaduraDef) => number,
  espMin: number,
  emitir: EmitirBarraEscada,
): boolean {
  const comp = stair.components[ci]!;
  if (comp.kind !== 'landing') return true;
  const mundo = contornoDoPatamar(comp);
  if (mundo.length < 3) return true;
  const vizinhos = lances.filter((l) => l.ci === ci - 1 || l.ci === ci + 1);
  const ref = lances.filter((l) => l.ci < ci).pop() ?? lances.find((l) => l.ci > ci);
  const eixo = ref?.eixo ?? { x: 1, y: 0 };
  const paraLocal = (p: Vec2): Vec2 => ({ x: p.x * eixo.x + p.y * eixo.y, y: -p.x * eixo.y + p.y * eixo.x });
  const paraMundo = (p: Vec2): Vec2 => ({ x: p.x * eixo.x - p.y * eixo.y, y: p.x * eixo.y + p.y * eixo.x });
  const poly = mundo.map(paraLocal);
  const min = { x: Math.min(...poly.map((q) => q.x)), y: Math.min(...poly.map((q) => q.y)) };
  const max = { x: Math.max(...poly.map((q) => q.x)), y: Math.max(...poly.map((q) => q.y)) };
  const total = Math.max(1, stair.components.reduce((n, c) => n + (c.kind === 'run' ? c.risers.length : 0), 0));
  const antes = stair.components.slice(0, ci).reduce((n, c) => n + (c.kind === 'run' ? c.risers.length : 0), 0);
  const zTopo = z0 + (antes / total) * (z1 - z0);
  const esp = espessuraPatamar(tipo);
  for (const regra of regras) {
    if (!ehMalha(regra)) continue;
    const espM = regra.espacamentoCm ? regra.espacamentoCm / 100 : 0.15;
    const cov = cobrimento(regra) + regra.bitolaMm / 2000;
    const atravessada = transversal(regra);
    const dir: Vec2 = atravessada ? { x: 0, y: 1 } : { x: 1, y: 0 };
    const ini = atravessada ? min.x : min.y;
    const util = (atravessada ? max.x - min.x : max.y - min.y) - 2 * cov;
    if (!(util > 0)) continue;
    const n = regra.quantidade !== undefined ? Math.max(1, Math.round(regra.quantidade)) : Math.max(2, Math.floor(util / espM) + 1);
    for (const face of facesDe(regra)) {
      const temLong = bitolaLongitudinal(regras, face) > 0;
      const off = cov + (atravessada ? bitolaLongitudinal(regras, face) : 0);
      const z = face === 'superior' ? zTopo - off : zTopo - esp + off;
      for (let i = 0; i < n; i++) {
        const canto = i === 0 ? recuoDoCanto(regras) : i === n - 1 ? -recuoDoCanto(regras) : 0;
        const t = n === 1 ? ini + cov + util / 2 : ini + cov + (util * i) / (n - 1) + canto;
        const origem = atravessada ? { x: t, y: min.y - 1 } : { x: min.x - 1, y: t };
        const d = paraMundo(dir);
        const o = paraMundo(origem);
        const coberta = temLong && vizinhos.some((l) => {
          if (Math.abs(d.x * l.eixo.y - d.y * l.eixo.x) > 0.02) return false;
          const lado = -(o.x - l.origem.x) * l.eixo.y + (o.y - l.origem.y) * l.eixo.x;
          const b = l.ponto(0, 1);
          const n1 = -(b.x - l.origem.x) * l.eixo.y + (b.y - l.origem.y) * l.eixo.x;
          return lado > Math.min(0, n1) - 1e-6 && lado < Math.max(0, n1) + 1e-6;
        });
        if (coberta) continue;
        for (let [a, b] of intervalosNoAnel(poly, origem, dir)) {
          // Borda em viés: cada ponta recua até ter o cobrimento medido na perpendicular.
          const em = (s: number): Vec2 => paraMundo({ x: origem.x + dir.x * s, y: origem.y + dir.y * s });
          b = a + alcanceComCobrimento(mundo, em(a), d, b - a);
          a = b - alcanceComCobrimento(mundo, em(b), { x: -d.x, y: -d.y }, b - a);
          if (!(b - a > 2 * cov + 0.01)) continue;
          const p1 = paraMundo({ x: origem.x + dir.x * (a + cov), y: origem.y + dir.y * (a + cov) });
          const p2 = paraMundo({ x: origem.x + dir.x * (b - cov), y: origem.y + dir.y * (b - cov) });
          const retos: P3[] = [[p1.x, p1.y, z], [p2.x, p2.y, z]];
          const pts = atravessada ? comPernas(regra, retos[0]!, retos[1]!, [0, 0, face === 'superior' ? -1 : 1], espMin - off - (cov - regra.bitolaMm / 2000)) : retos;
          const ok = emitir(regra, regra.papel, face, pts, {
            espacamentoM: regra.espacamentoCm !== undefined ? espM : undefined,
            ...(ref ? { lanceIndice: ref.indice } : {}),
          });
          if (!ok) return false;
        }
      }
    }
  }
  return true;
}
