/*
 * Barramento pente como peça física (ficha quadro-medidas-rotas): uma barra isolada com um dente em cada borne de
 * entrada e um só condutor de alimentação. Os dentes vêm escritos nas ligações (`pente`); quadros antigos, sem chegada
 * informada, ainda têm o pente deduzido dos fios que partem do mesmo aparelho. Só cálculo (mm), puro e determinístico.
 */
import type { FioQuadro, FuncaoFioQuadro } from './quadroFiacao.ts';
import type { DisposicaoModuloQuadro, ModuloQuadro } from './quadroModulos.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import type { PenteQuadro, TrilhoQuadro } from './quadroTipos.ts';
import type { Id } from './types.ts';

export interface DenteDoPente {
  x: number;
  /** Altura do borne que o dente alcança. */
  z: number;
  moduloId: Id;
  /** Ligação lógica que o dente faz. */
  fioId: string;
  circuitoId?: Id;
}

export interface PenteFisico {
  id: string;
  trilho: number;
  funcao: FuncaoFioQuadro;
  secaoMm2: number;
  /** Eixo da barra: altura, profundidade e extremos. */
  z: number;
  y: number;
  x0: number;
  x1: number;
  dentes: DenteDoPente[];
  /** Condutor que alimenta o pente (vai até o borne de um dos dentes). */
  alimentador: string;
}

/** Meia seção da barra isolada (mm), de frente e em profundidade. */
export const MEIA_ALTURA_DO_PENTE_MM = 2.2;
export const MEIA_FUNDURA_DO_PENTE_MM = 2.5;
/** Do borne ao eixo da primeira barra, e entre barras empilhadas (uma por fase). */
const ACIMA_DO_BORNE_MM = 6;
const ENTRE_BARRAS_MM = 6;

const DISJUNTORES = new Set(['1P', '2P', '3P']);
const ORDEM_DAS_FASES: readonly FuncaoFioQuadro[] = ['faseR', 'faseS', 'faseT'];

export interface EntradaDoPente {
  fios: readonly FioQuadro[];
  pontos: ReadonlyMap<string, PontoLigacaoQuadro>;
  layout: readonly DisposicaoModuloQuadro[];
  trilhos: readonly TrilhoQuadro[];
  pentes: readonly PenteQuadro[];
  modulos: readonly ModuloQuadro[];
  /** Deduzir pentes dos fios em comum (quadros que nunca passaram pela janela de montagem). */
  deduzir?: boolean;
}

export interface FiacaoComPentes {
  /** Condutores que de fato existem: os substituídos por dentes saem da lista. */
  fios: FioQuadro[];
  pentes: PenteFisico[];
}

interface Candidato {
  fio: FioQuadro;
  ponto: PontoLigacaoQuadro;
  moduloId: Id;
  /** Aparelho ou barra de onde vem a alimentação. */
  origem: string;
}

/** Pentes escritos nas ligações: os dentes saem da lista de fios e o fio que entra num deles os alimenta. */
function pentesDeclarados(e: EntradaDoPente): FiacaoComPentes {
  const fios = e.fios.filter((f) => !f.pente);
  const trilhoDe = new Map(e.layout.map((d) => [d.moduloId, d.trilho] as const));
  const circuitoDe = new Map(e.modulos.map((m) => [m.id, m.circuitoId] as const));
  const grupos = new Map<string, { funcao: FuncaoFioQuadro; dentes: Map<string, DenteDoPente>; secaoMm2: number }>();
  for (const f of e.fios) {
    if (!f.pente) continue;
    for (const id of [f.de, f.para]) {
      const pt = e.pontos.get(id);
      if (!pt || pt.moduloId === undefined) continue;
      const chave = `${f.pente}|${pt.funcao}`;
      const grupo = grupos.get(chave) ?? { funcao: pt.funcao!, dentes: new Map<string, DenteDoPente>(), secaoMm2: f.secaoMm2 };
      const circuitoId = circuitoDe.get(pt.moduloId);
      if (!grupo.dentes.has(id)) {
        grupo.dentes.set(id, { x: pt.posicao[0], z: pt.posicao[2], moduloId: pt.moduloId, fioId: f.id, ...(circuitoId !== undefined ? { circuitoId } : {}) });
      }
      grupos.set(chave, grupo);
    }
  }
  const pentes: PenteFisico[] = [];
  const emOrdem = [...grupos.entries()].sort(([, a], [, b]) => ORDEM_DAS_FASES.indexOf(a.funcao) - ORDEM_DAS_FASES.indexOf(b.funcao));
  const andares = new Map<string, number>();
  for (const [chave, grupo] of emOrdem) {
    const nome = chave.slice(0, chave.indexOf('|'));
    const dentes = [...grupo.dentes.values()].sort((a, b) => a.x - b.x);
    if (dentes.length === 0) continue;
    const nivel = andares.get(nome) ?? 0;
    andares.set(nome, nivel + 1);
    const primeiro = e.pontos.get([...grupo.dentes.keys()].sort((a, b) => grupo.dentes.get(a)!.x - grupo.dentes.get(b)!.x)[0]!)!;
    const alimentador = fios.find((f) => [[f.de, f.para], [f.para, f.de]].some(([dente, outro]) => grupo.dentes.has(dente!) && e.pontos.get(outro!)?.categoria !== 'barramento_entrada' && e.pontos.get(outro!)?.categoria !== 'circuito' && e.pontos.get(outro!)?.funcao === grupo.funcao));
    pentes.push({
      id: `pente_${nome}_${grupo.funcao}`, trilho: trilhoDe.get(dentes[0]!.moduloId) ?? 1, funcao: grupo.funcao, secaoMm2: grupo.secaoMm2,
      z: Math.max(...dentes.map((d) => d.z)) + ACIMA_DO_BORNE_MM + nivel * ENTRE_BARRAS_MM,
      y: primeiro.posicao[1] - 4 - nivel * 5,
      x0: dentes[0]!.x - 4, x1: dentes[dentes.length - 1]!.x + 4, dentes, alimentador: alimentador?.id ?? '',
    });
  }
  return { fios, pentes };
}

/**
 * Troca por pentes as alimentações de disjuntores vizinhos do mesmo trilho que vêm do mesmo aparelho (ou barra), uma
 * barra por fase. Quem fica fora do alcance do pente do trilho, ou é o único da sua fase no trecho, continua com fio.
 */
export function planejarPentes(e: EntradaDoPente): FiacaoComPentes {
  if (e.fios.some((f) => f.pente)) return pentesDeclarados(e);
  // Ligado pela janela de montagem, o quadro mostra exatamente os fios que lista.
  if (e.deduzir === false) return { fios: [...e.fios], pentes: [] };
  const porModulo = new Map<Id, Candidato[]>();
  const tipos = new Map(e.modulos.map((m) => [m.id, String(m.tipo)] as const));
  const alcance = (trilho: number, x: number): boolean => {
    const t = e.trilhos[trilho - 1];
    const p = e.pentes.find((q) => q.trilho === trilho);
    if (!t || !p || p.comprimento <= 0) return false;
    const x0 = t.recuoEsquerdo + p.inicio * 18;
    return x >= x0 - 0.5 && x <= x0 + p.comprimento * 18 + 0.5;
  };
  const trilhoDe = new Map(e.layout.map((d) => [d.moduloId, d.trilho] as const));
  for (const fio of e.fios) {
    if (fio.funcao !== 'faseR' && fio.funcao !== 'faseS' && fio.funcao !== 'faseT') continue;
    if (!fio.para.startsWith('borne_entrada_')) continue;
    const ponto = e.pontos.get(fio.para);
    const moduloId = ponto?.moduloId;
    if (!ponto || moduloId === undefined || !DISJUNTORES.has(tipos.get(moduloId) ?? '') || !alcance(trilhoDe.get(moduloId) ?? 0, ponto.posicao[0])) continue;
    const de = e.pontos.get(fio.de);
    const origem = de?.moduloId ?? de?.barramentoId ?? fio.de;
    (porModulo.get(moduloId) ?? porModulo.set(moduloId, []).get(moduloId)!).push({ fio, ponto, moduloId, origem });
  }

  // Quem é alimentado a partir do borne de outro disjuntor tem, para o pente, a mesma origem que ele.
  const raiz = (c: Candidato, vistos = new Set<string>()): string => {
    const de = e.pontos.get(c.fio.de);
    if (!c.fio.de.startsWith('borne_entrada_') || de?.moduloId === undefined || vistos.has(de.moduloId)) return c.origem;
    vistos.add(de.moduloId);
    const acima = porModulo.get(de.moduloId)?.find((x) => x.fio.funcao === c.fio.funcao);
    return acima ? raiz(acima, vistos) : c.origem;
  };

  // Trechos: disjuntores seguidos no trilho com a mesma origem.
  const trechos: Candidato[][] = [];
  const emOrdem = [...e.layout].sort((a, b) => a.trilho - b.trilho || a.xInicioMm - b.xInicioMm);
  let atual: Candidato[] = [];
  let chave = '';
  const fechar = (): void => {
    if (atual.length > 0) trechos.push(atual);
    atual = [];
  };
  for (const d of emOrdem) {
    const dele = porModulo.get(d.moduloId);
    const nova = dele ? `${d.trilho}|${[...new Set(dele.map((c) => raiz(c)))].sort().join('+')}` : '';
    if (nova !== chave) fechar();
    chave = nova;
    if (dele) atual.push(...dele);
  }
  fechar();

  const pentes: PenteFisico[] = [];
  const saem = new Set<string>();
  const alimentadores = new Map<string, number>();
  for (const trecho of trechos) {
    let andar = 0;
    for (const funcao of ORDEM_DAS_FASES) {
      const fase = trecho.filter((c) => c.fio.funcao === funcao);
      if (fase.length < 2) continue;
      const trilho = trilhoDe.get(fase[0]!.moduloId)!;
      const nivel = andar;
      const z = Math.max(...fase.map((c) => c.ponto.posicao[2])) + ACIMA_DO_BORNE_MM + nivel * ENTRE_BARRAS_MM;
      andar += 1;
      // O condutor de alimentação entra no dente mais perto de onde ele vem.
      const daOrigem = (c: Candidato): number => {
        const de = e.pontos.get(c.fio.de);
        return de ? Math.hypot(c.ponto.posicao[0] - de.posicao[0], c.ponto.posicao[2] - de.posicao[2]) : 0;
      };
      const primeiro = [...fase].sort((a, b) => daOrigem(a) - daOrigem(b) || a.ponto.posicao[0] - b.ponto.posicao[0])[0]!;
      const secaoMm2 = Math.max(...fase.map((c) => c.fio.secaoMm2));
      for (const c of fase) if (c !== primeiro) saem.add(c.fio.id);
      alimentadores.set(primeiro.fio.id, secaoMm2);
      const dentes = fase
        .map((c): DenteDoPente => ({
          x: c.ponto.posicao[0], z: c.ponto.posicao[2], moduloId: c.moduloId, fioId: c.fio.id,
          ...(c.fio.circuitoId !== undefined ? { circuitoId: c.fio.circuitoId } : {}),
        }))
        .sort((a, b) => a.x - b.x);
      pentes.push({
        id: `pente_${trilho}_${primeiro.fio.id}`, trilho, funcao, secaoMm2, z, y: primeiro.ponto.posicao[1] - 4 - nivel * 5,
        x0: dentes[0]!.x - 4, x1: dentes[dentes.length - 1]!.x + 4, dentes, alimentador: primeiro.fio.id,
      });
    }
  }

  const fios = e.fios
    .filter((f) => !saem.has(f.id))
    .map((f) => {
      const secao = alimentadores.get(f.id);
      if (secao === undefined) return f;
      // O alimentador é do pente inteiro, não de um circuito, e leva a maior bitola que substitui.
      const { circuitoId: _doDente, ...resto } = f;
      return { ...resto, secaoMm2: secao };
    });
  return { fios, pentes };
}
