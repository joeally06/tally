#!/bin/sh
# Runs once, when the database volume is empty. Tally gets its own login, not the superuser.
set -eu
psql -v ON_ERROR_STOP=1 -v password="$TALLY_DB_PASSWORD" --username postgres <<'SQL'
CREATE ROLE tally LOGIN PASSWORD :'password';
CREATE DATABASE tally OWNER tally;
SQL
