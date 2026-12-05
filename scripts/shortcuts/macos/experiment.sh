#!/bin/bash
# Versuche auf dem Mac (läuft nach dem Start des Kiepe-Servers in e2e.sh, braucht dessen Funktionen und $CODE)
EXP=/tmp/kiepe-exp; rm -rf $EXP
node scripts/shortcuts/macos/experiment.mjs $EXP > $EXP.names
while IFS= read -r name; do
  log "Versuch: $name"
  plutil -convert binary1 -o "$EXP/$name.bin.shortcut" "$EXP/$name.plist"
  if shortcuts sign --mode anyone --input "$EXP/$name.bin.shortcut" --output "$EXP/$name.shortcut" > "$OUT/sign-$name.txt" 2>&1; then
    log "  mit shortcuts sign signiert"
  else
    log "  shortcuts sign: $(head -c 200 "$OUT/sign-$name.txt" | tr '\n' ' ') → HubSign"
    node -e 'const fs=require("fs");fs.writeFileSync("/tmp/hs.json",JSON.stringify({shortcutName:process.argv[1],shortcut:fs.readFileSync(process.argv[2],"utf8")}))' "$name" "$EXP/$name.plist"
    curl -sS -o "$EXP/$name.shortcut" -X POST https://hubsign.routinehub.services/sign -H 'Content-Type: application/json' --data-binary @/tmp/hs.json
  fi
  head -c 4 "$EXP/$name.shortcut" | grep -q AEA1 || { log "  ✗ nicht signiert"; continue; }
  open "$EXP/$name.shortcut"; sleep 5
  snap "exp-import-$(echo "$name" | tr ' ' '-')"
  dialogs > "$OUT/dialog-exp-import-$(echo "$name" | tr ' ' '-').txt"
  if grep -q "Kiepe-Code\|Set Up\|Einrichten" "$OUT/dialog-exp-import-$(echo "$name" | tr ' ' '-').txt"; then
    log "  Einrichtungsfrage erscheint"
    echo -n "$CODE" | pbcopy
    osascript -e 'tell application "System Events" to tell process "Shortcuts" to keystroke "v" using command down' ; sleep 1
    snap "exp-frage-$(echo "$name" | tr ' ' '-')"
  fi
  r=$(add_shortcut click); log "  $r"; sleep 4
  snap "exp-nach-klick-$(echo "$name" | tr ' ' '-')"
  dialogs > "$OUT/dialog-exp-klick-$(echo "$name" | tr ' ' '-').txt"
  for k in 1 2 3; do shortcuts list 2>/dev/null | grep -qx "$name" && break; r=$(add_shortcut click); log "  nochmal: $r"; sleep 4; snap "exp-klick$k-$(echo "$name" | tr ' ' '-')"; done
  shortcuts list 2>/dev/null | grep -qx "$name" && log "  ✓ importiert" || { log "  ✗ nicht importiert"; continue; }
  run "$name" "exp-$(echo "$name" | tr ' ' '-')"
done < $EXP.names
