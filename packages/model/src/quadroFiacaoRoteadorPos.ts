import type {
  AvisoRoteamentoFiacao,
  CanalBase,
  CruzamentoFiacao,
  RotaFioFisico,
} from './quadroFiacaoRoteadorTipos.ts';
import { r3 } from './quadroFiacaoRoteadorTipos.ts';
import { cruzamSegmentos, sugestaoDoCanal } from './quadroFiacaoRoteadorGeometria.ts';

/*
 * Pós-processamento do roteamento da fiação do quadro (fichas elet-quadro-fiacao, elet-quadro-fiacao-ortogonal e
 * elet-quadro-ramais): avisos de capacidade dos canais com a medida que falta e sugestão, detecção de cruzamentos
 * perpendiculares e de fios paralelos próximos demais, atribuição de profundidade (y) que mantém o afastamento de
 * pistas paralelas e atualização dos trechos ortogonais em 3D. Puro, determinístico, em milímetros.
 */

export function aplicarAvisosCapacidadeFiacao(
  canais: readonly CanalBase[],
  rotas: ReadonlyMap<string, RotaFioFisico>,
  folga: number,
  avisos: AvisoRoteamentoFiacao[],
): void {
  for (const c of canais) {
    if (c.fios.length === 0) continue;
    let somaDiam = 0;
    for (const fioId of c.fios) {
      const rota = rotas.get(fioId);
      if (rota) somaDiam += rota.diametroMm;
    }
    const precisa = somaDiam + folga * (c.fios.length + 1);
    const largura = c.max - c.min;
    if (precisa > largura + 1e-6) {
      c.precisa = precisa;
      c.excede = true;
      const sugestao = sugestaoDoCanal(c.rotulo);
      avisos.push({
        codigo: 'canal-cheio', severidade: 'aviso', canalId: c.id, canalRotulo: c.rotulo,
        precisaMm: Math.ceil(precisa * 10) / 10, hojeMm: Math.round(largura * 10) / 10, sugestao,
        mensagem: `${c.rotulo} precisa de ${Math.ceil(precisa * 10) / 10} mm; hoje ${Math.round(largura * 10) / 10} mm. Sugestão: ${sugestao}.`,
      });
    } else {
      c.precisa = precisa;
    }
  }
}

/** Marca os fios que passam por canal com capacidade excedida (reuso de pista ou soma de diâmetros acima da largura). */
export function marcarRotasEmCanalExcedido(
  canais: readonly CanalBase[],
  rotas: ReadonlyMap<string, RotaFioFisico>,
): void {
  for (const c of canais) {
    if (!c.excede) continue;
    for (const fioId of c.fios) {
      const rota = rotas.get(fioId);
      if (rota) rota.excedeCanal = true;
    }
  }
}

function adicionarAresta(mapa: Map<string, Set<string>>, a: string, b: string): void {
  if (a === b) return;
  let sa = mapa.get(a);
  if (!sa) { sa = new Set(); mapa.set(a, sa); }
  sa.add(b);
  let sb = mapa.get(b);
  if (!sb) { sb = new Set(); mapa.set(b, sb); }
  sb.add(a);
}

function colorirGuloso(
  ids: readonly string[],
  arestas: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, number> {
  const ordem = [...ids].sort((a, b) => {
    const da = arestas.get(a)?.size ?? 0;
    const db = arestas.get(b)?.size ?? 0;
    if (da !== db) return db - da;
    return a.localeCompare(b);
  });
  const cores = new Map<string, number>();
  for (const id of ordem) {
    const usadas = new Set<number>();
    for (const viz of arestas.get(id) ?? []) {
      const c = cores.get(viz);
      if (c !== undefined) usadas.add(c);
    }
    let cor = 0;
    while (usadas.has(cor)) cor += 1;
    cores.set(id, cor);
  }
  return cores;
}

export function detectarCruzamentosFiacao(
  lista: RotaFioFisico[],
  yBaseGlobal: number,
  passoCamada: number,
  folgaMm = 0.5,
): CruzamentoFiacao[] {
  const cruzamentos: CruzamentoFiacao[] = [];
  const rotasPlanas = lista.filter((r) => !r.semRota && r.trechos.length > 0);
  const arestasCruzamento = new Map<string, Set<string>>();
  const arestasParalelas = new Map<string, Set<string>>();
  const gapParalelo = new Map<string, number>();
  const gapCruzamento = new Map<string, number>();
  const parKey = (x: string, y: string): string => (x < y ? `${x}|${y}` : `${y}|${x}`);
  for (let i = 0; i < rotasPlanas.length; i++) {
    const a = rotasPlanas[i]!;
    for (let j = i + 1; j < rotasPlanas.length; j++) {
      const b = rotasPlanas[j]!;
      const vistos = new Set<string>();
      const exigido = (a.diametroMm + b.diametroMm) / 2 + folgaMm;
      let paraleloRuim = false;
      let minPerp = Infinity;
      let cruza = false;
      for (const sa of a.trechos) {
        const aH = Math.abs(sa.z1 - sa.z2) < 1e-4;
        const aV = Math.abs(sa.x1 - sa.x2) < 1e-4;
        for (const sb of b.trechos) {
          const hit = cruzamSegmentos(sa, sb);
          if (hit) {
            cruza = true;
            const chave = `${Math.round(hit.x * 100)}:${Math.round(hit.z * 100)}`;
            if (!vistos.has(chave)) {
              vistos.add(chave);
              cruzamentos.push({ fioA: a.fioId, fioB: b.fioId, x: r3(hit.x), z: r3(hit.z) });
              a.cruzamentos += 1;
              b.cruzamentos += 1;
            }
          }
          const bH = Math.abs(sb.z1 - sb.z2) < 1e-4;
          const bV = Math.abs(sb.x1 - sb.x2) < 1e-4;
          if (aH && bH) {
            const perp = Math.abs(sa.z1 - sb.z1);
            const overlap = Math.min(Math.max(sa.x1, sa.x2), Math.max(sb.x1, sb.x2)) - Math.max(Math.min(sa.x1, sa.x2), Math.min(sb.x1, sb.x2));
            if (overlap > 0.5 && perp < exigido - 1e-3) {
              paraleloRuim = true;
              if (perp < minPerp) minPerp = perp;
            }
          } else if (aV && bV) {
            const perp = Math.abs(sa.x1 - sb.x1);
            const overlap = Math.min(Math.max(sa.z1, sa.z2), Math.max(sb.z1, sb.z2)) - Math.max(Math.min(sa.z1, sa.z2), Math.min(sb.z1, sb.z2));
            if (overlap > 0.5 && perp < exigido - 1e-3) {
              paraleloRuim = true;
              if (perp < minPerp) minPerp = perp;
            }
          }
        }
      }
      const k = parKey(a.fioId, b.fioId);
      if (paraleloRuim) {
        // Afastamento em 3D: a diferença em profundidade (y) precisa completar a distância perpendicular 2D.
        const p = Number.isFinite(minPerp) ? minPerp : 0;
        const gapY = Math.sqrt(Math.max(0, exigido * exigido - p * p));
        gapParalelo.set(k, Math.max(gapParalelo.get(k) ?? 0, gapY));
        adicionarAresta(arestasParalelas, a.fioId, b.fioId);
      }
      if (cruza) {
        gapCruzamento.set(k, Math.max(gapCruzamento.get(k) ?? 0, exigido));
        adicionarAresta(arestasCruzamento, a.fioId, b.fioId);
      }
    }
  }
  const ids = rotasPlanas.map((r) => r.fioId);
  const arestasTodas = new Map<string, Set<string>>();
  for (const fonte of [arestasCruzamento, arestasParalelas]) {
    for (const [id, viz] of fonte) for (const v of viz) adicionarAresta(arestasTodas, id, v);
  }
  const cores = colorirGuloso(ids, arestasTodas);
  const maxNiveis = Math.max(1, Math.floor(Math.max(0, yBaseGlobal - 2) / Math.max(1e-6, passoCamada)) + 1);
  let maxCor = 0;
  for (const c of cores.values()) if (c > maxCor) maxCor = c;
  let corParalela = cores;
  if (maxCor + 1 > maxNiveis) corParalela = colorirGuloso(ids, arestasParalelas);
  const yMinimo = 2;
  const acharY = (
    vizinhos: Array<{ id: string; y: number; gap: number }>,
  ): number | null => {
    const candidatos = new Set<number>([yBaseGlobal]);
    for (const v of vizinhos) {
      const cima = v.y + v.gap;
      const baixo = v.y - v.gap;
      if (cima <= yBaseGlobal + 1e-4) candidatos.add(cima);
      if (baixo >= yMinimo - 1e-4) candidatos.add(baixo);
    }
    const ordenados = [...candidatos].filter((y) => y >= yMinimo - 1e-4 && y <= yBaseGlobal + 1e-4).sort((a, b) => b - a);
    for (const y of ordenados) {
      let ok = true;
      for (const v of vizinhos) if (Math.abs(y - v.y) < v.gap - 1e-5) { ok = false; break; }
      if (ok) return y;
    }
    return null;
  };
  const executarOrdem = (ordem: readonly RotaFioFisico[], usarCruzamentos: boolean): Map<string, number> | null => {
    const y = new Map<string, number>();
    for (const r of ordem) {
      const vizParalelos = [...(arestasParalelas.get(r.fioId) ?? [])]
        .map((id) => ({ id, y: y.get(id), gap: gapParalelo.get(parKey(r.fioId, id)) ?? passoCamada }))
        .filter((v): v is { id: string; y: number; gap: number } => v.y !== undefined);
      const vizCruz = usarCruzamentos
        ? [...(arestasCruzamento.get(r.fioId) ?? [])]
          .filter((id) => !arestasParalelas.get(r.fioId)?.has(id))
          .map((id) => ({ id, y: y.get(id), gap: gapCruzamento.get(parKey(r.fioId, id)) ?? passoCamada }))
          .filter((v): v is { id: string; y: number; gap: number } => v.y !== undefined)
        : [];
      let escolhido = acharY([...vizParalelos, ...vizCruz]);
      if (escolhido === null) escolhido = acharY(vizParalelos);
      if (escolhido === null) return null;
      y.set(r.fioId, escolhido);
    }
    return y;
  };
  const rankHash = (id: string, seed: number): number => {
    let h = (seed * 2654435761) >>> 0;
    for (let i = 0; i < id.length; i++) h = (Math.imul(h, 33) + id.charCodeAt(i)) >>> 0;
    return h;
  };
  const ordens: RotaFioFisico[][] = [];
  const base = [...rotasPlanas];
  ordens.push([...base].sort((a, b) => {
    const da = arestasTodas.get(a.fioId)?.size ?? 0, db = arestasTodas.get(b.fioId)?.size ?? 0;
    if (da !== db) return db - da;
    if (b.diametroMm !== a.diametroMm) return b.diametroMm - a.diametroMm;
    return a.fioId.localeCompare(b.fioId);
  }));
  ordens.push([...base].sort((a, b) => {
    const da = arestasParalelas.get(a.fioId)?.size ?? 0, db = arestasParalelas.get(b.fioId)?.size ?? 0;
    if (da !== db) return db - da;
    if (b.diametroMm !== a.diametroMm) return b.diametroMm - a.diametroMm;
    return a.fioId.localeCompare(b.fioId);
  }));
  ordens.push([...base].sort((a, b) => b.diametroMm - a.diametroMm || a.fioId.localeCompare(b.fioId)));
  ordens.push([...base].sort((a, b) => a.diametroMm - b.diametroMm || a.fioId.localeCompare(b.fioId)));
  ordens.push([...base].sort((a, b) => a.fioId.localeCompare(b.fioId)));
  ordens.push([...base].sort((a, b) => b.fioId.localeCompare(a.fioId)));
  for (let seed = 1; seed <= 12; seed++) {
    ordens.push([...base].sort((a, b) => rankHash(a.fioId, seed) - rankHash(b.fioId, seed)));
  }
  let yPorId: Map<string, number> | null = null;
  for (const ordem of ordens) {
    yPorId = executarOrdem(ordem, true);
    if (!yPorId) yPorId = executarOrdem(ordem, false);
    if (yPorId) break;
  }
  const empacotouTudo = yPorId !== null;
  if (!empacotouTudo || !yPorId) {
    // Reserva determinística para lotação muito densa: camadas uniformes pelo conflito paralelo.
    yPorId = new Map<string, number>();
    const usarParalela = maxCor + 1 > maxNiveis;
    for (const r of rotasPlanas) {
      const nivel = usarParalela ? (corParalela.get(r.fioId) ?? 0) : (cores.get(r.fioId) ?? 0);
      yPorId.set(r.fioId, Math.max(yMinimo, yBaseGlobal - nivel * passoCamada));
    }
  }
  for (const r of rotasPlanas) {
    const cor = cores.get(r.fioId) ?? 0;
    r.camada = cor;
    r.deslocamentoCamadaMm = r3(r.camada * r.diametroMm);
    const yCamada = yPorId!.get(r.fioId) ?? Math.max(yMinimo, yBaseGlobal);
    for (let k = 1; k + 1 < r.pontos.length; k++) {
      const p = r.pontos[k]!;
      r.pontos[k] = [p[0], r3(yCamada), p[2]];
    }
  }
  return cruzamentos;
}
