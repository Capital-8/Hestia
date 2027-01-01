#!/bin/bash
# t.sh RAIZ ids : confere e imprime a lista
cd $1; npx vite-node /tmp/oficina/ferr/conf.mts -- $1 $2 & npx vite-node /tmp/oficina/ferr/lista.mts -- $1 $2 > /tmp/l_$$; wait; cat /tmp/l_$$
