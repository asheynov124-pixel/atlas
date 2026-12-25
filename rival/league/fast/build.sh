#!/bin/sh
cd "$(dirname "$0")" && clang --target=wasm32 -O3 -msimd128 -mbulk-memory -ffp-contract=off -fno-builtin-memset -nostdlib -Wl,--no-entry -Wl,-z,stack-size=65536 -Wno-everything -o city.wasm city.c && ls -l city.wasm
