/**
 * Avisos de textura do render, em um só lugar (MATERIAL-UNICO §3).
 *
 * Catálogo, blocos e (na B3.5) procedurais compartilham o mesmo vocabulário e a mesma regra: um aviso por
 * `(código, textura, material)` por sessão. A cena é remontada a cada edição, então o mesmo problema não pode repetir o log.
 * Nada aqui lança: um aviso com defeito nunca derruba a sessão.
 */

/** Motivo de uma textura não chegar ao render (o material fica só com a cor). */
export type CodigoAvisoTextura =
  // blocos (os 7 de hoje em `sceneBlocos.ts`)
  | 'indice_invalido'
  | 'formato_invalido'
  | 'acima_do_limite'
  | 'dimensao_acima_do_limite'
  | 'orcamento_excedido'
  | 'ausente_no_projeto'
  | 'gravacao_falhou'
  // catálogo
  | 'uri_invalida'
  | 'host_nao_permitido'
  | 'http_erro'
  | 'download_falhou'
  // procedural (B3.5) e sobreposição (B4)
  | 'procedural_falhou'
  | 'sobreposicao_orfa';

/** Aviso estruturado de textura (log/UI): sempre diz qual textura, qual material e por quê. */
export interface AvisoTextura {
  codigo: CodigoAvisoTextura;
  /** Id da textura no contrato (`Bricks003:color`, `bloco-<sha>`), quando conhecido. */
  textureId?: string;
  /** Material que voltou à cor / ficou sem a textura. */
  materialId?: string;
  /** Texto curto, pronto para log. */
  detalhe: string;
}

/** Nome antigo usado por `sceneBlocos.ts`: mesmo formato, agora com os códigos do catálogo disponíveis. */
export type AvisoTexturaBloco = AvisoTextura;

/**
 * Avisos já emitidos nesta sessão, por `codigo|textureId|materialId` (a chave de `avisoDeTexturaDeBloco` hoje).
 * Esquecido por `esquecerAvisosDeTextura` (e pelas funções de esquecimento de cada ponte).
 */
const avisados = new Set<string>();

/** Chave de deduplicação de um aviso. */
export function chaveDoAviso(aviso: AvisoTextura): string {
  return `${aviso.codigo}|${aviso.textureId ?? ''}|${aviso.materialId ?? ''}`;
}

/**
 * Emite o aviso uma única vez por chave na sessão. `saida` roda no máximo uma vez por chave; se lançar, o erro é engolido
 * (aviso nunca derruba a sessão) e a chave continua marcada.
 */
export function avisarUmaVez(aviso: AvisoTextura, saida: (a: AvisoTextura) => void): void {
  const chave = chaveDoAviso(aviso);
  if (avisados.has(chave)) return;
  avisados.add(chave);
  try {
    saida(aviso);
  } catch {
    // aviso nunca derruba a sessão
  }
}

/** Esquece os avisos já emitidos (troca de projeto/teste). */
export function esquecerAvisosDeTextura(): void {
  avisados.clear();
}
