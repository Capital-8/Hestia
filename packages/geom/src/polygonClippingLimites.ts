/**
 * Limites do varredor do polygon-clipping, ajustados antes de ele ser importado (`boolean.ts` importa este módulo
 * primeiro): o pacote lê as duas variáveis de ambiente uma única vez, ao carregar.
 *
 * Em camadas finas de paredes sobrepostas (bordas que coincidem a menos de ruído de ponto flutuante) o varredor às
 * vezes entra em laço, criando interseções em cascata, e só desiste ao passar do limite padrão de 1e6 segmentos:
 * ~14 s por operação, depois da qual o Clipper refaz o trabalho (medido: uma semente do teste de propriedades levava
 * 70 s a 500 s por causa de poucas chamadas assim). Varreduras legítimas do motor ficam muito abaixo de 1e4 segmentos
 * (o conjunto de testes inteiro passa com este teto), então o laço morre em ~1 s e o plano B assume. Quem já definiu a
 * variável de ambiente (testes de diagnóstico) manda.
 */
interface AmbienteProcesso {
  process?: { env?: Record<string, string | undefined> };
}

const env = (globalThis as unknown as AmbienteProcesso).process?.env;
if (env) {
  env.POLYGON_CLIPPING_MAX_SWEEPLINE_SEGMENTS ??= '10000';
  env.POLYGON_CLIPPING_MAX_QUEUE_SIZE ??= '100000';
}

// Módulo (não script global): evita colidir o nome `env` com outros arquivos sem import/export.
export {};
