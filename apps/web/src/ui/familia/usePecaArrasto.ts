import type { PecaResolvida } from '@hestia/engine';
import { resolverAlcas, type Familia, type Valor, type VaoResolvido } from '@hestia/model';
import {
  alvosDeAlcaDoMovel,
  caixaDoMovel,
  type CaixaMovel,
  type VisualizadorFamilia,
} from '@hestia/render';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useT } from '../../editor/i18n.ts';
import { useFamilia } from './familiaStore.ts';
import { chaveDoEixoDaPeca } from './FamiliaPecaMedidas.tsx';
import type { ArrastoMovel } from './movelArrasto.ts';
import {
  ehDivisaoMovel,
  eixoDaEspessura,
  faixaDaPeca,
  interpretarMedidaDigitada,
  limiteTotalDaFace,
  pecaPodeSerArrastada,
  type EixoPeca3,
  type FaceDoArrasto,
} from './pecaArrasto.ts';
import { contextoDaDivisao, gravarEspacoDaDivisao, gravarMedidaDaPeca } from './pecaArrastoGravar.ts';
import { arredonda1, instalarEventosArrasto, type ArrastoFamilia } from './pecaArrastoEventos.ts';
import type { ArrastoPecaState } from './pecaArrastoPrevia.ts';

export { valorDoArrastoFamilia, type FaixaArrastoFamilia } from './pecaArrastoEventos.ts';

export interface UltimaCota {
  pecaId: string;
  texto: string;
  valorMm: number;
}

export interface EstadoArrastoPeca {
  texto: string | null;
  ultima: UltimaCota | null;
  /** O redimensionamento em andamento está travado no espaço livre até o vizinho. */
  travado: boolean;
  aplicarUltima: (texto: string) => string | null;
}

function pecaAtiva(pecas: readonly PecaResolvida[], sel: string | null, desvinculadas: readonly string[] | undefined): PecaResolvida | null {
  if (sel === null || !pecaPodeSerArrastada(sel, pecas, desvinculadas)) return null;
  return pecas.find((p) => p.id === sel) ?? null;
}

export function usePecaArrasto(
  visualizadorRef: RefObject<VisualizadorFamilia | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  familiaAtual: Familia,
  envAtual: Record<string, unknown>,
  pecas: readonly PecaResolvida[],
  vaos: readonly VaoResolvido[],
  explodir: number,
): EstadoArrastoPeca {
  const { t } = useT();
  const tRef = useRef(t);
  const sel = useFamilia((s) => s.sel);
  const modo3d = useFamilia((s) => s.modo3d);
  const vista = useFamilia((s) => s.vista);
  const frontalLado = useFamilia((s) => s.frontalLado);
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const camadaAtiva = useFamilia((s) => s.camadaAtiva);
  const parteSel = useFamilia((s) => s.parteSel);
  const vaoSel = useFamilia((s) => s.vaoSel);
  const temCaixaria = useFamilia((s) => s.historico.atual.caixaria !== undefined);
  const desvinculadas = useFamilia((s) => s.historico.atual.caixaria?.pecasDesvinculadas);

  const ativo = (vista === '3d' || (frontalLado && vista === 'frente')) && modo3d === 'selecionar' && explodir === 0 && aninhadosSel.length === 0;
  const peca = ativo ? pecaAtiva(pecas, sel, desvinculadas) : null;
  const caixaMovel = ativo && peca === null && camadaAtiva === 'caixa' && temCaixaria && parteSel === null && vaoSel === null
    ? caixaDoMovel(pecas)
    : null;

  const [texto, setTexto] = useState<string | null>(null);
  const [travado, setTravado] = useState(false);
  const [ultimaSel, setUltimaSel] = useState<{ pecaId: string; eixo: EixoPeca3; face: FaceDoArrasto; mover: boolean } | null>(null);
  const pecasRef = useRef(pecas);
  const vaosRef = useRef(vaos);
  const pecaRef = useRef<PecaResolvida | null>(null);
  const caixaMovelRef = useRef<CaixaMovel | null>(null);
  const arrastoRef = useRef<ArrastoPecaState | null>(null);
  const movelRef = useRef<ArrastoMovel | null>(null);
  const familiaRef = useRef(familiaAtual);
  const envGeradorRef = useRef(envAtual);
  const alcasFamiliaRef = useRef(resolverAlcas(familiaAtual, envAtual as Record<string, Valor>));
  const arrastoFamiliaRef = useRef<ArrastoFamilia | null>(null);

  useEffect(() => { tRef.current = t; }, [t]);
  useEffect(() => {
    familiaRef.current = familiaAtual;
    envGeradorRef.current = envAtual;
    alcasFamiliaRef.current = resolverAlcas(familiaAtual, envAtual as Record<string, Valor>);
  }, [familiaAtual, envAtual]);

  useEffect(() => {
    pecasRef.current = pecas;
    vaosRef.current = vaos;
    pecaRef.current = peca;
    caixaMovelRef.current = caixaMovel;
    alcasFamiliaRef.current = resolverAlcas(familiaAtual, envAtual as Record<string, Valor>);
    const vis = visualizadorRef.current;
    if (vis === null || vis === undefined) return;
    if (peca !== null) {
      vis.definirAlcasFamilia(null);
      vis.definirAlcasPeca({
        min: peca.origem,
        max: [peca.origem[0]! + peca.extensao[0]!, peca.origem[1]! + peca.extensao[1]!, peca.origem[2]! + peca.extensao[2]!],
        moverEixo: ehDivisaoMovel(peca) ? eixoDaEspessura(peca) : null,
      });
      return;
    }
    if (alcasFamiliaRef.current.length > 0) {
      vis.definirAlcasPeca(null);
      vis.definirAlcasFamilia(alcasFamiliaRef.current.map((a) => ({ id: a.id, posicao: a.posicao, eixo: a.eixo, sentido: a.sentido })));
      return;
    }
    vis.definirAlcasFamilia(null);
    vis.definirAlcasPeca(alvosDeAlcaDoMovel(caixaMovel));
  }, [visualizadorRef, familiaAtual, envAtual, pecas, vaos, peca, caixaMovel]);

  useEffect(() => { setUltimaSel((u) => (u !== null && u.pecaId === sel ? u : null)); }, [sel]);

  useEffect(() => instalarEventosArrasto({
    visualizadorRef,
    canvasRef,
    tRef,
    familiaRef,
    alcasFamiliaRef,
    pecasRef,
    vaosRef,
    pecaRef,
    caixaMovelRef,
    arrastoRef,
    movelRef,
    arrastoFamiliaRef,
    setTexto,
    setTravado,
    setUltimaSel,
  }), [visualizadorRef, canvasRef]);

  const aplicarUltima = useCallback((digitado: string): string | null => {
    const u = ultimaSel;
    if (u === null) return null;
    const familia = useFamilia.getState().familia();
    const resolvida = pecasRef.current.find((p) => p.id === u.pecaId);
    if (resolvida === undefined) return null;
    if (u.mover) {
      const ctx = contextoDaDivisao(familia, u.pecaId, resolvida, vaosRef.current);
      if (ctx === null) return null;
      const total = interpretarMedidaDigitada(digitado, ctx.espacoMm);
      return total === null ? t('famf_cota_digitar') : gravarEspacoDaDivisao(ctx, total);
    }
    const ext = faixaDaPeca(resolvida, u.eixo).extensaoMm;
    const total = interpretarMedidaDigitada(digitado, ext);
    if (total === null) return t('famf_cota_digitar');
    const limite = limiteTotalDaFace(pecasRef.current, u.pecaId, u.eixo, u.face);
    const totalFinal = Number.isFinite(limite) ? Math.min(total, limite) : total;
    return gravarMedidaDaPeca(u.pecaId, u.eixo, u.face, totalFinal, ext);
  }, [ultimaSel, t]);

  let ultima: UltimaCota | null = null;
  if (ultimaSel !== null && peca !== null && peca.id === ultimaSel.pecaId && texto === null) {
    if (ultimaSel.mover) {
      const ctx = contextoDaDivisao(useFamilia.getState().familia(), peca.id, peca, vaos);
      if (ctx !== null) {
        ultima = {
          pecaId: peca.id,
          valorMm: arredonda1(ctx.espacoMm),
          texto: t('famf_ultima_cota', { eixo: t(ctx.eixo === 'z' ? 'famf_espaco_abaixo' : 'famf_espaco_esquerda').replace(/ \(mm\)$/, ''), mm: arredonda1(ctx.espacoMm) }),
        };
      }
    } else {
      const ext = faixaDaPeca(peca, ultimaSel.eixo).extensaoMm;
      ultima = { pecaId: peca.id, valorMm: arredonda1(ext), texto: t('famf_ultima_cota', { eixo: t(chaveDoEixoDaPeca(peca, ultimaSel.eixo)), mm: arredonda1(ext) }) };
    }
  }
  return { texto, ultima, travado, aplicarUltima };
}
