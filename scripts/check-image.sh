#!/usr/bin/env bash
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would rewrite /data.
# SRV-9: starts an image with the same limits as compose.yml, and waits until it answers.
set -euo pipefail
image=$1
name=wims-image-check
trap 'docker rm --force --volumes $name > /dev/null 2>&1 || true' EXIT
docker run --detach --name $name --init --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges:true --volume /data "$image" > /dev/null
for _ in $(seq 60); do
  state=$(docker inspect --format '{{.State.Health.Status}}' $name)
  if [ "$state" = healthy ]; then
    echo "Healthy on $(docker exec $name node -p process.arch)"
    # Photos need the native image library for this kind of computer.
    docker exec $name node --input-type=module -e "
      import sharp from 'sharp';
      const out = await sharp({ create: { width: 40, height: 30, channels: 3, background: 'teal' } }).jpeg().toBuffer();
      console.log('Made a photo of', out.length, 'bytes');"
    exit 0
  fi
  sleep 1
done
docker logs $name
exit 1
