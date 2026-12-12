import { caixaLocalDoComponente, sistemasDoComponente } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import {
  componentesDoGrupo,
  familiaDoComponente,
  isComponent,
  newId,
  normalizarAngulo,
  planejarTrocaDeFace,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import { tipoDaFamiliaDeTubo } from '@hestia/engine';
import {
  agruparSelecao,
  aplicarReaplicarTipo,
  aplicarRemoverPecaEmLinha,
  aplicarTrocaDePeca,
  desagruparSelecao,
  extremosDoTubo,
  ligarTodasAsPortas,
  opcoesDeTrocaComum,
  podeRemoverPecaEmLinha,
  type ToolEnv,
} from '@hestia/tools';
import type { ContextMenuCtx, MenuEntry, MenuLang } from '../editor/contextMenu.ts';
import { componentesDaSelecao } from './componentPropAcoes.ts';
import { t, useI18n } from '../editor/i18n.ts';
import { podeCriarTuboAqui } from '../editor/tuboAqui.ts';

/*
 * Entradas de COMPONENTE no menu de contexto da planta e do 3D, no mesmo espírito de `perimeter/perimeterEditavel.ts`:
 * `comComponente` (função pura) acrescenta o grupo quando a seleção é só de componentes e `executarComandoDeComponente`
 * aplica o comando escolhido em UMA transação — um passo de desfazer por comando.
 */

/** Passo de rotação dos itens "Girar" (90°). */
const PASSO = Math.PI / 2;

/** Prefixo comum dos ids tratados por este arquivo. */
export const PREFIXO_COMPONENTE = 'comp:';

const ID_GIRAR = `${PREFIXO_COMPONENTE}rot90`;
const ID_GIRAR_MENOS = `${PREFIXO_COMPONENTE}rotm90`;
const ID_ESPELHAR = `${PREFIXO_COMPONENTE}mirror`;
const ID_DUPLICAR = `${PREFIXO_COMPONENTE}dup`;
const ID_TIPO = `${PREFIXO_COMPONENTE}tipo`;
const ID_TIPO_FILHO = `${ID_TIPO}:`;
const ID_AGRUPAR = `${PREFIXO_COMPONENTE}group`;
const ID_DESAGRUPAR = `${PREFIXO_COMPONENTE}ungroup`;
/** 'Criar tubo a partir daqui' (ficha F5): quem executa é `useCanvasContextMenu.ts`, que tem a ferramenta e o ponto do clique. */
export const ID_TUBO_AQUI = `${PREFIXO_COMPONENTE}tuboaqui`;
/** 'Ligar todas as portas' (auditoria P2-1): liga as portas abertas da seleção, inclusive mista. */
export const ID_LIGAR_TODAS = `${PREFIXO_COMPONENTE}ligarTodas`;
export const ID_PECA = `${PREFIXO_COMPONENTE}peca`;
export const ID_PECA_FILHO = `${ID_PECA}:`;
export const ID_REAPLICAR_TIPO = `${PREFIXO_COMPONENTE}reaplicar`;
export const ID_REMOVER_PECA_LINHA = `${PREFIXO_COMPONENTE}removerPecaLinha`;
export const FAMILIA_CAIXA_PASSAGEM = 'fam_caixa_passagem';
export const ID_CAIXA_PASSAGEM_AQUI = `${PREFIXO_COMPONENTE}caixaPassagemAqui`;
/** 'Trocar de face' da peça hospedada em parede/laje/forro (0.2.9). */
export const ID_TROCAR_FACE = `${PREFIXO_COMPONENTE}trocarFace`;
/** "Editar sistema": isolado, com o id do sistema depois dos dois pontos quando a peça está em mais de um. */
export const ID_EDITAR_SISTEMA = `${PREFIXO_COMPONENTE}editarSistema`;

/** Textos PT-BR e EN, no padrão de `editor/contextMenu.ts`. */
const TEXTOS = {
  girar: 'mov_menu_girar',
  girarMenos: 'mov_menu_girar_menos',
  espelhar: 'mov_menu_espelhar',
  duplicar: 'mov_menu_duplicar',
  tipo: 'mov_tipo',
  tipoSemFamilia: 'mov_menu_tipo_sem_familia',
  agrupar: 'mov_agrupar',
  agruparMotivo: 'mov_menu_agrupar_motivo',
  desagrupar: 'mov_desagrupar',
  desagruparMotivo: 'mov_menu_desagrupar_motivo',
  tuboAqui: 'tubo_aqui_menu',
  eletrodutoAqui: 'tubo_aqui_menu_eletroduto',
  ligarTodas: 'm13_ligar_todas',
  trocarPor: 'm11_trocar_por',
  semPecas: 'm11_sem_opcoes',
  refazRamal: 'm11_refaz_ramal',
  reaplicarTipo: 'm11_reaplicar_tipo',
  removerPecaLinha: 'm15_remover_peca_linha',
  caixaPassagemAqui: 'm55_inserir_caixa_passagem',
  trocarFace: 's_hosped_trocar_face',
  editarSistema: 'sis_modo_entrar',
} as const;

type Chave = keyof typeof TEXTOS;

/** Devolve a função de rótulo no idioma pedido. */
function rotulos(lang: MenuLang): (k: Chave) => string {
  return (k: Chave): string => t(lang, TEXTOS[k]);
}

/** A seleção é inteira de componentes (e tem ao menos um)? */
function soComponentes(ctx: ContextMenuCtx, componentes: readonly Component[]): boolean {
  return componentes.length > 0 && ctx.selectionKinds.length === componentes.length
    && ctx.selectionKinds.every((k) => k === 'component');
}

/** Família comum a todos os selecionados; `null` com famílias diferentes ou ausentes. */
function familiaComum(componentes: readonly Component[], familias: Project['componentFamilies']): Familia | null {
  if (!familias) return null;
  const primeira = familiaDoComponente({ componentFamilies: familias }, componentes[0]!);
  if (!primeira) return null;
  return componentes.every((c) => familiaDoComponente({ componentFamilies: familias }, c)?.id === primeira.id) ? primeira : null;
}

/** `typeId` comum (ou `null` quando todos são o padrão da família); a constante `MISTO` quando diferem. */
const MISTO = Symbol('tipos diferentes');
function tipoComum(componentes: readonly Component[]): Id | null | typeof MISTO {
  const primeiro = componentes[0]!.typeId;
  return componentes.every((c) => c.typeId === primeiro) ? primeiro : MISTO;
}

/** "Tipo ▸" com uma entrada por tipo da família, marcando o atual; desabilitado sem família comum. */
function entradaTipo(componentes: readonly Component[], familias: Project['componentFamilies'], T: (k: Chave) => string): MenuEntry {
  const familia = familiaComum(componentes, familias);
  if (!familia || familia.tipos.length === 0) {
    return { id: ID_TIPO, label: T('tipo'), disabled: true, hint: T('tipoSemFamilia'), children: [] };
  }
  const atual = tipoComum(componentes);
  return {
    id: ID_TIPO,
    label: T('tipo'),
    children: familia.tipos.map((t) => ({ id: `${ID_TIPO_FILHO}${t.id}`, label: t.nome, checked: atual !== MISTO && atual === t.id })),
  };
}

/** "Agrupar": dois ou mais componentes soltos. */
function entradaAgrupar(componentes: readonly Component[], T: (k: Chave) => string): MenuEntry {
  const pode = componentes.length >= 2 && componentes.every((c) => c.groupId === undefined);
  return { id: ID_AGRUPAR, label: T('agrupar'), disabled: !pode, hint: pode ? undefined : T('agruparMotivo') };
}

/** "Desagrupar": ao menos um componente que esteja em conjunto. */
function entradaDesagrupar(componentes: readonly Component[], T: (k: Chave) => string): MenuEntry {
  const pode = componentes.some((c) => c.groupId !== undefined);
  return { id: ID_DESAGRUPAR, label: T('desagrupar'), disabled: !pode, hint: pode ? undefined : T('desagruparMotivo') };
}

function entradaTrocarPeca(
  componentes: readonly Component[],
  projeto: Project | undefined,
  T: (k: Chave) => string,
): MenuEntry | null {
  if (!projeto) return null;
  const opcoes = opcoesDeTrocaComum(projeto, componentes.map((c) => c.id));
  if (opcoes.length === 0) return null;
  return {
    id: ID_PECA,
    label: T('trocarPor'),
    children: opcoes.map((o) => ({
      id: `${ID_PECA_FILHO}${o.familyId}`,
      label: o.recusa === 'refazer_ramal' ? `${o.nome} (${T('refazRamal')})` : o.nome,
    })),
  };
}

/** "Editar sistema": a peça está em ao menos um sistema; com mais de um, um submenu com o nome de cada. */
function entradaEditarSistema(c0: Component | null, projeto: Project | undefined, T: (k: Chave) => string): MenuEntry | null {
  if (!c0 || !projeto) return null;
  const sistemas = sistemasDoComponente(projeto, c0);
  if (sistemas.length === 0) return null;
  if (sistemas.length === 1) return { id: ID_EDITAR_SISTEMA, label: T('editarSistema'), separatorBefore: true };
  return {
    id: ID_EDITAR_SISTEMA,
    label: T('editarSistema'),
    separatorBefore: true,
    children: sistemas.map((s) => ({ id: `${ID_EDITAR_SISTEMA}:${s.id}`, label: s.nome })),
  };
}

/**
 * Acrescenta o grupo de entradas de componente (girar, espelhar, duplicar, tipo e agrupar/desagrupar) antes de
 * "Excluir", separado por linha. Sem seleção de componentes, devolve `entradas` sem cópia.
 */
export function comComponente(
  entradas: MenuEntry[],
  ctx: ContextMenuCtx,
  lang: MenuLang,
  componentes: readonly Component[],
  familias: Project['componentFamilies'],
  projeto?: Project,
): MenuEntry[] {
  if (!soComponentes(ctx, componentes)) return entradas;
  const T = rotulos(lang);
  const c0 = componentes.length === 1 ? componentes[0]! : null;
  const tubo = c0 ? podeCriarTuboAqui(familias, c0) : null;
  const ehEletroduto = Boolean(c0 && familias?.[c0.familyId]?.categoria === 'eletroduto' && projeto && extremosDoTubo(projeto, c0) !== null);
  const pecas = entradaTrocarPeca(componentes, projeto, T);
  const podeRemoverLinha = Boolean(projeto && c0 && podeRemoverPecaEmLinha(projeto, c0.id));
  const ehRede = Boolean(c0 && (tipoDaFamiliaDeTubo(c0.familyId) !== undefined || pecas !== null));
  const temPortas = componentes.some((c) => (familias?.[c.familyId]?.ligacoes?.length ?? 0) > 0);
  const trocaFace = projeto && c0 ? planejarTrocaDeFace(projeto, c0.id) : null;
  const editarSistema = entradaEditarSistema(c0, projeto, T);
  const grupo: MenuEntry[] = [
    ...(temPortas ? [{ id: ID_LIGAR_TODAS, label: T('ligarTodas'), separatorBefore: true }] : []),
    ...(tubo ? [{ id: ID_TUBO_AQUI, label: T(tubo === 'eletroduto' ? 'eletrodutoAqui' : 'tuboAqui'), ...(temPortas ? {} : { separatorBefore: true }) }] : []),
    ...(ehEletroduto ? [{ id: ID_CAIXA_PASSAGEM_AQUI, label: T('caixaPassagemAqui'), ...(!tubo ? { separatorBefore: true } : {}) }] : []),
    ...(pecas ? [pecas] : []),
    ...(podeRemoverLinha ? [{ id: ID_REMOVER_PECA_LINHA, label: T('removerPecaLinha') }] : []),
    ...(ehRede ? [{ id: ID_REAPLICAR_TIPO, label: T('reaplicarTipo') }] : []),
    ...(trocaFace?.ok ? [{ id: ID_TROCAR_FACE, label: T('trocarFace'), separatorBefore: true }] : []),
    ...(editarSistema ? [editarSistema] : []),
    { id: ID_GIRAR, label: T('girar'), separatorBefore: true },
    { id: ID_GIRAR_MENOS, label: T('girarMenos') },
    { id: ID_ESPELHAR, label: T('espelhar') },
    { id: ID_DUPLICAR, label: T('duplicar') },
    entradaTipo(componentes, familias, T),
    entradaAgrupar(componentes, T),
    entradaDesagrupar(componentes, T),
  ];
  const idx = entradas.findIndex((e) => e.id === 'delete');
  if (idx < 0) return [...entradas, ...grupo];
  return [...entradas.slice(0, idx), ...grupo, ...entradas.slice(idx)];
}

/** Centro do conjunto: média dos pontos de inserção dos membros (conjunto de um membro gira no próprio ponto). */
function centroDoConjunto(p: Project, id: Id): Vec2 {
  const membros = componentesDoGrupo(p, id);
  if (membros.length === 0) return { x: 0, y: 0 };
  const soma = membros.reduce((a, c) => ({ x: a.x + c.x, y: a.y + c.y }), { x: 0, y: 0 });
  return { x: soma.x / membros.length, y: soma.y / membros.length };
}

/**
 * ±90°: cada componente solto gira em torno do próprio ponto de inserção (só muda `rotation`); quem está em conjunto
 * gira o conjunto inteiro em torno do centro dele, levando os membros e a linha junto.
 */
function girar(componentes: readonly Component[], env: ToolEnv, angulo: number): void {
  env.transaction('mov_undo_girar_varios', () => {
    const grupos = new Set<Id>();
    for (const c of componentes) {
      if (c.groupId !== undefined && env.project().componentGroups?.[c.groupId]) grupos.add(c.groupId);
      else env.exec({ type: 'updateComponent', id: c.id, patch: { rotation: normalizarAngulo(c.rotation + angulo) } });
    }
    for (const id of grupos) env.exec({ type: 'rotateComponentGroup', id, centro: centroDoConjunto(env.project(), id), angulo });
  });
}

/** Espelhar do menu: inverte `mirrored` de cada selecionado (não é o comando de espelho geométrico, que também move). */
function espelhar(componentes: readonly Component[], env: ToolEnv): void {
  env.transaction('mov_undo_espelhar_varios', () => {
    for (const c of componentes) env.exec({ type: 'updateComponent', id: c.id, patch: { mirrored: !c.mirrored } });
  });
}

/** Largura (m) da caixa local do componente; zero quando a família não resolve peças. */
function larguraLocal(p: Project, c: Component): number {
  const caixa = caixaLocalDoComponente(p, c);
  return caixa ? caixa.max[0]! - caixa.min[0]! : 0;
}

/** Cópia de cada selecionado ao lado: deslocada pela largura no eixo x local (girado pela rotação), solta, sem marca e selecionada. */
function duplicarAoLado(componentes: readonly Component[], env: ToolEnv): void {
  const novos: Id[] = [];
  env.transaction('mov_undo_duplicar', () => {
    for (const c of componentes) {
      const d = larguraLocal(env.project(), c);
      const copia: Omit<Component, 'order'> = {
        id: newId('cm'),
        kind: 'component',
        familyId: c.familyId,
        typeId: c.typeId,
        levelId: c.levelId,
        x: c.x + d * Math.cos(c.rotation),
        y: c.y + d * Math.sin(c.rotation),
        z: c.z,
        rotation: c.rotation,
        mirrored: c.mirrored,
        values: c.values === undefined ? undefined : { ...c.values },
        mark: '',
      };
      env.exec({ type: 'addComponent', component: copia });
      novos.push(copia.id);
    }
  });
  if (novos.length > 0) env.setSelection(novos);
}

/** Aplica o tipo da família a cada selecionado cuja família o tem; os demais ficam como estão. */
function trocarTipo(componentes: readonly Component[], typeId: Id, env: ToolEnv): void {
  env.transaction('mov_undo_tipo', () => {
    for (const c of componentes) {
      const familia = familiaDoComponente(env.project(), c);
      if (!familia?.tipos.some((t) => t.id === typeId)) continue;
      env.exec({ type: 'updateComponent', id: c.id, patch: { typeId } });
    }
  });
}

/** Executa o comando `comp:*` escolhido no menu. Ids de fora deste arquivo são ignorados. */
export function executarComandoDeComponente(id: string, env: ToolEnv): void {
  if (!id.startsWith(PREFIXO_COMPONENTE)) return;
  if (id === ID_AGRUPAR) { agruparSelecao(env); return; }
  if (id === ID_DESAGRUPAR) { desagruparSelecao(env); return; }
  const componentes = componentesDaSelecao(env.project(), env.selection());
  if (componentes.length === 0) return;
  if (id === ID_LIGAR_TODAS) {
    const r = ligarTodasAsPortas(env, { ids: componentes.map((c) => c.id), nivelId: env.levelId() });
    env.say(t(useI18n.getState().lang, 'm13_resumo_status', { ok: r.ligadas, pend: r.pendentes }));
  } else if (id === ID_GIRAR) girar(componentes, env, PASSO);
  else if (id === ID_GIRAR_MENOS) girar(componentes, env, -PASSO);
  else if (id === ID_ESPELHAR) espelhar(componentes, env);
  else if (id === ID_DUPLICAR) duplicarAoLado(componentes, env);
  else if (id.startsWith(ID_TIPO_FILHO)) trocarTipo(componentes, id.slice(ID_TIPO_FILHO.length), env);
  else if (id.startsWith(ID_PECA_FILHO)) {
    const r = aplicarTrocaDePeca(env, componentes.map((c) => c.id), id.slice(ID_PECA_FILHO.length));
    env.say(r.ok ? `${r.trocadas} peça(s) trocada(s).` : (r.motivo ?? 'Não foi possível trocar a peça.'));
  } else if (id === ID_REAPLICAR_TIPO) {
    const r = aplicarReaplicarTipo(env, componentes[0]?.id);
    env.say(r.ok ? (r.trocadas > 0 ? `${r.trocadas} peça(s) atualizada(s).` : 'Todas as peças já seguem as regras do tipo.') : (r.motivo ?? 'Falha ao reaplicar tipo.'));
  } else if (id === ID_TROCAR_FACE) {
    const lang = useI18n.getState().lang;
    env.transaction(t(lang, 's_hosped_trocar_face'), () => {
      // A caixa é física: trocar a face de um dispositivo leva a caixa e os demais dispositivos dela; trocar a face da
      // caixa leva os dispositivos dela no mesmo passo.
      const alvos = new Set(componentes.map((c) => c.id));
      for (const c of componentes) if (c.caixaId !== undefined) alvos.add(c.caixaId);
      for (const e of Object.values(env.project().elements)) {
        if (isComponent(e) && e.caixaId !== undefined && alvos.has(e.caixaId)) alvos.add(e.id);
      }
      for (const id of alvos) {
        const plano = planejarTrocaDeFace(env.project(), id);
        if (plano.ok && plano.patch) env.exec({ type: 'updateComponent', id, patch: plano.patch });
      }
    });
    env.say(t(lang, 's_hosped_face_trocada'));
  } else if (id === ID_REMOVER_PECA_LINHA) {
    const r = aplicarRemoverPecaEmLinha(env, componentes[0]?.id);
    env.say(r.ok ? 'Peça em linha removida e tubo unido.' : (r.motivo ?? 'Não foi possível remover a peça em linha.'));
  }
}
