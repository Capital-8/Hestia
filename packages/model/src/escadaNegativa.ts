/**
 * Armadura superior opcional no apoio da escada (saída e chegada), com os valores do usuário; sem cálculo. A barra corre
 * na face de cima: na chegada com viga sobe reta e desce dentro dela; no reentrante (saída) são duas barras que se
 * cruzam; na chegada direto na laje acompanha o canto.
 * Coordenadas do encontro: `u` para fora a partir da ponta do lance, `z` a cota.
 */
import { projetoComRampas } from './rampaEscada.ts';
import { barrasNoVao } from './escadaEspacamento.ts';
import type { ArmaduraDef } from './armadura.ts';
import { linhasDaPonta, type PontoUZ } from './escadaBarras.ts';
import { encontroDoLance, vigaNoCanto, vizinhosDaEscada, type Encontro } from './escadaEncontros.ts';
import { lancesDaEscada, type LanceEscada } from './escadaGeometria.ts';
import type { EmitirBarraEscada } from './escadaArmadura.ts';
import { stairBaseZ, stairTopZ } from './queries.ts';
import { barrasDoElemento } from './tabelaFerros.ts';
import type { ArmaduraApoioSuperiorEscada, NegativaNoApoio, Stair, StairType } from './stairTypes.ts';
import { isFloor, isSlab, isStair, type Project } from './types.ts';

export type ApoioDaEscada = 'saida' | 'chegada';

/** A armadura superior que vale para a escada: a dela, quando tem, ou a do tipo. */
export const negativaDaEscada = (stair: Stair, tipo: StairType): ArmaduraApoioSuperiorEscada | undefined => stair.armaduraApoioSuperior ?? tipo.armaduraApoioSuperior;

interface Caminho {
  /** Barras principais, em (u, z). */
  barras: PontoUZ[][];
  /** Linha por onde as barras de distribuição se apoiam: do lance até o fim no apoio. */
  apoio: PontoUZ[];
  /** Onde a barra dobra para baixo dentro da viga: a distribuição fica por dentro dela. */
  dobra: number | null;
}

/** Trajeto das barras de um apoio na posição lateral `f` da largura; null quando não há concreto que as receba. */
export function caminhoDaNegativa(l: LanceEscada, e: Encontro, f: number, cfg: NegativaNoApoio, cov: number, gancho: number, pernaDeBaixo: number | null = null): Caminho | null {
  if (e.tipo === 'nada') return null;
  const n = e.naLinha(f);
  const viga = e.tipo === 'patamar' ? n.longe : (vigaNoCanto(n) ? (n.longe ?? n.perto) : null);
  const face = viga ? viga.u1 : 0;
  const temLaje = e.tipo !== 'viga' && n.alcance > face + cov + 0.05;
  if (!temLaje && !viga) return null;
  const lin = linhasDaPonta(l, e, { face: 'superior', cov, ancoragem: 0, gancho: 0 });
  const zPiso = lin.zPropria;
  const a = Math.min(cfg.avancoLanceM * l.cos, l.L - cov);
  const canto = lin.uPropria(zPiso);
  if (!(a > 0.05) || -a >= canto) return null;
  // Na saída com o primeiro espelho mais alto que os outros (piso abaixo da base), a inclinada passaria por cima do
  // canto do piso: desce o bastante para cruzar o espelho com o cobrimento.
  const desce = lin.reentrante ? Math.max(0, lin.propria(0) - (zPiso - cov * (1 / l.cos - 1))) : 0;
  const inclinada = (u: number): number => lin.propria(u) - desce;
  const noLance: PontoUZ = { u: -a, z: inclinada(-a) };
  const perna = (z: number, v: { z0: number }): number => Math.min(cfg.pernaM ?? pernaDeBaixo ?? gancho, z - (v.z0 + cov));
  // Chegada com viga, haja ou não laje do outro lado: sobe junto à face de cima, atravessa a viga até perto da face
  // oposta (deitada no nível do piso quando a inclinada chega a ele antes) e desce ali, por dentro da perna da barra de
  // baixo. Nada entra na laje.
  if (!lin.reentrante && viga) {
    const u = viga.u1 - cov - (2 * cfg.bitolaMm) / 1000;
    const deita = canto < u - 0.005;
    const z = deita ? zPiso : lin.propria(u);
    const ate = [noLance, ...(deita ? [{ u: canto, z: zPiso }] : []), { u, z }];
    const desceNaViga = perna(z, viga);
    return { dobra: u, barras: [[...ate, ...(desceNaViga > 0.015 ? [{ u, z: z - desceNaViga }] : [])]], apoio: ate };
  }
  const fim = temLaje ? Math.min(face + cfg.entraLajeM, n.alcance - cov) : face - cov - cfg.bitolaMm / 1000;
  /** Ponta do lado do apoio: reta na laje; sem laje, dobrada para baixo dentro da viga. */
  const noApoio = (z: number): PontoUZ[] => {
    if (temLaje || !viga) return [{ u: fim, z }];
    const desceNaViga = perna(z, viga);
    return desceNaViga > 0.015 ? [{ u: fim, z }, { u: fim, z: z - desceNaViga }] : [{ u: fim, z }];
  };
  const apoio = [noLance, { u: lin.uPropria(zPiso + desce), z: zPiso }, { u: fim, z: zPiso }];
  if (!lin.reentrante) return { dobra: null, barras: [[noLance, { u: canto, z: zPiso }, ...noApoio(zPiso)]], apoio };
  // Saída: a barra do lance segue reta até a face de baixo do piso; a do piso segue reta para dentro do lance.
  const uFundo = lin.uPropria(lin.zOposta + desce);
  const doLance: PontoUZ[] = uFundo < fim ? [noLance, { u: uFundo, z: lin.zOposta }, { u: fim, z: lin.zOposta }] : [noLance, { u: fim, z: inclinada(fim) }];
  const dentro = Math.max(lin.uOposta(zPiso), -l.L + cov);
  const doPiso: PontoUZ[] = [...noApoio(zPiso).reverse(), { u: dentro, z: zPiso }];
  return { dobra: temLaje ? null : fim, barras: [doLance, doPiso], apoio };
}

/** Posições das barras de distribuição ao longo da linha de apoio, abaixo dela. */
function aoLongoDe(apoio: readonly PontoUZ[], espacamento: number, descida: number): PontoUZ[] {
  const trechos = apoio.slice(1).map((q, i) => ({ a: apoio[i]!, b: q, len: Math.hypot(q.u - apoio[i]!.u, q.z - apoio[i]!.z) })).filter((t) => t.len > 1e-6);
  const total = trechos.reduce((s, t) => s + t.len, 0);
  const recuo = 0.02;
  const util = total - 2 * recuo;
  if (!(util > 0)) return [];
  const n = barrasNoVao(util, espacamento);
  return Array.from({ length: n }, (_, i) => {
    let s = recuo + (util * i) / (n - 1);
    for (const t of trechos) {
      if (s <= t.len + 1e-9) {
        const k = s / t.len;
        const cos = Math.abs(t.b.u - t.a.u) / t.len;
        return { u: t.a.u + (t.b.u - t.a.u) * k, z: t.a.z + (t.b.z - t.a.z) * k - descida / Math.max(cos, 0.3) };
      }
      s -= t.len;
    }
    return { u: trechos[trechos.length - 1]!.b.u, z: trechos[trechos.length - 1]!.b.z - descida };
  });
}

const regraDe = (bitolaMm: number, espacamentoCm: number, papel: ArmaduraDef['papel']): ArmaduraDef => ({ papel, direcao: 'x', face: 'superior', bitolaMm, espacamentoCm });
const valida = (bitola: number, espacamento: number): boolean => bitola > 0 && espacamento > 0;

/** Emite as barras superiores dos apoios ligados. */
export function armarNegativa(
  stair: Stair,
  apoios: ArmaduraApoioSuperiorEscada | undefined,
  lances: readonly LanceEscada[],
  pontas: ReadonlyMap<number, { ini: Encontro; fim: Encontro }>,
  cobrimento: (r: ArmaduraDef) => number,
  gancho: (r: ArmaduraDef) => number,
  emitir: EmitirBarraEscada,
  /** Comprimento da perna que a barra de baixo tem na viga daquela ponta (null = sem perna). */
  pernaDeBaixo: (l: LanceEscada, lado: 'ini' | 'fim') => number | null,
): void {
  const primeiro = lances.find((l) => l.ci === 0);
  const ultimo = lances.find((l) => l.ci === stair.components.length - 1);
  for (const [apoio, l, lado] of [['saida', primeiro, 'ini'], ['chegada', ultimo, 'fim']] as const) {
    const cfg = apoios?.[apoio];
    if (!l || !cfg || !valida(cfg.bitolaMm, cfg.espacamentoCm) || !(cfg.avancoLanceM > 0) || !(cfg.entraLajeM >= 0)) continue;
    const e = pontas.get(l.ci)![lado];
    const regra = regraDe(cfg.bitolaMm, cfg.espacamentoCm, 'longitudinal');
    const cov = cobrimento(regra) + cfg.bitolaMm / 2000;
    const util = l.largura - 2 * cov;
    if (!(util > 0.02)) continue;
    const opts = { espacamentoM: cfg.espacamentoCm / 100, lanceIndice: l.indice, negativaApoio: apoio };
    const mundo = (f: number, p: PontoUZ): [number, number, number] => {
      const q = l.ponto(lado === 'ini' ? -p.u : l.L + p.u, f);
      return [q.x, q.y, p.z];
    };
    const n = barrasNoVao(util, cfg.espacamentoCm / 100);
    for (let i = 0; i < n; i++) {
      const f = (cov + (util * i) / (n - 1)) / l.largura;
      const caminho = caminhoDaNegativa(l, e, f, cfg, cov, gancho(regra), pernaDeBaixo(l, lado));
      for (const b of caminho?.barras ?? []) if (!emitir(regra, 'longitudinal', 'superior', b.map((p) => mundo(f, p)), opts)) return;
    }
    const d = cfg.distribuicao;
    if (!d || !valida(d.bitolaMm, d.espacamentoCm)) continue;
    const fina = regraDe(d.bitolaMm, d.espacamentoCm, 'malha');
    const caminho = caminhoDaNegativa(l, e, 0.5, cfg, cov, gancho(regra));
    if (!caminho) continue;
    const lateral = (cobrimento(fina) + d.bitolaMm / 2000) / l.largura;
    if (!(lateral < 0.45)) continue;
    const optsD = { espacamentoM: d.espacamentoCm / 100, lanceIndice: l.indice, negativaApoio: apoio };
    const descida = (cfg.bitolaMm + d.bitolaMm) / 2000;
    const piso = caminho.apoio[caminho.apoio.length - 1]!.z;
    for (const p of aoLongoDe(caminho.apoio, d.espacamentoCm / 100, descida)) {
      const u = caminho.dobra === null ? p.u : Math.min(p.u, caminho.dobra - (cfg.bitolaMm + d.bitolaMm) / 2000 - 0.002);
      // Onde a inclinada cruza a barra do piso, a de distribuição passa por baixo das duas.
      const q = { u, z: Math.abs(p.z - piso) < descida ? piso - descida : p.z };
      if (!emitir(fina, 'malha', 'superior', [mundo(lateral, q), mundo(1 - lateral, q)], optsD)) return;
    }
  }
}

/** Apoios ligados em que a laje vizinha já traz barras superiores na mesma borda (para avisar, sem somar em silêncio). */
export function negativaRepetidaNaLaje(project: Project, stairId: string): ApoioDaEscada[] {
  project = projetoComRampas(project);
  const stair = project.elements[stairId];
  if (!stair || !isStair(stair)) return [];
  const tipo = project.stairTypes[stair.typeId];
  const apoios = tipo && negativaDaEscada(stair, tipo);
  if (!tipo || !apoios) return [];
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  const lances = lancesDaEscada(stair, tipo, z0, z1);
  const viz = vizinhosDaEscada(project, stair, z0, z1);
  const lajes = Object.values(project.elements).filter((x) => isSlab(x) || isFloor(x));
  const saida: ApoioDaEscada[] = [];
  const primeiro = lances.find((l) => l.ci === 0);
  const ultimo = lances.find((l) => l.ci === stair.components.length - 1);
  for (const [apoio, l, lado] of [['saida', primeiro, 'ini'], ['chegada', ultimo, 'fim']] as const) {
    const cfg = apoios[apoio];
    if (!l || !cfg) continue;
    const e = encontroDoLance(stair, tipo, lances, viz, l, lado);
    if (e.tipo !== 'laje') continue;
    const n = e.naLinha(0.5);
    // Na chegada com viga a barra termina nela: não disputa lugar com a armadura da laje.
    if (lado === 'fim' && vigaNoCanto(n)) continue;
    const ate = (vigaNoCanto(n) ? (n.longe?.u1 ?? 0) : 0) + cfg.entraLajeM;
    const naBorda = ([x, y, z]: readonly number[]): boolean => {
      const dx = x! - l.origem.x;
      const dy = y! - l.origem.y;
      const s = dx * l.eixo.x + dy * l.eixo.y;
      const lado2 = l.ponto(0, 1);
      const larg = -(lado2.x - l.origem.x) * l.eixo.y + (lado2.y - l.origem.y) * l.eixo.x;
      const f = (-dx * l.eixo.y + dy * l.eixo.x) / larg;
      const u = lado === 'ini' ? -s : s - l.L;
      return u > 0.01 && u < ate && f > 0 && f < 1 && Math.abs(z! - e.zTopo) < 0.12;
    };
    const temNaBorda = lajes.some((laje) =>
      barrasDoElemento(project, laje.id).some((b) => b.face === 'superior' && b.pontos.slice(1).some((q, i) => [0, 0.25, 0.5, 0.75, 1].some((t) => naBorda(q.map((v, k) => b.pontos[i]![k]! + (v - b.pontos[i]![k]!) * t))))),
    );
    if (temNaBorda) saida.push(apoio);
  }
  return saida;
}

/** Quais comprimentos mudam o desenho em cada apoio da escada: o que não muda aparece desligado na janela. */
export type UsoDaNegativa = Record<ApoioDaEscada, { entraNaLaje: boolean; pernaNaViga: boolean }>;

export function usoDaNegativa(project: Project, stairId: string): UsoDaNegativa {
  project = projetoComRampas(project);
  const nenhum = { entraNaLaje: false, pernaNaViga: false };
  const uso: UsoDaNegativa = { saida: nenhum, chegada: nenhum };
  const stair = project.elements[stairId];
  const tipo = stair && isStair(stair) ? project.stairTypes[stair.typeId] : undefined;
  if (!stair || !isStair(stair) || !tipo) return uso;
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  const lances = lancesDaEscada(stair, tipo, z0, z1);
  const viz = vizinhosDaEscada(project, stair, z0, z1);
  const primeiro = lances.find((l) => l.ci === 0);
  const ultimo = lances.find((l) => l.ci === stair.components.length - 1);
  const base: NegativaNoApoio = { bitolaMm: 8, espacamentoCm: 15, avancoLanceM: 1, entraLajeM: 0.5, pernaM: 0.05 };
  for (const [apoio, l, lado] of [['saida', primeiro, 'ini'], ['chegada', ultimo, 'fim']] as const) {
    if (!l) continue;
    const e = encontroDoLance(stair, tipo, lances, viz, l, lado);
    // Pergunta ao próprio traçado da barra: o campo vale quando mudar o valor muda o caminho.
    const com = (p: Partial<NegativaNoApoio>): string => JSON.stringify(caminhoDaNegativa(l, e, 0.5, { ...base, ...p }, 0.03, 0.1)?.barras ?? null);
    uso[apoio] = { entraNaLaje: com({}) !== com({ entraLajeM: 0.3 }), pernaNaViga: com({}) !== com({ pernaM: 0.08 }) };
  }
  return uso;
}
