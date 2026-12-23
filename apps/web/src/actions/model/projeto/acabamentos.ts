/**
 * Acabamentos da casa gerada: piso por setor (social, íntimo, molhado, externo e garagem), paredes de banho e bancada
 * revestidas, uma parede de cor em cada cômodo de estar e o destaque da entrada na fachada.
 */

import type { Command, FloorType, Project, UsoAmbiente } from '@hestia/model';
import { applyCommand } from '../common.ts';
import { ehAberto, type GeometriaPavimento, type Trecho } from './geometria.ts';
import { caixaDoMovel, type Movel } from './mobilia/espaco.ts';
import type { Comodo, PavimentoPlano } from './tipos.ts';

type Setor = 'social' | 'intimo' | 'molhado' | 'externo' | 'garagem';

const SETOR: Partial<Record<UsoAmbiente, Setor>> = {
  sala: 'social',
  jantar: 'social',
  circulacao: 'social',
  cozinha: 'social',
  despensa: 'social',
  quarto: 'intimo',
  closet: 'intimo',
  escritorio: 'intimo',
  banho: 'molhado',
  lavabo: 'molhado',
  servico: 'molhado',
  varanda: 'externo',
  garagem: 'garagem',
};

const PISOS: Record<Setor, { id: string; nome: string; material: string }> = {
  social: { id: 'ft_casa_social', nome: 'Porcelanato', material: 'mat_porcelanato' },
  intimo: { id: 'ft_casa_intimo', nome: 'Piso de madeira', material: 'mat_piso_madeira' },
  molhado: { id: 'ft_casa_molhado', nome: 'Cerâmica de área molhada', material: 'mat_ceramica_revestimento' },
  externo: { id: 'ft_casa_externo', nome: 'Pedra de varanda', material: 'mat_granito_sao_gabriel' },
  garagem: { id: 'ft_casa_garagem', nome: 'Concreto de garagem', material: 'mat_concreto_aparente' },
};

/** Tipo de piso do cômodo, com a espessura do tipo de base; sem o material no projeto, fica o de base. */
export function pisosPorUso(sim: Project, commands: Command[], baseId: string): (uso: UsoAmbiente) => string {
  const base = sim.floorTypes[baseId];
  return (uso) => {
    const setor = SETOR[uso];
    if (!base || !setor || base.layers.length === 0) return baseId;
    const { id, nome, material } = PISOS[setor];
    if (!sim.materials[material]) return baseId;
    if (!sim.floorTypes[id]) {
      const floorType: FloorType = { ...base, id, name: nome, code: '', description: '', layers: base.layers.map((l, i) => (i === 0 ? { ...l, materialId: material } : l)) };
      const cmd: Command = { type: 'upsertFloorType', floorType };
      applyCommand(sim, cmd);
      commands.push(cmd);
    }
    return id;
  };
}

const horizontal = (t: Trecho): boolean => Math.abs(t.a.y - t.b.y) < 1e-6;

/** Pinta uma face de parede: `lado` é o lado do trecho em que está o cômodo (`entre[0]` = abaixo ou à esquerda). */
function pintar(sim: Project, commands: Command[], paredeId: string, t: Trecho, lado: 0 | 1, materialId: string): void {
  const parede = sim.elements[paredeId];
  if (parede?.kind !== 'wall' || !sim.materials[materialId]) return;
  // À esquerda de a→b fica o lado de cima nas deitadas e o da esquerda nas de pé; ali está a face externa.
  const aEsquerda = horizontal(t) ? lado === 1 : lado === 0;
  const cmd: Command = { type: 'setFacePaint', elementId: paredeId, entry: { face: aEsquerda !== (parede.flipped === true) ? 'sideExt' : 'sideInt', layer: 'all', materialId } };
  applyCommand(sim, cmd);
  commands.push(cmd);
}

/** Ponta de parede solta (boca de vão largo) com a tinta das faces: sem isso o tijolo do miolo fica à vista. */
export function pintarPontas(sim: Project, commands: Command[], geometria: GeometriaPavimento, paredePorTrecho: ReadonlyMap<string, string>): void {
  const paredes = geometria.trechos.filter((t) => t.tipo !== 'aberta');
  for (const t of paredes) {
    const paredeId = paredePorTrecho.get(t.chave);
    if (!paredeId || !sim.materials.mat_tinta) continue;
    for (const [q, face] of [[t.a, 'endA'], [t.b, 'endB']] as const) {
      const encontra = paredes.some((o) => o !== t && q.x >= Math.min(o.a.x, o.b.x) - 0.02 && q.x <= Math.max(o.a.x, o.b.x) + 0.02 && q.y >= Math.min(o.a.y, o.b.y) - 0.02 && q.y <= Math.max(o.a.y, o.b.y) + 0.02);
      if (encontra) continue;
      const cmd: Command = { type: 'setFacePaint', elementId: paredeId, entry: { face, layer: 'all', materialId: 'mat_tinta' } };
      applyCommand(sim, cmd);
      commands.push(cmd);
    }
  }
}

const REVESTIDOS: ReadonlySet<UsoAmbiente> = new Set(['banho', 'servico']);
/** Peça que dá a cor à parede em que encosta, e a cor. */
const PAREDE_DE_COR: Readonly<Record<string, string>> = {
  fam_painel_ripado_rack: 'mat_cinza_claro',
  fam_cama: 'mat_areia',
  fam_base_pia: 'mat_ceramica_revestimento',
  fam_base_cooktop: 'mat_ceramica_revestimento',
  fam_aparador: 'mat_areia',
  fam_mesa_escritorio_gavetas: 'mat_areia',
};

/** Paredes de dentro: molhados revestidos e a parede principal de cada cômodo com cor. */
export function pintarAmbientes(
  sim: Project,
  commands: Command[],
  pavimento: PavimentoPlano,
  geometria: GeometriaPavimento,
  paredePorTrecho: ReadonlyMap<string, string>,
  moveis: readonly Movel[],
): void {
  const comodoDe = new Map(pavimento.comodos.map((c) => [c.chave, c] as const));
  for (const t of geometria.trechos) {
    const paredeId = paredePorTrecho.get(t.chave);
    if (!paredeId) continue;
    for (const lado of [0, 1] as const) {
      const c = comodoDe.get(t.entre[lado]);
      if (!c || ehAberto(c.uso)) continue;
      if (REVESTIDOS.has(c.uso)) {
        pintar(sim, commands, paredeId, t, lado, 'mat_ceramica_revestimento');
        continue;
      }
      const cor = corDaParede(t, lado, c, moveis);
      if (cor) pintar(sim, commands, paredeId, t, lado, cor);
    }
  }
}

function corDaParede(t: Trecho, lado: 0 | 1, c: Comodo, moveis: readonly Movel[]): string | null {
  const h = horizontal(t);
  const fixo = h ? t.a.y : t.a.x;
  // O móvel de costas para o trecho olha para dentro do cômodo.
  const frente = h ? (lado === 1 ? 'N' : 'S') : lado === 1 ? 'L' : 'O';
  for (const m of moveis) {
    const cor = PAREDE_DE_COR[m.familia];
    if (!cor || m.ambiente !== c.chave || m.frente !== frente) continue;
    const r = caixaDoMovel(m);
    const costas = h ? (lado === 1 ? r.y0 : r.y1) : lado === 1 ? r.x0 : r.x1;
    if (Math.abs(costas - fixo) < 0.3) return cor;
  }
  return null;
}

/** Aparência da casa vista de fora: cor do corpo, material do pano de entrada e telha. */
export interface EstiloDaFachada {
  readonly corpo: string;
  readonly destaque: string;
  readonly telhado: string;
}

const ESTILOS: readonly EstiloDaFachada[] = [
  { corpo: 'mat_branco_gelo', destaque: 'mat_freijo', telhado: 'rt_ceramica' },
  { corpo: 'mat_areia', destaque: 'mat_pedra_fachada', telhado: 'rt_ceramica' },
  { corpo: 'mat_branco_gelo', destaque: 'mat_cinza_chumbo', telhado: 'rt_metalica' },
  { corpo: 'mat_cinza_claro', destaque: 'mat_tijolo_aparente', telhado: 'rt_ceramica' },
  { corpo: 'mat_areia', destaque: 'mat_azul_petroleo', telhado: 'rt_metalica' },
  { corpo: 'mat_branco_gelo', destaque: 'mat_terracota', telhado: 'rt_ceramica' },
];

/** Estilo tirado da própria planta: a mesma casa sai sempre igual, casas diferentes variam. */
export function estiloDaFachada(comodos: readonly Comodo[]): EstiloDaFachada {
  let h = 0;
  for (const c of comodos) for (const r of c.rets) h = (h * 31 + Math.round((r.x1 - r.x0) * 20) * 7 + Math.round((r.y1 - r.y0) * 20) + c.chave.length) % 100_003;
  return ESTILOS[h % ESTILOS.length]!;
}

/** Faces de fora das paredes externas na cor do corpo da casa. */
export function pintarFachada(sim: Project, commands: Command[], comodos: readonly Comodo[], geometria: GeometriaPavimento, paredePorTrecho: ReadonlyMap<string, string>, corpo: string): void {
  const usoDe = new Map<string, UsoAmbiente>(comodos.map((c) => [c.chave, c.uso]));
  for (const t of geometria.trechos) {
    const paredeId = paredePorTrecho.get(t.chave);
    if (t.tipo !== 'externa' || !paredeId) continue;
    const fora = ([0, 1] as const).find((k) => t.entre[k] === 'exterior' || ehAberto(usoDe.get(t.entre[k]) ?? 'sala'));
    if (fora !== undefined) pintar(sim, commands, paredeId, t, fora, corpo);
  }
}

/** Fachada da entrada: o pano da porta, na largura do cômodo de chegada e nos dois pavimentos, em madeira. */
export function destacarEntrada(
  sim: Project,
  commands: Command[],
  pavimentos: readonly { geometria: GeometriaPavimento; comodos: readonly Comodo[]; paredePorTrecho: ReadonlyMap<string, string> }[],
  destaque: string,
): void {
  const terreo = pavimentos[0];
  if (!terreo) return;
  const porta = terreo.geometria.portas.find((d) => d.tipo === 'entrada' && (d.destino === 'sala' || d.destino === 'hall'));
  const chegada = porta && terreo.comodos.find((c) => c.chave === porta.destino);
  if (!porta || !chegada) return;
  const h = horizontal(porta.trecho);
  const [linha, eixo] = h ? (['y', 'x'] as const) : (['x', 'y'] as const);
  const [de, ate] = h ? (['x0', 'x1'] as const) : (['y0', 'y1'] as const);
  const fixo = porta.trecho.a[linha];
  const centro = porta.trecho.a[eixo] + porta.posicao;
  // Só os panos do cômodo de chegada que estão na linha da porta.
  const tocam = chegada.rets.filter((r) => Math.min(Math.abs((h ? r.y0 : r.x0) - fixo), Math.abs((h ? r.y1 : r.x1) - fixo)) < 0.05);
  const doPano = tocam.filter((r) => centro > r[de] - 0.05 && centro < r[ate] + 0.05);
  if (doPano.length === 0) return;
  const inicio = Math.min(...doPano.map((r) => r[de]));
  const fim = Math.max(...doPano.map((r) => r[ate]));
  for (const pav of pavimentos) {
    const usoDe = new Map<string, UsoAmbiente>(pav.comodos.map((c) => [c.chave, c.uso]));
    for (const t of pav.geometria.trechos) {
      if (t.tipo !== 'externa' || horizontal(t) !== h || Math.abs(t.a[linha] - fixo) > 0.05) continue;
      const meio = (t.a[eixo] + t.b[eixo]) / 2;
      const paredeId = pav.paredePorTrecho.get(t.chave);
      if (!paredeId || meio < inicio || meio > fim) continue;
      const fora = ([0, 1] as const).find((k) => t.entre[k] === 'exterior' || ehAberto(usoDe.get(t.entre[k]) ?? 'sala'));
      if (fora !== undefined) pintar(sim, commands, paredeId, t, fora, destaque);
    }
  }
}
