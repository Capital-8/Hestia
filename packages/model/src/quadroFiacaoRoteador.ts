import {
  r3, type AvisoRoteamentoFiacao, type CanalBase, type CanalRoteamentoFiacao, type CruzamentoFiacao,
  type OpcoesRoteamentoFiacao, type ResultadoRoteamentoFiacao, type RotaFioFisico,
} from './quadroFiacaoRoteadorTipos.ts';
import { complemento, pontosComoMapa, criarRotaVaziaFiacao, rotuloCanalHorizontal, rotuloCanalVertical, segmentosDe } from './quadroFiacaoRoteadorGeometria.ts';
import { aplicarAvisosCapacidadeFiacao, marcarRotasEmCanalExcedido } from './quadroFiacaoRoteadorPos.ts';
import { amostrar, tracarCurvas, type FioCurva, type PontaCurva, type Ponto2, type RetanguloCurva, type SentidoPino } from './quadroFiacaoCurvas.ts';
import { camadasDosFios, darProfundidade, type FioNaProfundidade } from './quadroFiacaoProfundidade.ts';
import { separarNoEspaco } from './quadroFiacaoSeparacao.ts';
import type { BarraNoCaminho } from './quadroFiacaoBarras.ts';

export type {
  AvisoRoteamentoFiacao, CanalRoteamentoFiacao, CruzamentoFiacao, FioRoteavelFiacao, FileiraParaRotuloFiacao,
  OpcoesRoteamentoFiacao, PontoRoteavelFiacao, ResultadoRoteamentoFiacao, RetanguloObstaculoFiacao, RetanguloQuadro,
  RotaFioFisico, SegmentoRotaFiacao,
} from './quadroFiacaoRoteadorTipos.ts';

/*
 * Roteador físico da fiação interna do quadro: função PURA e determinística em mm. O desenho de frente (x, z) vem de
 * `quadroFiacaoCurvas.ts` (retas, diagonais e arcos, sem passar atrás de módulo) e a profundidade de
 * `quadroFiacaoProfundidade.ts`; aqui ficam os canais de capacidade, os avisos e a contagem de cruzamentos. Medidas em
 * mm; valores típicos de mercado (conferir).
 */

/** Espessura mínima da parede da caixa mais folga: os condutores não chegam mais perto que isso da borda. */
const BORDA_MINIMA_MM = 14;

/** Roteia todos os fios no plano frontal. Puro: mesma entrada devolve sempre a mesma saída. */
export function rotearFiosNoPlano(opcoes: OpcoesRoteamentoFiacao): ResultadoRoteamentoFiacao {
  const L = Math.max(1, Number(opcoes.L) || 1);
  const A = Math.max(1, Number(opcoes.A) || 1);
  const margemObstaculo = Math.max(0, Number.isFinite(opcoes.margemObstaculoMm) ? (opcoes.margemObstaculoMm as number) : 2);
  const folga = Math.max(0, Number.isFinite(opcoes.folgaMm) ? (opcoes.folgaMm as number) : 0.5);
  const fatorRaio = Math.max(1, Number.isFinite(opcoes.fatorRaioCurva) ? (opcoes.fatorRaioCurva as number) : 3);
  const margemBordaPedida = Math.max(0, Number.isFinite(opcoes.margemBordaMm) ? (opcoes.margemBordaMm as number) : 4);
  const borda = Math.min(Math.min(L, A) / 4, Math.max(BORDA_MINIMA_MM, margemBordaPedida));
  const pontos = pontosComoMapa(opcoes.pontos);

  const modulos: RetanguloCurva[] = [];
  const barras: RetanguloCurva[] = [];
  const todos: RetanguloCurva[] = [];
  const barrasNoCaminho: BarraNoCaminho[] = [];
  for (const o of opcoes.obstaculos) {
    if (!o || !(Number.isFinite(o.x) && Number.isFinite(o.z) && o.largura > 0 && o.altura > 0)) continue;
    const tipo = 'tipo' in o ? o.tipo : undefined;
    const ret = (m: number): RetanguloCurva => ({ x0: o.x - m, x1: o.x + o.largura + m, z0: o.z - m, z1: o.z + o.altura + m });
    todos.push(ret(margemObstaculo));
    if (tipo === 'modulo') modulos.push(ret(margemObstaculo));
    else if (tipo === 'barramento') barras.push(ret(0.5));
    if (tipo === 'barramento' && 'yFrente' in o && o.id !== undefined && o.yFrente !== undefined) {
      barrasNoCaminho.push({ id: o.id, x0: o.x, x1: o.x + o.largura, z0: o.z, z1: o.z + o.altura, yFrente: o.yFrente, noVao: 'noVao' in o && o.noVao === true });
    }
  }

  const canaisH: CanalBase[] = complemento(todos.map((o) => [o.z0, o.z1] as [number, number]), borda, A - borda)
    .filter(([a, b]) => b - a > 0.2)
    .map(([min, max], i) => ({ id: `H${i}`, eixo: 'h' as const, rotulo: rotuloCanalHorizontal((min + max) / 2, opcoes.fileiras ?? []), min, max, centro: (min + max) / 2, fios: [], precisa: 0, excede: false }));
  const bandasV = complemento(todos.map((o) => [o.x0, o.x1] as [number, number]), borda, L - borda).filter(([a, b]) => b - a > 0.2);
  const canaisV: CanalBase[] = bandasV.map(([min, max], i) => ({ id: `V${i}`, eixo: 'v' as const, rotulo: rotuloCanalVertical(i, bandasV.length), min, max, centro: (min + max) / 2, fios: [], precisa: 0, excede: false }));
  const canais = [...canaisH, ...canaisV];

  const ladoDoCanal = (canal: string | undefined): 'esquerda' | 'direita' | undefined => {
    if (!canal || canaisV.length === 0) return undefined;
    if (canal === canaisV[0]!.id) return 'esquerda';
    return canal === canaisV[canaisV.length - 1]!.id ? 'direita' : undefined;
  };
  const sentidoDe = (dx: number, dz: number, z: number): SentidoPino => {
    if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? 'direita' : 'esquerda';
    if (dz !== 0) return dz > 0 ? 'cima' : 'baixo';
    return z < A / 2 ? 'cima' : 'baixo';
  };

  const avisos: AvisoRoteamentoFiacao[] = [];
  const rotas = new Map<string, RotaFioFisico>();
  const roteaveis: FioCurva[] = [];
  const porId = new Map(opcoes.fios.map((f) => [f.id, f] as const));
  const profundidade = new Map<string, readonly [number, number]>();
  let menorY = Infinity;
  for (const fio of opcoes.fios) {
    const pDe = pontos.get(fio.de);
    const pPara = pontos.get(fio.para);
    if (!pDe || !pPara) {
      rotas.set(fio.id, criarRotaVaziaFiacao(fio, true, fatorRaio));
      avisos.push(!pPara
        ? { codigo: 'fio-sem-destino', severidade: 'erro', mensagem: `O fio "${fio.id}" não tem destino válido (${fio.para || 'vazio'}).`, fioId: fio.id }
        : { codigo: 'fio-sem-origem', severidade: 'erro', mensagem: `O fio "${fio.id}" não tem origem válida (${fio.de || 'vazio'}).`, fioId: fio.id });
      continue;
    }
    // Barra deitada tem saída para os dois lados: o condutor sai do lado em que está a outra ponta.
    const ponta = (p: typeof pDe, outra: typeof pDe): PontaCurva => {
      let sentido = sentidoDe(p.fuga.dx, p.fuga.dz, p.posicao[2]);
      // Toco numa boca da caixa: a fuga aponta para fora, e o condutor segue dela para dentro.
      if (p.id.includes('~')) sentido = sentido === 'cima' ? 'baixo' : sentido === 'baixo' ? 'cima' : sentido === 'esquerda' ? 'direita' : 'esquerda';
      if (p.id.startsWith('bus_') && (sentido === 'cima' || sentido === 'baixo') && Math.abs(outra.posicao[2] - p.posicao[2]) > 8) {
        sentido = outra.posicao[2] > p.posicao[2] ? 'cima' : 'baixo';
      }
      return { terminal: p.id.split('~')[0]!, x: p.posicao[0], z: p.posicao[2], sentido, meiaJanela: p.meiaJanela ?? 7 };
    };
    profundidade.set(fio.id, [pDe.posicao[1], pPara.posicao[1]]);
    menorY = Math.min(menorY, pDe.posicao[1], pPara.posicao[1]);
    const lado = ladoDoCanal(fio.canal);
    roteaveis.push({
      id: fio.id, a: ponta(pDe, pPara), b: ponta(pPara, pDe), diametro: fio.diametroMm,
      ...(fio.ordem !== undefined && Number.isFinite(fio.ordem) ? { ordem: fio.ordem } : {}),
      ...(fio.tronco !== undefined ? { tronco: fio.tronco } : {}),
      ...(lado ? { lado } : {}),
    });
  }

  // Nas laterais a conta é pelo corpo do condutor mais grosso: parede da caixa (13 mm) mais o raio dele.
  const lateral = Math.max(borda, Math.min(L / 4, 13.5 + Math.max(0, ...roteaveis.map((f) => f.diametro)) / 2));
  const plano = tracarCurvas({ xMin: lateral, xMax: L - lateral, zMin: borda, zMax: A - borda, modulos, barras, fios: roteaveis, folga });
  const tronco = new Map(roteaveis.map((f) => [f.id, f.tronco] as const));

  const naProfundidade: FioNaProfundidade[] = roteaveis.map((f) => {
    const [yDe, yPara] = profundidade.get(f.id)!;
    return {
      id: f.id, pontos: plano.get(f.id)!.pontos, diametro: f.diametro, yDe, yPara, terminalDe: f.a.terminal, terminalPara: f.b.terminal,
      ...(f.tronco !== undefined ? { tronco: f.tronco } : {}),
    };
  });
  const yBase = Number.isFinite(opcoes.yFioMm) ? (opcoes.yFioMm as number) + 5 : Number.isFinite(menorY) ? menorY : 40;
  const P = typeof opcoes.P === 'number' && Number.isFinite(opcoes.P) && opcoes.P > 0 ? opcoes.P : undefined;
  let maiorRaio = 0;
  for (const f of roteaveis) maiorRaio = Math.max(maiorRaio, f.diametro / 2);
  const yMaximo = P !== undefined ? P - maiorRaio : undefined;
  const fundos = camadasDosFios(naProfundidade, yBase, yMaximo);

  const noEspaco = separarNoEspaco(naProfundidade.map((f, indice) => {
    const fio = porId.get(f.id)!;
    return {
      pontos: darProfundidade(plano.get(f.id)!.pontos, f.yDe, f.yPara, fundos.y[indice]!, f.diametro),
      diametro: f.diametro, grupo: fio.grupo ?? '', terminais: [f.terminalDe, f.terminalPara] as const,
      ...(f.tronco !== undefined ? { tronco: f.tronco } : {}),
    };
  }), barrasNoCaminho, yMaximo);

  naProfundidade.forEach((f, indice) => {
    const fio = porId.get(f.id)!;
    const tracado = plano.get(f.id)!;
    const plan = tracado.pontos;
    const pontos3 = noEspaco[indice]! as Array<[number, number, number]>;
    let comprimento = 0;
    for (let i = 0; i + 1 < pontos3.length; i++) {
      const a = pontos3[i]!;
      const b = pontos3[i + 1]!;
      comprimento += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const trechos = segmentosDe(plan);
    // Canal usado: onde o condutor anda de fato ao longo dele.
    const usados: string[] = [];
    const nuvem = amostrar(plan);
    for (const c of canais) {
      let andado = 0;
      for (let k = 0; k < nuvem.length; k += 4) {
        const atravessado = c.eixo === 'h' ? nuvem[k + 1]! : nuvem[k]!;
        if (atravessado >= c.min - 1e-6 && atravessado <= c.max + 1e-6) andado += 3 * Math.abs(c.eixo === 'h' ? nuvem[k + 2]! : nuvem[k + 3]!);
      }
      if (andado >= (c.eixo === 'h' ? 6 : 12)) { usados.push(c.id); c.fios.push(f.id); }
    }
    const diametro = r3(f.diametro);
    const camada = fundos.camada[indice]!;
    rotas.set(f.id, {
      fioId: f.id, de: fio.de, para: fio.para, pontos: pontos3, pontos2d: plan,
      raios: Array.from({ length: Math.max(0, pontos3.length - 2) }, () => 0),
      comprimentoMm: r3(comprimento), diretoMm: r3(tracado.diretoMm), diametroMm: diametro,
      espessuras: Array.from({ length: pontos3.length - 1 }, () => diametro), espessuras2d: Array.from({ length: plan.length - 1 }, () => diametro),
      raioMinimoMm: r3(tracado.raioMinimoMm), camada, deslocamentoCamadaMm: r3(camada * diametro), canais: usados,
      excedeCanal: false, semRota: false, cruzamentos: 0, trechos,
    });
  });

  const lista = opcoes.fios.map((f) => rotas.get(f.id)).filter((r): r is RotaFioFisico => r !== undefined);
  aplicarAvisosCapacidadeFiacao(canais, rotas, folga, avisos);
  marcarRotasEmCanalExcedido(canais, rotas);

  const cruzamentos = contarCruzamentos(lista, tronco);

  const canaisSaida: CanalRoteamentoFiacao[] = canais.map((c) => ({
    id: c.id, eixo: c.eixo, rotulo: c.rotulo, min: r3(c.min), max: r3(c.max), largura: r3(c.max - c.min), centro: r3(c.centro),
    fios: [...c.fios], precisaMm: Math.ceil(c.precisa * 10) / 10, excede: c.excede,
  }));
  return { rotas, lista, avisos, cruzamentos, canais: canaisSaida };
}

/** Pontos em que dois condutores se cruzam na vista de frente; soma a contagem em cada rota. */
function contarCruzamentos(lista: readonly RotaFioFisico[], tronco: ReadonlyMap<string, string | undefined>): CruzamentoFiacao[] {
  const CELULA = 20;
  interface Seg { a: Ponto2; b: Ponto2; rota: RotaFioFisico }
  const celulas = new Map<number, Seg[]>();
  const out: CruzamentoFiacao[] = [];
  const vistos = new Set<string>();
  for (const rota of lista) {
    for (let i = 0; i + 1 < rota.pontos2d.length; i++) {
      const s: Seg = { a: rota.pontos2d[i]!, b: rota.pontos2d[i + 1]!, rota };
      const chaves: number[] = [];
      for (let u = Math.floor(Math.min(s.a[0], s.b[0]) / CELULA); u <= Math.floor(Math.max(s.a[0], s.b[0]) / CELULA); u++) {
        for (let v = Math.floor(Math.min(s.a[1], s.b[1]) / CELULA); v <= Math.floor(Math.max(s.a[1], s.b[1]) / CELULA); v++) chaves.push((u + 4096) * 8192 + v + 4096);
      }
      for (const c of chaves) {
        for (const t of celulas.get(c) ?? []) {
          if (t.rota === rota) continue;
          const rx = s.b[0] - s.a[0];
          const rz = s.b[1] - s.a[1];
          const qx = t.b[0] - t.a[0];
          const qz = t.b[1] - t.a[1];
          const den = rx * qz - rz * qx;
          if (Math.abs(den) < 1e-9) continue;
          const p = ((t.a[0] - s.a[0]) * qz - (t.a[1] - s.a[1]) * qx) / den;
          const q = ((t.a[0] - s.a[0]) * rz - (t.a[1] - s.a[1]) * rx) / den;
          if (p <= 1e-6 || p >= 1 - 1e-6 || q <= 1e-6 || q >= 1 - 1e-6) continue;
          const th = tronco.get(t.rota.fioId);
          if (th !== undefined && th === tronco.get(rota.fioId)) continue;
          const x = r3(s.a[0] + rx * p);
          const z = r3(s.a[1] + rz * p);
          const chave = `${t.rota.fioId}|${rota.fioId}|${Math.round(x)}|${Math.round(z)}`;
          if (vistos.has(chave)) continue;
          vistos.add(chave);
          out.push({ fioA: t.rota.fioId, fioB: rota.fioId, x, z });
          t.rota.cruzamentos += 1;
          rota.cruzamentos += 1;
        }
      }
      for (const c of chaves) {
        const l = celulas.get(c);
        if (l) l.push(s);
        else celulas.set(c, [s]);
      }
    }
  }
  return out;
}
