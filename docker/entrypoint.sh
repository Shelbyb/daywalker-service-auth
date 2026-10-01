#!/bin/sh
set -e

# Apply pending migrations before serving traffic. Prisma takes an advisory
# lock, so this is safe when several instances start at once. Set
# RUN_MIGRATIONS=false if you run migrations as a separate release step.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  prisma migrate deploy --schema ./prisma/schema.prisma
fi

exec node server.js
