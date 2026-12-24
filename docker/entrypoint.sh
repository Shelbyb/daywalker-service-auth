#!/bin/sh
set -e

# Apply pending migrations before serving traffic. Prisma takes an advisory
# lock, so this is safe when several instances start at once. Set
# RUN_MIGRATIONS=false if you run migrations as a separate release step.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  prisma migrate deploy --schema ./prisma/schema.prisma
fi

# Bind on all interfaces, including loopback, so the container health check (127.0.0.1) can reach it.
# ECS sets HOSTNAME to the task's private hostname at runtime, which makes Next.js listen on that address only.
exec env HOSTNAME=0.0.0.0 node server.js
