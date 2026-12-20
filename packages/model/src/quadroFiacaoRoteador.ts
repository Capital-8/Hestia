import {
  r3, type AvisoRoteamentoFiacao, type CanalBase, type CanalRoteamentoFiacao, type ConexaoPonta,
  type OpcoesRoteamentoFiacao, type RetExp, type RetanguloObstaculoFiacao,
  type ResultadoRoteamentoFiacao, type RotaFioFisico,
} from './quadroFiacaoRoteadorTipos.ts';
import {
  FilaFiacao, complemento, gerarPistas, idxIntervalo, pontoInteriorRect, pontosComoMapa,
  criarRotaVaziaFiacao, rotuloCanalHorizontal, rotuloCanalVertical, segmentosDe, simplificarPlan, type OccupiedInterval,
} from './quadroFiacaoRoteadorGeometria.ts';
import { criarConexoesDoPonto, type AmbienteConexoesFiacao } from './quadroFiacaoRoteadorConexoes.ts';
import { aplicarAvisosCapacidadeFiacao, detectarCruzamentosFiacao } from './quadroFiacaoRoteadorPos.ts';

export type {
  AvisoRoteamentoFiacao, CanalRoteamentoFiacao, CruzamentoFiacao, FioRoteavelFiacao, FileiraParaRotuloFiacao,
  OpcoesRoteamentoFiacao, PontoRoteavelFiacao, ResultadoRoteamentoFiacao, RetanguloObstaculoFiacao, RetanguloQuadro,
  RotaFioFisico, SegmentoRotaFiacao,
} from './quadroFiacaoRoteadorTipos.ts';

/*
 * Roteador físico da fiação interna do quadro (ficha elet-quadro-fiacao): função PURA e determinística que trabalha
 * no plano do espelho (x, z em mm). Obstáculos são as caixas dos módulos, dos barramentos e dos trilhos ocupados,
 * todas com margem. O plano livre é discretizado em pistas (tracks) paralelas com passo >= diâmetro externo + folga;
 * cada fio sai do terminal em linha reta curta na direção do borne, entra numa pista livre, faz curvas ortogonais com
 * raio >= fator × diâmetro e entra no destino em linha reta. A capacidade dos canais gera aviso com a medida que
 * falta e sugestão; cruzamentos inevitáveis recebem deslocamento de camada e são contados. Medidas em mm; valores
 * típicos de mercado (conferir).
 */

/** Roteia todos os fios no plano do espelho. Puro: mesma entrada devolve sempre a mesma saída. */
export function rotearFiosNoPlano(opcoes: OpcoesRoteamentoFiacao): ResultadoRoteamentoFiacao {
  const L = Math.max(1, Number(opcoes.L) || 1);
  const A = Math.max(1, Number(opcoes.A) || 1);
  const P = Math.max(1, Number(opcoes.P ?? 100) || 100);
  const margemObstaculo = Math.max(0, Number.isFinite(opcoes.margemObstaculoMm) ? (opcoes.margemObstaculoMm as number) : 2);
  const margemBorda = Math.max(0, Math.min(Math.min(L, A) / 4, Number.isFinite(opcoes.margemBordaMm) ? (opcoes.margemBordaMm as number) : 4));
  const folga = Math.max(0, Number.isFinite(opcoes.folgaMm) ? (opcoes.folgaMm as number) : 0.5);
  const fatorRaio = Math.max(1, Number.isFinite(opcoes.fatorRaioCurva) ? (opcoes.fatorRaioCurva as number) : 3);
  const pontos = pontosComoMapa(opcoes.pontos);
  const fileiras = opcoes.fileiras ?? [];
  const xMin = margemBorda;
  const xMax = L - margemBorda;
  const zMin = margemBorda;
  const zMax = A - margemBorda;

  const obstaculos: RetExp[] = [];
  for (const o of opcoes.obstaculos) {
    if (!o || !(Number.isFinite(o.x) && Number.isFinite(o.z) && Number.isFinite(o.largura) && Number.isFinite(o.altura))) continue;
    if (!(o.largura > 0 && o.altura > 0)) continue;
    obstaculos.push({
      x0: o.x - margemObstaculo,
      x1: o.x + o.largura + margemObstaculo,
      z0: o.z - margemObstaculo,
      z1: o.z + o.altura + margemObstaculo,
      tipo: (o as RetanguloObstaculoFiacao).tipo ?? 'obstaculo',
    });
  }

  const maxDiametro = Math.max(1, ...opcoes.fios.map((f) => (Number.isFinite(f.diametroMm) ? f.diametroMm : 1)));
  const passo = Math.max(0.8, maxDiametro + folga);
  // Pistas (tracks) horizontais e verticais: cada faixa entre bordas de obstáculo recebe pistas com passo >= diâmetro+folga.
  const hz = gerarPistas(obstaculos.map((o) => [o.z0, o.z1] as [number, number]), zMin, zMax, passo);
  const vx = gerarPistas(obstaculos.map((o) => [o.x0, o.x1] as [number, number]), xMin, xMax, passo);
  const nx = vx.length;
  const nz = hz.length;
  const totalNos = nx * nz;

  const hFreeX: Array<Array<[number, number]>> = hz.map((z) => {
    const bloq: Array<[number, number]> = [];
    for (const o of obstaculos) if (z >= o.z0 - 1e-7 && z <= o.z1 + 1e-7) bloq.push([o.x0, o.x1]);
    return complemento(bloq, xMin, xMax);
  });
  const vFreeZ: Array<Array<[number, number]>> = vx.map((x) => {
    const bloq: Array<[number, number]> = [];
    for (const o of obstaculos) if (x >= o.x0 - 1e-7 && x <= o.x1 + 1e-7) bloq.push([o.z0, o.z1]);
    return complemento(bloq, zMin, zMax);
  });
  const hInter = new Int16Array(totalNos).fill(-1);
  const vInter = new Int16Array(totalNos).fill(-1);
  const valido = new Uint8Array(totalNos);
  for (let iz = 0; iz < nz; iz++) {
    const free = hFreeX[iz]!;
    for (let ix = 0; ix < nx; ix++) {
      const hi = idxIntervalo(free, vx[ix]!);
      if (hi >= 0) hInter[iz * nx + ix] = hi;
    }
  }
  for (let ix = 0; ix < nx; ix++) {
    const free = vFreeZ[ix]!;
    for (let iz = 0; iz < nz; iz++) {
      const vi = idxIntervalo(free, hz[iz]!);
      if (vi >= 0) vInter[iz * nx + ix] = vi;
    }
  }
  for (let id = 0; id < totalNos; id++) if (hInter[id]! >= 0 && vInter[id]! >= 0) valido[id] = 1;

  // Canais "de capacidade" para o aviso: bandas livres de largura cheia (união dos obstáculos) + rótulo por fileira.
  const bandasH = complemento(obstaculos.map((o) => [o.z0, o.z1] as [number, number]), zMin, zMax).filter(([a, b]) => b - a > 0.2);
  const bandasV = complemento(obstaculos.map((o) => [o.x0, o.x1] as [number, number]), xMin, xMax).filter(([a, b]) => b - a > 0.2);
  const canaisH: CanalBase[] = bandasH.map(([min, max], i) => ({
    id: `H${i}`, eixo: 'h' as const, rotulo: rotuloCanalHorizontal((min + max) / 2, fileiras),
    min, max, centro: (min + max) / 2, fios: [], precisa: 0, excede: false,
  }));
  const canaisV: CanalBase[] = bandasV.map(([min, max], i) => ({
    id: `V${i}`, eixo: 'v' as const, rotulo: rotuloCanalVertical(i, bandasV.length),
    min, max, centro: (min + max) / 2, fios: [], precisa: 0, excede: false,
  }));
  const canais = [...canaisH, ...canaisV];

  // Ocupação das pistas pelos fios já roteados (vários fios podem usar a mesma pista em trechos disjuntos no eixo).
  const ocupH: OccupiedInterval[][] = hz.map(() => []);
  const ocupV: OccupiedInterval[][] = vx.map(() => []);
  const hTrackIndex = (z: number): number => {
    for (let i = 0; i < hz.length; i++) if (Math.abs(hz[i]! - z) < 0.02) return i;
    return -1;
  };
  const vTrackIndex = (x: number): number => {
    for (let i = 0; i < vx.length; i++) if (Math.abs(vx[i]! - x) < 0.02) return i;
    return -1;
  };
  const sobrepoe = (lista: readonly OccupiedInterval[], a: number, b: number): boolean => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    for (const it of lista) if (hi > it.a + 1e-4 && lo < it.b - 1e-4) return true;
    return false;
  };

  const ambienteConexoes: AmbienteConexoesFiacao = {
    obstaculos, hz, vx, hFreeX, vFreeZ, hInter, vInter, valido, nx, nz, A,
  };

  const avisos: AvisoRoteamentoFiacao[] = [];
  const rotas = new Map<string, RotaFioFisico>();
  const lista: RotaFioFisico[] = [];
  let proximaCamadaExtra = 1;
  const yBaseGlobal = Number.isFinite(opcoes.yFioMm) ? (opcoes.yFioMm as number) : Math.max(4, P - 10);
  const passoCamada = maxDiametro + folga;

  const fiosOrdenados = [...opcoes.fios].map((f, i) => ({ f, i })).sort((a, b) => {
    const oa = Number.isFinite(a.f.ordem) ? (a.f.ordem as number) : Number.MAX_SAFE_INTEGER;
    const ob = Number.isFinite(b.f.ordem) ? (b.f.ordem as number) : Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    const ga = a.f.grupo ?? '';
    const gb = b.f.grupo ?? '';
    if (ga !== gb) return ga.localeCompare(gb);
    return a.i - b.i || a.f.id.localeCompare(b.f.id);
  }).map((x) => x.f);

  const gScore = new Float64Array(totalNos);
  const parent = new Int32Array(totalNos);
  const startOf = new Int16Array(totalNos);
  const vis = new Uint32Array(totalNos);
  let stamp = 0;

  for (const fio of fiosOrdenados) {
    const pDe = pontos.get(fio.de);
    const pPara = pontos.get(fio.para);
    if (!fio.para || !pPara) {
      const rota = criarRotaVaziaFiacao(fio, true, fatorRaio);
      rotas.set(fio.id, rota);
      lista.push(rota);
      avisos.push({ codigo: 'fio-sem-destino', severidade: 'erro', mensagem: `O fio "${fio.id}" não tem destino válido (${fio.para || 'vazio'}).`, fioId: fio.id });
      continue;
    }
    if (!pDe) {
      const rota = criarRotaVaziaFiacao(fio, true, fatorRaio);
      rotas.set(fio.id, rota);
      lista.push(rota);
      avisos.push({ codigo: 'fio-sem-origem', severidade: 'erro', mensagem: `O fio "${fio.id}" não tem origem válida (${fio.de || 'vazio'}).`, fioId: fio.id });
      continue;
    }
    const ignDe = obstaculos.filter((o) => pontoInteriorRect(pDe.posicao[0], pDe.posicao[2], o));
    const ignPara = obstaculos.filter((o) => pontoInteriorRect(pPara.posicao[0], pPara.posicao[2], o));
    const conDe = criarConexoesDoPonto(pDe, ignDe, ambienteConexoes);
    const conPara = criarConexoesDoPonto(pPara, ignPara, ambienteConexoes);
    if (conDe.length === 0 || conPara.length === 0) {
      const rota = criarRotaVaziaFiacao(fio, true, fatorRaio);
      rotas.set(fio.id, rota);
      lista.push(rota);
      avisos.push({
        codigo: 'fio-sem-canal', severidade: 'aviso',
        mensagem: `Não há pista livre na direção do borne para o fio "${fio.id}".`,
        fioId: fio.id, sugestao: 'aumente a caixa ou afaste o módulo/barramento das bordas',
      });
      continue;
    }
    // Rota direta na mesma pista (quando origem e destino entram na mesma pista e o trecho está livre).
    let melhorPlano: Array<[number, number]> | null = null;
    let melhorCusto = Infinity;
    for (const cd of conDe) {
      for (const cp of conPara) {
        if (cd.eixo !== cp.eixo || cd.trackId !== cp.trackId || cd.intervalo !== cp.intervalo) continue;
        const alongDe = cd.eixo === 'h' ? pDe.posicao[0] : pDe.posicao[2];
        const alongPara = cp.eixo === 'h' ? pPara.posicao[0] : pPara.posicao[2];
        const custo = cd.stubMm + cp.stubMm + Math.abs(alongDe - alongPara);
        if (custo < melhorCusto - 1e-9) {
          melhorCusto = custo;
          melhorPlano = [
            [pDe.posicao[0], pDe.posicao[2]],
            [cd.entryX, cd.entryZ],
            [cp.entryX, cp.entryZ],
            [pPara.posicao[0], pPara.posicao[2]],
          ];
        }
      }
    }
    const alvoMap = new Map<number, { custo: number; con: ConexaoPonta }>();
    for (const cp of conPara) {
      for (const no of cp.nos) {
        const custo = cp.stubMm + no.custo;
        const atual = alvoMap.get(no.id);
        if (!atual || custo < atual.custo - 1e-9) alvoMap.set(no.id, { custo, con: cp });
      }
    }
    // Busca A* na grade de pistas.
    const fila = new FilaFiacao();
    stamp += 1;
    let melhorAStar = Infinity;
    let melhorEnd = -1;
    let melhorStart = -1;
    let melhorConPara: ConexaoPonta | null = null;
    for (let ci = 0; ci < conDe.length; ci++) {
      const cd = conDe[ci]!;
      for (const no of cd.nos) {
        const g = cd.stubMm + no.custo;
        if (vis[no.id] !== stamp || g < gScore[no.id]! - 1e-9) {
          vis[no.id] = stamp;
          gScore[no.id] = g;
          parent[no.id] = -1;
          startOf[no.id] = ci;
          fila.push(g, no.id, no.id);
        }
      }
    }
    const destX = pPara.posicao[0];
    const destZ = pPara.posicao[2];
    while (!fila.vazia) {
      const top = fila.pop()!;
      const id = top.valor;
      if (top.custo !== gScore[id]! || vis[id] !== stamp) continue;
      if (top.custo >= melhorCusto) break;
      const alvo = alvoMap.get(id);
      if (alvo) {
        const total = top.custo + alvo.custo;
        if (total < melhorCusto - 1e-9) {
          melhorCusto = total;
          melhorAStar = total;
          melhorEnd = id;
          melhorStart = startOf[id]!;
          melhorConPara = alvo.con;
          melhorPlano = null;
        }
      }
      const iz = Math.floor(id / nx);
      const ix = id - iz * nx;
      const xAt = vx[ix]!;
      const zAt = hz[iz]!;
      const relaxar = (id2: number, custoExtra: number): void => {
        if (!valido[id2]) return;
        const iz2 = Math.floor(id2 / nx);
        const ix2 = id2 - iz2 * nx;
        const h = Math.abs(vx[ix2]! - destX) + Math.abs(hz[iz2]! - destZ);
        const g2 = top.custo + custoExtra;
        const f2 = g2 + h;
        if (f2 >= melhorCusto) return;
        if (vis[id2] !== stamp || g2 < gScore[id2]! - 1e-9) {
          vis[id2] = stamp;
          gScore[id2] = g2;
          parent[id2] = id;
          startOf[id2] = startOf[id]!;
          fila.push(f2, id2, id2);
        }
      };
      // Horizontal (direita / esquerda) na pista H iz.
      if (ix + 1 < nx) {
        const id2 = id + 1;
        if (valido[id2] && hInter[id2] === hInter[id] && hInter[id]! >= 0) {
          const x2 = vx[ix + 1]!;
          const pen = sobrepoe(ocupH[iz]!, xAt, x2) ? 1e5 : 0;
          relaxar(id2, x2 - xAt + pen);
        }
      }
      if (ix > 0) {
        const id2 = id - 1;
        if (valido[id2] && hInter[id2] === hInter[id] && hInter[id]! >= 0) {
          const x2 = vx[ix - 1]!;
          const pen = sobrepoe(ocupH[iz]!, x2, xAt) ? 1e5 : 0;
          relaxar(id2, xAt - x2 + pen);
        }
      }
      // Vertical (cima / baixo) na pista V ix.
      if (iz + 1 < nz) {
        const id2 = id + nx;
        if (valido[id2] && vInter[id2] === vInter[id] && vInter[id]! >= 0) {
          const z2 = hz[iz + 1]!;
          const pen = sobrepoe(ocupV[ix]!, zAt, z2) ? 1e5 : 0;
          relaxar(id2, z2 - zAt + pen);
        }
      }
      if (iz > 0) {
        const id2 = id - nx;
        if (valido[id2] && vInter[id2] === vInter[id] && vInter[id]! >= 0) {
          const z2 = hz[iz - 1]!;
          const pen = sobrepoe(ocupV[ix]!, z2, zAt) ? 1e5 : 0;
          relaxar(id2, zAt - z2 + pen);
        }
      }
    }
    if (melhorEnd < 0 && !melhorPlano) {
      const rota = criarRotaVaziaFiacao(fio, true, fatorRaio);
      rotas.set(fio.id, rota);
      lista.push(rota);
      avisos.push({ codigo: 'fio-sem-canal', severidade: 'aviso', mensagem: `Sem caminho livre de pistas para o fio "${fio.id}".`, fioId: fio.id, sugestao: 'mais um canal lateral ou aumente o espaçamento dos trilhos' });
      continue;
    }
    let plano: Array<[number, number]>;
    if (melhorAStar < Infinity && melhorEnd >= 0 && melhorConPara) {
      const nos: Array<[number, number]> = [];
      let cur = melhorEnd;
      let guarda = 0;
      while (cur >= 0 && guarda <= totalNos) {
        const iz = Math.floor(cur / nx);
        const ix = cur - iz * nx;
        nos.push([vx[ix]!, hz[iz]!]);
        cur = parent[cur]!;
        guarda += 1;
      }
      nos.reverse();
      const cd = conDe[melhorStart]!;
      const cp = melhorConPara;
      plano = [
        [pDe.posicao[0], pDe.posicao[2]],
        [cd.entryX, cd.entryZ],
        ...nos,
        [cp.entryX, cp.entryZ],
        [pPara.posicao[0], pPara.posicao[2]],
      ];
    } else {
      plano = melhorPlano!;
    }
    const planLimpo = simplificarPlan(plano);
    if (planLimpo.length < 2) {
      const rota = criarRotaVaziaFiacao(fio, false, fatorRaio);
      rota.pontos = [[pDe.posicao[0], pDe.posicao[1], pDe.posicao[2]]];
      rota.pontos2d = [[pDe.posicao[0], pDe.posicao[2]]];
      rotas.set(fio.id, rota);
      lista.push(rota);
      continue;
    }
    // Verifica reuso de pista (camada extra) e registra a ocupação para os próximos fios.
    let reusouPista = false;
    for (let i = 0; i + 1 < planLimpo.length; i++) {
      const a = planLimpo[i]!;
      const b = planLimpo[i + 1]!;
      if (Math.abs(a[1] - b[1]) < 1e-5) {
        const ti = hTrackIndex(a[1]);
        if (ti >= 0) {
          if (sobrepoe(ocupH[ti]!, Math.min(a[0], b[0]), Math.max(a[0], b[0]))) reusouPista = true;
        }
      } else if (Math.abs(a[0] - b[0]) < 1e-5) {
        const ti = vTrackIndex(a[0]);
        if (ti >= 0) {
          if (sobrepoe(ocupV[ti]!, Math.min(a[1], b[1]), Math.max(a[1], b[1]))) reusouPista = true;
        }
      }
    }
    for (let i = 0; i + 1 < planLimpo.length; i++) {
      const a = planLimpo[i]!;
      const b = planLimpo[i + 1]!;
      if (Math.abs(a[1] - b[1]) < 1e-5) {
        const ti = hTrackIndex(a[1]);
        if (ti >= 0) ocupH[ti]!.push({ a: Math.min(a[0], b[0]), b: Math.max(a[0], b[0]), fio: fio.id });
      } else if (Math.abs(a[0] - b[0]) < 1e-5) {
        const ti = vTrackIndex(a[0]);
        if (ti >= 0) ocupV[ti]!.push({ a: Math.min(a[1], b[1]), b: Math.max(a[1], b[1]), fio: fio.id });
      }
    }
    let camada = 0;
    if (reusouPista) camada = proximaCamadaExtra++;
    // Atribui os canais de capacidade (pelas bandas livres) usados pela rota.
    const canaisUsados: string[] = [];
    for (const seg of segmentosDe(planLimpo)) {
      if (Math.abs(seg.z1 - seg.z2) < 1e-4) {
        const c = canaisH.find((ch) => seg.z1 >= ch.min - 1e-6 && seg.z1 <= ch.max + 1e-6);
        if (c && !canaisUsados.includes(c.id)) { canaisUsados.push(c.id); if (!c.fios.includes(fio.id)) c.fios.push(fio.id); }
      } else if (Math.abs(seg.x1 - seg.x2) < 1e-4) {
        const c = canaisV.find((ch) => seg.x1 >= ch.min - 1e-6 && seg.x1 <= ch.max + 1e-6);
        if (c && !canaisUsados.includes(c.id)) { canaisUsados.push(c.id); if (!c.fios.includes(fio.id)) c.fios.push(fio.id); }
      }
    }
    const yCamada = Math.max(2, yBaseGlobal - camada * passoCamada);
    const pts3: Array<[number, number, number]> = planLimpo.map(([x, z], i) => {
      if (i === 0) return [pDe.posicao[0], pDe.posicao[1], pDe.posicao[2]];
      if (i === planLimpo.length - 1) return [pPara.posicao[0], pPara.posicao[1], pPara.posicao[2]];
      return [r3(x), r3(yCamada), r3(z)];
    });
    const pontos3: Array<[number, number, number]> = [];
    for (let i = 0; i < pts3.length; i++) {
      const p = pts3[i]!;
      const u = pontos3[pontos3.length - 1];
      const ehUltimo = i === pts3.length - 1;
      if (u && Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) < 1e-5) {
        if (ehUltimo) pontos3[pontos3.length - 1] = p;
        continue;
      }
      pontos3.push(p);
    }
    if (pontos3.length < 2) {
      pontos3.length = 0;
      pontos3.push([pDe.posicao[0], pDe.posicao[1], pDe.posicao[2]], [pPara.posicao[0], pPara.posicao[1], pPara.posicao[2]]);
    }
    let comprimento = 0;
    for (let i = 0; i + 1 < pontos3.length; i++) {
      const a = pontos3[i]!;
      const b = pontos3[i + 1]!;
      comprimento += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const raioPreferido = fatorRaio * fio.diametroMm;
    const raios: number[] = [];
    for (let i = 1; i < pontos3.length - 1; i++) {
      const a = pontos3[i - 1]!;
      const b = pontos3[i]!;
      const c = pontos3[i + 1]!;
      const l1 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const l2 = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
      const dot = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) + (b[2] - a[2]) * (c[2] - b[2])) / Math.max(1e-9, l1 * l2);
      if (Math.abs(dot) >= 0.999) { raios.push(0); continue; }
      const limite = Math.min(l1, l2) * 0.45;
      const r = Math.min(raioPreferido, limite);
      raios.push(r > 0.05 ? r3(r) : 0);
    }
    const rota: RotaFioFisico = {
      fioId: fio.id, de: fio.de, para: fio.para, pontos: pontos3, pontos2d: planLimpo, raios,
      comprimentoMm: r3(comprimento), diametroMm: fio.diametroMm, raioMinimoMm: r3(raioPreferido),
      camada, deslocamentoCamadaMm: r3(camada * fio.diametroMm), canais: canaisUsados,
      excedeCanal: reusouPista, semRota: false, cruzamentos: 0, trechos: segmentosDe(planLimpo),
    };
    rotas.set(fio.id, rota);
    lista.push(rota);
  }

  // Avisos de capacidade dos canais: medida necessária x largura disponível e sugestão.
  aplicarAvisosCapacidadeFiacao(canais, rotas, folga, avisos);

  // Cruzamentos inevitáveis: detecta após construir todas as rotas e atribui camada (um diâmetro por camada).
  const cruzamentos = detectarCruzamentosFiacao(lista, yBaseGlobal, passoCamada);

  const canaisSaida: CanalRoteamentoFiacao[] = canais.map((c) => ({
    id: c.id, eixo: c.eixo, rotulo: c.rotulo, min: r3(c.min), max: r3(c.max), largura: r3(c.max - c.min), centro: r3(c.centro),
    fios: [...c.fios], precisaMm: Math.ceil(c.precisa * 10) / 10, excede: c.excede,
  }));

  const ordemEntrada = new Map(opcoes.fios.map((f, i) => [f.id, i] as const));
  lista.sort((a, b) => (ordemEntrada.get(a.fioId) ?? 0) - (ordemEntrada.get(b.fioId) ?? 0) || a.fioId.localeCompare(b.fioId));

  return { rotas, lista, avisos, cruzamentos, canais: canaisSaida };
}
