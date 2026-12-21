/*
 * Esquema de montagem do quadro (ficha quadro-ligacoes-visiveis): a vista plana de frente com trilhos, barramentos,
 * módulos, tocos de eletroduto, cada condutor com a mesma rota do 3D, e o número do circuito nas duas pontas. Serve o
 * painel, a prancha e as anilhas do 3D. Medidas em mm no plano frontal (x, z). Sem cálculo elétrico.
 */
import type { Component, Id, Project } from './types.ts';
import { corEfetivaDoFio, normalizarFioQuadro, type CorFioQuadro } from './quadroFiacao.ts';
import { resultadoFiacaoDoQuadro, vistaFrontalDaFiacao, type ResultadoFiacaoQuadro } from './quadroFiacaoVista.ts';
import { circuitoDoFio, portasDosCircuitosDoQuadro, rotulosDosCircuitosDoQuadro } from './quadroFiacaoRotulos.ts';
import type { RetanguloQuadro } from './quadroGeometria.ts';
import type { TocoDoQuadro } from './quadroFiacaoPontas.ts';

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

/** Anilhas nas duas pontas de cada condutor de circuito. */
export function anilhasDaFiacao(res: ResultadoFiacaoQuadro, c: Pick<Component, 'modulos'>, numeros: Readonly<Record<Id, string>>): AnilhaDoFio[] {
  const out: AnilhaDoFio[] = [];
  for (const fio of res.fios) {
    const rota = res.rotas.get(fio.id);
    const circuitoId = circuitoDoFio(fio, c, res.pontos);
    const texto = circuitoId === undefined ? '' : numeros[circuitoId] ?? '';
    if (!rota || rota.semRota || circuitoId === undefined || texto === '' || rota.pontos.length < 2) continue;
    const meia = Math.max(1.1, Math.min(2.2, rota.diametroMm * 0.7));
    const comprimento = texto.length * meia * 2.6 + 1.2;
    const n = rota.pontos.length;
    for (const [a, b] of [[rota.pontos[0]!, rota.pontos[1]!], [rota.pontos[n - 1]!, rota.pontos[n - 2]!]] as const) {
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const d = Math.hypot(dx, dz);
      if (d < 1e-6) continue;
      // Depois da ponteira quando o trecho dá; senão encostada no terminal.
      const recuo = Math.min(9, Math.max(0, d - comprimento)) + comprimento / 2;
      out.push({
        fioId: fio.id, circuitoId, texto, x: a[0] + (dx / d) * recuo, z: a[2] + (dz / d) * recuo, y: a[1],
        emPe: Math.abs(dz) >= Math.abs(dx), meia, comprimento, diametro: rota.diametroMm,
      });
    }
  }
  return out;
}

export interface FioDoEsquema {
  id: string;
  circuitoId?: Id;
  /** Número do circuito; vazio nos condutores do alimentador e de barramentos. */
  numero: string;
  cor: CorFioQuadro;
  pontos: Array<[number, number]>;
  raios: number[];
  diametro: number;
}

export interface EsquemaDeMontagem {
  L: number;
  A: number;
  trilhos: RetanguloQuadro[];
  barramentos: Array<{ id: string; funcao: string; rotulo: string; rect: RetanguloQuadro }>;
  modulos: Array<{ id: string; tipo: string; etiqueta: string; numero: string; rect: RetanguloQuadro }>;
  fios: FioDoEsquema[];
  tocos: Array<TocoDoQuadro & { texto: string }>;
  anilhas: AnilhaDoFio[];
  circuitos: Array<{ id: Id; numero: string; nome: string }>;
}

/** Monta o esquema do quadro a partir do projeto inteiro (nomes de circuito e eletrodutos ligados entram). */
export function esquemaDeMontagemDoQuadro(p: Project, c: Component): EsquemaDeMontagem {
  const portas = portasDosCircuitosDoQuadro(p, c);
  const res = resultadoFiacaoDoQuadro(p, c, portas);
  const nomes: Record<Id, string> = {};
  for (const m of c.modulos ?? []) {
    const nome = m.circuitoId === undefined ? undefined : p.circuitosEletricos?.[m.circuitoId]?.nome;
    if (nome !== undefined) nomes[m.circuitoId!] = nome;
  }
  const numeros = rotulosDosCircuitosDoQuadro(c, nomes);
  const vista = vistaFrontalDaFiacao(p, c, portas);
  const fios: FioDoEsquema[] = [];
  res.fios.forEach((bruto, i) => {
    const fio = normalizarFioQuadro(bruto, i);
    const rota = res.rotas.get(fio.id);
    if (!rota || rota.semRota) return;
    const circuitoId = circuitoDoFio(bruto, c, res.pontos);
    fios.push({
      id: fio.id,
      ...(circuitoId !== undefined ? { circuitoId } : {}),
      numero: circuitoId === undefined ? '' : numeros[circuitoId] ?? '',
      cor: corEfetivaDoFio(fio, res.config),
      pontos: rota.pontos2d,
      raios: rota.raios,
      diametro: rota.diametroMm,
    });
  });
  return {
    L: res.L,
    A: res.A,
    trilhos: vista.trilhos.map((t) => t.rect),
    barramentos: vista.barramentos.map((b) => ({ id: b.id, funcao: b.funcao, rotulo: b.rotulo, rect: b.rect })),
    modulos: vista.modulos.map((m) => {
      const circuitoId = c.modulos?.find((q) => q.id === m.moduloId)?.circuitoId;
      return {
        id: m.moduloId,
        tipo: m.tipo,
        etiqueta: m.etiqueta,
        numero: circuitoId === undefined ? '' : numeros[circuitoId] ?? '',
        rect: { x: m.xInicioMm, z: m.zCentroMm - m.alturaMm / 2, largura: m.larguraMm, altura: m.alturaMm },
      };
    }),
    fios,
    tocos: res.tocos.map((t) => ({ ...t, texto: t.circuitos.map((id) => numeros[id] ?? '').filter(Boolean).join(' ') })),
    anilhas: anilhasDaFiacao(res, c, numeros),
    circuitos: Object.entries(numeros).map(([id, numero]) => ({ id, numero, nome: nomes[id] ?? id })),
  };
}
