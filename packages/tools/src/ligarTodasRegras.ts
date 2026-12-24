/* Regras da ligação em lote: o que o vaso não pode usar, cruzamento de tubos e prumada de destino. */
import { aparelhoDaFamilia, ligacoesDoComponenteNoMundo, normalizarNomeHidraulico, resolverComponente } from '@hestia/engine';
import { isComponent, type Component, type Id, type Project } from '@hestia/model';
import { type AlternativaLigacao, type DestinoLigacao } from './ligarRota.ts';
import { type LigacaoAberta } from './tuboApoio.ts';
import { tubosDoDominio } from './tuboGeometria.ts';

export const ehConexaoOuTubo = (p: Project, comp: Component): boolean => ['tubulacao', 'eletroduto', 'conexao_tubo'].includes(p.componentFamilies?.[comp.familyId]?.categoria ?? '');

export const ehTuboReal = (p: Project, comp: Component): boolean => ['tubulacao', 'eletroduto'].includes(p.componentFamilies?.[comp.familyId]?.categoria ?? '');

/** Nome da família (ou o id, na falta dela) reduzido para casar aparelhos, inclusive famílias do usuário. */
export function aparelhoDe(p: Project, c: Component): { id: string | null; nome: string } {
  const nome = p.componentFamilies?.[c.familyId]?.nome ?? c.familyId;
  return { id: aparelhoDaFamilia(c.familyId, nome)?.id ?? null, nome: normalizarNomeHidraulico(`${c.familyId} ${nome}`) };
}

/** Famílias em que o vaso sanitário nunca pode descarregar (ralos e caixas sifonadas são coletores de águas servidas, não de fezes). */
export function destinoProibidoParaVaso(p: Project, componentId: Id): boolean {
  const c = p.elements[componentId];
  if (!isComponent(c) || ehConexaoOuTubo(p, c)) return false;
  const a = aparelhoDe(p, c);
  return a.id === 'ralo' || /ralo\b|caixa[ _]sifonada/.test(a.nome);
}

export function ehVaso(p: Project, c: Component): boolean {
  const a = aparelhoDe(p, c);
  return a.id === 'vaso' || /bacia sanitaria/.test(a.nome);
}

/** Verdadeiro quando, pela rede já ligada, o esgoto da peça chega a uma ENTRADA de ralo ou caixa sifonada. */
export function descarregaEmRalo(p: Project, origemId: Id): boolean {
  const fila: Id[] = [origemId];
  const vistos = new Set<Id>(fila);
  for (let i = 0; i < fila.length; i++) {
    const de = fila[i] as Id;
    const c = p.elements[de];
    if (!isComponent(c)) continue;
    for (const { componenteId } of Object.values(c.ligacoes ?? {})) {
      const viz = p.elements[componenteId];
      if (!isComponent(viz)) continue;
      if (destinoProibidoParaVaso(p, componenteId)) {
        const porEntrada = Object.entries(viz.ligacoes ?? {}).some(([porta, l]) => l.componenteId === de && porta.startsWith('entrada'));
        if (porEntrada) return true;
        continue;
      }
      if (vistos.has(componenteId) || !ehConexaoOuTubo(p, viz)) continue;
      vistos.add(componenteId);
      fila.push(componenteId);
    }
  }
  return false;
}

/** Esgoto é por gravidade: nenhum ponto da rota pode ficar acima da cota da origem. */
export function rotaSobe(alt: { fantasmas: ReadonlyArray<{ a: readonly number[]; b: readonly number[] }> }, zOrigem: number): boolean {
  return alt.fantasmas.some((f) => (f.b[2] ?? 0) > zOrigem + 1e-5 || (f.a[2] ?? 0) > zOrigem + 1e-5);
}

export const MESMO_Z = 1e-4;

/** Marcador de prumada: a ligação chega ao topo/base mesmo vindo de cota abaixo (o marcador representa o tubo vertical inteiro). */
export function destinoEhPrumada(p: Project, dest: DestinoLigacao): boolean {
  if (dest.tipo !== 'porta') return false;
  const c = p.elements[dest.alvo.componentId];
  return isComponent(c) && /^fam_prumada_/.test(c.familyId);
}

/** Portas abertas de um componente (resolve só ele; não obriga a varrer o projeto inteiro). */
export function portasAbertasDoComponente(p: Project, c: Component): LigacaoAberta[] {
  if (!p.componentFamilies?.[c.familyId]?.ligacoes?.length) return [];
  const res = resolverComponente(p, c);
  const out: LigacaoAberta[] = [];
  for (const lig of ligacoesDoComponenteNoMundo(res, c)) {
    if (c.ligacoes?.[lig.id] === undefined) out.push({ componentId: c.id, lig });
  }
  return out;
}

export const dist2d = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0));

export const segsCruzam2d = (
  a0: readonly number[],
  a1: readonly number[],
  b0: readonly number[],
  b1: readonly number[],
): boolean => {
  const ax = (a1[0] ?? 0) - (a0[0] ?? 0);
  const ay = (a1[1] ?? 0) - (a0[1] ?? 0);
  const bx = (b1[0] ?? 0) - (b0[0] ?? 0);
  const by = (b1[1] ?? 0) - (b0[1] ?? 0);
  const den = ax * by - ay * bx;
  if (Math.abs(den) < 1e-8) return false;
  const cx = (b0[0] ?? 0) - (a0[0] ?? 0);
  const cy = (b0[1] ?? 0) - (a0[1] ?? 0);
  const t = (cx * by - cy * bx) / den;
  const u = (cx * ay - cy * ax) / den;
  return t > 0.05 && t < 0.95 && u > 0.05 && u < 0.95;
};

export function cruzaTuboNoMesmoNivel(p: Project, alt: AlternativaLigacao, dominio: string): boolean {
  if (alt.fantasmas.length === 0) return false;
  // Só cruza com tubos do MESMO sistema: água e esgoto (ou outro sistema) cruzam em cotas diferentes sem serem o mesmo nó.
  const tubos = tubosDoDominio(p, dominio);
  for (const f of alt.fantasmas) {
    const zMinF = Math.min(f.a[2], f.b[2]);
    const zMaxF = Math.max(f.a[2], f.b[2]);
    const folga = Math.max(0.03, (f.dn || 50) / 1000);
    for (const tb of tubos) {
      const zMinT = Math.min(tb.ext.a[2], tb.ext.b[2]);
      const zMaxT = Math.max(tb.ext.a[2], tb.ext.b[2]);
      if (zMaxF + folga < zMinT || zMaxT + folga < zMinF) continue;
      if (segsCruzam2d(f.a, f.b, tb.ext.a, tb.ext.b)) return true;
    }
  }
  return false;
}
