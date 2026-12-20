import type { ArmaduraPapel } from '@hestia/model';
import type {
  CaixaVista,
  ModoVista,
  PrimitivaArmadura,
  PrimitivaDot,
  PrimitivaLinha,
  ResultadoProjecaoArmaduras,
  ResumoPapelArmadura,
  ResumoProjecaoArmaduras,
} from './tipos.ts';

/** Estado acumulado por barra durante a projeção (para o resumo). */
export interface InfoBarraResumo {
  pesoKg: number;
  papel: ArmaduraPapel;
  visivel: boolean;
  oculta: boolean;
}

/** Resultado vazio (plano inválido ou nenhuma barra). */
export function resultadoVazio(avisos: string[], caixa: CaixaVista, modo: ModoVista): ResultadoProjecaoArmaduras {
  return {
    primitivas: [],
    dots: [],
    linhas: [],
    caixa: { ...caixa },
    modo,
    resumo: resumoVazio(),
    avisos,
    truncado: false,
  };
}

export function resumoVazio(): ResumoProjecaoArmaduras {
  return {
    barrasProcessadas: 0,
    barrasComPrimitiva: 0,
    barrasVisiveis: 0,
    barrasOcultas: 0,
    pesoVisivelKg: 0,
    pesoOcultoKg: 0,
    pesoTotalKg: 0,
    primitivas: 0,
    dots: 0,
    linhas: 0,
    primitivasVisiveis: 0,
    primitivasOcultas: 0,
    porPapel: {},
  };
}

export interface DadosResultadoProjecao {
  primitivas: PrimitivaArmadura[];
  caixa: CaixaVista;
  modo: ModoVista;
  barrasProcessadas: number;
  infoBarras: ReadonlyMap<string, InfoBarraResumo>;
  avisos: string[];
  truncado: boolean;
}

const somarPapel = (resumo: ResumoProjecaoArmaduras, papel: ArmaduraPapel): ResumoPapelArmadura => {
  return (resumo.porPapel[papel] ??= { barrasVisiveis: 0, barrasOcultas: 0, pesoVisivelKg: 0, pesoOcultoKg: 0 });
};

/**
 * Monta o resultado consolidado: separa dots/linhas, calcula primitivas visíveis/ocultas e o resumo de barras.
 * Para o resumo, cada barra conta uma única vez: se tiver qualquer primitiva visível (mesmo que também tenha oculta,
 * ex.: polilinha que cruza o plano), vai para o bucket visível; senão, para o oculto. O peso é o `pesoKg` da barra.
 */
export function montarResultado(dados: DadosResultadoProjecao): ResultadoProjecaoArmaduras {
  const { primitivas, caixa, modo, barrasProcessadas, infoBarras, avisos, truncado } = dados;
  const dots: PrimitivaDot[] = [];
  const linhas: PrimitivaLinha[] = [];
  const resumo = resumoVazio();
  resumo.barrasProcessadas = barrasProcessadas;
  resumo.primitivas = primitivas.length;
  for (const p of primitivas) {
    if (p.tipo === 'dot') {
      dots.push(p);
      resumo.dots += 1;
    } else {
      linhas.push(p);
      resumo.linhas += 1;
    }
    if (p.estado === 'visivel') resumo.primitivasVisiveis += 1;
    else resumo.primitivasOcultas += 1;
  }
  for (const info of infoBarras.values()) {
    if (!info.visivel && !info.oculta) continue;
    resumo.barrasComPrimitiva += 1;
    const peso = Number.isFinite(info.pesoKg) ? info.pesoKg : 0;
    const doPapel = somarPapel(resumo, info.papel);
    if (info.visivel) {
      resumo.barrasVisiveis += 1;
      resumo.pesoVisivelKg += peso;
      doPapel.barrasVisiveis += 1;
      doPapel.pesoVisivelKg += peso;
    } else {
      resumo.barrasOcultas += 1;
      resumo.pesoOcultoKg += peso;
      doPapel.barrasOcultas += 1;
      doPapel.pesoOcultoKg += peso;
    }
  }
  resumo.pesoTotalKg = resumo.pesoVisivelKg + resumo.pesoOcultoKg;
  return {
    primitivas,
    dots,
    linhas,
    caixa: { ...caixa },
    modo,
    resumo,
    avisos,
    truncado,
  };
}
