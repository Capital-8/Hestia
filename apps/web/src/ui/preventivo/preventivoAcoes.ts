import { notaPreventivo, sugerirPlacas } from '@hestia/engine';
import { BOTAO_INCENDIO, comandosPresetParaPeca, coberturaPreventivaDaVista, familiaDaBiblioteca, modoPadraoDaPlaca, newId, normalizarCoberturaPreventiva } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useI18n } from '../../editor/i18n.ts';
import { legendaDePlacasDoNivel } from '../../editor/legendaPlacas.ts';
import { useUi } from '../../editor/state.ts';
import { iniciarInsercaoBloco, type OpcoesInsercaoBloco } from '../viewport/inserirBloco.ts';
import { ALTURAS_PREVENTIVO } from '../ribbon/alturasPreventivo.ts';
import { abrirPlantaDaDisciplina, plantaDeIncendioAtiva } from '../ribbon/plantaDaDisciplina.ts';
import { abrirPainelPreventivo, alternarCoberturaPreventivo, alternarQuantitativoPreventivo, definirSugestaoPreventivo, fecharQuantitativoPreventivo, usePreventivoUi, type CoberturaPreventivo, type EscopoPreventivo } from './preventivoStore.ts';
import { colocarQuantitativoPreventivoNaPrancha } from '../../editor/preventivoSheet.ts';
import { activateView } from '../../editor/viewTabActions.ts';

/*
 * Ações dos botões do painel Incêndio (fichas M94 a M98). Colocar é a colocação normal da Biblioteca (`iniciarInsercaoBloco`) com
 * o tipo e as alturas já escolhidos; nada é sugerido nem posto pelo programa. Funções sem texto de interface além do status.
 */

/**
 * Garante a vista certa para o preventivo: numa planta de piso que não é a de incêndio, abre (ou cria) a planta do Preventivo do pavimento,
 * com a disciplina configurada, para a peça colocada nascer editável e visível (nunca presa em Hidrossanitário). Em 3D, corte ou prancha não mexe.
 */
export function prepararPlantaDoPreventivo(): void {
  const st = useUi.getState();
  if (st.view !== 'plan' || (st.planKind ?? 'floor') !== 'floor') return;
  if (plantaDeIncendioAtiva(editor.project, st)) return;
  abrirPlantaDaDisciplina(BOTAO_INCENDIO);
}

/** Legenda numerada das placas do pavimento ativo, colocada numa prancha (mesmo número da chamada na planta). */
export function colocarLegendaDePlacas(): void {
  legendaDePlacasDoNivel(editor.store);
}

/** Extintores da M90: família e tipo de cada botão da paleta. */
export const EXTINTORES_PALETA = [
  { id: 'pqs4', familia: 'fam_inc_extintor_pqs' },
  { id: 'pqs6', familia: 'fam_inc_extintor_pqs' },
  { id: 'pqs12', familia: 'fam_inc_extintor_pqs' },
  { id: 'co2_4', familia: 'fam_inc_extintor_co2' },
  { id: 'co2_6', familia: 'fam_inc_extintor_co2' },
  { id: 'agua10', familia: 'fam_inc_extintor_agua' },
] as const;

export type TipoExtintor = (typeof EXTINTORES_PALETA)[number]['id'];

/** Placas da M93: família de cada botão e, quando há, a nota que dá a altura de instalação (`hInst`). */
export const PLACAS_PALETA = [
  { id: 'saida', familia: 'fam_inc_placa_saida', notaAltura: 'incendio.placa.altura' },
  { id: 'extintor', familia: 'fam_inc_placa_extintor', notaAltura: 'incendio.placa.altura' },
  { id: 'hidrante', familia: 'fam_inc_placa_hidrante', notaAltura: 'incendio.placa.altura' },
  { id: 'alarme', familia: 'fam_inc_placa_alarme', notaAltura: 'incendio.placa.altura' },
  { id: 'seta', familia: 'fam_inc_placa_seta', notaAltura: 'incendio.placa.altura' },
] as const;

export type TipoPlaca = (typeof PLACAS_PALETA)[number]['id'];

/**
 * Hidrantes da M91. O abrigo grava o registro na altura da nota e a base 600 mm abaixo dela, mantendo a relação do tipo padrão
 * (registro 1300, base 700). // CONFERIR: valor típico de mercado (conferir)
 */
const DESCIDA_REGISTRO_ATE_BASE_MM = 600;
export type TipoHidrante = 'abrigo' | 'mangotinho' | 'recalque';

/** Entra na colocação do abrigo, mangotinho ou registro de recalque. O mangotinho e o recalque seguem o padrão da própria família. */
export function iniciarHidrante(tipo: TipoHidrante): boolean {
  prepararPlantaDoPreventivo();
  if (tipo === 'abrigo') {
    const reg = notaPreventivo(editor.project, 'incendio.hidrante.alturaRegistro');
    return iniciarInsercaoBloco('fam_inc_hidrante_abrigo', 'clique', editor.store, { tipoId: 'hid_65', values: { hReg: reg, hInst: Math.max(0, reg - DESCIDA_REGISTRO_ATE_BASE_MM) } });
  }
  return iniciarInsercaoBloco(tipo === 'mangotinho' ? 'fam_inc_hidrante_mangotinho' : 'fam_inc_hidrante_recalque', 'clique', editor.store);
}

/** Entra na colocação do extintor do tipo pedido, com a base na altura da nota. `false` se a família não existe. */
export function iniciarExtintor(tipo: TipoExtintor): boolean {
  const item = EXTINTORES_PALETA.find((x) => x.id === tipo);
  if (!item) return false;
  prepararPlantaDoPreventivo();
  const extras: OpcoesInsercaoBloco = { tipoId: tipo, values: { hBase: notaPreventivo(editor.project, 'incendio.extintor.alturaBase') } };
  return iniciarInsercaoBloco(item.familia, 'clique', editor.store, extras);
}

/** Entra na colocação da placa pedida. */
export function iniciarPlaca(tipo: TipoPlaca): boolean {
  const item = PLACAS_PALETA.find((x) => x.id === tipo);
  if (!item) return false;
  prepararPlantaDoPreventivo();
  // Placa nova grava o modo padrão da família (saída e seta: figura e texto); projeto antigo sem o campo segue em `figura`.
  const modo = modoPadraoDaPlaca(familiaDaBiblioteca(item.familia));
  const extras: OpcoesInsercaoBloco = { values: { hInst: notaPreventivo(editor.project, item.notaAltura), modo } };
  return iniciarInsercaoBloco(item.familia, 'clique', editor.store, extras);
}

/**
 * Entra na colocação de um dispositivo de alarme ou emergência (M92). A altura vem da nota da família (`ALTURAS_PREVENTIVO`); o
 * detector, no teto, segue o `hInst` do tipo. Nada é posto pelo programa: o usuário clica onde quer.
 */
export function iniciarDispositivoDeAlarme(familiaId: string): boolean {
  prepararPlantaDoPreventivo();
  const nota = ALTURAS_PREVENTIVO[familiaId];
  const values: NonNullable<OpcoesInsercaoBloco['values']> = nota ? { hInst: notaPreventivo(editor.project, nota) } : {};
  if (familiaId === 'fam_inc_bloco_emergencia') values.nivelIluminacao = notaPreventivo(editor.project, 'incendio.emergencia.nivelIluminacao');
  const extras: OpcoesInsercaoBloco = Object.keys(values).length > 0 ? { values } : {};
  return iniciarInsercaoBloco(familiaId, 'clique', editor.store, extras);
}

/** Abrigo de gás (0.3.0): coloca a central de botijões do tipo pedido, sem escolher a posição. */
export function iniciarAbrigoGas(tipo: 'gas1' | 'gas2' | 'gas4' = 'gas2'): boolean {
  return iniciarInsercaoBloco('fam_inc_abrigo_gas', 'clique', editor.store, { tipoId: tipo });
}

/** Ventilação permanente em parede (0.3.0): par (inferior e superior) ou única. */
export function iniciarVentilacaoPermanente(modo: 'par' | 'unica' = 'par'): boolean {
  return iniciarInsercaoBloco('fam_inc_ventilacao_permanente', 'clique', editor.store, { tipoId: modo });
}

/** Suporte de extintor (0.3.0): de parede ou de piso, com a altura da nota de mínimo. */
export function iniciarSuporteExtintor(tipo: 'parede' | 'piso' = 'parede'): boolean {
  const hInst = notaPreventivo(editor.project, 'incendio.suporteExtintor.alturaMin');
  return iniciarInsercaoBloco('fam_inc_suporte_extintor', 'clique', editor.store, { tipoId: tipo, values: { hInst } });
}

/** Estado da cobertura na vista ativa (varia por planta do projeto). */
export function coberturaLigadaNaVistaAtiva(c: CoberturaPreventivo): boolean {
  const st = useUi.getState();
  if (st.view !== 'plan' || st.planKind !== 'floor') return false;
  return coberturaPreventivaDaVista(editor.project, st.levelId, st.planViewId ?? undefined)[c] === true;
}

/** Liga ou desliga a pintura da cobertura NA VISTA ATIVA (grava no projeto; alterna). */
export function mostrarCobertura(c: CoberturaPreventivo): void {
  const st = useUi.getState();
  if (st.view !== 'plan' || st.planKind !== 'floor') return;
  const alvo = st.planViewId ? ({ tipo: 'planta', id: st.planViewId } as const) : ({ tipo: 'nivel', id: st.levelId } as const);
  const atual = coberturaPreventivaDaVista(editor.project, st.levelId, st.planViewId ?? undefined);
  const ligada = atual[c] === true;
  const proxima = normalizarCoberturaPreventiva({ ...atual, [c]: !ligada });
  editor.store.exec({ type: 'setCoberturaPreventivaVista', alvo, cobertura: proxima }, 'Alterar cobertura do preventivo na vista');
  alternarCoberturaPreventivo(c, !ligada);
  useUi.setState({ status: { key: !ligada ? (c === 'hidrantes' ? 'm95_alcance_ligado' : c === 'detectores' ? 'm96_detector_cobertura_ligada' : 'm94_cobertura_ligada') : 'm94_cobertura_desligada' } });
}

/** Abre o painel de conferência do escopo, listando os avisos do nível ativo. */
export function conferirPreventivo(escopo: EscopoPreventivo): void {
  abrirPainelPreventivo(escopo);
}

/**
 * "Sugerir placas" (M98): calcula a sugestão para a rota (a do nível ativo que tiver mais pontos; ou a selecionada não existe porque a rota
 * não é elemento) e a deixa na planta em cinza. NADA é gravado até `aplicarSugestaoDePlacas` (Enter).
 */
export function sugerirPlacasDaRota(): void {
  const p = editor.project;
  const nivelId = useUi.getState().levelId;
  const rotas = Object.values(p.rotasFuga ?? {}).filter((r) => r.nivelId === nivelId);
  if (rotas.length === 0) { useUi.setState({ status: { key: 'm98_sem_rota' } }); return; }
  const placas = rotas.flatMap((r) => sugerirPlacas(p, r.id));
  definirSugestaoPreventivo({ rotaId: rotas[0]!.id, nivelId, placas });
  useUi.setState({ status: { key: 'm98_sugestao_status' } });
}

export function cancelarSugestaoDePlacas(): void {
  definirSugestaoPreventivo(null);
}

/** Grava as placas sugeridas numa transação (1 Ctrl+Z). Traz a família da biblioteca quando o projeto ainda não a tem. */
export function aplicarSugestaoDePlacas(): void {
  const sug = usePreventivoUi.getState().sugestao;
  if (!sug || sug.placas.length === 0) { definirSugestaoPreventivo(null); return; }
  try {
    editor.store.transaction('Colocar placas de saída sugeridas', () => {
      // As placas nascem na disciplina Preventivo (configurada aqui se ainda não existe), nunca em Hidrossanitário.
      const lang = useI18n.getState().lang;
      for (const c of comandosPresetParaPeca(editor.project, sug.placas[0]!.familiaId, sug.nivelId, lang)) editor.store.exec(c, undefined, lang);
      for (const familiaId of new Set(sug.placas.map((x) => x.familiaId))) {
        if (editor.project.componentFamilies?.[familiaId]) continue;
        const f = familiaDaBiblioteca(familiaId);
        if (!f) throw new Error(`Família não encontrada: ${familiaId}.`);
        editor.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
      }
      for (const x of sug.placas) {
        editor.store.exec({
          type: 'addComponent',
          component: {
            id: newId('cm'), kind: 'component', familyId: x.familiaId, typeId: null, levelId: sug.nivelId, x: x.posicao.x, y: x.posicao.y, z: 0,
            rotation: x.rotation, mirrored: false, mark: '',
            values: { hInst: x.hInstMm, montagem: x.montagem, L: x.L, A: x.A, conteudo: x.conteudo, modo: x.modo },
            ...(x.hospedeiro ? { hospedeiro: x.hospedeiro } : {}),
          },
        });
      }
    });
    prepararPlantaDoPreventivo();
    useUi.setState({ status: { key: 'm98_sugestao_aplicada' } });
  } catch (e) {
    useUi.setState({ status: e instanceof Error ? e.message : String(e) });
  }
  definirSugestaoPreventivo(null);
}


/** Abre/fecha a janela do quantitativo e da legenda numerada do preventivo. */
export function abrirQuantitativoPreventivo(): void {
  alternarQuantitativoPreventivo();
}

/** Coloca o quantitativo do preventivo na prancha ativa (ou cria uma prancha) e abre-a. */
export function colocarQuantitativoPreventivo(): void {
  try {
    const st = useUi.getState();
    const sheetAtual = st.view === 'sheet' ? st.sheetId : null;
    const r = colocarQuantitativoPreventivoNaPrancha(editor.store, sheetAtual);
    if (r.criouPrancha) activateView({ kind: 'sheet', sheetId: r.sheetId });
    useUi.setState({ status: { key: r.criouPrancha ? 'prv_qt_sem_prancha' : 'prv_qt_na_prancha' } });
  } catch (e) {
    useUi.setState({ status: e instanceof Error ? e.message : String(e) });
  }
  fecharQuantitativoPreventivo();
}
