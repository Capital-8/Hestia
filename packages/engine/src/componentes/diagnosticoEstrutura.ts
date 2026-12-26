import { levelElevation, type Component, type Id, type Project } from '@hestia/model';
import { atravessaDeTraves, noPrisma, pilaresEVigas, type PrismaEstrutural } from '../eletrica/estruturaDaRota.ts';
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

/** O trecho entra na peça em algum ponto que `conta` aceite. */
function entra(s: PrismaEstrutural, t: Trecho, conta: (x: number, y: number, z: number) => boolean): boolean {
  const alcance = s.meiaU + s.meiaV + t.raio;
  if (Math.max(t.a[0], t.b[0]) < s.cx - alcance || Math.min(t.a[0], t.b[0]) > s.cx + alcance) return false;
  if (Math.max(t.a[1], t.b[1]) < s.cy - alcance || Math.min(t.a[1], t.b[1]) > s.cy + alcance) return false;
  if (Math.max(t.a[2], t.b[2]) + t.raio < s.z0 || Math.min(t.a[2], t.b[2]) - t.raio > s.z1) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2]) / PASSO_M));
  for (let i = 0; i <= n; i++) {
    const x = t.a[0] + ((t.b[0] - t.a[0]) * i) / n;
    const y = t.a[1] + ((t.b[1] - t.a[1]) * i) / n;
    const z = t.a[2] + ((t.b[2] - t.a[2]) * i) / n;
    if (noPrisma(s, x, y, z, t.raio - ENCOSTO_M) && conta(x, y, z)) return true;
  }
  return false;
}

export function cruzamentosComEstrutura(p: Project, instancias: readonly Component[], noMundo: ReadonlyMap<Id, LigacaoNoMundo[]>): CruzamentoEstrutural[] {
  const { pilares, vigas } = pilaresEVigas(p);
  if (pilares.length === 0 && vigas.length === 0) return [];
  const trechos = trechosDeEletroduto(p, instancias, noMundo);
  if (trechos.size === 0) return [];
  const lajes = lajesEstruturais(p);
  const dentroDaLaje = (x: number, y: number, z: number): boolean =>
    lajes.some((f) => z >= f.estruturaFundo - ENCOSTO_M && z <= f.estruturaTopo + ENCOSTO_M && pontoNaLaje(f.slab, { x, y }));
  const out: CruzamentoEstrutural[] = [];
  for (const percurso of percursos(trechos)) {
    for (const s of pilares) {
      const t = percurso.find((u) => entra(s, u, () => true));
      if (t) out.push({ codigo: 'cruza_pilar', elementId: t.id, outroId: s.id });
    }
    for (const v of vigas) {
      const t = percurso.find((u) => {
        const aPrumo = Math.hypot(u.b[0] - u.a[0], u.b[1] - u.a[1]) < 0.3 * Math.abs(u.b[2] - u.a[2]);
        const deTraves = !aPrumo && atravessaDeTraves(v, u.a, u.b);
        return entra(v, u, (x, y, z) => !(deTraves && dentroDaLaje(x, y, z)));
      });
      if (t) out.push({ codigo: 'cruza_viga', elementId: t.id, outroId: v.id });
    }
  }
  return out;
}
