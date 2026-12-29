import { useReducer, type ReactElement } from 'react';
import { editor } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Botao, CampoNumero } from './kit/index.ts';

/*
 * Opções do traçado 3D na barra da ferramenta Tubo/Eletroduto: botão Vertical (mesma tecla V) e o campo numérico
 * Subir/Descer (m), sempre visível quando há ponto inicial (Enter aplica; valor negativo desce).
 */

interface FerramentaVertical {
  emAndamento?(): boolean;
  verticalAtivo?(): boolean;
  alternarVertical?(ativo?: boolean): boolean;
  aplicarAltura?(delta: number): boolean;
  alturaVerticalAtualM?(): number;
}

const ferramentaAtiva = (): FerramentaVertical => editor.activeTool as unknown as FerramentaVertical;

export function TuboTraco3dOptions(): ReactElement {
  const { t } = useT();
  const [, force] = useReducer((n: number) => n + 1, 0);
  const ativo = ferramentaAtiva();
  // Assina só os valores mostrados: o movimento do mouse que não muda nenhum deles não redesenha a barra.
  const emAndamento = useUi(() => ferramentaAtiva().emAndamento?.() === true);
  const vertical = useUi(() => ferramentaAtiva().verticalAtivo?.() === true);
  const altura = useUi(() => ferramentaAtiva().alturaVerticalAtualM?.() ?? 0);
  return (
    <>
      <Botao
        id="opt-tubo-vertical"
        variante="small"
        ligado={vertical}
        title={t('tl_3d_vertical_toggle_tip')}
        onClick={() => {
          ativo.alternarVertical?.();
          force();
        }}
      >
        {t('tl_3d_vertical_button')}
      </Botao>
      {emAndamento ? (
        <label>
          {t('tl_3d_raise_lower')}
          <CampoNumero
            id="opt-tubo-subir-descer"
            quantity="length"
            value={altura}
            onCommit={(v) => {
              ativo.aplicarAltura?.(v);
              force();
            }}
          />
        </label>
      ) : null}
    </>
  );
}
