#!/bin/sh
set -efu

if ! printf '%s\n' "${PUBLIC_ORIGIN:-}" | grep -Eq '^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?$'; then
  echo 'PUBLIC_ORIGIN must be an HTTPS origin without a path' >&2
  exit 1
fi

addresses=$(printf '%s' "${TRUSTED_EDGE_ADDRESSES:-}" | tr ',' ' ')
if [ -z "$(printf '%s' "$addresses" | tr -d '[:space:]')" ]; then
  echo 'TRUSTED_EDGE_ADDRESSES must contain the addresses of the ingress proxies' >&2
  exit 1
fi

> /etc/nginx/arcatv-realip.inc
> /etc/nginx/arcatv-ingress.inc
> /etc/nginx/arcatv-cloudflare-tunnel.inc
for address in $addresses; do
  if ! printf '%s\n' "$address" | grep -Eq '^([0-9.]+|[0-9a-fA-F:]+)(/[1-9][0-9]{0,2})?$'; then
    echo 'Invalid TRUSTED_EDGE_ADDRESSES entry. Use IP addresses or restricted CIDRs.' >&2
    exit 1
  fi
  printf 'set_real_ip_from %s;\n' "$address" >> /etc/nginx/arcatv-realip.inc
  printf '%s 1;\n' "$address" >> /etc/nginx/arcatv-ingress.inc
done

if [ -n "${CLOUDFLARE_TUNNEL_PEER:-}" ]; then
  if ! printf '%s\n' "$CLOUDFLARE_TUNNEL_PEER" | grep -Eq '^([0-9.]+|[0-9a-fA-F:]+)$'; then
    echo 'CLOUDFLARE_TUNNEL_PEER must be the exact source address of the trusted tunnel' >&2
    exit 1
  fi
  printf '%s 1;\n' "$CLOUDFLARE_TUNNEL_PEER" > /etc/nginx/arcatv-cloudflare-tunnel.inc
fi
