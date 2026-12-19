import type { FaceCapitone, PadraoCapitone } from './estofadoCapitoes.ts';
import type { ContornoEstofado } from './estofadoContorno.ts';

/*
 * Opções e normalização do estofado inflado: valores externos em metros convertidos para as medidas efetivas
 * com que a malha é montada.
 */

export interface OpcoesEstofadoInflar {
  /** Contorno da planta: retângulo de cantos arredondados ou círculo/elipse. */
  contorno: ContornoEstofado;
  /** Simulação de tecido (0.3.0): travesseiro ou colcha; ausente = almofada inflada. */
  simulacao?: 'travesseiro' | 'colcha';
  /** Semente determinística das dobras/amassados da simulação. */
  semente?: number;
  /** Limite de triângulos da malha gerada pela simulação. */
  limiteTriangulos?: number;
  /** Comprimento de tecido que cai nas laterais da colcha, em metros. */
  quedaM?: number;
  /** Colcha: dobra virada sobre o topo junto à cabeceira. */
  dobraCabeca?: boolean;
  /** Colcha: altura da caixa do colchão, em metros (ausente = espessura + pressões). */
  alturaColchaoM?: number;
  /** Travesseiro: um ou dois vincos de amassado. */
  vincos?: number;
  /** Medidas externas em metros. */
  larguraM: number;
  profundidadeM: number;
  /** Altura externa total do travesseiro (m); ausente = espessura da borda + pressões. */
  alturaM?: number;
  /** Espessura da borda (faixa lateral entre a costura de baixo e a de cima), em metros. */
  espessuraBordaM: number;
  /** Quanto o topo estufa no centro, em metros (0 = topo reto). */
  pressaoM: number;
  /** Quanto a base estufa no centro, em metros (ausente ou 0 = base reta). */
  pressaoBaseM?: number;
  /** Vinco na linha de costura, de 0 (sem vinco) a 1 (vinco máximo). */
  vincoBorda: number;
  /** Divisões por lado da grade; o resultado usa um número par entre 4 e 44. */
  divisoes: number;
  /** Raio dos cantos do retângulo, em metros (limitado à metade da menor medida). */
  raioCantoM?: number;
  /** Vivo (cordão) ao longo da linha de costura da borda, em cima e embaixo. */
  vivo?: boolean;
  /** Diâmetro do vivo, em metros (padrão 0,006 = 6 mm). */
  vivoDiametroM?: number;
  /** Material próprio do vivo (id de material); ausente = o material do corpo. */
  vivoMaterial?: string;
  /** Costura rebaixada: profundidade do sulco suave ao longo da linha de costura, em metros (0 = sem sulco). */
  costuraRebaixadaM?: number;
  /** Gomos: número de divisões no comprimento (v/depth); 0 ou 1 = sem linhas internas. */
  gomosComprimento?: number;
  /** Gomos: número de divisões na largura (u/width); 0 ou 1 = sem linhas internas. */
  gomosLargura?: number;
  /** Profundidade das linhas de gomos, em metros. */
  gomosProfundidadeM?: number;
  /** Pesponto: traços curtos ao longo das costuras, como geometria leve. */
  pesponto?: boolean;
  /** Passo entre os traços do pesponto, em metros (padrão 0,01 = 10 mm). */
  pespontoPassoM?: number;
  /** Material (cor) do pesponto; ausente = o material do corpo. */
  pespontoMaterial?: string;
  /** Capitonê: grade de botões puxados em uma das faces. */
  capitone?: boolean;
  /** Face do capitonê: topo (padrão) ou frente. */
  capitoneFace?: FaceCapitone;
  /** Padrão da grade de botões: alinhado (padrão) ou em losango. */
  capitonePadrao?: PadraoCapitone;
  /** Número de fileiras de botões (padrão 3). */
  capitoneLinhas?: number;
  /** Número de colunas de botões (padrão 3). */
  capitoneColunas?: number;
  /** Margem entre a borda da face e o centro dos botões, em metros. */
  capitoneMargemM?: number;
  /** Profundidade do puxão dos botões, em metros. */
  capitonePuxaoM?: number;
  /** Raio de influência do puxão de cada botão, em metros. */
  capitoneRaioM?: number;
  /** Botões como pequenas calotas (padrão verdadeiro quando há capitonê). */
  capitoneBotoes?: boolean;
  /** Material próprio dos botões; ausente = o material do corpo. */
  capitoneBotaoMaterial?: string;
}

export const MIN_M = 0.001;
const DIVISOES_MIN = 4;
const DIVISOES_MAX = 44;
const GOMO_MAX_DIVISOES = 24;

export interface MedidasNormalizadas {
  contorno: ContornoEstofado;
  simulacao: 'nenhuma' | 'travesseiro' | 'colcha';
  semente: number;
  limiteTriangulos: number;
  quedaM: number;
  dobraCabeca: boolean;
  alturaColchaoM: number;
  vincos: number;
  larguraM: number;
  profundidadeM: number;
  alturaM: number;
  espessuraBordaM: number;
  pressaoM: number;
  pressaoBaseM: number;
  vincoBorda: number;
  divisoes: number;
  raioCantoM: number;
  vivo: boolean;
  vivoDiametroM: number;
  vivoMaterial: string;
  costuraRebaixadaM: number;
  gomosComprimento: number;
  gomosLargura: number;
  gomosProfundidadeM: number;
  pesponto: boolean;
  pespontoPassoM: number;
  pespontoMaterial: string;
  capitone: boolean;
  capitoneFace: FaceCapitone;
  capitonePadrao: PadraoCapitone;
  capitoneLinhas: number;
  capitoneColunas: number;
  capitoneMargemM: number;
  capitonePuxaoM: number;
  capitoneRaioM: number;
  capitoneBotoes: boolean;
  capitoneBotaoMaterial: string;
}

export const numero = (v: number | undefined, reserva: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : reserva;

/** Normaliza os parâmetros (mesma regra usada na malha e nas medidas do corpo). */
export function normalizar(o: OpcoesEstofadoInflar): MedidasNormalizadas {
  const larguraM = Math.max(MIN_M, numero(o.larguraM, 0.5));
  const profundidadeM = Math.max(MIN_M, numero(o.profundidadeM, 0.5));
  const espessuraBordaM = Math.max(MIN_M, numero(o.espessuraBordaM, 0.1));
  const pressaoM = Math.max(0, numero(o.pressaoM, 0));
  const pressaoBaseM = Math.max(0, numero(o.pressaoBaseM, 0));
  const vincoBorda = Math.min(1, Math.max(0, numero(o.vincoBorda, 0.6)));
  const bruto = Math.round(numero(o.divisoes, 10) / 2) * 2;
  const divisoes = Math.min(DIVISOES_MAX, Math.max(DIVISOES_MIN, bruto));
  const raioPadrao = Math.min(larguraM, profundidadeM) * 0.15;
  const raioCantoM = Math.min(Math.min(larguraM, profundidadeM) / 2, Math.max(0, numero(o.raioCantoM, raioPadrao)));
  const alturaBase = espessuraBordaM + pressaoM + pressaoBaseM;
  const altura = Math.max(MIN_M, numero(o.alturaM, alturaBase));
  const dimensaoMin = Math.min(larguraM, profundidadeM, altura);
  const vivoDiametroM = Math.min(Math.max(0.0005, numero(o.vivoDiametroM, 0.006)), dimensaoMin * 0.35);
  const limiteSulco = Math.min(altura * 0.45, Math.max(0, espessuraBordaM * 0.45));
  const costuraRebaixadaM = Math.min(limiteSulco, Math.max(0, numero(o.costuraRebaixadaM, 0)));
  const gomosComprimento = Math.min(GOMO_MAX_DIVISOES, Math.max(0, Math.floor(numero(o.gomosComprimento, 0))));
  const gomosLargura = Math.min(GOMO_MAX_DIVISOES, Math.max(0, Math.floor(numero(o.gomosLargura, 0))));
  const gomosProfundidadeM = Math.min(altura * 0.45, Math.max(0, numero(o.gomosProfundidadeM, 0)));
  const capitoneLinhas = Math.min(20, Math.max(1, Math.floor(numero(o.capitoneLinhas, 3))));
  const capitoneColunas = Math.min(20, Math.max(1, Math.floor(numero(o.capitoneColunas, 3))));
  const capitoneMargemM = Math.max(0, numero(o.capitoneMargemM, 0.04));
  const capitonePuxaoM = Math.min(altura * 0.45, Math.min(larguraM, profundidadeM) * 0.45, Math.max(0, numero(o.capitonePuxaoM, 0.02)));
  const raioCapitoneMax = Math.max(MIN_M * 0.5, Math.max(Math.min(larguraM, profundidadeM), Math.min(larguraM, altura)) * 0.5);
  const capitoneRaioM = Math.min(raioCapitoneMax, Math.max(MIN_M * 0.5, numero(o.capitoneRaioM, 0.06)));
  const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const simulacao = o.simulacao === 'travesseiro' || o.simulacao === 'colcha' ? o.simulacao : 'nenhuma';
  const alturaColchaoM = Math.max(MIN_M, numero(o.alturaColchaoM, altura));
  const limiteTriangulos = Math.max(32, Math.min(8000, Math.floor(numero(o.limiteTriangulos, 6000))));
  const quedaM = Math.max(0, Math.min(alturaColchaoM, numero(o.quedaM, Math.min(0.3, alturaColchaoM))));
  return {
    contorno: o.contorno === 'circulo' ? 'circulo' : 'retangulo',
    simulacao,
    semente: Math.floor(numero(o.semente, 0)),
    limiteTriangulos,
    quedaM,
    dobraCabeca: o.dobraCabeca === true,
    alturaColchaoM,
    vincos: Math.min(2, Math.max(1, Math.floor(numero(o.vincos, 1)))),
    larguraM,
    profundidadeM,
    alturaM: altura,
    espessuraBordaM,
    pressaoM,
    pressaoBaseM,
    vincoBorda,
    divisoes,
    raioCantoM,
    vivo: o.vivo === true,
    vivoDiametroM,
    vivoMaterial: texto(o.vivoMaterial),
    costuraRebaixadaM,
    gomosComprimento,
    gomosLargura,
    gomosProfundidadeM,
    pesponto: o.pesponto === true,
    pespontoPassoM: Math.max(0.001, numero(o.pespontoPassoM, 0.01)),
    pespontoMaterial: texto(o.pespontoMaterial),
    capitone: o.capitone === true,
    capitoneFace: o.capitoneFace === 'frente' ? 'frente' : 'topo',
    capitonePadrao: o.capitonePadrao === 'losango' ? 'losango' : 'alinhado',
    capitoneLinhas,
    capitoneColunas,
    capitoneMargemM,
    capitonePuxaoM,
    capitoneRaioM,
    capitoneBotoes: o.capitoneBotoes !== false,
    capitoneBotaoMaterial: texto(o.capitoneBotaoMaterial),
  };
}
