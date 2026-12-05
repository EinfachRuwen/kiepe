#!/bin/bash
# Echter Testlauf der fertigen Kurzbefehle auf einem Mac (GitHub Actions, macos-latest):
# Kiepe lokal starten, die signierten Kurzbefehle in die Kurzbefehle-App importieren, ausführen, Dialoge
# automatisch beantworten. Ergebnisse und Bildschirmfotos nach out/. Aufruf: scripts/shortcuts/macos/e2e.sh
set -u
OUT="${OUT:-out}"; mkdir -p "$OUT"
BASE=http://127.0.0.1:8787
n=0
snap() { n=$((n+1)); screencapture -x "$OUT/$(printf %02d $n)-$1.png" 2>/dev/null || true; }
log() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$OUT/log.txt"; }

# Alle sichtbaren Fenster mit Texten und Knöpfen (für das Protokoll)
dialogs() {
  osascript <<'AS' 2>&1
on txt(e, k)
  try
    if k is "name" then return (name of e) as text
    if k is "value" then return (value of e) as text
    if k is "description" then return (description of e) as text
  end try
  return ""
end txt
set out to ""
tell application "System Events"
  repeat with p in (every process whose background only is false)
    try
      repeat with w in (every window of p)
        set out to out & "▶ " & (name of p) & " – " & my txt(w, "name") & linefeed
        set es to {}
        try
          set es to entire contents of w
        end try
        repeat with e in es
          try
            set r to role of e
            if r is in {"AXStaticText", "AXButton", "AXTextField", "AXTextArea", "AXHeading", "AXMenuItem", "AXCell"} then
              set out to out & "   " & r & ": " & my txt(e, "name") & " | " & my txt(e, "value") & " | " & my txt(e, "description") & linefeed
            end if
          end try
        end repeat
      end repeat
    end try
  end repeat
end tell
return out
AS
}

# Knopf mit einem dieser Titel/Beschreibungen in irgendeinem Fenster klicken
click_any() {
  osascript - "$@" <<'AS' 2>&1
on run argv
  tell application "System Events"
    repeat with p in (every process whose background only is false)
      try
        repeat with w in (every window of p)
          repeat with e in (entire contents of w)
            try
              if role of e is "AXButton" then
                set t to ""
                try
                  set t to (title of e) as text
                end try
                set d to ""
                try
                  set d to (description of e) as text
                end try
                repeat with want in argv
                  if t is (want as text) or d is (want as text) then
                    set frontmost of p to true
                    click e
                    return "geklickt: " & (name of p) & " / " & want
                  end if
                end repeat
              end if
            end try
          end repeat
        end repeat
      end try
    end repeat
  end tell
  return ""
end run
AS
}

# „Add Shortcut“ im Importfenster: der Knopf hat für die Bedienhilfen keinen Titel, deshalb über seine Lage
# (rechts neben der Kachel, unter dem Namen)
add_shortcut() {
  osascript - "$1" <<'AS' 2>&1
on run argv
  try
    tell application "System Events" to tell process "Shortcuts"
      set frontmost to true
      delay 0.5
      set w to (first window whose name is not "All Shortcuts")
      set {ox, oy} to position of w
      if (item 1 of argv) is "return" then
        keystroke return
        return "Eingabetaste"
      end if
      click at {ox + 241, oy + 137}
      return "geklickt bei " & ((ox + 241) as text) & "," & ((oy + 137) as text)
    end tell
  on error m
    return "Fehler: " & m
  end try
end run
AS
}

# run <Name> <Bezeichnung> [Eingabedatei]: startet, beantwortet Dialoge, sammelt Ausgabe und Fehler
run() {
  local name="$1" label="$2" input="${3:-}"
  log "▶ $label"
  if [ -n "$input" ]; then shortcuts run "$name" -i "$input" > "$OUT/run-$label.out" 2> "$OUT/run-$label.err" & else shortcuts run "$name" > "$OUT/run-$label.out" 2> "$OUT/run-$label.err" & fi
  local pid=$!
  for i in $(seq 1 15); do
    sleep 3
    kill -0 $pid 2>/dev/null || break
    snap "$label-$i"
    dialogs > "$OUT/dialog-$label-$i.txt"
    r=$(click_any "Always Allow" "Immer erlauben" "Allow" "Erlauben" "OK" "Done" "Fertig"); [ -n "$r" ] && log "  $r"
  done
  if kill -0 $pid 2>/dev/null; then log "  hängt noch, abgebrochen"; snap "$label-haengt"; dialogs > "$OUT/dialog-$label-haengt.txt"; kill $pid; fi
  wait $pid; local st=$?
  log "  Ende mit Status $st; Ausgabe: $(head -c 300 "$OUT/run-$label.out" | tr '\n' ' ') Fehler: $(head -c 500 "$OUT/run-$label.err" | tr '\n' ' ')"
}

# ---------- 1. Kiepe-Server ----------
log "Kiepe bauen und starten"
npm ci --no-audit --no-fund >/dev/null 2>&1 && npm run build >/dev/null 2>&1 || { log "Build fehlgeschlagen"; exit 1; }
node -e '
const fs=require("fs");let t=fs.readFileSync("wrangler.jsonc","utf8").replace(/^\s*\/\/.*$/mg,"").replace(/,(\s*[}\]])/g,"$1");
const c=JSON.parse(t);delete c.ai;c.main=process.cwd()+"/worker/index.ts";c.assets.directory=process.cwd()+"/dist";delete c.d1_databases[0].migrations_dir;
fs.writeFileSync("/tmp/kiepe-wrangler.json",JSON.stringify(c))'
npx wrangler dev -c /tmp/kiepe-wrangler.json --port 8787 --ip 127.0.0.1 > "$OUT/wrangler.log" 2>&1 &
for i in $(seq 1 90); do curl -sf "$BASE/api/instance" >/dev/null && break; sleep 1; done
CSRF=$(curl -s -c /tmp/jar -H 'content-type: application/json' -d '{"name":"Ada","email":"ada@example.org","password":"sehr-geheim-123","lang":"de"}' "$BASE/api/setup" | node -pe 'JSON.parse(require("fs").readFileSync(0)).csrf')
TOKEN=$(curl -s -b /tmp/jar -H "x-csrf-token: $CSRF" -H 'content-type: application/json' -d '{"name":"Kurzbefehle (Mac-Test)","scopes":["read","write"]}' "$BASE/api/tokens" | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
[ -n "$TOKEN" ] && [ "$TOKEN" != undefined ] || { log "kein Token"; exit 1; }
CODE=$(node -e 'console.log(JSON.stringify({kiepe:"setup",url:process.argv[1],token:process.argv[2]}))' "$BASE" "$TOKEN")
curl -s -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"text":"Milch, Brot, Eier"}' "$BASE/api/shortcut/add" > /dev/null
log "Server läuft, Token angelegt"

# Versuche (einzelne Fähigkeiten)
source scripts/shortcuts/macos/experiment.sh

# Ordner „Kurzbefehle“ wie auf einem iPhone mit iCloud Drive (auf dem Test-Mac ist niemand bei iCloud angemeldet)
mkdir -p "$HOME/Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents"
log "Ordner: $(ls -d "$HOME/Library/Mobile Documents/"* 2>/dev/null | tr '\n' ' ')"
defaults read com.apple.shortcuts > "$OUT/defaults-shortcuts.txt" 2>&1 || true

# ---------- 2. Import ----------
open -a Shortcuts; sleep 6
while IFS= read -r name; do
  log "Import: $name"
  open "public/kurzbefehle/$name.shortcut"; sleep 5
  r=$(add_shortcut click); log "  $r"; sleep 4
  if ! shortcuts list 2>/dev/null | grep -qx "$name"; then r=$(add_shortcut return); log "  $r"; sleep 4; fi
  shortcuts list 2>/dev/null | grep -qx "$name" && log "  ✓ in der Bibliothek" || log "  ✗ nicht importiert"
  snap "import-$(echo "$name" | tr ' ' '-')"
  dialogs > "$OUT/dialog-import-$(echo "$name" | tr ' ' '-').txt"
done < <(node -pe 'require("./public/kurzbefehle/manifest.json").shortcuts.map(s=>s.name).join("\n")')
snap import
shortcuts list > "$OUT/list.txt" 2>&1; log "Bibliothek: $(tr '\n' '|' < "$OUT/list.txt")"

# ---------- 3. Ausführen ----------
echo -n "$CODE" | pbcopy
run "Was gibt es heute" "1-einrichten-zwischenablage"
log "Verbindungsdatei: $(find "$HOME/Library" -name 'kiepe-verbindung.txt' 2>/dev/null | head -3 | tr '\n' ' ')"
run "Was gibt es heute" "2-was-gibt-es-heute"
run "Ich gehe einkaufen" "3-ich-gehe-einkaufen"
find "$HOME/Library" -maxdepth 6 -iname '*kiepe*' 2>/dev/null > "$OUT/kiepe-dateien.txt"
log "Fertig"
