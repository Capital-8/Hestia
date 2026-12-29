/*
 * Esquema de montagem do quadro (ficha quadro-ligacoes-visiveis): a vista plana de frente com trilhos, barramentos,
 * módulos, tocos de eletroduto, cada condutor com a mesma rota do 3D, e o número do circuito nas duas pontas. Serve o
 * painel, a prancha e as anilhas do 3D. Medidas em mm no plano frontal (x, z). Sem cálculo elétrico.
 */
import type { Component, Id, Project } from './types.ts';
import { corDoFioQuadro, corEfetivaDoFio, normalizarFioQuadro, type CorFioQuadro } from './quadroFiacao.ts';
import { resultadoFiacaoDoQuadro, vistaFrontalDaFiacao } from './quadroFiacaoVista.ts';
import { circuitoDoFio, portasDosCircuitosDoQuadro, rotulosDosCircuitosDoQuadro, type AnilhaDoFio } from './quadroFiacaoRotulos.ts';
import { numeracaoDosCircuitos } from './quadroMontarPente.ts';
import type { RetanguloQuadro } from './quadroGeometria.ts';
import type { TocoDoQuadro } from './quadroFiacaoPontas.ts';

export interface FioDoEsquema {
  id: string;
  circuitoId?: Id;
  /** Número do circuito; vazio nos condutores do alimentador e de barramentos. */
  numero: string;
  cor: CorFioQuadro;
  pontos: Array<[number, number]>;
  raios: number[];
  diametro: number;
  /** Espessura de cada trecho de `pontos`. */
  espessuras?: number[];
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
  /** Barramentos pente: barra (x0–x1 na altura z) e dentes até os bornes. */
  pentes: Array<{ id: string; cor: CorFioQuadro; z: number; x0: number; x1: number; dentes: Array<{ x: number; z: number; numero: string }> }>;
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
  const numeros = rotulosDosCircuitosDoQuadro(c, Object.fromEntries([...numeracaoDosCircuitos(p, c)].map(([id, n]) => [id, String(n)])));
  const vista = vistaFrontalDaFiacao(p, c, portas);
  const fios: FioDoEsquema[] = [];
  res.fios.forEach((bruto, i) => {
    const fio = normalizarFioQuadro(bruto, i);
    const rota = res.rotas.get(fio.id);
    if (!rota || rota.semRota) return;
    const circuitoId = res.pentes.some((b) => b.alimentador === fio.id) ? undefined : circuitoDoFio(bruto, c, res.pontos);
    fios.push({
      id: fio.id,
      ...(circuitoId !== undefined ? { circuitoId } : {}),
      numero: circuitoId === undefined ? '' : numeros[circuitoId] ?? '',
      cor: corEfetivaDoFio(fio, res.config),
      pontos: rota.pontos2d,
      raios: rota.raios,
      diametro: rota.diametroMm,
      ...(rota.espessuras2d !== undefined ? { espessuras: rota.espessuras2d } : {}),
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
    tocos: vista.tocos,
    anilhas: vista.anilhas,
    pentes: res.pentes.map((b) => ({
      id: b.id, cor: corDoFioQuadro(b.funcao, res.config), z: b.z, x0: b.x0, x1: b.x1,
      dentes: b.dentes.map((q) => ({ x: q.x, z: q.z, numero: q.circuitoId === undefined ? '' : numeros[q.circuitoId] ?? '' })),
    })),
    circuitos: Object.entries(numeros).map(([id, numero]) => ({ id, numero, nome: nomes[id] ?? id })),
  };
}
