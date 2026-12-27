/**
 * Medição do atraso comando → imagem. Existe **só no app de teste**: sem `VITE_HESTIA_MEDICAO=1`
 * na hora de gerar o pacote, a constante é `false` e todo o código de medição sai do bundle.
 */
export const MEDICAO_ATIVA = import.meta.env.VITE_HESTIA_MEDICAO === '1';
