import { levelElevation, type Component, type Id, type Project } from '@hestia/model';
import { atravessaDeTraves, noPrisma, prismaDaViga, prismaDoPilar, type PrismaEstrutural } from '../eletrica/estruturaDaRota.ts';
import { lajesEstruturais, pontoNaLaje } from '../eletrica/lajeSobre.ts';
import type { V3 } from '../eletrica/rotaPorTuboBase.ts';
import type { LigacaoNoMundo } from './ligacoesEncaixe.ts';

/*
 * Eletroduto que passa por dentro de pilar ou de viga: só aviso, nada é movido. Cruzar a viga de través dentro da espessura da
 * laje é o caminho normal (laje e viga são concretadas juntas) e não avisa; furar a viga fora da laje, a prumo ou correndo ao
 * longo dela, avisa. Um aviso por percurso de eletroduto e por peça estrutural.
 */

export interface CruzamentoEstrutural {
  codigo: 'cruza_viga' | 'cruza_pilar';
  elementId: Id;
  outroId: Id;
}

const PASSO_M = 0.02;
/** Quanto o corpo do tubo precisa entrar na peça para contar (encostar não é cruzar). */
const ENCOSTO_M = 0.003;

interface Trecho { id: Id; a: V3; b: V3; raio: number; ligados: Id[] }

function trechosDeEletroduto(p: Project, instancias: readonly Component[], noMundo: ReadonlyMap<Id, LigacaoNoMundo[]>): Map<Id, Trecho> {
  const out = new Map<Id, Trecho>();
  for (const c of instancias) {
    const categoria = p.componentFamilies?.[c.familyId]?.categoria;
    if (categoria !== 'eletroduto' && categoria !== 'conexao_tubo') continue;
    const [a, b] = (noMundo.get(c.id) ?? []).filter((l) => l.dominio === 'eletroduto');
    if (!a || !b) continue;
    const base = levelElevation(p, c.levelId);
    const ponto = (l: LigacaoNoMundo): V3 => [l.posicaoMundo[0], l.posicaoMundo[1], l.posicaoMundo[2] + base];
    out.set(c.id, { id: c.id, a: ponto(a), b: ponto(b), raio: a.diametro / 2, ligados: Object.values(c.ligacoes ?? {}).map((l) => l.componenteId) });
  }
  return out;
}

/** Peças de eletroduto emendadas entre si formam um percurso só. */
function percursos(trechos: ReadonlyMap<Id, Trecho>): Trecho[][] {
  const vistos = new Set<Id>();
  const out: Trecho[][] = [];
  for (const inicio of trechos.values()) {
    if (vistos.has(inicio.id)) continue;
    vistos.add(inicio.id);
    const grupo = [inicio];
    for (let i = 0; i < grupo.length; i++) {
      for (const id of grupo[i]!.ligados) {
        const outro = trechos.get(id);
        if (outro && !vistos.has(id)) {
          vistos.add(id);
          grupo.push(outro);
        }
      }
    }
    out.push(grupo);
  }
  return out;
}

interface Estrutura {
  /** O que foi lido do projeto; iguais por referência = mesma estrutura, e o que já foi calculado vale. */
  chave: readonly unknown[];
  pilares: PrismaEstrutural[];
  vigas: PrismaEstrutural[];
  lajes: ReturnType<typeof lajesEstruturais>;
}

let ultimaEstrutura: Estrutura | null = null;
/** Peças cruzadas por trecho: a lista de ligações no mundo só é refeita quando o trecho muda. */
const POR_TRECHO = new WeakMap<readonly LigacaoNoMundo[], { estrutura: Estrutura; cruza: ReadonlySet<Id> }>();
const contagem = { trechos: 0, pares: 0, amostras: 0 };

/** Contadores de medição e testes: trechos conferidos de novo, pares trecho × peça comparados e pontos amostrados. */
export function estatisticasCruzamentos(): Readonly<typeof contagem> {
  return { ...contagem };
}

export function reiniciarEstatisticasCruzamentos(): void {
  contagem.trechos = contagem.pares = contagem.amostras = 0;
}

function estruturaDoProjeto(p: Project): Estrutura {
  const pecas = Object.values(p.elements).filter((e) => e.kind === 'column' || e.kind === 'beam' || e.kind === 'slab');
  const chave = [p.levels, p.columnTypes, p.beamTypes, p.slabTypes, ...pecas];
  if (ultimaEstrutura && ultimaEstrutura.chave.length === chave.length && ultimaEstrutura.chave.every((v, i) => v === chave[i])) return ultimaEstrutura;
  const pilares: PrismaEstrutural[] = [];
  const vigas: PrismaEstrutural[] = [];
  for (const e of pecas) {
    if (e.kind === 'column') pilares.push(prismaDoPilar(p, e));
    else if (e.kind === 'beam') vigas.push(prismaDaViga(p, e));
  }
  ultimaEstrutura = { chave, pilares, vigas, lajes: pilares.length + vigas.length ? lajesEstruturais(p) : [] };
  return ultimaEstrutura;
}

/** O trecho entra na peça em algum ponto que `conta` aceite. */
function entra(s: PrismaEstrutural, t: Trecho, conta: (x: number, y: number, z: number) => boolean): boolean {
  contagem.pares++;
  if (Math.max(t.a[0], t.b[0]) + t.raio < s.minX || Math.min(t.a[0], t.b[0]) - t.raio > s.maxX) return false;
  if (Math.max(t.a[1], t.b[1]) + t.raio < s.minY || Math.min(t.a[1], t.b[1]) - t.raio > s.maxY) return false;
  if (Math.max(t.a[2], t.b[2]) + t.raio < s.z0 || Math.min(t.a[2], t.b[2]) - t.raio > s.z1) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2]) / PASSO_M));
  for (let i = 0; i <= n; i++) {
    const x = t.a[0] + ((t.b[0] - t.a[0]) * i) / n;
    const y = t.a[1] + ((t.b[1] - t.a[1]) * i) / n;
    const z = t.a[2] + ((t.b[2] - t.a[2]) * i) / n;
    contagem.amostras++;
    if (noPrisma(s, x, y, z, t.raio - ENCOSTO_M) && conta(x, y, z)) return true;
  }
  return false;
}

/** Pilares e vigas em que o trecho entra de um jeito que merece aviso. */
function pecasCruzadas(e: Estrutura, t: Trecho): ReadonlySet<Id> {
  contagem.trechos++;
  const dentroDaLaje = (x: number, y: number, z: number): boolean =>
    e.lajes.some((f) => z >= f.estruturaFundo - ENCOSTO_M && z <= f.estruturaTopo + ENCOSTO_M && pontoNaLaje(f.slab, { x, y }));
  const out = new Set<Id>();
  for (const s of e.pilares) if (entra(s, t, () => true)) out.add(s.id);
  const aPrumo = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]) < 0.3 * Math.abs(t.b[2] - t.a[2]);
  for (const v of e.vigas) {
    if (entra(v, t, (x, y, z) => aPrumo || !atravessaDeTraves(v, t.a, t.b, { x, y }) || !dentroDaLaje(x, y, z))) out.add(v.id);
  }
  return out;
}

export function cruzamentosComEstrutura(p: Project, instancias: readonly Component[], noMundo: ReadonlyMap<Id, LigacaoNoMundo[]>): CruzamentoEstrutural[] {
  const estrutura = estruturaDoProjeto(p);
  const { pilares, vigas } = estrutura;
  if (pilares.length === 0 && vigas.length === 0) return [];
  const trechos = trechosDeEletroduto(p, instancias, noMundo);
  const cruzadas = new Map<Id, ReadonlySet<Id>>();
  for (const t of trechos.values()) {
    const ligacoes = noMundo.get(t.id)!;
    let guardado = POR_TRECHO.get(ligacoes);
    if (guardado?.estrutura !== estrutura) {
      guardado = { estrutura, cruza: pecasCruzadas(estrutura, t) };
      POR_TRECHO.set(ligacoes, guardado);
    }
    cruzadas.set(t.id, guardado.cruza);
  }
  const out: CruzamentoEstrutural[] = [];
  for (const percurso of percursos(trechos)) {
    const avisadas = new Set<Id>();
    for (const t of percurso) {
      for (const outroId of cruzadas.get(t.id)!) {
        if (avisadas.has(outroId)) continue;
        avisadas.add(outroId);
        out.push({ codigo: pilares.some((s) => s.id === outroId) ? 'cruza_pilar' : 'cruza_viga', elementId: t.id, outroId });
      }
    }
  }
  return out;
}
