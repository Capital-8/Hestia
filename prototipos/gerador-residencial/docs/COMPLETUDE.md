# Projeto completo: inventário de elementos

Meta: o gerador entrega um projeto residencial **completo**, com os mesmos elementos que o modelo
do Hestia já tem (`docs/02-MODELO-BIM.md`), e não só plantas. O contrato `hestia-layout/1` é o
esqueleto (cômodos, paredes, aberturas, escadas, fachada). Tudo abaixo é **derivado** dele por
módulos determinísticos, com regras em `dados/` e verificação em `src/validacao/`.

Princípio: nenhum elemento é desenhado "à mão" pela IA. A IA só gera o brief.
Princípio de fronteira: **contorno externo** (face externa das paredes externas) é a referência
de lajes, telhado, recuos e área externa. O eixo da parede serve só à planta.

| # | Elemento (modelo Hestia) | Derivado de | Pontos de atenção | Status |
|---|---|---|---|---|
| 1 | Parede composta por camadas | paredes + tipo | tipos externa/interna/úmida; revestimento por altura (azulejo até h); espessura total vem das camadas | pendente |
| 2 | Contorno externo por pavimento | paredes externas | polígono pela face externa; base de 3, 4, 12 | pendente |
| 3 | Ambiente (room) | cômodos | nome, número, área, perímetro, acabamentos padrão | parcial (só cômodo) |
| 4 | Piso por ambiente | ambiente | camadas; furo da escada; caimento em áreas úmidas | pendente |
| 5 | Laje estrutural | contorno externo | espessura, furo da escada, direção da armação, bordas | pendente |
| 6 | Forro por ambiente | ambiente + pé-direito | altura e rebaixo por tipo de cômodo | pendente |
| 7 | Telhado | contorno externo + estilo | inclinação por lado, beiral, platibanda, calhas, caimento da laje impermeabilizada | pendente |
| 8 | Aberturas hospedadas | layout | já geradas (portas e janelas); falta retorno de reboco no vão e verga/contraverga | em curso (B) |
| 9 | Escada | layout | já gerada; falta corrimão e furo na laje como elemento | parcial |
| 10 | Guarda-corpo e corrimão | bordas livres | borda de laje aberta, varanda, vão da escada no pavimento superior, lateral da escada, platibanda; altura mínima por regra | pendente |
| 11 | Pilar, viga, sapata | paredes | **pré-lançamento** de esqueleto, sem dimensionamento | pendente |
| 12 | Lote e zoneamento | brief.lote | recuos pelo contorno externo; taxa de ocupação, coeficiente, permeabilidade calculados | pendente |
| 13 | Área externa | lote + entrada | calçada ao redor, acesso da rua à porta, garagem (piso/rampa), área permeável | pendente |
| 14 | Cortina de vidro | estilo da fachada | opcional na v1 | fora |
| 15 | Cotas e anotações | tudo | cotas automáticas de parede e abertura, níveis, etiquetas | pendente |
| 16 | Quadros | tudo | quadro de áreas e quantitativos por camada e material | pendente |

Fora do escopo: instalações (MEP), dimensionamento estrutural, orçamento, paisagismo detalhado, muros.

## Contrato (extensão `hestia-layout/1`, campos novos opcionais)

```
contorno:   [{ pavimento, poligono: [[x,y],...] }]          // face externa
ambientes:  [{ id, comodo, nome, numero, area, perimetro, acabamentos: {piso,forro,rodape,parede} }]
pisos:      [{ id, ambiente, pavimento, poligono, furos: [], camadas: [...], caimento? }]
lajes:      [{ id, pavimento, poligono, furos: [], espessura, direcao_armacao, bordas: [...] }]
forros:     [{ id, ambiente, altura, tipo }]
telhado:    { poligono, lados: [{ aresta, inclinacao, beiral }], platibanda?, calhas: [...] }
guarda_corpos: [{ id, pavimento, trajetoria: [[x,y],...], altura, tipo }]
estrutura:  { pilares: [...], vigas: [...], sapatas: [...] }
externo:    { calcadas: [...], acessos: [...], garagem?: {...}, permeavel: { area, taxa } }
quadros:    { areas: {...}, quantitativos: [...] }
```

Cada lista é gerada por um módulo próprio (`src/derivados/<nome>.js`), com assinatura
`derivar<Nome>(layout, brief, regras) -> layout` e testes em `testes/<nome>.test.js`.

## Ordem e responsáveis

1. Contrato novo e `contorno` (integrador).
2. Haiku: ambientes, pisos, lajes, forros, quadros (derivação direta, com regras e testes).
3. Haiku: guarda-corpos, área externa e lote (regras de borda e de recuo).
4. Sonnet: telhado (geometria de águas) e pré-lançamento estrutural.
5. Validadores novos para cada família e atualização de renderização (SVG e 3D).
6. Exportador `layout -> comandos do modelo Hestia` (fase 7 do plano, antecipada para as partes simples).
