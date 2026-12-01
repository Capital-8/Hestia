/**
 * Arquivos de janela (ui/dialogs e ui/familia) AINDA NÃO migrados para o kit: têm alguma infração de `kitRegras.ts`
 * (input number, checkbox cru, select cru, style inline, cor fixa, rodapé fora do padrão). Um por linha, em ordem alfabética.
 *
 * Regra de ouro: esta lista só ENCOLHE. Migrou o arquivo (sem infração)? O teste pede para tirá-lo daqui. Arquivo novo
 * entra limpo (não vai para esta lista). Caminhos relativos a `ui/`.
 */
export const NAO_MIGRADOS: readonly string[] = [
  'familia/FamiliaFaixa.tsx',
  'familia/FamiliaPecaPopover.tsx',
];
