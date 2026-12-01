# Kit de janelas (`apps/web/src/ui/kit/`)

Uma moldura, um rodapé, um jeito de cada controle. Importe de `ui/kit/index.ts`. Estilo em `kit/kit.css` (só tokens `var(--...)`).
Regras aplicadas por `kit/kitAdocao.test.ts`; arquivos ainda não migrados ficam em `kit/kitNaoMigrados.ts` (a lista só encolhe).

## Componentes (um exemplo de cada)

```tsx
import { Janela, Rodape, Botao, LinhaCampo, CampoNumero, CampoTexto, Lista, Alternar, Segmentado, Secao, Abas, Dica, Aviso, Vazio } from '../kit/index.ts';

// Janela: P 520 | M 700 | G 900 (padrão) | XG 1240. Arrasta pelo título, redimensiona pelas bordas, fica dentro da tela.
// `id` estável (não traduzido) lembra posição e tamanho. Esc fecha, Ctrl+Enter chama onSubmit, Tab fica preso.
<Janela id="tipo-parede" titulo={t('wt_title')} tamanho="M" onFechar={fechar} onSubmit={ok}
        rodape={<Rodape onCancelar={fechar} onOk={ok} />}>...corpo (rola)...</Janela>

// Rodape: esquerda Excluir, Duplicar, Novo (+ `esquerda`); direita extras, Cancelar, Aplicar, principal SEMPRE por último.
<Rodape onExcluir={del} onDuplicar={dup} onNovo={novo} onCancelar={fechar} onAplicar={aplicar} onOk={ok} rotuloOk={t('x_criar')} okDesabilitado={!valido} />
<Rodape onFechar={fechar} />            {/* janela só informativa: um "Fechar" principal */}

// Botao: variante primary | secondary (padrão) | danger | small | icon. type="button" por padrão.
<Botao variante="primary" onClick={f}>{t('x')}</Botao>
<Botao variante="icon" icone="close" aria-label={t('kit_fechar')} onClick={f} />

// LinhaCampo: rótulo + controle (+ unidade, dica, erro). A função recebe id (htmlFor) e descritoPor (aria-describedby).
<LinhaCampo rotulo={t('x_altura')} dica={t('x_faixa')} erro={erro}>
  {(id, desc) => <CampoNumero id={id} describedBy={desc} invalid={!!erro} quantity="length" value={h} onCommit={setH} />}
</LinhaCampo>
<LinhaCampo rotulo={t('x_angulo')} unidade="°">{(id) => <CampoNumero id={id} value={a} decimals={1} onCommit={setA} />}</LinhaCampo>

// CampoNumero = NumField. Grandeza do projeto: quantity="length|area|..." (SI por dentro). Número puro: decimals + unit/suffix.
<CampoNumero quantity="length" value={m} onCommit={setM} min={0} />
<CampoNumero value={n} decimals={0} min={1} max={64} onCommit={setN} />

// Lista (select) e Segmentado (poucas opções, com ícone e/ou rótulo)
<Lista value={v} opcoes={[{ valor: 'a', rotulo: t('x_a') }]} onChange={setV} ariaLabel={t('x_lista')} />
<Segmentado ariaLabel={t('x_modo')} value={modo} onChange={setModo} opcoes={[{ valor: 'a', rotulo: 'A' }, { valor: 'b', icone: 'wall', titulo: t('x_b') }]} />

// Alternar (checkbox)
<Alternar checked={on} onChange={setOn}>{t('x_ativo')}</Alternar>

// Secao (título; recolhível lembra o estado por estadoId estável)
<Secao titulo={t('x_camadas')} recolhivel estadoId="tipo-parede.camadas" acoes={<Botao variante="small" onClick={add}>{t('kit_novo')}</Botao>}>...</Secao>

// Abas (role=tablist; setas, Home, End)
<Abas ariaLabel={t('x_abas')} abas={[{ id: 'geral', rotulo: t('x_geral') }]} ativa={aba} onChange={setAba}>{painel}</Abas>

// Dica, Aviso (info | aviso | erro; erro = role=alert), Vazio
<Dica>{t('x_dica')}</Dica>   <Aviso nivel="erro">{msg}</Aviso>   <Vazio acao={<Botao onClick={novo}>{t('kit_novo')}</Botao>}>{t('x_vazio')}</Vazio>
```

Botões comuns têm UMA chave de tradução (7 idiomas): `kit_cancelar`, `kit_fechar`, `kit_aplicar`, `kit_ok`, `kit_excluir`, `kit_duplicar`,
`kit_novo`, `kit_exportar_csv`. O `Rodape` já usa as chaves; fora dele, use `t('kit_...')` e não crie chave nova de "Cancelar".

## Molduras existentes (já usam a Janela)

| Antes | Agora |
|---|---|
| `Dialog` (82 usos, API igual) | `Janela`; `size` antigo: '' e wide e fam → G, narrow → P, mid e ins → M, xl → XG |
| `DialogXL` | `Dialog size="xl"` (XG, altura fixa do diálogo de abertura) |
| `FamiliaJanela` (`Janela` do editor de famílias) | `Janela` do kit `contida`; `rodape` = botões da esquerda, OK (i18n) sempre à direita; `larga` = XG |

`wide` não força mais a altura da tela: a janela cresce até o limite e o corpo rola. Código novo usa `<Janela>` ou `<Dialog size="M">`.

## Receita de migração (troca mecânica)

| Padrão antigo | Troque por |
|---|---|
| `<input type="number" ...>` | `<CampoNumero quantity=.. value=.. onCommit=.. />` (ou `decimals`/`unit` para número puro) |
| `<input type="checkbox" checked onChange>` + texto | `<Alternar checked onChange>texto</Alternar>` |
| `<select className=".." ...>` | `<Lista value opcoes onChange />` (`opcoes={[{valor, rotulo}]}`) |
| botões que alternam um valor (`.seg`, `.ibtn.on`) | `<Segmentado>` |
| `<div className="field-row"><label>..</label>..`, `<Row>`, `FamilyRow`, `fam-row`, `fm-field` | `<LinhaCampo rotulo=..>{(id) => controle}</LinhaCampo>` |
| `<fieldset>`, `<details>`, `<h3>/<h4>` de seção, `Group`, `FamilySection`, `.dsec` | `<Secao titulo=..>` (`recolhivel` + `estadoId` se recolhia) |
| `.dtabs/.dtab`, `gc-tabs`, abas à mão | `<Abas>` |
| `<div className="dfoot">`, `footer={<>..botões..</>}`, `rodape` à mão | `footer={<Rodape .../>}` (ordem: Excluir/Duplicar/Novo à esquerda; Cancelar, Aplicar, principal à direita) |
| `<button className="btn primary|danger|small">`, `fam-bt`, `btn pri` (bug) | `<Botao variante="primary|danger|small">` |
| `t('x_cancel')`, `t('x_close')`, `t('x_ok')`, `'Cancelar'` fixo | `Rodape` (ou `t('kit_cancelar')` etc.) |
| `.hint`, `.error`, `.vr-error`, `.fam-mut`, `.empty` | `<Dica>`, `<Aviso nivel="erro">`, `<Vazio>` |
| `style={{ ... }}` | classe CSS com tokens (`var(--accent)`, `var(--line)`, `var(--fg-soft)`); medidas em `rem`/classe utilitária. Valor que vem de DADO (cor do material, posição de linha virtual): `style={vars({ '--cor': c })}` e a classe usa `var(--cor)`; helper que devolve `CSSProperties` não vale |
| `#rrggbb`, `rgb(...)` no código | token do tema (`var(--...)`) |

Passos por arquivo: (1) troque o padrão; (2) apague o CSS que ficou sem uso; (3) rode `npx vitest run apps/web/src/ui/kit/kitAdocao.test.ts`;
(4) se o teste disser "remova de kitNaoMigrados.ts", tire a linha e baixe `TETO_PENDENTES` em `kitAdocao.test.ts`.
Mantenha a mesma funcionalidade e as mesmas chaves de tradução; só troque a estrutura. Arquivo novo já nasce limpo (não entra na lista).

## Testes que seguram o padrão

- `kit/kitAdocao.test.ts`: regras de código (sem input number/checkbox/select cru, sem style inline, sem cor fixa, rodapé só pelo `<Rodape>`) em dialogs, familia, camadas, kit e em qualquer arquivo que importe o kit ou use o `Dialog`.
- `kit/janelasTodas.test.tsx`: renderiza TODA janela do `switch` do App (e as do editor de famílias) em PT e EN e confere uma moldura `kit-janela` com tamanho, ordem do rodapé, sem style inline além de variáveis, sem controle cru e sem português nos botões do rodapé em inglês. Janela nova entra na lista `casos()`.
- `kit/kit.test.ts`: geometria (arrastar, redimensionar, limites), persistência por `id`, teclado (`kit/teclado.ts`: Esc, Ctrl+Enter, trap de foco).
- `kit/kitIdiomas.test.ts`: chaves `kit_*` e `fam_ui_*` nos 7 idiomas, sem português esquecido.
