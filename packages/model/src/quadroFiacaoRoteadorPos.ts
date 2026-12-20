import type {
  AvisoRoteamentoFiacao,
  CanalBase,
  CruzamentoFiacao,
  RotaFioFisico,
} from './quadroFiacaoRoteadorTipos.ts';
import { r3 } from './quadroFiacaoRoteadorTipos.ts';
import { cruzamSegmentos, sugestaoDoCanal } from './quadroFiacaoRoteadorGeometria.ts';

/*
 * Pós-processamento do roteamento da fiação do quadro (fichas elet-quadro-fiacao e elet-quadro-fiacao-ortogonal):
 * avisos de capacidade dos canais com a medida que falta e sugestão, detecção de cruzamentos perpendiculares
 * inevitáveis e de fios paralelos próximos demais, atribuição de camadas (um diâmetro por camada) e atualização da
 * profundidade dos trechos ortogonais em 3D.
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
  for (let i = 0; i < rotasPlanas.length; i++) {
    const a = rotasPlanas[i]!;
    for (let j = i + 1; j < rotasPlanas.length; j++) {
      const b = rotasPlanas[j]!;
      const vistos = new Set<string>();
      const exigido = (a.diametroMm + b.diametroMm) / 2 + folgaMm;
      let paraleloRuim = false;
      for (const sa of a.trechos) {
        const aH = Math.abs(sa.z1 - sa.z2) < 1e-4;
        const aV = Math.abs(sa.x1 - sa.x2) < 1e-4;
        for (const sb of b.trechos) {
          const hit = cruzamSegmentos(sa, sb);
          if (hit) {
            const chave = `${Math.round(hit.x * 100)}:${Math.round(hit.z * 100)}`;
            if (!vistos.has(chave)) {
              vistos.add(chave);
              cruzamentos.push({ fioA: a.fioId, fioB: b.fioId, x: r3(hit.x), z: r3(hit.z) });
              a.cruzamentos += 1;
              b.cruzamentos += 1;
            }
          }
          if (paraleloRuim) continue;
          const bH = Math.abs(sb.z1 - sb.z2) < 1e-4;
          const bV = Math.abs(sb.x1 - sb.x2) < 1e-4;
          if (aH && bH) {
            const dz = Math.abs(sa.z1 - sb.z1);
            const overlap = Math.min(Math.max(sa.x1, sa.x2), Math.max(sb.x1, sb.x2)) - Math.max(Math.min(sa.x1, sa.x2), Math.min(sb.x1, sb.x2));
            if (overlap > 0.5 && dz > 1e-4 && dz < exigido - 1e-3) paraleloRuim = true;
          } else if (aV && bV) {
            const dx = Math.abs(sa.x1 - sb.x1);
            const overlap = Math.min(Math.max(sa.z1, sa.z2), Math.max(sb.z1, sb.z2)) - Math.max(Math.min(sa.z1, sa.z2), Math.min(sb.z1, sb.z2));
            if (overlap > 0.5 && dx > 1e-4 && dx < exigido - 1e-3) paraleloRuim = true;
          }
        }
      }
      if (paraleloRuim) adicionarAresta(arestasParalelas, a.fioId, b.fioId);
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
  const porId = new Map(rotasPlanas.map((r) => [r.fioId, r] as const));
  for (const r of rotasPlanas) {
    const cor = cores.get(r.fioId) ?? 0;
    r.camada = cor;
    r.deslocamentoCamadaMm = r3(r.camada * r.diametroMm);
    const nivel = maxCor + 1 > maxNiveis ? (corParalela.get(r.fioId) ?? 0) : cor;
    const yCamada = Math.max(2, yBaseGlobal - nivel * passoCamada);
    void porId;
    for (let k = 1; k + 1 < r.pontos.length; k++) {
      const p = r.pontos[k]!;
      r.pontos[k] = [p[0], r3(yCamada), p[2]];
    }
  }
  return cruzamentos;
}
