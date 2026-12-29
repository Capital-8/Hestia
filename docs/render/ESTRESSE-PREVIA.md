# Roteiro de estresse da prévia ao vivo

Ficha `render-estabilidade` item 6. O roteiro exercita a prévia ao vivo por **30 minutos
simulados** numa cena grande (referência com 300 luminárias extras por padrão), movendo a câmera
e editando uma luminária a cada 10 passos. A cada passo registra tempo de quadro, memória de GPU
e reinícios do grafo.

## Como rodar

Só na validação de qualidade, numa máquina com GPU; **nunca** no portão de testes:

```sh
cargo run --release -p render-service --example estresse_previa -- --minutos 30 [--passo-ms 1000] [--luzes 300] [--largura 1280 --altura 720] [--cena pasta]
```

- Sem `--cena`, usa a cena de referência do repositório e os settings padrão de contrato.
- Com `--cena pasta`, lê `cena.json` e `settings.json` da pasta exportada pelo app.
- `--minutos` (padrão 30) é a duração **simulada**; `--passo-ms` é o intervalo simulado entre
  quadros; `--luzes` controla quantas luminárias extras entram na grade da cena.
- O teste embutido no exemplo está marcado `#[ignore = "gpu: roda só na validação de qualidade"]`
  e só roda explicitamente na validação.

## Critério de aprovação

O exemplo imprime um resumo e termina com código **2** se qualquer critério falhar; código **0**
imprime `APROVADO no critério de aprovação`.

| Medida | Limite | Motivo |
| --- | --- | --- |
| Pior tempo de quadro | **≤ 200 ms** | nenhuma travada perceptível na prévia durante 30 min simulados; o p50/p95 são impressos só como diagnóstico |
| Crescimento da memória de GPU | **≤ 10 %** entre o início (após o aquecimento) e o fim | sem vazamento sensível em 30 min; o pico também é impresso para diagnóstico |
| Reinícios do grafo | **0** | perda de GPU no meio do roteiro reprova a estabilidade da sessão |

Os limites estão como constantes no exemplo (`LIMITE_QUADRO_MS`,
`LIMITE_CRESCIMENTO_MEMORIA_PCT`, `LIMITE_REINICIOS`) e qualquer alteração deve ser justificada
aqui e no relatório da execução. Um adaptador de software é aceito para fumaça do roteiro, mas o
próprio exemplo avisa que nesse caso os tempos não valem como orçamento de GPU.

## Vegetação em tempo real (`--vegetacao`)

```sh
node tests/render/reference/generate-estresse-veg.mjs --count 5000 --species 19 --out cena.json
HESTIA_TEXTURE_ROOTS="$PWD/apps/web/public" cargo run --release -p render-service --example estresse_previa -- \
  --vegetacao cena.json --saida pasta [--real-min 5] [--edicao-s 3] [--largura 1280 --altura 720]
```

Roda em tempo **real** pelo caminho da sessão (`scene.delta` v2, `PreviewRenderer::tick`, canal `shm`),
com a câmera andando entre as plantas e edições periódicas (mover, inserir, apagar). Imprime o tempo do
primeiro quadro, uma linha a cada 30 s, latência das edições, memória e erros; salva 4 quadros em
`pasta`. Sem `HESTIA_TEXTURE_ROOTS` o exemplo aborta, porque a cena ficaria sem textura.
