import { isComponent, type Component, type Id, type Project, type SistemaMep } from '@hestia/model';
import { ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { t } from '../i18n.ts';
import type { Ctx } from './mapping.ts';
import { normalizarTexto } from './reconhecerEletricaRegrasTexto.ts';
import type { EletricoReconhecido } from './reconhecerEletricaDados.ts';
import type { Pt3 } from './ifc.ts';
import type { StepEntity } from './step.ts';

/*
 * Ligações da elétrica importada (parte 2): pontas de eletroduto entre si e às caixas, luminárias, tomadas, interruptores e
 * quadros. A tolerância saiu da medição dos arquivos de referência (mediana 9,5 mm, p99 ~23 mm) e fica em 25 mm. Tudo passa
 * por índice espacial de células: nunca há comparação de todos com todos. Portas de arquivo (`IfcRelConnectsPorts`) vêm antes
 * e vencem a geometria: as portas já ligadas por elas não participam da coincidência geométrica.
 */

export const TOLERANCIA_LIGACAO_ELETRICA_M = 0.025;
const CELL = Math.max(TOLERANCIA_LIGACAO_ELETRICA_M * 4, 0.25);

interface PortaResolvida {
  id: string;
  dominio: string;
  posicao: Pt3;
  direcao: Pt3;
}

interface Ponta {
  compId: Id;
  portaId: string;
  dominio: string;
  pos: Pt3;
  ligada: boolean;
  estado: 'livre' | 'ambigua' | 'solta' | 'pendente';
  alvo: Candidato | null;
}

interface CaixaAlvo {
  compId: Id;
  min: Pt3;
  max: Pt3;
  info: EletricoReconhecido;
}

interface Candidato {
  tipo: 'ponta' | 'alvo';
  ponta?: Ponta;
  caixa?: CaixaAlvo;
  dist: number;
}

interface SistemaMapa {
  sistemas: NonNullable<Project['sistemasMep']>;
}

function chaveCelula(ix: number, iy: number, iz: number): string {
  return `${ix},${iy},${iz}`;
}

function adicionarCelula<T>(mapa: Map<string, T[]>, chave: string, valor: T): void {
  const lista = mapa.get(chave);
  if (lista) lista.push(valor);
  else mapa.set(chave, [valor]);
}

function distancia(a: Pt3, b: Pt3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function distanciaCaixa(p: Pt3, c: CaixaAlvo): number {
  const dx = Math.max(c.min.x - p.x, 0, p.x - c.max.x);
  const dy = Math.max(c.min.y - p.y, 0, p.y - c.max.y);
  const dz = Math.max(c.min.z - p.z, 0, p.z - c.max.z);
  return Math.hypot(dx, dy, dz);
}

function portasDoComponente(ctx: Ctx, comp: Component): PortaResolvida[] {
  const res = resolverComponente(ctx.p, comp);
  return (res.ligacoes ?? []).map((l) => {
    const m = ligacaoNoMundo(l, comp);
    return {
      id: l.id,
      dominio: l.dominio,
      posicao: { x: m.posicaoMundo[0] ?? 0, y: m.posicaoMundo[1] ?? 0, z: m.posicaoMundo[2] ?? 0 },
      direcao: { x: m.direcaoMundo[0] ?? 0, y: m.direcaoMundo[1] ?? 0, z: m.direcaoMundo[2] ?? 0 },
    };
  });
}

function dominioDaPorta(p: Project, comp: Component, portaId: string): string | undefined {
  return p.componentFamilies?.[comp.familyId]?.ligacoes?.find((l) => l.id === portaId)?.dominio;
}

function sistemaPara(p: Project, dominio: string, nomeSugerido: string | undefined, sistemas: SistemaMapa): Id {
  for (const s of Object.values(p.sistemasMep ?? {})) {
    if (s.dominio === dominio) return s.id;
  }
  let n = Object.keys(p.sistemasMep ?? {}).length + 1;
  while (p.sistemasMep?.[`sis_${n}`]) n++;
  const id = `sis_${n}`;
  const sistema: SistemaMep = { id, nome: nomeSugerido?.trim() || `Sistema ${dominio}`, dominio: dominio as SistemaMep['dominio'] };
  sistemas.sistemas[id] = sistema;
  p.sistemasMep = sistemas.sistemas;
  return id;
}

function conectar(
  ctx: Ctx,
  aId: Id,
  portaA: string,
  bId: Id,
  portaB: string,
  sistemas: SistemaMapa,
): boolean {
  if (aId === bId) return false;
  const a = ctx.p.elements[aId];
  const b = ctx.p.elements[bId];
  if (!isComponent(a) || !isComponent(b)) return false;
  if (a.ligacoes?.[portaA] || b.ligacoes?.[portaB]) return false;
  const famA = ctx.p.componentFamilies?.[a.familyId];
  const famB = ctx.p.componentFamilies?.[b.familyId];
  const ligA = famA?.ligacoes?.find((l) => l.id === portaA);
  const ligB = famB?.ligacoes?.find((l) => l.id === portaB);
  if (!ligA || !ligB) return false;
  const dominio = ligA.dominio;
  const sistemaId = sistemaPara(ctx.p, dominio, ligA.sistema ?? ligB.sistema, sistemas);
  a.ligacoes = { ...(a.ligacoes ?? {}), [portaA]: { componenteId: b.id, ligacaoId: portaB, sistemaId } };
  b.ligacoes = { ...(b.ligacoes ?? {}), [portaB]: { componenteId: a.id, ligacaoId: portaA, sistemaId } };
  return true;
}

function caixaDoInfo(ctx: Ctx, info: EletricoReconhecido): { min: Pt3; max: Pt3 } {
  if (info.limites) return { min: info.limites.min, max: info.limites.max };
  const comp = ctx.p.elements[info.componenteId];
  if (!isComponent(comp)) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  const elev = ctx.levels.find((l) => l.id === comp.levelId)?.elevation ?? 0;
  const p = { x: comp.x, y: comp.y, z: elev + comp.z };
  const e = 1e-4;
  return { min: { x: p.x - e, y: p.y - e, z: p.z - e }, max: { x: p.x + e, y: p.y + e, z: p.z + e } };
}

function inserirCaixa(grade: Map<string, CaixaAlvo[]>, caixa: CaixaAlvo): void {
  const t = TOLERANCIA_LIGACAO_ELETRICA_M;
  const minX = Math.floor((caixa.min.x - t) / CELL);
  const maxX = Math.floor((caixa.max.x + t) / CELL);
  const minY = Math.floor((caixa.min.y - t) / CELL);
  const maxY = Math.floor((caixa.max.y + t) / CELL);
  const minZ = Math.floor((caixa.min.z - t) / CELL);
  const maxZ = Math.floor((caixa.max.z + t) / CELL);
  for (let ix = minX; ix <= maxX; ix++) {
    for (let iy = minY; iy <= maxY; iy++) {
      for (let iz = minZ; iz <= maxZ; iz++) {
        adicionarCelula(grade, chaveCelula(ix, iy, iz), caixa);
      }
    }
  }
}

function portasAlvoDisponiveis(
  ctx: Ctx,
  caixa: CaixaAlvo,
  dominio: string,
  cache: Map<Id, PortaResolvida[]>,
): PortaResolvida[] {
  const comp = ctx.p.elements[caixa.compId];
  if (!isComponent(comp)) return [];
  let todas = cache.get(caixa.compId);
  if (!todas) {
    todas = portasDoComponente(ctx, comp);
    cache.set(caixa.compId, todas);
  }
  return todas.filter((p) => p.dominio === dominio && comp.ligacoes?.[p.id] === undefined);
}

function escolherPortaAlvo(caixa: CaixaAlvo, ponta: Ponta, portas: readonly PortaResolvida[]): PortaResolvida | null {
  if (portas.length === 0) return null;
  const c = {
    x: (caixa.min.x + caixa.max.x) / 2,
    y: (caixa.min.y + caixa.max.y) / 2,
    z: (caixa.min.z + caixa.max.z) / 2,
  };
  let vx = ponta.pos.x - c.x, vy = ponta.pos.y - c.y, vz = ponta.pos.z - c.z;
  const vl = Math.hypot(vx, vy, vz);
  if (vl > 1e-9) { vx /= vl; vy /= vl; vz /= vl; }
  let melhor: PortaResolvida | null = null;
  let melhorAlinhamento = -Infinity;
  let melhorDistancia = Infinity;
  for (const p of portas) {
    const dl = Math.hypot(p.direcao.x, p.direcao.y, p.direcao.z) || 1;
    const alinhamento = vl > 1e-9 ? (p.direcao.x * vx + p.direcao.y * vy + p.direcao.z * vz) / dl : 0;
    const d = distancia(ponta.pos, p.posicao);
    if (alinhamento > melhorAlinhamento + 0.15 || (Math.abs(alinhamento - melhorAlinhamento) <= 0.15 && d < melhorDistancia)) {
      melhor = p;
      melhorAlinhamento = alinhamento;
      melhorDistancia = d;
    }
  }
  return melhor;
}

function pontasDosEletrodutos(ctx: Ctx, reconhecidos: readonly EletricoReconhecido[]): Ponta[] {
  const out: Ponta[] = [];
  for (const info of [...reconhecidos].sort((a, b) => a.entidadeId - b.entidadeId)) {
    if (!info.conduto || !info.segmento) continue;
    const comp = ctx.p.elements[info.componenteId];
    if (!isComponent(comp)) continue;
    const fam = ctx.p.componentFamilies?.[comp.familyId];
    const pares: Array<[string, Pt3]> = [['a', info.segmento.a], ['b', info.segmento.b]];
    for (const [portaId, pos] of pares) {
      if (fam?.ligacoes && !fam.ligacoes.some((l) => l.id === portaId)) continue;
      const dominio = dominioDaPorta(ctx.p, comp, portaId) ?? 'eletroduto';
      out.push({ compId: comp.id, portaId, dominio, pos, ligada: false, estado: 'livre', alvo: null });
    }
  }
  return out;
}

function portasDasRelacoes(ctx: Ctx): Map<number, number> {
  const out = new Map<number, number>();
  const f = ctx.f;
  const tipoDe = (id: number): string => f.entity(id)?.type ?? '';
  const ehPorta = (tipo: string): boolean => tipo === 'IFCDISTRIBUTIONPORT' || tipo === 'IFCPORT';
  for (const rel of f.byType('IFCRELNESTS')) {
    const pai = f.ref(rel, 4);
    if (pai === null) continue;
    for (const obj of f.list(rel, 5)) if (ehPorta(obj.type)) out.set(obj.id, pai);
  }
  for (const rel of f.byType('IFCRELCONNECTSPORTTOELEMENT')) {
    const a = f.ref(rel, 4), b = f.ref(rel, 5);
    if (a === null || b === null) continue;
    if (ehPorta(tipoDe(a))) out.set(a, b);
    else if (ehPorta(tipoDe(b))) out.set(b, a);
  }
  return out;
}

function resolverLigacaoDePortaIfc(ctx: Ctx, info: EletricoReconhecido, port: StepEntity): string | null {
  const comp = ctx.p.elements[info.componenteId];
  if (!isComponent(comp)) return null;
  const ligacoes = ctx.p.componentFamilies?.[comp.familyId]?.ligacoes ?? [];
  if (ligacoes.length === 0) return null;
  const f = ctx.f;
  const nomes = [f.text(port, 2), f.text(port, 3), f.text(port, 4)].map((x) => normalizarTexto(x)).filter(Boolean);
  for (const lig of ligacoes) {
    const idn = normalizarTexto(lig.id);
    const nomeN = normalizarTexto(lig.nome);
    if (nomes.some((n) => n === idn || n === nomeN || n.endsWith(` ${idn}`) || n.startsWith(`${idn} `))) return lig.id;
  }
  if (f.ref(port, 5) != null) {
    const ponto = f.placement(port.args[5]).o;
    const res = resolverComponente(ctx.p, comp);
    let melhor: string | null = null;
    let melhorDist = Infinity;
    for (const lig of ligacoes) {
      const resolvida = res.ligacoes?.find((l) => l.id === lig.id);
      if (!resolvida) continue;
      const m = ligacaoNoMundo(resolvida, comp);
      const d = Math.hypot(m.posicaoMundo[0] - ponto.x, m.posicaoMundo[1] - ponto.y, m.posicaoMundo[2] - ponto.z);
      if (d < melhorDist) { melhorDist = d; melhor = lig.id; }
    }
    return melhor;
  }
  return null;
}

function ligarPortasDoArquivo(
  ctx: Ctx,
  reconhecidosPorEntidade: ReadonlyMap<number, EletricoReconhecido>,
  pontas: Ponta[],
  sistemas: SistemaMapa,
): number {
  const relacoes = ctx.f.byType('IFCRELCONNECTSPORTS');
  if (relacoes.length === 0) return 0;
  const portToProduct = portasDasRelacoes(ctx);
  const pontaPorChave = new Map<string, Ponta>();
  for (const p of pontas) pontaPorChave.set(`${p.compId}\0${p.portaId}`, p);
  let feitas = 0;
  for (const rel of relacoes) {
    const portaA = ctx.f.ref(rel, 4), portaB = ctx.f.ref(rel, 5);
    if (portaA === null || portaB === null) continue;
    const pa = ctx.f.entity(portaA), pb = ctx.f.entity(portaB);
    if (!pa || !pb) continue;
    const prodA = portToProduct.get(portaA), prodB = portToProduct.get(portaB);
    const infoA = prodA !== undefined ? reconhecidosPorEntidade.get(prodA) : undefined;
    const infoB = prodB !== undefined ? reconhecidosPorEntidade.get(prodB) : undefined;
    if (!infoA || !infoB) continue;
    const ligA = resolverLigacaoDePortaIfc(ctx, infoA, pa);
    const ligB = resolverLigacaoDePortaIfc(ctx, infoB, pb);
    if (!ligA || !ligB) continue;
    if (!conectar(ctx, infoA.componenteId, ligA, infoB.componenteId, ligB, sistemas)) continue;
    feitas++;
    const pontaA = pontaPorChave.get(`${infoA.componenteId}\0${ligA}`);
    const pontaB = pontaPorChave.get(`${infoB.componenteId}\0${ligB}`);
    if (pontaA) pontaA.ligada = true;
    if (pontaB) pontaB.ligada = true;
  }
  return feitas;
}

function avisarAmbiguidade(ctx: Ctx, ponta: Ponta): void {
  ctx.warn(t(ctx.lang, 'io_ifc_warn_ligacao_ambigua', {
    x: ponta.pos.x.toFixed(2),
    y: ponta.pos.y.toFixed(2),
    z: ponta.pos.z.toFixed(2),
  }));
}

/** Liga as pontas dos eletrodutos e devolve as contagens para o relatório. */
export function reconhecerLigacoesEletricas(
  ctx: Ctx,
  reconhecidos: readonly EletricoReconhecido[],
): { feitas: number; ambiguas: number; soltas: number } {
  const sistemas: SistemaMapa = { sistemas: { ...(ctx.p.sistemasMep ?? {}) } };
  const pontas = pontasDosEletrodutos(ctx, reconhecidos);
  const porEntidade = new Map<number, EletricoReconhecido>();
  for (const r of reconhecidos) porEntidade.set(r.entidadeId, r);

  let feitas = ligarPortasDoArquivo(ctx, porEntidade, pontas, sistemas);
  for (const p of pontas) {
    const comp = ctx.p.elements[p.compId];
    if (isComponent(comp) && comp.ligacoes?.[p.portaId]) p.ligada = true;
  }

  const gradePontas = new Map<string, Ponta[]>();
  const gradeAlvos = new Map<string, CaixaAlvo[]>();
  for (const p of pontas) {
    adicionarCelula(gradePontas, chaveCelula(Math.floor(p.pos.x / CELL), Math.floor(p.pos.y / CELL), Math.floor(p.pos.z / CELL)), p);
  }
  for (const info of reconhecidos) {
    if (info.conduto) continue;
    const comp = ctx.p.elements[info.componenteId];
    if (!isComponent(comp)) continue;
    const b = caixaDoInfo(ctx, info);
    inserirCaixa(gradeAlvos, { compId: comp.id, min: b.min, max: b.max, info });
  }
  const cachePortas = new Map<Id, PortaResolvida[]>();
  const candidatasDePonta = (p: Ponta): Candidato[] => {
    const out: Candidato[] = [];
    const vistosAlvo = new Set<Id>();
    const ix = Math.floor(p.pos.x / CELL), iy = Math.floor(p.pos.y / CELL), iz = Math.floor(p.pos.z / CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const chave = chaveCelula(ix + dx, iy + dy, iz + dz);
          const lista = gradePontas.get(chave);
          if (lista) {
            for (const outra of lista) {
              if (outra === p || outra.compId === p.compId || outra.ligada || outra.estado !== 'livre') continue;
              const compOutra = ctx.p.elements[outra.compId];
              if (!isComponent(compOutra) || compOutra.ligacoes?.[outra.portaId]) continue;
              if (outra.dominio !== p.dominio) continue;
              const d = distancia(p.pos, outra.pos);
              if (d <= TOLERANCIA_LIGACAO_ELETRICA_M) out.push({ tipo: 'ponta', ponta: outra, dist: d });
            }
          }
          const alvos = gradeAlvos.get(chave);
          if (!alvos) continue;
          for (const caixa of alvos) {
            if (vistosAlvo.has(caixa.compId)) continue;
            const d = distanciaCaixa(p.pos, caixa);
            if (d > TOLERANCIA_LIGACAO_ELETRICA_M) continue;
            const portas = portasAlvoDisponiveis(ctx, caixa, p.dominio, cachePortas);
            if (portas.length === 0) continue;
            vistosAlvo.add(caixa.compId);
            out.push({ tipo: 'alvo', caixa, dist: d });
          }
        }
      }
    }
    return out;
  };

  const pendentes: Ponta[] = [];
  let ambiguas = 0;
  let soltas = 0;
  // Fotografia de todas as listas antes de mudar qualquer estado: um ponto ambíguo não pode "sumir" para o vizinho.
  const listas = new Map<Ponta, Candidato[]>();
  for (const p of pontas) if (!p.ligada) listas.set(p, candidatasDePonta(p));
  for (const p of pontas) {
    if (p.ligada) continue;
    const cands = listas.get(p) ?? [];
    if (cands.length > 1) {
      p.estado = 'ambigua';
      ambiguas++;
      avisarAmbiguidade(ctx, p);
      continue;
    }
    if (cands.length === 0) {
      p.estado = 'solta';
      soltas++;
      continue;
    }
    p.alvo = cands[0]!;
    p.estado = 'pendente';
    pendentes.push(p);
  }
  for (const p of pendentes) {
    if (p.ligada || p.estado !== 'pendente' || !p.alvo) continue;
    const alvo = p.alvo;
    if (alvo.tipo === 'ponta') {
      const q = alvo.ponta!;
      if (q.ligada || q.estado !== 'pendente' || q.alvo?.tipo !== 'ponta' || q.alvo.ponta !== p) {
        p.estado = 'solta';
        soltas++;
        continue;
      }
      if (conectar(ctx, p.compId, p.portaId, q.compId, q.portaId, sistemas)) {
        p.ligada = true;
        q.ligada = true;
        p.estado = 'livre';
        q.estado = 'livre';
        feitas++;
      }
    } else {
      const caixa = alvo.caixa!;
      const comp = ctx.p.elements[caixa.compId];
      if (!isComponent(comp)) { p.estado = 'solta'; soltas++; continue; }
      const portas = portasAlvoDisponiveis(ctx, caixa, p.dominio, cachePortas);
      const porta = escolherPortaAlvo(caixa, p, portas);
      if (porta && conectar(ctx, p.compId, p.portaId, caixa.compId, porta.id, sistemas)) {
        p.ligada = true;
        p.estado = 'livre';
        feitas++;
      } else {
        p.estado = 'solta';
        soltas++;
      }
    }
  }
  return { feitas, ambiguas, soltas };
}
