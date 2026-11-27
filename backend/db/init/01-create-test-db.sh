#!/bin/bash
# Executed by the official postgres image on FIRST start only (empty volume).
# Creates a separate database for automated tests so tests never touch dev data.
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  CREATE DATABASE "${POSTGRES_DB}_test" OWNER "${POSTGRES_USER}";
EOSQL

echo "Created test database ${POSTGRES_DB}_test"
