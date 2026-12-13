import { comandosDoPlano, localizarParedeNoPonto, planejarPontoNaParede, type NivelAltura } from '@hestia/engine';
import { familiaDaBiblioteca, type Id, type ProjectStore } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { t as traduzir, useI18n, type Lang } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { iniciarInsercaoBloco, refazerPreviaInsercao, useInsercaoBloco, type ContextoConfirmacaoBloco, type ContextoPreviaBloco, type PosePrevia } from '../viewport/inserirBloco.ts';
import { ribbonTxt } from './i18n-extra.ts';

/*
 * Ponto elétrico (M51): tomada, interruptor, TV, dados, telefone e sensor entram na parede DENTRO de uma caixa.
 *
 * A colocação ao vivo é a mesma da Biblioteca (`iniciarInsercaoBloco`): prévia com encaixe na parede, R gira, Esc
 * cancela. A diferença é o gancho `aoConfirmar`: em vez de gravar só o dispositivo, ele pede ao motor
 * (`planejarPontoNaParede`) o plano completo (caixa nova ou existente, altura da nota de projeto) e grava tudo numa
 * única transação, desfeita com um só Ctrl+Z. O programa NUNCA sugere pontos: só age sob clique do usuário.
 *
 * Teclas na hora do clique: Ctrl = não agrupar (caixa nova); Alt = altura de bancada; Shift = empilhar na caixa
 * existente (e continuar colocando); Alt+Shift = altura alta.
 */

export type ItemPontoEletrico =
  | 'pontoTomada' | 'pontoTomadaDupla' | 'pontoTomadaEspecifica' | 'pontoInterruptor' | 'pontoInterruptorParalelo'
  | 'pontoTv' | 'pontoDados' | 'pontoTelefone' | 'pontoSensor';

export interface DefinicaoPontoEletrico {
  id: ItemPontoEletrico;
  familiaId: Id;
  tipoId?: Id;
  pt: string;
  en: string;
}

/** Itens do menu "Ponto elétrico", na ordem em que aparecem. */
export const ITENS_PONTO_ELETRICO: readonly DefinicaoPontoEletrico[] = [
  { id: 'pontoTomada', familiaId: 'fam_tomada_2p_t', pt: 'Tomada', en: 'Outlet' },
  { id: 'pontoTomadaDupla', familiaId: 'fam_tomada_dupla', pt: 'Tomada dupla', en: 'Double outlet' },
  { id: 'pontoTomadaEspecifica', familiaId: 'fam_tomada_especifica', pt: 'Tomada de uso específico', en: 'Dedicated outlet' },
  { id: 'pontoInterruptor', familiaId: 'fam_interruptor_simples', pt: 'Interruptor', en: 'Switch' },
  { id: 'pontoInterruptorParalelo', familiaId: 'fam_interruptor_paralelo', pt: 'Interruptor paralelo', en: 'Three-way switch' },
  { id: 'pontoTv', familiaId: 'fam_ponto_tv', pt: 'Ponto de TV', en: 'TV point' },
  { id: 'pontoDados', familiaId: 'fam_ponto_dados', pt: 'Ponto de dados', en: 'Data point' },
  { id: 'pontoTelefone', familiaId: 'fam_ponto_telefone', pt: 'Ponto de telefone', en: 'Phone point' },
  { id: 'pontoSensor', familiaId: 'fam_sensor_presenca', pt: 'Sensor de presença', en: 'Presence sensor' },
];

export function definicaoDoPonto(id: ItemPontoEletrico): DefinicaoPontoEletrico {
  return ITENS_PONTO_ELETRICO.find((d) => d.id === id)!;
}

/** Nome do item no idioma ativo (PT/EN vêm do par; ES/DE/FR/IT/PL do `ribbon-i18n-*.json`, com EN de reserva). */
export function nomeDoPonto(def: DefinicaoPontoEletrico, lang: Lang): string {
  if (lang === 'pt') return def.pt;
  if (lang === 'en') return def.en;
  return ribbonTxt(def.pt, lang) ?? def.en;
}

export interface TeclasDoPonto {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

/** Teclas → opções do plano: Ctrl não agrupa; Alt bancada; Alt+Shift alta; Shift (sem Alt) empilha. */
export function opcoesDasTeclas(t: TeclasDoPonto): { agrupar: boolean; nivelAltura: NivelAltura; empilhar: boolean } {
  const nivelAltura: NivelAltura = t.alt && t.shift ? 'alta' : t.alt ? 'media' : 'padrao';
  return { agrupar: !t.ctrl, nivelAltura, empilhar: t.shift && !t.alt };
}

const teclas: TeclasDoPonto = { ctrl: false, alt: false, shift: false };
let escutando = false;

function lerTeclas(e: KeyboardEvent): void {
  teclas.ctrl = e.ctrlKey || e.metaKey;
  teclas.alt = e.altKey;
  teclas.shift = e.shiftKey;
  // A altura e o agrupamento mudam com as teclas: a prévia refaz no mesmo ponto, sem esperar o mouse.
  refazerPreviaInsercao();
}

function escutarTeclas(): void {
  if (escutando || typeof window === 'undefined') return;
  escutando = true;
  window.addEventListener('keydown', lerTeclas, true);
  window.addEventListener('keyup', lerTeclas, true);
  const parar = useInsercaoBloco.subscribe((s) => {
    if (s.ativo) return;
    window.removeEventListener('keydown', lerTeclas, true);
    window.removeEventListener('keyup', lerTeclas, true);
    escutando = false;
    teclas.ctrl = teclas.alt = teclas.shift = false;
    parar();
  });
}

type PlanoDoClique = { ok: true; achada: NonNullable<ReturnType<typeof localizarParedeNoPonto>>; plano: ReturnType<typeof planejarPontoNaParede> } | { ok: false; motivo: string };

/**
 * UM planejador para a prévia e o clique (0.2.9): a parede sob o ponto, as teclas e a altura da nota de projeto viram o plano
 * completo. A gravação executa o plano; a prévia só lê dele a pose do dispositivo (o que se vê é o que fica).
 */
export function planejarPontoDoClique(def: DefinicaoPontoEletrico, ctx: Omit<ContextoConfirmacaoBloco, 'rascunho'>, t: TeclasDoPonto = teclas): PlanoDoClique {
  const lang = useI18n.getState().lang;
  const alvo = ctx.pontoNaParede ?? ctx.ponto;
  const achada = localizarParedeNoPonto(ctx.store.project, ctx.levelId, alvo);
  if (!achada) return { ok: false, motivo: traduzir(lang, 'm51_status_sem_parede') };
  const o = opcoesDasTeclas(t);
  const plano = planejarPontoNaParede(ctx.store.project, {
    familiaId: ctx.familia.id,
    ...(def.tipoId ? { tipoId: def.tipoId } : {}),
    paredeId: achada.paredeId,
    posicaoAoLongo: achada.posicaoAoLongo,
    nivelId: ctx.levelId,
    lado: achada.lado,
    agrupar: o.agrupar,
    nivelAltura: o.nivelAltura,
    empilhar: o.empilhar,
    ...(ctx.alturaCliqueMm !== undefined ? { alturaCliqueMm: ctx.alturaCliqueMm } : {}),
  });
  if (!plano.ok || !plano.dispositivoId) return { ok: false, motivo: plano.motivo ?? traduzir(lang, 'm51_status_nao_colocou') };
  return { ok: true, achada, plano };
}

/** Pose final do dispositivo (cota da nota de projeto, face da parede, giro) para a prévia ao vivo; `null` sem parede/recusa (a barra explica). */
export function previaDoPontoEletrico(def: DefinicaoPontoEletrico, ctx: ContextoPreviaBloco, t: TeclasDoPonto = teclas): PosePrevia | null {
  const r = planejarPontoDoClique(def, ctx, t);
  if (!r.ok) {
    useUi.setState({ status: r.motivo });
    return null;
  }
  const disp = r.plano.criar.find((c) => c.id === r.plano.dispositivoId);
  if (!disp) return null;
  return { x: disp.x, y: disp.y, z: disp.z, rotation: disp.rotation, ...(disp.values ? { values: disp.values } : {}) };
}

/** Grava o ponto na parede sob o cursor. Devolve o id do dispositivo ou `null` (com o motivo na barra de estado). */
export function gravarPontoEletrico(def: DefinicaoPontoEletrico, ctx: ContextoConfirmacaoBloco, t: TeclasDoPonto = teclas): Id | null {
  const lang = useI18n.getState().lang;
  const nome = nomeDoPonto(def, lang);
  const r = planejarPontoDoClique(def, ctx, t);
  if (!r.ok) {
    useUi.setState({ status: r.motivo });
    return null;
  }
  const plano = r.plano;
  ctx.store.transaction(traduzir(lang, 'm51_transacao', { nome }), () => {
    for (const c of comandosDoPlano(plano)) ctx.store.exec(c);
  });
  const aviso = plano.avisos[0];
  useUi.setState((s) => ({
    selection: [plano.dispositivoId!],
    selectedLevel: null,
    status: aviso ?? traduzir(lang, plano.agrupou ? 'm51_colocado_caixa_existente' : 'm51_colocado_caixa_nova', { nome }),
    previewTick: s.previewTick + 1,
  }));
  return plano.dispositivoId ?? null;
}

/** A família do item existe na biblioteca ou no projeto? (as de M50 podem faltar numa base antiga) */
export function familiaDoPontoDisponivel(def: DefinicaoPontoEletrico, store: ProjectStore = editor.store): boolean {
  return Boolean(store.project.componentFamilies?.[def.familiaId] ?? familiaDaBiblioteca(def.familiaId));
}

/** Entra na colocação ao vivo do ponto escolhido. `false` quando a família não existe. */
export function iniciarPontoEletrico(id: ItemPontoEletrico, store: ProjectStore = editor.store): boolean {
  const lang = useI18n.getState().lang;
  const def = definicaoDoPonto(id);
  if (!familiaDoPontoDisponivel(def, store)) {
    useUi.setState({ status: traduzir(lang, 'm51_familia_ausente', { id: def.familiaId }) });
    return false;
  }
  const ok = iniciarInsercaoBloco(def.familiaId, 'clique', store, {
    ...(def.tipoId ? { tipoId: def.tipoId } : {}),
    aoConfirmar: (ctx) => gravarPontoEletrico(def, ctx),
    posePrevia: (ctx) => previaDoPontoEletrico(def, ctx),
  });
  if (ok) {
    escutarTeclas();
    useUi.setState({ status: traduzir(lang, 'm51_status_insercao', { nome: nomeDoPonto(def, lang) }) });
  }
  return ok;
}
