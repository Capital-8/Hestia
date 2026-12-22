import {
  r3, type AvisoRoteamentoFiacao, type CanalBase, type CanalRoteamentoFiacao, type CruzamentoFiacao,
  type OpcoesRoteamentoFiacao, type ResultadoRoteamentoFiacao, type RotaFioFisico,
} from './quadroFiacaoRoteadorTipos.ts';
import { complemento, pontosComoMapa, criarRotaVaziaFiacao, rotuloCanalHorizontal, rotuloCanalVertical, segmentosDe } from './quadroFiacaoRoteadorGeometria.ts';
import { aplicarAvisosCapacidadeFiacao, marcarRotasEmCanalExcedido } from './quadroFiacaoRoteadorPos.ts';
import { rotearNaGrade, type FioGrade, type PontaGrade, type RetanguloGrade, type SentidoPino } from './quadroFiacaoGrade.ts';

export type {
  AvisoRoteamentoFiacao, CanalRoteamentoFiacao, CruzamentoFiacao, FioRoteavelFiacao, FileiraParaRotuloFiacao,
  OpcoesRoteamentoFiacao, PontoRoteavelFiacao, ResultadoRoteamentoFiacao, RetanguloObstaculoFiacao, RetanguloQuadro,
  RotaFioFisico, SegmentoRotaFiacao,
} from './quadroFiacaoRoteadorTipos.ts';

/*
 * Roteador físico da fiação interna do quadro: função PURA e determinística no plano frontal (x, z em mm). A grade
 * (`quadroFiacaoGrade.ts`) não deixa dois condutores coincidirem nem passarem atrás de módulo; aqui eles ganham a
 * profundidade (pinos no plano do borne, trechos horizontais à frente), os canais de capacidade, os avisos e a
 * contagem de cruzamentos. Medidas em mm; valores típicos de mercado (conferir).
 */

/** Espessura mínima da parede da caixa mais folga: as raias não chegam mais perto que isso da borda. */
const BORDA_MINIMA_MM = 14;
/** Quanto os trechos horizontais ficam à frente dos bornes, para os cruzamentos lerem como por cima e por baixo. */
const FRENTE_DA_RAIA_MM = 7.5;
/** Maior raio desenhado numa curva do condutor. */
const RAIO_DA_CURVA_MM = 4;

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

  const modulos: RetanguloGrade[] = [];
  const barras: RetanguloGrade[] = [];
  const todos: RetanguloGrade[] = [];
  for (const o of opcoes.obstaculos) {
    if (!o || !(Number.isFinite(o.x) && Number.isFinite(o.z) && o.largura > 0 && o.altura > 0)) continue;
    const tipo = 'tipo' in o ? o.tipo : undefined;
    const ret = (m: number): RetanguloGrade => ({ x0: o.x - m, x1: o.x + o.largura + m, z0: o.z - m, z1: o.z + o.altura + m });
    todos.push(ret(margemObstaculo));
    if (tipo === 'modulo') modulos.push(ret(margemObstaculo));
    else if (tipo === 'barramento') barras.push(ret(0.5));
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
  const roteaveis: FioGrade[] = [];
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
    const ponta = (p: typeof pDe, outra: typeof pDe): PontaGrade => {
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

  const plano = rotearNaGrade({ xMin: borda, xMax: L - borda, zMin: borda, zMax: A - borda, modulos, barras, fios: roteaveis, folga });
  const yRaia = Number.isFinite(opcoes.yFioMm) ? (opcoes.yFioMm as number) : Math.max(4, (Number.isFinite(menorY) ? menorY : 20) - FRENTE_DA_RAIA_MM);
  const tronco = new Map(roteaveis.map((f) => [f.id, f.tronco] as const));

  for (const fio of opcoes.fios) {
    const plan = plano.caminhos.get(fio.id);
    if (!plan) continue;
    const [yDe, yPara] = profundidade.get(fio.id)!;
    const pontos3: Array<[number, number, number]> = [];
    const porTrecho = plano.espessuras.get(fio.id) ?? [];
    const espessuras: number[] = [];
    let atual = 0;
    const juntar = (p: [number, number, number]): void => {
      const u = pontos3[pontos3.length - 1];
      if (u && Math.abs(u[0] - p[0]) <= 1e-6 && Math.abs(u[1] - p[1]) <= 1e-6 && Math.abs(u[2] - p[2]) <= 1e-6) return;
      // O trecho que chega a este ponto tem a espessura do trecho plano em curso (mudança de profundidade inclusa).
      if (u) espessuras.push(r3(porTrecho[atual] ?? fio.diametroMm));
      pontos3.push(p);
    };
    for (let i = 0; i + 1 < plan.length; i++) {
      const a = plan[i]!;
      const b = plan[i + 1]!;
      atual = i;
      // Um trecho reto entre terminais de profundidades diferentes muda de profundidade no meio do caminho.
      if (plan.length === 2 && Math.abs(yDe - yPara) > 1e-6) {
        const meio = (a[1] + b[1]) / 2;
        juntar([a[0], yDe, a[1]]);
        juntar([a[0], yDe, meio]);
        juntar([b[0], yPara, meio]);
        juntar([b[0], yPara, b[1]]);
        continue;
      }
      const ultimo = i + 2 === plan.length;
      // Pinos no plano do borne; trechos deitados à frente; trechos em pé no plano do borne de origem, para quem cruza
      // não se encostar. A troca de plano é um passo na própria curva e o condutor segue inteiro.
      const y = i === 0 ? yDe : ultimo ? yPara : Math.abs(a[1] - b[1]) < 1e-6 ? yRaia : yDe;
      juntar([a[0], y, a[1]]);
      juntar([b[0], y, b[1]]);
    }
    const diametro = plano.diametros.get(fio.id) ?? fio.diametroMm;
    let comprimento = 0;
    for (let i = 0; i + 1 < pontos3.length; i++) {
      const a = pontos3[i]!;
      const b = pontos3[i + 1]!;
      comprimento += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    // O raio cabe no menor dos dois trechos vizinhos e não arredonda além de 2 mm (raias próximas).
    const raios: number[] = [];
    for (let i = 1; i + 1 < pontos3.length; i++) {
      const antes = Math.hypot(...([0, 1, 2].map((k) => pontos3[i]![k]! - pontos3[i - 1]![k]!) as [number, number, number]));
      const depois = Math.hypot(...([0, 1, 2].map((k) => pontos3[i + 1]![k]! - pontos3[i]![k]!) as [number, number, number]));
      raios.push(r3(Math.max(0, Math.min(RAIO_DA_CURVA_MM, fatorRaio * diametro, antes * 0.45, depois * 0.45))));
    }
    const trechos = segmentosDe(plan);
    const usados: string[] = [];
    for (const s of trechos) {
      const c = Math.abs(s.z1 - s.z2) < 1e-4
        ? canaisH.find((ch) => s.z1 >= ch.min - 1e-6 && s.z1 <= ch.max + 1e-6)
        : canaisV.find((ch) => s.x1 >= ch.min - 1e-6 && s.x1 <= ch.max + 1e-6);
      if (c && !usados.includes(c.id)) { usados.push(c.id); if (!c.fios.includes(fio.id)) c.fios.push(fio.id); }
    }
    rotas.set(fio.id, {
      fioId: fio.id, de: fio.de, para: fio.para, pontos: pontos3, pontos2d: plan, raios,
      comprimentoMm: r3(comprimento), diametroMm: r3(diametro), espessuras, espessuras2d: porTrecho.map(r3), raioMinimoMm: r3(fatorRaio * diametro),
      camada: 0, deslocamentoCamadaMm: 0, canais: usados, excedeCanal: false, semRota: false, cruzamentos: 0, trechos,
    });
  }

  const lista = opcoes.fios.map((f) => rotas.get(f.id)).filter((r): r is RotaFioFisico => r !== undefined);
  aplicarAvisosCapacidadeFiacao(canais, rotas, folga, avisos);
  marcarRotasEmCanalExcedido(canais, rotas);

  // Cruzamentos: um horizontal de um condutor com um vertical de outro, por dentro dos dois.
  const horizontais: Array<{ z: number; a: number; b: number; rota: RotaFioFisico }> = [];
  const verticais: Array<{ x: number; a: number; b: number; rota: RotaFioFisico }> = [];
  for (const rota of lista) {
    for (const s of rota.trechos) {
      if (Math.abs(s.z1 - s.z2) < 1e-6) horizontais.push({ z: s.z1, a: Math.min(s.x1, s.x2), b: Math.max(s.x1, s.x2), rota });
      else verticais.push({ x: s.x1, a: Math.min(s.z1, s.z2), b: Math.max(s.z1, s.z2), rota });
    }
  }
  const cruzamentos: CruzamentoFiacao[] = [];
  const vistos = new Set<string>();
  for (const h of horizontais) {
    for (const v of verticais) {
      if (h.rota === v.rota || !(v.x > h.a + 1e-4 && v.x < h.b - 1e-4 && h.z > v.a + 1e-4 && h.z < v.b - 1e-4)) continue;
      const th = tronco.get(h.rota.fioId);
      if (th !== undefined && th === tronco.get(v.rota.fioId)) continue;
      const chave = `${h.rota.fioId}|${v.rota.fioId}|${r3(v.x)}|${r3(h.z)}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      cruzamentos.push({ fioA: h.rota.fioId, fioB: v.rota.fioId, x: r3(v.x), z: r3(h.z) });
      h.rota.cruzamentos += 1;
      v.rota.cruzamentos += 1;
    }
  }

  const canaisSaida: CanalRoteamentoFiacao[] = canais.map((c) => ({
    id: c.id, eixo: c.eixo, rotulo: c.rotulo, min: r3(c.min), max: r3(c.max), largura: r3(c.max - c.min), centro: r3(c.centro),
    fios: [...c.fios], precisaMm: Math.ceil(c.precisa * 10) / 10, excede: c.excede,
  }));
  return { rotas, lista, avisos, cruzamentos, canais: canaisSaida };
}
