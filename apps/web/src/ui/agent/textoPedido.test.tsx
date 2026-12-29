import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { useLinhasDoPedido, type PedidoDescrito } from './textoPedido.ts';

const Linhas = ({ pedido }: { pedido: PedidoDescrito }) => <>{useLinhasDoPedido(pedido).join('\n')}</>;

describe('medidas no cartão do pedido', () => {
  it('escreve espessura em cm e comprimentos nas unidades do projeto', () => {
    const texto = renderToStaticMarkup(
      <Linhas
        pedido={{
          title: 'x',
          summary: '',
          detalhe: {
            itens: [],
            medidas: [
              { campo: 'espessura', de: 0.184, para: 0.124 },
              { campo: 'largura', para: 0.9 },
            ],
          },
        }}
      />,
    );
    expect(texto).toContain('18,4 cm');
    expect(texto).toContain('12,4 cm');
    expect(texto).toContain('0,90 m');
  });
});
