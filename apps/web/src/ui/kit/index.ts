/**
 * Kit de janelas do Hestia: UMA moldura, UM rodapé, UM jeito de cada controle. Documentação e receita de migração em
 * `docs/ui/kit-janelas.md`. Teste-guarda: `kitAdocao.test.ts`.
 */
export { vars } from './vars.ts';
export { Janela, type JanelaProps } from './Janela.tsx';
export { Rodape, type RodapeProps } from './Rodape.tsx';
export { Botao, type BotaoProps, type VarianteBotao } from './Botao.tsx';
export { LinhaCampo, type LinhaCampoProps } from './LinhaCampo.tsx';
export { ListaSuspensa, type ListaSuspensaProps } from './ListaSuspensa.tsx';
export { CampoNumero, CampoTexto, Lista, Alternar, Deslizante, type ListaProps, type AlternarProps, type DeslizanteProps, type OpcaoSeletor } from './campos.tsx';
export { Segmentado, proximoHabilitado, type SegmentadoProps, type OpcaoSegmentada } from './Segmentado.tsx';
export { Secao, type SecaoProps } from './Secao.tsx';
export { Abas, abaPorTecla, type AbasProps, type Aba } from './Abas.tsx';
export { Dica, Aviso, Vazio, type NivelAviso } from './Avisos.tsx';
export {
  DIMENSOES,
  TAMANHO_LEGADO,
  tamanhoDe,
  limitesDe,
  mover,
  redimensionar,
  manterDentro,
  ajustar,
  type TamanhoJanela,
  type Retangulo,
  type Area,
  type Limites,
  type Direcao,
} from './geometria.ts';
