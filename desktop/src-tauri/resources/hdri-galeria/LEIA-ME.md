# Galeria padrão de HDRI

Os arquivos `.hdr` desta pasta não entram no git (ver `.gitignore`). O passo de empacotamento
`node scripts/preparar-hdri-galeria.mjs` os copia ou baixa conferindo tamanho e sha256 do
manifesto (`apps/web/src/render/hdriGaleria/manifesto.json`). Este marcador mantém a pasta no
checkout limpo para o padrão `resources/hdri-galeria/*` do `tauri.conf.json` compilar; sem os
`.hdr` o app simplesmente lista a galeria vazia.
