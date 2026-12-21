import {
  r3, type AvisoRoteamentoFiacao, type CanalBase, type CanalRoteamentoFiacao,
  type FioRoteavelFiacao, type OpcoesRoteamentoFiacao, type RetExp, type RetanguloObstaculoFiacao,
  type ResultadoRoteamentoFiacao, type RotaFioFisico,
} from './quadroFiacaoRoteadorTipos.ts';
import {
  complemento, gerarPistas, idxIntervalo, pontosComoMapa,
  criarRotaVaziaFiacao, rotuloCanalHorizontal, rotuloCanalVertical, segmentosDe, simplificarPlan, type OccupiedInterval,
} from './quadroFiacaoRoteadorGeometria.ts';
import { criarConexoesDoPonto, type AmbienteConexoesFiacao } from './quadroFiacaoRoteadorConexoes.ts';
import {
  TOL_SEG, criarMotorBuscaFiacao, montarPontos3d, raiosDosPontos3d, type AmbienteBuscaFiacao,
} from './quadroFiacaoRoteadorBusca.ts';
import { aplicarAvisosCapacidadeFiacao, detectarCruzamentosFiacao, marcarRotasEmCanalExcedido } from './quadroFiacaoRoteadorPos.ts';

export type {
  AvisoRoteamentoFiacao, CanalRoteamentoFiacao, CruzamentoFiacao, FioRoteavelFiacao, FileiraParaRotuloFiacao,
  OpcoesRoteamentoFiacao, PontoRoteavelFiacao, ResultadoRoteamentoFiacao, RetanguloObstaculoFiacao, RetanguloQuadro,
  RotaFioFisico, SegmentoRotaFiacao,
} from './quadroFiacaoRoteadorTipos.ts';

/*
 * Roteador físico da fiação interna do quadro (fichas elet-quadro-fiacao e elet-quadro-fiacao-ortogonal): função PURA
 * e determinística no plano do espelho (x, z em mm). Obstáculos são as caixas dos módulos, dos barramentos e dos
 * trilhos ocupados, todas com margem. O plano livre é discretizado em pistas paralelas com passo >= diâmetro + folga;
 * cada fio sai do terminal em trecho reto curto (em qualquer das quatro direções ortogonais quando a do borne está
 * bloqueada), entra numa pista livre, faz curvas ortogonais com raio >= fator × diâmetro e entra no destino em linha
 * reta. A rota 3D desloca a profundidade (y) num trecho reto próprio, nunca em diagonal, e os cruzamentos inevitáveis
 * recebem camada separada de um diâmetro e são contados. Medidas em mm; valores típicos de mercado (conferir).
 */

/** Roteia todos os fios no plano do espelho. Puro: mesma entrada devolve sempre a mesma saída. */
export function rotearFiosNoPlano(opcoes: OpcoesRoteamentoFiacao): ResultadoRoteamentoFiacao {
  const L = Math.max(1, Number(opcoes.L) || 1);
  const A = Math.max(1, Number(opcoes.A) || 1);
  const P = Math.max(1, Number(opcoes.P ?? 100) || 100);
  const margemObstaculo = Math.max(0, Number.isFinite(opcoes.margemObstaculoMm) ? (opcoes.margemObstaculoMm as number) : 2);
  const folga = Math.max(0, Number.isFinite(opcoes.folgaMm) ? (opcoes.folgaMm as number) : 0.5);
  const fatorRaio = Math.max(1, Number.isFinite(opcoes.fatorRaioCurva) ? (opcoes.fatorRaioCurva as number) : 3);
  const maxDiametro = Math.max(1, ...opcoes.fios.map((f) => (Number.isFinite(f.diametroMm) ? f.diametroMm : 1)));
  const margemBordaPedida = Math.max(0, Number.isFinite(opcoes.margemBordaMm) ? (opcoes.margemBordaMm as number) : 4);
  // Borda: mantém a folga pedida e usa o raio de curva limitado à folga real de cada rota (a curva cabe na caixa).
  const margemBorda = Math.max(0, Math.min(Math.min(L, A) / 4, Math.max(margemBordaPedida, maxDiametro / 2 + 2)));
  const pontos = pontosComoMapa(opcoes.pontos);
  const fileiras = opcoes.fileiras ?? [];
  const xMin = margemBorda;
  const xMax = L - margemBorda;
  const zMin = margemBorda;
  const zMax = A - margemBorda;

  const obstaculosReais: RetExp[] = [];
  const obstaculos: RetExp[] = [];
  for (const o of opcoes.obstaculos) {
    if (!o || !(Number.isFinite(o.x) && Number.isFinite(o.z) && Number.isFinite(o.largura) && Number.isFinite(o.altura))) continue;
    if (!(o.largura > 0 && o.altura > 0)) continue;
    const tipo = (o as RetanguloObstaculoFiacao).tipo ?? 'obstaculo';
    obstaculosReais.push({ x0: o.x, x1: o.x + o.largura, z0: o.z, z1: o.z + o.altura, tipo });
    obstaculos.push({
      x0: o.x - margemObstaculo,
      x1: o.x + o.largura + margemObstaculo,
      z0: o.z - margemObstaculo,
      z1: o.z + o.altura + margemObstaculo,
      tipo,
    });
  }

  const passo = Math.max(0.8, maxDiametro + folga);
  // Pistas (tracks) horizontais e verticais: cada faixa entre bordas de obstáculo recebe pistas com passo >= diâmetro+folga.
  const hzBrutos = gerarPistas(obstaculos.map((o) => [o.z0, o.z1] as [number, number]), zMin, zMax, passo);
  const vxBrutos = gerarPistas(obstaculos.map((o) => [o.x0, o.x1] as [number, number]), xMin, xMax, passo);
  const hzTodos: Array<{ z: number; free: Array<[number, number]> }> = [];
  for (const z of hzBrutos) {
    const bloq: Array<[number, number]> = [];
    for (const o of obstaculos) if (z >= o.z0 - 1e-7 && z <= o.z1 + 1e-7) bloq.push([o.x0, o.x1]);
    const free = complemento(bloq, xMin, xMax);
    if (free.some(([a, b]) => b - a > 1e-3)) hzTodos.push({ z, free });
  }
  const vxTodos: Array<{ x: number; free: Array<[number, number]> }> = [];
  for (const x of vxBrutos) {
    const bloq: Array<[number, number]> = [];
    for (const o of obstaculos) if (x >= o.x0 - 1e-7 && x <= o.x1 + 1e-7) bloq.push([o.z0, o.z1]);
    const free = complemento(bloq, zMin, zMax);
    if (free.some(([a, b]) => b - a > 1e-3)) vxTodos.push({ x, free });
  }
  // Mantém pistas com trecho livre útil (canaletas entre fileiras/laterais e faixas parciais largas); descarta pistas
  // que só existiriam dentro da projeção de módulos, reduzindo a grade e o tempo sem perder corredores reais.
  const minLivreH = Math.max(passo, (xMax - xMin) * 0.45);
  const minLivreV = Math.max(passo, (zMax - zMin) * 0.45);
  const hzUteis = hzTodos.filter((t) => t.free.some(([a, b]) => b - a >= minLivreH));
  const vxUteis = vxTodos.filter((t) => t.free.some(([a, b]) => b - a >= minLivreV));
  const separacaoMinima = Math.max(0.5, Math.min(1.2, passo * 0.15));
  const separarPistas = <T extends { z?: number; x?: number }>(lista: readonly T[], coordenada: (t: T) => number): T[] => {
    const out: T[] = [];
    let ultimo = -Infinity;
    for (const t of lista) {
      const c = coordenada(t);
      if (c - ultimo < separacaoMinima - 1e-6) continue;
      out.push(t);
      ultimo = c;
    }
    return out;
  };
  const hzSeparados = separarPistas(hzUteis.length > 0 ? hzUteis : hzTodos, (t) => t.z);
  const vxSeparados = separarPistas(vxUteis.length > 0 ? vxUteis : vxTodos, (t) => t.x);
  const usarHz = hzSeparados.length > 0 ? hzSeparados : hzTodos;
  const usarVx = vxSeparados.length > 0 ? vxSeparados : vxTodos;
  const hz: number[] = usarHz.map((t) => t.z);
  const hFreeX: Array<Array<[number, number]>> = usarHz.map((t) => t.free);
  const vx: number[] = usarVx.map((t) => t.x);
  const vFreeZ: Array<Array<[number, number]>> = usarVx.map((t) => t.free);
  const nx = vx.length;
  const nz = hz.length;
  const totalNos = nx * nz;
  const totalEstados = totalNos * 2;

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
  // Ocupação por nó da grade para penalizar cruzamentos perpendiculares entre fios (cada nó recebe o sentido do fio).
  const hNos = new Uint16Array(totalNos);
  const vNos = new Uint16Array(totalNos);
  const nxE = Math.max(0, nx - 1);
  const nzE = Math.max(0, nz - 1);
  const ocupHEdge = new Uint16Array(nz * nxE);
  const ocupVEdge = new Uint16Array(nzE * nx);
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
    obstaculos, obstaculosReais, hz, vx, hFreeX, vFreeZ, hInter, vInter, valido, nx, nz, A,
  };

  const avisos: AvisoRoteamentoFiacao[] = [];
  const rotas = new Map<string, RotaFioFisico>();
  const lista: RotaFioFisico[] = [];
  let proximaCamadaExtra = 1;
  const yBaseGlobal = Number.isFinite(opcoes.yFioMm) ? (opcoes.yFioMm as number) : Math.max(4, P - 10);
  const passoCamada = maxDiametro + folga;

  const posicaoDe = (id: string): [number, number, number] | null => {
    const p = pontos.get(id);
    return p ? p.posicao : null;
  };
  const funcaoDe = (f: FioRoteavelFiacao): string => {
    if (typeof f.funcao === 'string' && f.funcao !== '') return f.funcao;
    const g = f.grupo ?? '';
    const partes = g.split('|');
    return partes.length > 1 ? partes[partes.length - 1]! : g;
  };
  const ORDEM_FUNCOES: Readonly<Record<string, number>> = {
    faseR: 0, faseS: 1, faseT: 2, neutro: 3, terra: 4, comando: 5, sinal: 6,
  };
  const fiosOrdenados = [...opcoes.fios].map((f, i) => ({ f, i })).sort((a, b) => {
    const oa = Number.isFinite(a.f.ordem) ? (a.f.ordem as number) : Number.MAX_SAFE_INTEGER;
    const ob = Number.isFinite(b.f.ordem) ? (b.f.ordem as number) : Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    const fa = ORDEM_FUNCOES[funcaoDe(a.f)] ?? 50;
    const fb = ORDEM_FUNCOES[funcaoDe(b.f)] ?? 50;
    if (fa !== fb) return fa - fb;
    const ga = a.f.grupo ?? '';
    const gb = b.f.grupo ?? '';
    if (ga !== gb) return ga.localeCompare(gb);
    // Ordena pela posição do borne (origem e depois destino): feixes paralelos sem cruzar quando possível.
    const pa = posicaoDe(a.f.de);
    const pb = posicaoDe(b.f.de);
    if (pa && pb) {
      if (Math.abs(pa[0] - pb[0]) > 1e-6) return pa[0] - pb[0];
      if (Math.abs(pa[2] - pb[2]) > 1e-6) return pa[2] - pb[2];
    }
    const da = posicaoDe(a.f.para);
    const db = posicaoDe(b.f.para);
    if (da && db) {
      if (Math.abs(da[0] - db[0]) > 1e-6) return da[0] - db[0];
      if (Math.abs(da[2] - db[2]) > 1e-6) return da[2] - db[2];
    }
    return a.i - b.i || a.f.id.localeCompare(b.f.id);
  }).map((x) => x.f);
  // Pistas reivindicadas por função: funções diferentes não compartilham a mesma pista quando há alternativa.
  const hGrupo: Array<Set<string>> = hz.map(() => new Set<string>());
  const vGrupo: Array<Set<string>> = vx.map(() => new Set<string>());

  const motorBusca = criarMotorBuscaFiacao(totalEstados);
  const limitesBusca = { xMin, xMax, zMin, zMax };
  const ambBusca: AmbienteBuscaFiacao = {
    hz, vx, nx, nz, hInter, vInter, valido, hNos, vNos, ocupH, ocupV, ocupHEdge, ocupVEdge,
    hTrackIndex, vTrackIndex, sobrepoe, hGrupo, vGrupo, limites: limitesBusca,
  };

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
    const funcaoFio = funcaoDe(fio);
    let conDe = criarConexoesDoPonto(pDe, ambienteConexoes, [], limitesBusca);
    let conPara = criarConexoesDoPonto(pPara, ambienteConexoes, [], limitesBusca);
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

    ambBusca.grupoAtual = funcaoFio;
    let melhorPlano = motorBusca.buscar(ambBusca, pDe, pPara, conDe, conPara);
    if (!melhorPlano) {
      // Reserva: se a saída reta preferida do borne não alcança o destino (bolsão sem pista), tenta as demais
      // direções ortogonais antes de desistir.
      conDe = criarConexoesDoPonto(pDe, ambienteConexoes, [], limitesBusca, true);
      conPara = criarConexoesDoPonto(pPara, ambienteConexoes, [], limitesBusca, true);
      if (conDe.length > 0 && conPara.length > 0) melhorPlano = motorBusca.buscar(ambBusca, pDe, pPara, conDe, conPara);
    }
    ambBusca.grupoAtual = undefined;
    if (!melhorPlano) {
      const rota = criarRotaVaziaFiacao(fio, true, fatorRaio);
      rotas.set(fio.id, rota);
      lista.push(rota);
      avisos.push({ codigo: 'fio-sem-canal', severidade: 'aviso', mensagem: `Sem caminho livre de pistas para o fio "${fio.id}".`, fioId: fio.id, sugestao: 'mais um canal lateral ou aumente o espaçamento dos trilhos' });
      continue;
    }
    const planLimpo = simplificarPlan(melhorPlano);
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
      if (Math.abs(a[1] - b[1]) < TOL_SEG) {
        const ti = hTrackIndex(a[1]);
        if (ti >= 0) {
          if (sobrepoe(ocupH[ti]!, Math.min(a[0], b[0]), Math.max(a[0], b[0]))) reusouPista = true;
        }
      } else if (Math.abs(a[0] - b[0]) < TOL_SEG) {
        const ti = vTrackIndex(a[0]);
        if (ti >= 0) {
          if (sobrepoe(ocupV[ti]!, Math.min(a[1], b[1]), Math.max(a[1], b[1]))) reusouPista = true;
        }
      }
    }
    for (let i = 0; i + 1 < planLimpo.length; i++) {
      const a = planLimpo[i]!;
      const b = planLimpo[i + 1]!;
      if (Math.abs(a[1] - b[1]) < TOL_SEG) {
        const ti = hTrackIndex(a[1]);
        if (ti >= 0) {
          const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]);
          ocupH[ti]!.push({ a: lo, b: hi, fio: fio.id, ...(funcaoFio ? { funcao: funcaoFio } : {}) });
          if (funcaoFio) hGrupo[ti]?.add(funcaoFio);
          for (let ix = 0; ix < nx; ix++) {
            const xv = vx[ix]!;
            if (xv >= lo - 1e-5 && xv <= hi + 1e-5) hNos[ti * nx + ix]! += 1;
            if (ix + 1 < nx) {
              const x2 = vx[ix + 1]!;
              if (Math.min(x2, hi) - Math.max(xv, lo) > 1e-4) ocupHEdge[ti * nxE + ix]! += 1;
            }
          }
        }
      } else if (Math.abs(a[0] - b[0]) < TOL_SEG) {
        const ti = vTrackIndex(a[0]);
        if (ti >= 0) {
          const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]);
          ocupV[ti]!.push({ a: lo, b: hi, fio: fio.id, ...(funcaoFio ? { funcao: funcaoFio } : {}) });
          if (funcaoFio) vGrupo[ti]?.add(funcaoFio);
          for (let iz = 0; iz < nz; iz++) {
            const zv = hz[iz]!;
            if (zv >= lo - 1e-5 && zv <= hi + 1e-5) vNos[iz * nx + ti]! += 1;
            if (iz + 1 < nz) {
              const z2 = hz[iz + 1]!;
              if (Math.min(z2, hi) - Math.max(zv, lo) > 1e-4) ocupVEdge[iz * nx + ti]! += 1;
            }
          }
        }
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
    const pontos3 = montarPontos3d(
      planLimpo,
      [pDe.posicao[0], pDe.posicao[1], pDe.posicao[2]],
      [pPara.posicao[0], pPara.posicao[1], pPara.posicao[2]],
      yCamada,
    );
    let comprimento = 0;
    for (let i = 0; i + 1 < pontos3.length; i++) {
      const a = pontos3[i]!;
      const b = pontos3[i + 1]!;
      comprimento += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const raioPreferido = fatorRaio * fio.diametroMm;
    let folgaBordaRota = Infinity;
    for (const [px, pz] of planLimpo) {
      folgaBordaRota = Math.min(folgaBordaRota, px, L - px, pz, A - pz);
    }
    const raioMaximoNaCaixa = Math.max(0, folgaBordaRota - 2);
    const raios = raiosDosPontos3d(pontos3, raioPreferido).map((r) => r3(Math.min(r, raioMaximoNaCaixa)));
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
  marcarRotasEmCanalExcedido(canais, rotas);

  // Cruzamentos inevitáveis: detecta após construir todas as rotas e atribui camada (um diâmetro por camada).
  const cruzamentos = detectarCruzamentosFiacao(lista, yBaseGlobal, passoCamada, folga);

  const canaisSaida: CanalRoteamentoFiacao[] = canais.map((c) => ({
    id: c.id, eixo: c.eixo, rotulo: c.rotulo, min: r3(c.min), max: r3(c.max), largura: r3(c.max - c.min), centro: r3(c.centro),
    fios: [...c.fios], precisaMm: Math.ceil(c.precisa * 10) / 10, excede: c.excede,
  }));

  const ordemEntrada = new Map(opcoes.fios.map((f, i) => [f.id, i] as const));
  lista.sort((a, b) => (ordemEntrada.get(a.fioId) ?? 0) - (ordemEntrada.get(b.fioId) ?? 0) || a.fioId.localeCompare(b.fioId));

  return { rotas, lista, avisos, cruzamentos, canais: canaisSaida };
}
