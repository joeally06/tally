#!/bin/sh
# Writes one dump a day and keeps the newest 14. A day's dump is never written
# again, so a restart after losing the database cannot replace a good one.
while true; do
  file=/backups/tally-$(date +%Y-%m-%d).dump
  if [ ! -e "$file" ]; then
    if pg_dump -h db -U tally -Fc -f "$file.part" tally; then
      mv "$file.part" "$file"
      ls -1 /backups/tally-*.dump | sort -r | tail -n +15 | xargs -r rm -f
      echo "backup written: $file"
    else
      echo "backup failed; trying again in an hour" >&2
      rm -f "$file.part"
    fi
  fi
  sleep 3600
done
