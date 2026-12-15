#!/bin/sh
# Apply database migrations, then start the app.
set -e
node scripts/migrate.js
exec node build
