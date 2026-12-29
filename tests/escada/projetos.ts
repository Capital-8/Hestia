/**
 * Projetos de escada criados pelo mesmo caminho do usuário (ferramentas de escada, viga e laje, comandos de nível),
 * salvos e reabertos. Servem aos testes que conferem o corte contra o modelo.
 */
import { ProjectStore, createEmptyProject, lancesDaEscada, migrateProject, projetoComRampas, serializeProject, stairBaseZ, stairTopZ, type Id, type LanceEscada, type Project, type Stair } from '@hestia/model';
import { clickAt, makeEnv, tool } from '../../packages/tools/src/testEnv.ts';
import type { Tool } from '../../packages/tools/src/types.ts';

type Ponto = [number, number];

export interface Obra {
  store: ProjectStore;
  stairId: Id;
}

const novo = (): ProjectStore => new ProjectStore(createEmptyProject());
const escadaDe = (store: ProjectStore): Stair => Object.values(store.project.elements).find((e) => e.kind === 'stair') as Stair;

/** Ferramenta Escada (reta, L, U ou livre): cliques do trajeto, como na tela. */
export function escadaPelaFerramenta(forma: 'straight' | 'lshape' | 'ushape' | 'free' | 'winder' | 'spiral', cliques: Ponto[], opcoes: { largura?: number; giro?: 'left' | 'right'; store?: ProjectStore } = {}): Obra {
  const store = opcoes.store ?? novo();
  const ctx = makeEnv(store);
  ctx.options.stairRun = { shape: forma, width: opcoes.largura ?? 1.2, turn: opcoes.giro ?? 'left' };
  ctx.options.stair = { topLevelId: 'lv_1' };
  const t = tool('stairrun', ctx.env);
  for (const [x, y] of cliques) clickAt(t, x, y);
  if (forma === 'free') t.confirm();
  return { store, stairId: escadaDe(store).id };
}

/** O elemento que os comandos acabaram de criar. */
const novoDe = (store: ProjectStore, antes: Set<Id>): Id => Object.keys(store.project.elements).find((id) => !antes.has(id))!;

/** Viga de concreto 15x50; a de 15x40 é rasa para o lance de 20 e fica num caso só. */
export const VIGA = { largura: 0.15, altura: 0.5 };

/**
 * Ferramenta Viga no nível dado (topo da viga no nível). O eixo é depois acertado por comando: o encaixe do cursor move
 * o clique alguns centímetros e a face da viga precisa cair exatamente no espelho.
 */
export function viga(o: Obra, levelId: Id, a: Ponto, b: Ponto, altura = VIGA.altura): void {
  const antes = new Set(Object.keys(o.store.project.elements));
  const ctx = makeEnv(o.store, { levelId });
  const t = tool('beam', ctx.env);
  clickAt(t, a[0], a[1]);
  clickAt(t, b[0], b[1]);
  t.cancel();
  const id = novoDe(o.store, antes);
  const base = o.store.project.beamTypes!['bt_conc_15x40']!;
  const typeId = altura === 0.4 ? base.id : `bt_conc_15x${Math.round(altura * 100)}`;
  if (typeId !== base.id) o.store.exec({ type: 'upsertBeamType', beamType: { ...base, id: typeId, name: `Viga 15x${Math.round(altura * 100)}`, width: VIGA.largura, depth: altura } });
  o.store.exec({ type: 'updateElements', ids: [id], patch: { typeId, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } } });
}

/** Ferramenta Laje: retângulo no nível dado. */
export function lajePorCantos(o: Obra, levelId: Id, cantos: Ponto[]): void {
  const antes = new Set(Object.keys(o.store.project.elements));
  const ctx = makeEnv(o.store, { levelId });
  const t = tool('slab', ctx.env);
  for (const [x, y] of [...cantos, cantos[0]!]) clickAt(t, x, y);
  t.confirm();
  o.store.exec({ type: 'updateElements', ids: [novoDe(o.store, antes)], patch: { boundary: cantos.map(([x, y]) => ({ x, y })) } });
}

/** Salva como o programa salva e reabre pelo mesmo caminho da abertura de arquivo. */
export const salvarEReabrir = (p: Project): { texto: string; projeto: Project } => {
  const texto = serializeProject(p);
  return { texto, projeto: migrateProject(JSON.parse(texto)) };
};

/**
 * Ferramenta Escada por croqui: reta com patamar no meio (limites, espelhos, patamar em laço, segundo lance), que a
 * forma "reta" não cria sozinha.
 */
export function retaComPatamar(opcoes: { piso?: number; n1?: number; n2?: number; patamar?: number; largura?: number; store?: ProjectStore } = {}): Obra {
  const { piso = 0.28, n1 = 9, n2 = 8, patamar = 1.2, largura = 1.2 } = opcoes;
  const store = opcoes.store ?? novo();
  const ctx = makeEnv(store);
  ctx.options.stair = { topLevelId: 'lv_1' };
  const t = tool('stair', ctx.env) as Tool & { setSubmode: (m: string) => void };
  const h = largura / 2;
  const lance = (x0: number, n: number): void => {
    const x1 = x0 + (n - 1) * piso;
    for (const y of [h, -h]) {
      clickAt(t, x0, y);
      clickAt(t, x1, y);
      t.confirm();
    }
    t.setSubmode('espelhos');
    for (let i = 0; i < n; i++) {
      clickAt(t, x0 + i * piso, -h - 0.3);
      clickAt(t, x0 + i * piso, h + 0.3);
    }
  };
  lance(0, n1);
  const a = (n1 - 1) * piso;
  t.setSubmode('patamar');
  for (const [x, y] of [[a, h], [a + patamar, h], [a + patamar, -h], [a, -h], [a, h]] as Ponto[]) clickAt(t, x, y);
  t.confirm();
  t.setSubmode('limites');
  lance(a + patamar, n2);
  t.setSubmode('concluir');
  return { store, stairId: escadaDe(store).id };
}

export interface Apoios {
  laje?: boolean;
  viga?: boolean;
  alturaViga?: number;
}

/**
 * Lajes e vigas nas duas pontas, pela posição real da escada criada: a face da viga coincide com o primeiro ou o último
 * espelho, a viga fica toda do lado do piso e a laje encosta na outra face.
 */
export function apoios(o: Obra, saida: Apoios, chegada: Apoios): Obra {
  // A rampa reta é lida como a escada virtual dela.
  const p = projetoComRampas(o.store.project);
  const s = p.elements[o.stairId] as Stair;
  const lances = lancesDaEscada(s, p.stairTypes[s.typeId]!, stairBaseZ(p, s), stairTopZ(p, s));
  const pontas: [LanceEscada, number, -1 | 1, Id, Apoios][] = [
    [lances[0]!, 0, -1, 'lv_0', saida],
    [lances[lances.length - 1]!, lances[lances.length - 1]!.L, 1, 'lv_1', chegada],
  ];
  for (const [l, s0, sentido, nivel, tem] of pontas) {
    const em = (ds: number, f: number): Ponto => {
      const q = l.ponto(s0 + sentido * ds, f);
      return [q.x, q.y];
    };
    if (tem.viga) viga(o, nivel, em(VIGA.largura / 2, -0.3), em(VIGA.largura / 2, 1.3), tem.alturaViga);
    const de = tem.viga ? VIGA.largura : 0;
    if (tem.laje) lajePorCantos(o, nivel, [em(de, -0.3), em(1.5, -0.3), em(1.5, 1.3), em(de, 1.3)]);
  }
  return o;
}
