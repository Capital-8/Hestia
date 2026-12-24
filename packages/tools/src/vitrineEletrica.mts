// Monta a instalação elétrica da casa-vitrine com os planejadores, comandos e a ferramenta de traçado do próprio programa.
// Repetível: parte sempre do modelo sem elétrica (o modelo é regerado na junção e o script roda de novo).
// Uso (da raiz do worktree): npx vite-node packages/tools/src/vitrineEletrica.mts -- <modelo.json> <saida.json>
import { readFileSync, writeFileSync } from 'node:fs';
import {
  CORES_CIRCUITO, familiaDaBiblioteca, isComponent, isWall, migrateProject, newId, planejarPlantaDaDisciplina, ProjectStore,
  type Command, type Component, type Id, type Project, type Wall,
} from '../../model/src/index.ts';
import * as E from '../../engine/src/index.ts';
import { gravarLigacoes } from './ligarQuadro.ts';
import { agruparCircuitos, ajustarBitolas, conferirVitrine, religarSoltos, removerEletrodutosVazios } from './vitrineEletricaAjustes.ts';

const [entrada, saida] = process.argv.slice(2).filter((a) => a !== '--' && !a.endsWith('.mts'));
if (!entrada || !saida) {
  console.error('uso: npx vite-node packages/tools/src/vitrineEletrica.mts -- <modelo.json> <saida.json>');
  process.exit(2);
}
const inicial = migrateProject(JSON.parse(readFileSync(entrada, 'utf8')));
if (Object.keys(inicial.circuitosEletricos ?? {}).length > 0) {
  console.error('o modelo já tem circuitos: parta do modelo sem instalação elétrica');
  process.exit(2);
}
const store = new ProjectStore(inicial);
const P = (): Project => store.project;
const avisos: string[] = [];
const exec = (c: Command): void => {
  try { store.exec(c); } catch (e) { avisos.push(`${c.type}: ${(e as Error).message}`); }
};
const componentes = (): Component[] => Object.values(P().elements).filter(isComponent);
const salasDoModelo = Object.values(P().elements).filter((e) => e.kind === 'room') as unknown as { levelId: Id; name: string; point: { x: number; y: number } }[];

type Ponto = { x: number; y: number };
interface Face { w: Wall; s: number; lado: 'esquerda' | 'direita'; L: number; d: number }

/** Parede ortogonal mais próxima na direção dada, com o lado voltado para o ponto. */
function raio(levelId: Id, p: Ponto, dir: readonly [number, number]): Face | null {
  let melhor: { w: Wall; d: number; s: number } | null = null;
  for (const w of Object.values(P().elements)) {
    if (!isWall(w) || w.levelId !== levelId) continue;
    const vert = Math.abs(w.a.x - w.b.x) < 1e-6;
    const hor = Math.abs(w.a.y - w.b.y) < 1e-6;
    if (dir[0] !== 0 && vert) {
      const d = (w.a.x - p.x) * dir[0];
      if (d > 0.05 && p.y >= Math.min(w.a.y, w.b.y) && p.y <= Math.max(w.a.y, w.b.y) && (!melhor || d < melhor.d)) melhor = { w, d, s: Math.abs(p.y - w.a.y) };
    }
    if (dir[1] !== 0 && hor) {
      const d = (w.a.y - p.y) * dir[1];
      if (d > 0.05 && p.x >= Math.min(w.a.x, w.b.x) && p.x <= Math.max(w.a.x, w.b.x) && (!melhor || d < melhor.d)) melhor = { w, d, s: Math.abs(p.x - w.a.x) };
    }
  }
  if (!melhor) return null;
  const { w, s, d } = melhor;
  const cruz = (w.b.x - w.a.x) * (p.y - w.a.y) - (w.b.y - w.a.y) * (p.x - w.a.x);
  return { w, s, d, lado: cruz > 0 ? 'esquerda' : 'direita', L: Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) };
}

const semVao = (w: Wall, s: number): boolean =>
  !Object.values(P().elements).some((o) => {
    if ((o.kind !== 'door' && o.kind !== 'window') || o.hostId !== w.id) return false;
    const tipos = P().openingTypes as unknown as Record<string, { width?: number }> | undefined;
    const largura = (o as { width?: number }).width ?? tipos?.[o.typeId]?.width ?? 1;
    return Math.abs(o.offset - s) < largura / 2 + 0.15;
  });

/** Folga em planta até o quadro e até outro ponto de parede: símbolo sobre símbolo não se lê. */
const FOLGA_QUADRO_M = 1;
const FOLGA_PONTO_M = 0.6;

function semPontoPerto(levelId: Id, w: Wall, s: number): boolean {
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const x = w.a.x + ((w.b.x - w.a.x) * s) / L;
  const y = w.a.y + ((w.b.y - w.a.y) * s) / L;
  return !componentes().some((c) => {
    if (c.levelId !== levelId || !/^(fam_interruptor|fam_tomada|fam_ponto_tv|fam_quadro|fam_luz_arandela)/.test(c.familyId)) return false;
    return Math.hypot(c.x - x, c.y - y) < (c.familyId.startsWith('fam_quadro') ? FOLGA_QUADRO_M : FOLGA_PONTO_M);
  });
}

function posLivre(levelId: Id, h: Face, desloc: number): number | null {
  for (const d of [desloc, -desloc, desloc + 0.6, -desloc - 0.6, 1.4, -1.4, 0, desloc + 1.2, -desloc - 1.2, 2.2, -2.2]) {
    const s = h.s + d;
    if (s > 0.3 && s < h.L - 0.3 && semVao(h.w, s) && semPontoPerto(levelId, h.w, s)) return s;
  }
  return null;
}

const DIRECOES: readonly (readonly [number, number])[] = [[-1, 0], [0, -1], [1, 0], [0, 1]];

function ponto(levelId: Id, h: Face, s: number, familiaId: string, extra: Record<string, unknown> = {}): Id | null {
  const plano = E.planejarPontoNaParede(P(), { paredeId: h.w.id, posicaoAoLongo: s, nivelId: levelId, lado: h.lado, familiaId, agrupar: false, ...extra });
  if (!plano.ok) {
    avisos.push(`${familiaId}: ${plano.motivo}`);
    return null;
  }
  for (const c of E.comandosDoPlano(plano)) exec(c);
  return plano.dispositivoId ?? null;
}

/** Tenta as paredes em volta do ponto, na ordem dada, e põe o dispositivo na primeira posição livre. */
function naParede(levelId: Id, p: Ponto, desloc: number, familiaId: string, extra: Record<string, unknown> = {}, direcoes = DIRECOES, alcance = 12): Id | null {
  for (const dir of direcoes) {
    const h = raio(levelId, p, dir);
    if (!h || h.d > alcance) continue;
    const s = posLivre(levelId, h, desloc);
    if (s === null) continue;
    const id = ponto(levelId, h, s, familiaId, extra);
    if (id) return id;
  }
  return null;
}

// Quadros
const niveis = [...new Set(salasDoModelo.map((r) => r.levelId))].sort();
const quadros = new Map<Id, Id>();
for (const [i, nomeSala] of ['Lavanderia', 'Circulação íntima'].entries()) {
  const levelId = niveis[i]!;
  const sala = salasDoModelo.find((r) => r.levelId === levelId && r.name === nomeSala)!;
  for (const dir of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
    const h = raio(levelId, sala.point, dir);
    const s = h && posLivre(levelId, h, 0.3);
    if (!h || s === null) continue;
    const plano = E.planejarQuadroNaParede(P(), { paredeId: h.w.id, posicaoAoLongo: s, nivelId: levelId, lado: h.lado, posicoes: 24 });
    if (!plano.ok) continue;
    for (const c of E.comandosDoQuadro(plano)) exec(c);
    quadros.set(levelId, plano.quadroId!);
    break;
  }
}

let numero = 0;
function novoCircuito(levelId: Id, tipo: 'iluminacao' | 'tomadas_uso_geral' | 'tomadas_uso_especifico', pontos: [Id, number][], tensao = 127): void {
  if (pontos.length === 0) return;
  numero++;
  const id = `cir${String(numero).padStart(2, '0')}`;
  exec({ type: 'addCircuitoEletrico', circuito: { id, nome: `C${numero}`, tipo, quadroId: quadros.get(levelId)!, tensao, pontos: [], cor: CORES_CIRCUITO[(numero - 1) % CORES_CIRCUITO.length]! } });
  for (const [componenteId, potenciaVA] of pontos) exec({ type: 'assignPontoCircuito', circuitoId: id, ponto: { componenteId, potenciaVA } });
}

const MAX_LUMINARIAS_DO_CIRCUITO = 12;

for (const levelId of niveis) {
  const salas = salasDoModelo.filter((r) => r.levelId === levelId);
  const resolvidas = E.resolveRooms(P(), levelId);
  // TODAS as luminárias do pavimento, agrupadas pelo ambiente que as contém; as de varanda formam grupo próprio.
  const grupos = new Map<string, Component[]>();
  for (const c of componentes().filter((c) => c.levelId === levelId && c.familyId.startsWith('fam_luz_'))) {
    const nome = E.ambienteDoComponente(P(), c, resolvidas) ?? '';
    grupos.set(nome, [...(grupos.get(nome) ?? []), c]);
  }
  const semLuz = salas.filter((r) => !grupos.has(r.name));
  for (const r of semLuz) {
    if (!P().componentFamilies?.fam_luz_plafon) exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_luz_plafon')!) });
    const id = newId('cm');
    exec({ type: 'addComponent', component: { id, kind: 'component', familyId: 'fam_luz_plafon', typeId: null, levelId, x: r.point.x, y: r.point.y, z: 2.7, rotation: 0, mirrored: false, mark: '' } });
    grupos.set(r.name, [P().elements[id] as Component]);
  }
  // Um grupo por ambiente: o mesmo interruptor não comanda luminárias de dois circuitos.
  const iluminacao: [Id, number][][] = [];
  for (const [nome, luzes] of [...grupos].sort((a, b) => a[0].localeCompare(b[0]))) {
    // Luminárias de teto antes das de parede: a arandela entra pela caixa do teto do próprio ambiente.
    luzes.sort((a, b) => Number(/arandela/.test(a.familyId)) - Number(/arandela/.test(b.familyId)));
    for (const l of luzes) {
      try {
        const caixa = E.planejarCaixaDeTeto(P(), P().elements[l.id] as Component);
        if (caixa) for (const c of caixa.comandos) exec(c);
      } catch (e) { avisos.push(`caixa de teto ${l.familyId}: ${(e as Error).message}`); }
    }
    iluminacao.push(luzes.map((l): [Id, number] => [l.id, 100]));
    const sala = salas.find((r) => r.name === nome);
    const centro = sala?.point ?? { x: luzes.reduce((s, l) => s + l.x, 0) / luzes.length, y: luzes.reduce((s, l) => s + l.y, 0) / luzes.length };
    const chave = naParede(levelId, centro, 0.5, 'fam_interruptor_simples');
    if (!chave) {
      avisos.push(`sem interruptor: ${levelId} ${nome || 'área externa'}`);
      continue;
    }
    const r = E.planejarLigarLuminarias(P(), chave, luzes.map((l) => l.id));
    if (r.ok) for (const c of r.comandos) exec(c);
    else avisos.push(`comando ${nome}: ${r.motivo}`);
  }

  const gerais: [Id, number][] = [];
  const molhadas: [Id, number][] = [];
  const especificas: [Id, number][] = [];
  for (const sala of salas) {
    const molhado = /Banho|Cozinha|Lavanderia|Lavabo/.test(sala.name);
    const maximo = /Banho|Lavabo|Closet|Circula|Antec/.test(sala.name) ? 1 : 3;
    let n = 0;
    for (const dir of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      if (n >= maximo) break;
      const id = naParede(levelId, sala.point, -0.7, n === 1 && !molhado ? 'fam_tomada_dupla' : 'fam_tomada_2p_t', molhado ? { nivelAltura: 'media' } : {}, [dir], 6);
      if (!id) continue;
      n++;
      (molhado ? molhadas : gerais).push([id, molhado ? 600 : 100]);
    }
    if (/Banho|Lavanderia|Cozinha|Suíte máster/.test(sala.name)) {
      const id = naParede(levelId, sala.point, 0.9, 'fam_tomada_especifica', {}, [[0, 1], [1, 0], [-1, 0], [0, -1]]);
      if (id) especificas.push([id, /Banho/.test(sala.name) ? 5500 : 1500]);
    }
    if (/Estar|Suíte \d|máster$|íntima$/.test(sala.name)) naParede(levelId, sala.point, 0.2, 'fam_ponto_tv', {}, [[0, -1], [0, 1]]);
  }
  // Cada ambiente inteiro no primeiro circuito com lugar.
  const deLuz: [Id, number][][] = [];
  for (const doAmbiente of iluminacao) {
    const com = deLuz.find((c) => c.length + doAmbiente.length <= MAX_LUMINARIAS_DO_CIRCUITO);
    if (com) com.push(...doAmbiente);
    else deLuz.push([...doAmbiente]);
  }
  for (const pontos of deLuz) novoCircuito(levelId, 'iluminacao', pontos);
  for (let i = 0; i < gerais.length; i += 9) novoCircuito(levelId, 'tomadas_uso_geral', gerais.slice(i, i + 9));
  for (let i = 0; i < molhadas.length; i += 5) novoCircuito(levelId, 'tomadas_uso_geral', molhadas.slice(i, i + 5));
  for (const p of especificas) novoCircuito(levelId, 'tomadas_uso_especifico', [p], 220);
}

// Eletrodutos: a ferramenta do programa liga pontos e interruptores ao quadro.
// Os circuitos que não cabem juntos num eletroduto saem do quadro em eletrodutos paralelos.
const grupos = agruparCircuitos(P());
console.log('eletrodutos por grupo:', JSON.stringify([...grupos]));
const planos = E.planejarLigacaoDeTodos(P(), { grupoDoCircuito: (id) => grupos.get(id) ?? '' });
const gravacao = gravarLigacoes(store, niveis[0]!, planos);
const gravar = (): void => writeFileSync(saida, JSON.stringify(P(), (_k, v) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v)));
// Grava antes do ajuste de bitolas: o traçado é a parte demorada.
gravar();
// Uma planta elétrica por pavimento: é dela que as folhas são geradas.
for (const levelId of niveis) {
  const planta = planejarPlantaDaDisciplina(P(), levelId, 'eletrico');
  for (const c of planta?.antes ?? []) exec(c);
  for (const plan of planta?.novas ?? []) exec({ type: 'addPlanView', plan });
}
const reposicionados = religarSoltos(store, niveis[0]!, grupos);
const pecasVaziasRemovidas = removerEletrodutosVazios(store);
const bitolas = ajustarBitolas(store);

const fiacao = E.fiacaoDoProjeto(P());
console.log(JSON.stringify({
  luminarias: componentes().filter((c) => c.familyId.startsWith('fam_luz_')).length,
  luminariasEmCircuito: Object.values(P().circuitosEletricos ?? {}).filter((c) => c.tipo === 'iluminacao').reduce((s, c) => s + c.pontos.length, 0),
  circuitos: numero,
  trechosGravados: gravacao.gravados,
  rotasRecusadas: gravacao.recusados.map((r) => r.motivo),
  pontosSemLigacao: planos.flatMap((p) => p.semLigacao.map((s) => `${s.componenteId} ${s.motivo}`)),
  interruptoresSemLigacao: E.interruptoresSemLigacao(P()).map((a) => a.elementId),
  semCaminho: fiacao.semCaminho.length,
  reposicionados,
  pecasVaziasRemovidas,
  bitolas,
  avisos,
}, null, 1));
gravar();
const problemas = conferirVitrine(P());
if (problemas.length > 0) {
  console.error('A vitrine não passou na conferência:\n' + problemas.join('\n'));
  process.exit(1);
}
