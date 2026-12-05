#!/bin/bash
# Versuche auf dem Mac (wird von e2e.sh eingebunden, wenn scripts/shortcuts/macos/nur-versuch existiert)
EXP=/tmp/kiepe-exp; rm -rf $EXP
node scripts/shortcuts/macos/experiment.mjs $EXP > $EXP.names
while IFS= read -r name; do
  log "Versuch: $name"
  node -e 'const fs=require("fs");fs.writeFileSync("/tmp/hs.json",JSON.stringify({shortcutName:process.argv[1],shortcut:fs.readFileSync(process.argv[2],"utf8")}))' "$name" "$EXP/$name.plist"
  for k in 1 2 3; do curl -sS -o "$EXP/$name.shortcut" -X POST https://hubsign.routinehub.services/sign -H 'Content-Type: application/json' --data-binary @/tmp/hs.json; head -c 4 "$EXP/$name.shortcut" | grep -q AEA1 && break; sleep 5; done
  head -c 4 "$EXP/$name.shortcut" | grep -q AEA1 || { log "  ✗ nicht signiert"; continue; }
  install_shortcut "$EXP/$name.shortcut" "$name" ""
done < $EXP.names
run_steps "Test Wert" "versuch-wert"
run_steps "Test Wahl" "versuch-wahl" "Heute"
run_steps "Test Wenn" "versuch-wenn" "Heute"
