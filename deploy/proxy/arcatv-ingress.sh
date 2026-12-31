#!/bin/sh
set -efu

target=/etc/nginx/arcatv-ingress.conf
hostname=${TRUSTED_EDGE_HOSTNAME:-}

if [ -n "$hostname" ] && ! printf '%s\n' "$hostname" | grep -Eq '^[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]$'; then
  echo 'TRUSTED_EDGE_HOSTNAME must be a DNS name' >&2
  exit 1
fi

render() {
  if [ -n "$hostname" ]; then
    # Use the absolute name to avoid matches in a DNS search suffix.
    addresses=$(getent ahosts "$hostname." 2>/dev/null | awk '{ print $1 }' | sort -u)
  else
    addresses=$(printf '%s' "${TRUSTED_EDGE_ADDRESSES:-}" | tr ',' ' ')
    if [ -z "$(printf '%s' "$addresses" | tr -d '[:space:]')" ]; then
      echo 'Set TRUSTED_EDGE_HOSTNAME or TRUSTED_EDGE_ADDRESSES for the ingress proxy' >&2
      return 1
    fi
  fi

  for address in $addresses; do
    if ! printf '%s\n' "$address" | grep -Eq '^([0-9.]+|[0-9a-fA-F:]+)(/[1-9][0-9]{0,2})?$'; then
      echo 'Invalid ingress address. Use IP addresses or restricted CIDRs.' >&2
      return 1
    fi
    printf 'set_real_ip_from %s;\n' "$address"
  done
  printf 'geo $realip_remote_addr $trusted_ingress {\n    default 0;\n'
  for address in $addresses; do
    printf '    %s 1;\n' "$address"
  done
  printf '}\n'
}

if [ "$1" = init ]; then
  render > "$target"
  exit
fi

work=$(mktemp -d /etc/nginx/arcatv-ingress.XXXXXX)
trap 'rm -f "$work/new" "$work/previous"; rmdir "$work"' EXIT

while sleep 3; do
  # The entrypoint starts this process before it execs the NGINX master.
  [ "$(cat /proc/1/comm)" = nginx ] && [ -s /run/nginx.pid ] || continue
  render > "$work/new" || continue
  cmp -s "$work/new" "$target" && continue
  cp "$target" "$work/previous"
  mv "$work/new" "$target"
  if nginx -t -q && nginx -s reload; then
    echo 'ArcaTV reloaded its trusted ingress addresses'
  else
    mv "$work/previous" "$target"
  fi
done
