# W28-N5 — clima automático das nuvens

**Data:** 2026-11-25 · **Ficha:** W28-N5 · **Spec:** `SPEC-ATMOSFERA-V2 §2.5, §4, §6, §7`
**Estado:** função pura em CPU (`render-atmosphere::climate`) ligada ao `CloudsParams` do sidecar; nenhum
passe novo no frame graph e nenhuma mudança de shader.

## Contrato aditivo

Campo `atmosphere.clouds.auto: bool`, **padrão `false`** e ausente = `false`. O `serde` omite o campo
quando falso (`skip_serializing_if`), então o JSON canônico e o `settingsHash` de qualquer settings
anterior continuam **byte a byte** iguais (`blake3:59aec5…18f7` no vetor de ouro). `true` entra no
canônico; nenhum outro campo muda de faixa ou de default.

- Rust: `render-core::settings::Clouds::auto` e `render-protocol::render::CloudSettings::auto`.
- TS: `RenderCloudSettings.auto?` no modelo (`DEFAULT_RENDER_CLOUDS.auto = false`), `CloudSettings.auto?`
  no `plugin-api`. A projeção do fio só inclui `auto` quando `true`; a forma limpa do protocolo também
  descarta `false`.
- Painel: interruptor **Clima automático** no grupo Nuvens da seção Céu, nos sete idiomas.

## Regra do clima (`climate::effective_clouds`)

Entradas: base manual (`density`, `variety`, `cirrus`), hora local (0…24), data `YYYY-MM-DD` e latitude
em graus. Saída: os três valores efetivos, recortados em [0, 1]. É determinística (sem relógio de
parede, `HashMap` ou aleatoriedade).

```
convecção(h)   = triângulo 0→1→0 com pico às 15 h, nulo antes das 9 h e depois das 21 h
estratos(h)    = triângulo 0→1→0 com pico às 7 h, nulo antes das 4 h e depois das 11 h
fase(data)     = cos(2π · (dia_do_ano − 172) / 365,25)   // +1 no solstício de junho (N)
verão_local    = fase(data) · sen(latitude)               // inverte no hemisfério sul
trópicos       = max(0, cos(latitude))
crescimento    = convecção · (0,6 + 0,4·trópicos) · (1 + 0,15·verão_local)
inverno        = max(0, −verão_local) · (1 − 0,5·trópicos)

density = base + 0,22·crescimento − 0,12·inverno − 0,04·estratos
variety = base + 0,15·crescimento − 0,18·estratos − 0,05·inverno
cirrus  = base + 0,08·max(0, verão_local) − 0,04·estratos
```

Leitura: pela manhã o céu fica um pouco mais limpo e com estratos baixos (`variety` cai); no meio da
tarde a convecção cresce (mais cúmulos, cobertura maior), sobretudo nos trópicos e no verão local; no
fim do dia a convecção se desfaz; no inverno local o céu volta a ficar mais limpo/estratificado. Os
valores manuais do painel são sempre a base — o automático só soma/subtrai o desvio (por isso uma
base 0 ainda pode ganhar cúmulos de tarde; para céu sempre limpo, deixe o clima desligado).

## Exemplos (base 0,4 / 0,5 / 0,3; literais dos testes)

| Hora | Data | Latitude | Cobertura | Variedade | Cirros | Leitura |
|---:|---|---:|---:|---:|---:|---|
| 7 h | 2026-03-21 | 0° | 0,360 | 0,320 | 0,260 | manhã limpa com estratos |
| 15 h | 2026-03-21 | 0° | 0,620 | 0,650 | 0,300 | convecção plena no equador |
| 18 h | 2026-03-21 | 0° | 0,510 | 0,575 | 0,300 | fim do dia se desfazendo |
| 15 h | 2026-06-21 | 45° N | 0,615 | 0,646 | 0,357 | verão do norte |
| 15 h | 2026-12-21 | 45° N | 0,519 | 0,596 | 0,300 | inverno do norte, mais limpo |
| 15 h | 2026-12-21 | 45° S | 0,615 | 0,646 | 0,357 | verão do sul (espelho) |
| 7 h | 2026-12-21 | 45° N | 0,305 | 0,297 | 0,260 | manhã de inverno |

## Onde roda

`clouds_cpu::params_with_wind` consulta `climate::effective_clouds_for`. Com `auto = false` devolve os
valores manuais exatos (sem arredondar), então o caminho de hoje — incluindo o cache por direção, o
vento da W28-N4 e o still determinístico — não muda. Com `auto = true`, a hora, a data e a latitude do
projeto entram no `CloudsParams`; como a densidade/variedade/cirros participam da chave do cache, a
geração é refeita quando o clima efetivo muda. Nenhuma imagem ou textura nova é criada.

## Testes

- `cargo test -p render-atmosphere --lib climate`: literais por hora (7/9/15/18/21 h), estação e
  hemisfério (±45°), trópicos, manhã de inverno, recorte em [0, 1], `day_of_year`/bissexto e o caminho
  `auto = false` devolvendo a base intacta.
- `cargo test -p render-core --lib`: `clouds.auto` ausente/false preserva o `settingsHash` de ouro;
  `true` entra no canônico e é estável no round-trip.
- `packages/model/src/renderClima.test.ts` e `packages/plugin-api/src/renderClima.test.ts`: defaults,
  leitura tolerante, projeção aditiva, validador sem clamp e hash antigo.
- `apps/web/src/ui/render/panel/ceu-section.test.ts`: interruptor no Básico, patch exato e i18n nos sete
  idiomas.

## Decisões em aberto (3 linhas)

1. A regra é climatológica, não uma previsão: não lê asset, ruído ou histórico; serve para dar vida ao
   ciclo do dia sem tornar a captura não determinística.
2. A escala dos desvios (±0,22 cobertura) foi escolhida para manter a base manual reconhecível; um
   clima mais agressivo vira ajuste de constante, não de fórmula.
3. O clima só altera cobertura/variedade/cirros, como pede a ficha; altura, espessura e vento seguem
   inteiramente manuais.
