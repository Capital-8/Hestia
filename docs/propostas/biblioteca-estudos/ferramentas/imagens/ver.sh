#!/bin/bash
# ver.sh lista.json : exporta "depois" (obra)
cd /tmp/oficina/obra && npx vite-node ../ferr/exportarD.mts -- /tmp/oficina/ferr/$1.json
