#!/bin/sh
set -efu

image=${1:-arcatv-proxy:ci}
prefix="arcatv-ingress-$(date +%s)-$$"
network="$prefix"
origin="$prefix-origin"
proxy="$prefix-proxy"
old_edge="$prefix-old"
new_edge="$prefix-new"

cleanup() {
  docker rm -f "$origin" "$proxy" "$old_edge" "$new_edge" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT

if [ -n "${ARCATV_INGRESS_TEST_SUBNET:-}" ]; then
  set -- --subnet "$ARCATV_INGRESS_TEST_SUBNET"
else
  set --
fi
docker network create --internal "$@" "$network" >/dev/null
docker run -d --name "$origin" --network "$network" --network-alias web --entrypoint sh "$image" \
  -ec 'printf "events {} http { server { listen 3000; return 200; } }\n" > /tmp/origin.conf; exec nginx -c /tmp/origin.conf -g "daemon off;"' >/dev/null
docker run -d --name "$old_edge" --network "$network" --network-alias edge \
  --entrypoint sleep "$image" 600 >/dev/null
docker run -d --name "$proxy" --network "$network" --network-alias ingress \
  -e PUBLIC_ORIGIN=https://arcatv.example.test \
  -e TRUSTED_EDGE_HOSTNAME="edge.$network" \
  -e TRUSTED_EDGE_ADDRESSES=192.0.2.1 "$image" >/dev/null

wait_for_status() {
  source=$1
  expected=$2
  for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
    response=$(docker exec "$source" wget -T 2 -S -O /dev/null --header 'X-Forwarded-Proto: https' \
      http://ingress/ 2>&1 || true)
    if printf '%s\n' "$response" | grep -Eq "HTTP/1.[01] $expected "; then
      return
    fi
    sleep 1
  done
  printf 'Expected HTTP %s from %s. Last response:\n%s\n' "$expected" "$source" "$response" >&2
  docker logs "$proxy" >&2
  return 1
}

wait_for_status "$old_edge" 200
old_address=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$old_edge")
docker network disconnect "$network" "$old_edge"
docker network connect --ip "$old_address" "$network" "$old_edge"
wait_for_status "$old_edge" 403

docker run -d --name "$new_edge" --network "$network" --network-alias edge \
  --entrypoint sleep "$image" 600 >/dev/null
wait_for_status "$new_edge" 200
wait_for_status "$old_edge" 403
docker restart "$proxy" >/dev/null
wait_for_status "$new_edge" 200
wait_for_status "$old_edge" 403
printf 'Ingress followed the relay address change and recovered after a proxy restart.\n'
