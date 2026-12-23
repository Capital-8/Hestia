/*
 * Número de circuito usado nas anilhas e tocos da fiação do quadro, o circuito de cada fio e a entrada de eletroduto por
 * onde cada circuito sai (ficha quadro-ligacoes-visiveis). Só leitura do modelo, sem cálculo elétrico.
 */
import type { Component, Id, Project } from './types.ts';
import type { FioQuadro } from './quadroFiacao.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import type { ResultadoFiacaoQuadro } from './quadroFiacaoVista.ts';
import { entradasDeEletrodutoDoQuadro, resolverFluxoDoQuadro } from './quadroFluxo.ts';

/**
 * Número de cada circuito do quadro: os algarismos do nome do circuito (`C12` → `12`); sem nome com algarismo, a ordem
 * em que o circuito aparece nos módulos.
 */
export function rotulosDosCircuitosDoQuadro(c: Pick<Component, 'modulos'>, nomes: Readonly<Record<Id, string>> = {}): Record<Id, string> {
  const out: Record<Id, string> = {};
  let ordem = 0;
  for (const m of c.modulos ?? []) {
    const id = m.circuitoId;
    if (id === undefined || out[id] !== undefined) continue;
    ordem += 1;
    const algarismos = (nomes[id] ?? '').replace(/[^0-9]/g, '').slice(0, 3);
    out[id] = algarismos !== '' ? algarismos : String(ordem);
  }
  return out;
}

/** Circuito de um fio: o gravado nele ou o das suas pontas (saída de circuito, derivação de neutro/terra, módulo). */
export function circuitoDoFio(
  fio: Pick<FioQuadro, 'de' | 'para' | 'circuitoId'>,
  c: Pick<Component, 'modulos'>,
  pontos: ReadonlyMap<string, PontoLigacaoQuadro>,
): Id | undefined {
  if (fio.circuitoId !== undefined) return fio.circuitoId;
  for (const id of [fio.para, fio.de]) {
    const doPonto = pontos.get(id)?.circuitoId;
    if (doPonto !== undefined) return doPonto;
  }
  // Borne de módulo com circuito: só quando a outra ponta é um barramento (o condutor é do circuito, não do alimentador).
  for (const [id, outro] of [[fio.para, fio.de], [fio.de, fio.para]] as const) {
    if (!/^borne_(neutro|terra)_/.test(id) || !outro.startsWith('bus_')) continue;
    const m = c.modulos?.find((q) => id === `borne_neutro_${q.id}` || id === `borne_terra_${q.id}`);
    if (m?.circuitoId !== undefined) return m.circuitoId;
  }
  return undefined;
}

/** Entrada (id do ponto `eletroduto_…`) de cada circuito cujo eletroduto está ligado no modelo. */
export function portasDosCircuitosDoQuadro(p: Project, c: Component): Record<Id, string> {
  const out: Record<Id, string> = {};
  if (!(c.modulos ?? []).some((m) => m.circuitoId !== undefined)) return out;
  const ligadas = new Set(entradasDeEletrodutoDoQuadro(p, c).filter((e) => e.conectada).map((e) => e.id));
  if (ligadas.size === 0) return out;
  for (const circuito of resolverFluxoDoQuadro(p, c.id).circuitos) {
    if (circuito.entradaId !== undefined && ligadas.has(circuito.entradaId)) out[circuito.circuitoId] = `eletroduto_${circuito.entradaId}`;
  }
  return out;
}

/** Anilha numerada junto a uma ponta: centro no plano frontal, deitada ou em pé conforme o condutor. */
export interface AnilhaDoFio {
  fioId: string;
  circuitoId: Id;
  texto: string;
  x: number;
  z: number;
  /** Profundidade do condutor ali (mm). */
  y: number;
  emPe: boolean;
  /** Meia largura e comprimento ao longo do condutor (mm). */
  meia: number;
  comprimento: number;
  diametro: number;
}

const planoDe = (p: ReadonlyArray<readonly [number, number, number]>): number =>
  p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i]![0], q[2] - p[i]![2]), 0);

/** Folga entre duas anilhas e quantos lugares ao longo do condutor são tentados antes de aceitar a sobreposição. */
const FOLGA_ENTRE_ANILHAS_MM = 0.4;
const LUGARES_POR_ANILHA = 24;

/** Área comum (mm²) entre duas anilhas vistas de frente. */
function areaComum(a: AnilhaDoFio, b: AnilhaDoFio): number {
  const w = (q: AnilhaDoFio): number => (q.emPe ? q.meia : q.comprimento / 2) + FOLGA_ENTRE_ANILHAS_MM / 2;
  const h = (q: AnilhaDoFio): number => (q.emPe ? q.comprimento / 2 : q.meia) + FOLGA_ENTRE_ANILHAS_MM / 2;
  const x = w(a) + w(b) - Math.abs(a.x - b.x);
  const z = h(a) + h(b) - Math.abs(a.z - b.z);
  return x > 0 && z > 0 ? x * z : 0;
}

/**
 * Anilhas nas duas pontas de cada condutor de circuito. Onde os condutores chegam juntos (bocas e barras), cada uma
 * anda ao longo do seu até um lugar livre, em degraus, para os números não se empilharem.
 */
export function anilhasDaFiacao(res: ResultadoFiacaoQuadro, c: Pick<Component, 'modulos'>, numeros: Readonly<Record<Id, string>>): AnilhaDoFio[] {
  const out: AnilhaDoFio[] = [];
  // Origem de um pente: um condutor só no terminal, que se abre adiante; ali não cabe o número de cada ramo.
  const ramos = new Map<string, number>();
  for (const f of res.fios) if (f.para.startsWith('borne_entrada_')) ramos.set(f.de, (ramos.get(f.de) ?? 0) + 1);
  // Os condutores curtos escolhem primeiro: são os que têm menos para onde levar a anilha.
  const curtoPrimeiro = [...res.fios].sort((a, b) => (res.rotas.get(a.id)?.comprimentoMm ?? 0) - (res.rotas.get(b.id)?.comprimentoMm ?? 0) || a.id.localeCompare(b.id));
  for (const fio of curtoPrimeiro) {
    const rota = res.rotas.get(fio.id);
    // O alimentador de um pente não é de um circuito só: não leva número.
    const circuitoId = res.pentes.some((b) => b.alimentador === fio.id) ? undefined : circuitoDoFio(fio, c, res.pontos);
    const texto = circuitoId === undefined ? '' : numeros[circuitoId] ?? '';
    if (!rota || rota.semRota || circuitoId === undefined || texto === '' || rota.pontos.length < 2) continue;
    for (const [pontos, ramoNaOrigem] of [[rota.pontos, true], [[...rota.pontos].reverse(), false]] as const) {
      if (ramoNaOrigem && fio.para.startsWith('borne_entrada_') && ramos.get(fio.de)! >= 2) continue;
      const diametro = rota.diametroMm;
      const meia = Math.max(1.1, Math.min(1.5, diametro * 0.45));
      const comprimento = texto.length * meia * 2.6 + 1.2;
      // Depois da ponteira quando o condutor dá; medida ao longo dele, de frente.
      const total = planoDe(pontos);
      const inicio = Math.min(9, Math.max(0, total - comprimento)) + comprimento / 2;
      const naDistancia = (distancia: number): AnilhaDoFio | undefined => {
        let resto = distancia;
        for (let i = 0; i + 1 < pontos.length; i++) {
          const a = pontos[i]!;
          const b = pontos[i + 1]!;
          const dx = b[0] - a[0];
          const dz = b[2] - a[2];
          const d = Math.hypot(dx, dz);
          if (d < 1e-6) continue;
          if (d < resto && i + 2 < pontos.length) { resto -= d; continue; }
          const u = Math.min(1, resto / d);
          return {
            fioId: fio.id, circuitoId, texto, x: a[0] + dx * u, z: a[2] + dz * u, y: a[1] + (b[1] - a[1]) * u,
            emPe: Math.abs(dz) >= Math.abs(dx), meia, comprimento, diametro,
          };
        }
        return undefined;
      };
      let escolhida: AnilhaDoFio | undefined;
      let menor = Infinity;
      for (let k = 0; k < LUGARES_POR_ANILHA && menor > 0; k++) {
        const distancia = inicio + k * 2.5;
        // Não passa do meio: ali já é a ponta da outra anilha.
        if (k > 0 && distancia + comprimento / 2 > total * 0.65) break;
        const candidata = naDistancia(distancia);
        if (!candidata) break;
        let coberto = 0;
        for (const q of out) coberto += areaComum(candidata, q);
        if (coberto < menor) { menor = coberto; escolhida = candidata; }
      }
      if (escolhida) out.push(escolhida);
    }
  }
  return out;
}
