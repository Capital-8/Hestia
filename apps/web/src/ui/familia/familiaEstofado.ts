import { adicionarCorpo, corpoEstofadoInflado, ehCategoriaDeMovel, type ContornoEstofado, type FaceCapitone, type OpcoesEstofadoInflar, type PadraoCapitone } from '@hestia/model';
import { proximoIdCorpo, selecionarCorpo, type ChaveI18n } from './familiaCorpo.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Apoio puro do gerador de ESTOFADO (0.3.0): predefinições em milímetros, conversão para metros do modelo e a criação do
 * corpo congelado num único passo de desfazer. O resultado é uma malha editável comum; nada é re-simulado depois.
 */

export type SimulacaoEstofadoPainel = 'nenhuma' | 'travesseiro' | 'colcha';

export interface ParametrosEstofado {
  contorno: ContornoEstofado;
  /** Simulação de tecido (0.3.0): travesseiro ou colcha; 'nenhuma' = almofada inflada. */
  simulacao: SimulacaoEstofadoPainel;
  semente: number;
  limiteTriangulos: number;
  /** Queda do tecido nas laterais da colcha, em cm. */
  quedaCm: number;
  dobraCabeca: boolean;
  /** Altura da caixa do colchão coberta pela colcha, em mm. */
  alturaColchaoMm: number;
  /** Um ou dois vincos do travesseiro. */
  vincos: number;
  larguraMm: number;
  profundidadeMm: number;
  espessuraBordaMm: number;
  pressaoMm: number;
  pressaoBaseMm: number;
  vincoBorda: number;
  divisoes: number;
  raioCantoMm: number;
  /** Acabamentos de costura (0.3.0). */
  vivo: boolean;
  vivoDiametroMm: number;
  vivoMaterial?: string;
  costuraRebaixada: boolean;
  costuraRebaixadaMm: number;
  gomosComprimento: number;
  gomosLargura: number;
  gomosProfundidadeMm: number;
  pesponto: boolean;
  pespontoPassoMm: number;
  pespontoMaterial?: string;
  /** Capitonê (0.3.0): grade de botões em uma face. */
  capitone: boolean;
  capitoneFace: FaceCapitone;
  capitonePadrao: PadraoCapitone;
  capitoneLinhas: number;
  capitoneColunas: number;
  capitoneMargemMm: number;
  capitonePuxaoMm: number;
  capitoneRaioMm: number;
  capitoneBotoes: boolean;
  capitoneBotaoMaterial?: string;
}

export type PresetEstofadoId = 'assento' | 'encosto' | 'travesseiro' | 'colchao' | 'pufe' | 'cabeceiraCapitone' | 'assentoCapitone' | 'travesseiroMacio' | 'travesseiroFirme' | 'colchaLisa' | 'colchaDobrada';

export interface PresetEstofado {
  id: PresetEstofadoId;
  rotulo: ChaveI18n;
  parametros: ParametrosEstofado;
}

const CAPITONE_DESLIGADO = {
  capitone: false,
  capitoneFace: 'topo' as const,
  capitonePadrao: 'alinhado' as const,
  capitoneLinhas: 3,
  capitoneColunas: 3,
  capitoneMargemMm: 60,
  capitonePuxaoMm: 20,
  capitoneRaioMm: 70,
  capitoneBotoes: true,
};

const SIMULACAO_DESLIGADA = {
  simulacao: 'nenhuma' as const,
  semente: 0,
  limiteTriangulos: 6000,
  quedaCm: 30,
  dobraCabeca: false,
  alturaColchaoMm: 250,
  vincos: 1,
};

/** Valores típicos de mercado (conferir): medidas em mm, ângulos e razões sem unidade. */
export const PRESETS_ESTOFADO: readonly PresetEstofado[] = [
  {
    id: 'assento',
    rotulo: 'fam_est_preset_assento',
    parametros: {
      contorno: 'retangulo', larguraMm: 500, profundidadeMm: 500, espessuraBordaMm: 120, pressaoMm: 60, pressaoBaseMm: 0, vincoBorda: 0.8, divisoes: 12, raioCantoMm: 60,
      vivo: false, vivoDiametroMm: 6, costuraRebaixada: true, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      ...CAPITONE_DESLIGADO, ...SIMULACAO_DESLIGADA,
    },
  },
  {
    id: 'encosto',
    rotulo: 'fam_est_preset_encosto',
    parametros: {
      contorno: 'retangulo', larguraMm: 500, profundidadeMm: 420, espessuraBordaMm: 140, pressaoMm: 50, pressaoBaseMm: 0, vincoBorda: 0.8, divisoes: 12, raioCantoMm: 60,
      vivo: true, vivoDiametroMm: 6, costuraRebaixada: true, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 3, gomosProfundidadeMm: 8, pesponto: false, pespontoPassoMm: 10,
      ...CAPITONE_DESLIGADO, ...SIMULACAO_DESLIGADA,
    },
  },
  {
    id: 'travesseiro',
    rotulo: 'fam_est_preset_travesseiro',
    parametros: {
      contorno: 'retangulo', larguraMm: 700, profundidadeMm: 450, espessuraBordaMm: 140, pressaoMm: 70, pressaoBaseMm: 70, vincoBorda: 0.5, divisoes: 12, raioCantoMm: 90,
      vivo: true, vivoDiametroMm: 6, costuraRebaixada: false, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      ...CAPITONE_DESLIGADO, ...SIMULACAO_DESLIGADA,
    },
  },
  {
    id: 'colchao',
    rotulo: 'fam_est_preset_colchao',
    parametros: {
      contorno: 'retangulo', larguraMm: 1380, profundidadeMm: 1880, espessuraBordaMm: 240, pressaoMm: 40, pressaoBaseMm: 0, vincoBorda: 0.7, divisoes: 14, raioCantoMm: 80,
      vivo: false, vivoDiametroMm: 6, costuraRebaixada: true, costuraRebaixadaMm: 4, gomosComprimento: 0, gomosLargura: 3, gomosProfundidadeMm: 8, pesponto: true, pespontoPassoMm: 12,
      ...CAPITONE_DESLIGADO, ...SIMULACAO_DESLIGADA,
    },
  },
  {
    id: 'pufe',
    rotulo: 'fam_est_preset_pufe',
    parametros: {
      contorno: 'circulo', larguraMm: 600, profundidadeMm: 600, espessuraBordaMm: 320, pressaoMm: 40, pressaoBaseMm: 0, vincoBorda: 0.8, divisoes: 16, raioCantoMm: 0,
      vivo: true, vivoDiametroMm: 6, costuraRebaixada: false, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      ...CAPITONE_DESLIGADO, ...SIMULACAO_DESLIGADA,
    },
  },
  {
    id: 'cabeceiraCapitone',
    rotulo: 'fam_est_preset_cabeceira_capitone',
    parametros: {
      contorno: 'retangulo', larguraMm: 1200, profundidadeMm: 100, espessuraBordaMm: 800, pressaoMm: 0, pressaoBaseMm: 0, vincoBorda: 0.6, divisoes: 14, raioCantoMm: 30,
      vivo: false, vivoDiametroMm: 6, costuraRebaixada: false, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      capitone: true, capitoneFace: 'frente', capitonePadrao: 'losango', capitoneLinhas: 4, capitoneColunas: 4, capitoneMargemMm: 140, capitonePuxaoMm: 35, capitoneRaioMm: 120, capitoneBotoes: true,
      ...SIMULACAO_DESLIGADA,
    },
  },
  {
    id: 'assentoCapitone',
    rotulo: 'fam_est_preset_assento_capitone',
    parametros: {
      contorno: 'retangulo', larguraMm: 500, profundidadeMm: 500, espessuraBordaMm: 120, pressaoMm: 60, pressaoBaseMm: 0, vincoBorda: 0.8, divisoes: 12, raioCantoMm: 60,
      vivo: false, vivoDiametroMm: 6, costuraRebaixada: true, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      capitone: true, capitoneFace: 'topo', capitonePadrao: 'alinhado', capitoneLinhas: 2, capitoneColunas: 3, capitoneMargemMm: 80, capitonePuxaoMm: 18, capitoneRaioMm: 90, capitoneBotoes: true,
      ...SIMULACAO_DESLIGADA,
    },
  },
  {
    id: 'travesseiroMacio',
    rotulo: 'fam_est_preset_travesseiro_macio',
    parametros: {
      contorno: 'retangulo', larguraMm: 650, profundidadeMm: 400, espessuraBordaMm: 30, pressaoMm: 100, pressaoBaseMm: 0, vincoBorda: 0.4, divisoes: 12, raioCantoMm: 60,
      vivo: true, vivoDiametroMm: 6, costuraRebaixada: false, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      ...CAPITONE_DESLIGADO,
      ...SIMULACAO_DESLIGADA,
      simulacao: 'travesseiro', semente: 3, limiteTriangulos: 2000, vincos: 2,
    },
  },
  {
    id: 'travesseiroFirme',
    rotulo: 'fam_est_preset_travesseiro_firme',
    parametros: {
      contorno: 'retangulo', larguraMm: 700, profundidadeMm: 450, espessuraBordaMm: 45, pressaoMm: 85, pressaoBaseMm: 0, vincoBorda: 0.5, divisoes: 12, raioCantoMm: 60,
      vivo: true, vivoDiametroMm: 6, costuraRebaixada: false, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      ...CAPITONE_DESLIGADO,
      ...SIMULACAO_DESLIGADA,
      simulacao: 'travesseiro', semente: 7, limiteTriangulos: 1800, vincos: 1,
    },
  },
  {
    id: 'colchaLisa',
    rotulo: 'fam_est_preset_colcha_lisa',
    parametros: {
      contorno: 'retangulo', larguraMm: 1380, profundidadeMm: 1880, espessuraBordaMm: 250, pressaoMm: 0, pressaoBaseMm: 0, vincoBorda: 0, divisoes: 14, raioCantoMm: 80,
      vivo: false, vivoDiametroMm: 6, costuraRebaixada: false, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      ...CAPITONE_DESLIGADO,
      ...SIMULACAO_DESLIGADA,
      simulacao: 'colcha', semente: 0, limiteTriangulos: 4000, quedaCm: 30, dobraCabeca: false, alturaColchaoMm: 250,
    },
  },
  {
    id: 'colchaDobrada',
    rotulo: 'fam_est_preset_colcha_dobrada',
    parametros: {
      contorno: 'retangulo', larguraMm: 1380, profundidadeMm: 1880, espessuraBordaMm: 250, pressaoMm: 0, pressaoBaseMm: 0, vincoBorda: 0, divisoes: 14, raioCantoMm: 80,
      vivo: false, vivoDiametroMm: 6, costuraRebaixada: false, costuraRebaixadaMm: 3, gomosComprimento: 0, gomosLargura: 0, gomosProfundidadeMm: 6, pesponto: false, pespontoPassoMm: 10,
      ...CAPITONE_DESLIGADO,
      ...SIMULACAO_DESLIGADA,
      simulacao: 'colcha', semente: 5, limiteTriangulos: 4000, quedaCm: 35, dobraCabeca: true, alturaColchaoMm: 250,
    },
  },
];

export const PARAMETROS_ESTOFADO_PADRAO: ParametrosEstofado = { ...PRESETS_ESTOFADO[0]!.parametros };

/** Divisões sempre pares e dentro da faixa que a malha aceita (4 a 44). */
export function normalizarDivisoes(valor: number): number {
  if (!Number.isFinite(valor)) return 12;
  return Math.max(4, Math.min(44, Math.round(valor / 2) * 2));
}

const gomosDe = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.min(24, Math.round(n))) : 0);
const linhasDeBotoes = (n: number): number => (Number.isFinite(n) ? Math.max(1, Math.min(20, Math.floor(n))) : 3);

/** Opções do modelo (metros) a partir dos campos da interface (milímetros). */
export function opcoesDeEstofado(p: ParametrosEstofado): OpcoesEstofadoInflar {
  const gomosComprimento = gomosDe(p.gomosComprimento);
  const gomosLargura = gomosDe(p.gomosLargura);
  const temGomos = (gomosComprimento >= 2 || gomosLargura >= 2) && p.gomosProfundidadeMm > 0;
  const botaoMaterial = p.capitoneBotaoMaterial?.trim() ?? '';
  const simulacao = p.simulacao === 'travesseiro' || p.simulacao === 'colcha' ? p.simulacao : undefined;
  return {
    contorno: p.contorno,
    ...(simulacao !== undefined
      ? {
          simulacao,
          semente: Number.isFinite(p.semente) ? Math.floor(p.semente) : 0,
          limiteTriangulos: Number.isFinite(p.limiteTriangulos) ? Math.max(32, Math.min(8000, Math.floor(p.limiteTriangulos))) : 6000,
          ...(simulacao === 'colcha'
            ? {
                quedaM: Math.max(0, Number.isFinite(p.quedaCm) ? p.quedaCm : 30) / 100,
                dobraCabeca: p.dobraCabeca === true,
                alturaColchaoM: Math.max(0.001, Number.isFinite(p.alturaColchaoMm) ? p.alturaColchaoMm : 250) / 1000,
              }
            : { vincos: p.vincos === 2 ? 2 : 1 }),
        }
      : {}),
    larguraM: p.larguraMm / 1000,
    profundidadeM: p.profundidadeMm / 1000,
    espessuraBordaM: p.espessuraBordaMm / 1000,
    pressaoM: p.pressaoMm / 1000,
    pressaoBaseM: p.pressaoBaseMm / 1000,
    vincoBorda: p.vincoBorda,
    divisoes: normalizarDivisoes(p.divisoes),
    ...(p.contorno === 'retangulo' ? { raioCantoM: p.raioCantoMm / 1000 } : {}),
    ...(p.vivo
      ? {
          vivo: true,
          vivoDiametroM: p.vivoDiametroMm / 1000,
          ...(p.vivoMaterial !== undefined && p.vivoMaterial.trim() !== '' ? { vivoMaterial: p.vivoMaterial.trim() } : {}),
        }
      : {}),
    ...(p.costuraRebaixada && p.costuraRebaixadaMm > 0 ? { costuraRebaixadaM: p.costuraRebaixadaMm / 1000 } : {}),
    ...(temGomos
      ? {
          gomosComprimento,
          gomosLargura,
          gomosProfundidadeM: p.gomosProfundidadeMm / 1000,
        }
      : {}),
    ...(p.pesponto
      ? {
          pesponto: true,
          pespontoPassoM: p.pespontoPassoMm / 1000,
          ...(p.pespontoMaterial !== undefined && p.pespontoMaterial.trim() !== '' ? { pespontoMaterial: p.pespontoMaterial.trim() } : {}),
        }
      : {}),
    ...(p.capitone
      ? {
          capitone: true,
          capitoneFace: p.capitoneFace,
          capitonePadrao: p.capitonePadrao,
          capitoneLinhas: linhasDeBotoes(p.capitoneLinhas),
          capitoneColunas: linhasDeBotoes(p.capitoneColunas),
          capitoneMargemM: Math.max(0, p.capitoneMargemMm) / 1000,
          capitonePuxaoM: Math.max(0, p.capitonePuxaoMm) / 1000,
          capitoneRaioM: Math.max(0, p.capitoneRaioMm) / 1000,
          capitoneBotoes: p.capitoneBotoes,
          ...(botaoMaterial !== '' ? { capitoneBotaoMaterial: botaoMaterial } : {}),
        }
      : {}),
  };
}

/** Material inicial do estofado: tecido do catálogo de móveis ou o estofado sintético fora de móvel. */
export function materialPadraoEstofado(movel: boolean): string {
  return movel ? 'comp_tecido_linho' : 'mat_estofado';
}

/** Cria o corpo de estofado em UM passo de desfazer e o seleciona; devolve a recusa do modelo ou `null`. */
export function criarEstofadoNoEditor(p: ParametrosEstofado, nome: string, material: string | undefined): string | null {
  const estado = useFamilia.getState();
  const familia = estado.familia();
  const id = proximoIdCorpo(familia);
  const nomeLimpo = nome.trim() === '' ? 'Estofado' : nome.trim();
  const extra = material === undefined || material.trim() === '' ? {} : { material };
  const motivo = estado.executar('Estofado', (f) => adicionarCorpo(f, corpoEstofadoInflado(id, nomeLimpo, opcoesDeEstofado(p), extra)));
  if (motivo === null) selecionarCorpo(id);
  return motivo;
}

/** Material padrão para a categoria da família aberta (móvel ou instalação). */
export function materialPadraoDaFamilia(categoria: Parameters<typeof ehCategoriaDeMovel>[0]): string {
  return materialPadraoEstofado(ehCategoriaDeMovel(categoria));
}
