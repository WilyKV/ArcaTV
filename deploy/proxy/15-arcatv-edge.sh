#!/bin/sh
set -efu

if ! printf '%s\n' "${PUBLIC_ORIGIN:-}" | grep -Eq '^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?$'; then
  echo 'PUBLIC_ORIGIN must be an HTTPS origin without a path' >&2
  exit 1
fi

> /etc/nginx/arcatv-cloudflare-tunnel.inc

if [ -n "${CLOUDFLARE_TUNNEL_PEER:-}" ]; then
  if ! printf '%s\n' "$CLOUDFLARE_TUNNEL_PEER" | grep -Eq '^([0-9.]+|[0-9a-fA-F:]+)$'; then
    echo 'CLOUDFLARE_TUNNEL_PEER must be the exact source address of the trusted tunnel' >&2
    exit 1
  fi
  printf '%s 1;\n' "$CLOUDFLARE_TUNNEL_PEER" > /etc/nginx/arcatv-cloudflare-tunnel.inc
fi

arcatv-ingress init
if [ -n "${TRUSTED_EDGE_HOSTNAME:-}" ]; then
  arcatv-ingress watch &
fi
