import { verificarAbrigoGas, verificarAlarme, verificarDetectores, verificarExtintores, verificarHidrantes, verificarRotasDeFuga, verificarSprinklers, verificarSuportesExtintor, verificarVentilacaoPermanente, type AvisoPreventivo } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import type { EscopoPreventivo } from './preventivoStore.ts';

/*
 * Qual verificador alimenta cada escopo do painel de conferência. Cada ficha do preventivo troca a sua linha (M94 extintores, M95
 * hidrantes, M96 chuveiros e detectores, M97 alarme e emergência, M98 rota de fuga). Escopo sem verificador devolve lista vazia.
 */
export const VERIFICADORES_PREVENTIVO: Record<EscopoPreventivo, (p: Project, nivelId: Id) => AvisoPreventivo[]> = {
  extintores: verificarExtintores,
  hidrantes: verificarHidrantes,
  sprinklers: (p, nivelId) => [...verificarSprinklers(p, nivelId), ...verificarDetectores(p, nivelId)],
  alarme: verificarAlarme,
  rotaFuga: verificarRotasDeFuga,
  abrigoGas: verificarAbrigoGas,
  ventilacao: verificarVentilacaoPermanente,
  suporteExtintor: verificarSuportesExtintor,
};
