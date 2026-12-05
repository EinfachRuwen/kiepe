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

# „Add Shortcut“ in der Einrichtungsfrage: das Feld ist mehrzeilig (Return macht nur eine neue Zeile), der Knopf
# hat keinen Titel → Klick an seine Lage: 23 pt links vom rechten Rand des Feldes, 69 pt unter seiner Unterkante
confirm_setup() {
  osascript <<'AS' 2>&1
set msg to ""
tell application "System Events" to tell process "Shortcuts"
  set frontmost to true
  delay 0.5
  set ws to every window
  repeat with w in ws
    set es to {}
    try
      set es to entire contents of w
    on error m
      set msg to msg & "[Fenster: " & m & "] "
    end try
    repeat with i from 1 to count of es
      set e to item i of es
      set r to ""
      try
        set r to role of e
      end try
      if r is "AXTextArea" then
        try
          set pp to position of e
          set ss to size of e
          set cx to (item 1 of pp) + (item 1 of ss) - 23
          set cy to (item 2 of pp) + (item 2 of ss) + 69
          click at {cx, cy}
          return "geklickt bei " & (cx as text) & "," & (cy as text)
        on error m
          set msg to msg & "[Feld: " & m & "] "
        end try
      end if
    end repeat
  end repeat
  return "kein Eingabefeld gefunden (" & (count of ws) & " Fenster) " & msg
end tell
AS
}

# install_shortcut <Datei> <Name> <Code>: öffnen, „Add Shortcut…“, Code in die Einrichtungsfrage, hinzufügen
install_shortcut() {
  local file="$1" name="$2" code="$3" tag; tag=$(echo "$name" | tr ' ' '-')
  open "$file"; sleep 5
  r=$(add_shortcut click); log "  Import $name: $r"; sleep 3
  snap "setup-$tag"
  dialogs > "$OUT/dialog-setup-$tag.txt"
  if [ -n "$code" ]; then
    echo -n "$code" | pbcopy
    osascript -e 'tell application "System Events" to tell process "Shortcuts" to keystroke "v" using command down'; sleep 1
  fi
  snap "setup-ausgefuellt-$tag"
  r=$(confirm_setup); log "  Einrichtung $name: $r"; sleep 4
  if shortcuts list 2>/dev/null | grep -qx "$name"; then log "  ✓ $name hinzugefügt"; else log "  ✗ $name nicht hinzugefügt"; snap "setup-fehler-$tag"; fi
}

# Apples Datenschutzabfrage „Allow … to send/connect to …“ bestätigen. Sie gehört einem Hintergrundprozess der
# Kurzbefehle, deshalb über alle Prozesse suchen; Knopf ganz rechts („Always Allow“ bzw. „Allow“)
allow_network() {
  osascript - "${1:-1}" "${2:-$OUT/abfrage-aufbau.txt}" <<'AS' 2>&1
on run argv
  set attempt to (item 1 of argv) as integer
  set dumpFile to item 2 of argv
  tell application "System Events"
    if not (exists process "ShortcutsViewService") then return ""
    set p to process "ShortcutsViewService"
    repeat with w in (every window of p)
      set es to {}
      try
        set es to entire contents of w
      end try
      set hit to false
      set isList to false
      set dump to ""
      set best to missing value
      set bx to -1
      set byy to -1
      repeat with i from 1 to count of es
        set e to item i of es
        try
          set r to role of e
          set t to ""
          try
            set t to (value of e) as text
          end try
          if t is "" or t is "missing value" then
            try
              set t to (name of e) as text
            end try
          end if
          set d to ""
          try
            set d to (description of e) as text
          end try
          set {ex, ey} to position of e
          set dump to dump & r & " | " & t & " | " & d & " | " & ex & "," & ey & linefeed
          if r is in {"AXTextField", "AXTextArea", "AXTable", "AXOutline", "AXList", "AXRow", "AXCell", "AXCollectionView"} then set isList to true
          if r is "AXStaticText" and (t starts with "Allow “" or t starts with "Erlauben, dass" or t contains "“ erlauben") then set hit to true
          if r is "AXButton" then
            if ey > byy or (ey = byy and ex > bx) then
              set best to e
              set bx to ex
              set byy to ey
            end if
          end if
        end try
      end repeat
      if best is not missing value then
        try
          set fh to open for access (POSIX file dumpFile) with write permission
          set eof of fh to 0
          write dump to fh as «class utf8»
          close access fh
        end try
      end if
      if (not hit) and (not isList) and best is not missing value and attempt > 1 then
        perform action "AXPress" of best
        return "Ergebnis gesehen, Knopf rechts unten gedrückt"
      end if
      if hit and best is not missing value then
        try
          set fh to open for access (POSIX file dumpFile) with write permission
          set eof of fh to 0
          write dump to fh as «class utf8»
          close access fh
        end try
        set {wd, ht} to size of best
        if attempt mod 3 is 1 then
          perform action "AXPress" of best
          return "erlaubt (AXPress " & bx & "," & byy & ")"
        else if attempt mod 3 is 2 then
          click best
          return "erlaubt (click " & bx & "," & byy & ")"
        else
          set frontmost of p to true
          click at {bx + wd / 2, byy + ht / 2}
          return "Klick an Position " & (bx + wd / 2) & "," & (byy + ht / 2)
        end if
      end if
    end repeat
  end tell
  return ""
end run
AS
}

# click_text <Text>: einen sichtbaren Text (z. B. Menüpunkt) in irgendeinem Fenster anklicken
click_text() {
  osascript - "$1" <<'AS' 2>&1
on run argv
  set want to item 1 of argv
  set skip to {"Dock", "SystemUIServer", "ControlCenter", "Spotlight", "WindowManager", "Finder", "Terminal", "NotificationCenter", "TextInputMenuAgent"}
  tell application "System Events"
    repeat with p in (every process)
      if (name of p) is not in skip then
        try
          repeat with w in (every window of p)
            set es to entire contents of w
            repeat with i from 1 to count of es
              set e to item i of es
              try
                set t to ""
                try
                  set t to (value of e) as text
                end try
                if t is "" or t is "missing value" then set t to (name of e) as text
                if t is want or t ends with (" " & want) then
                  set target to e
                  repeat 4 times
                    try
                      perform action "AXPress" of target
                      return (name of p) & ": " & t & " (AXPress auf " & (role of target) & ")"
                    end try
                    try
                      set target to value of attribute "AXParent" of target
                    on error
                      exit repeat
                    end try
                  end repeat
                  set {x, y} to position of e
                  set {wd, ht} to size of e
                  click at {x + wd / 2, y + ht / 2}
                  return (name of p) & ": " & t & " (Klick)"
                end if
              end try
            end repeat
          end repeat
        end try
      end if
    end repeat
  end tell
  return ""
end run
AS
}

# choose_menu <Text>: im Menü (Liste) die Zeile mit diesem Text auswählen und „Done“ drücken (so geht ein Menü auf dem Mac)
choose_menu() {
  osascript - "$@" <<'AS' 2>&1
on run argv
  tell application "System Events"
    if not (exists process "ShortcutsViewService") then return ""
    set p to process "ShortcutsViewService"
    repeat with w in (every window of p)
      set es to entire contents of w
      set rowsFound to {}
      set best to missing value
      set bx to -1
      set byy to -1
      set lastRow to missing value
      repeat with i from 1 to count of es
        set e to item i of es
        try
          set r to role of e
          if r is "AXRow" then set lastRow to e
          if r is "AXStaticText" and lastRow is not missing value then
            set t to ""
            try
              set t to (value of e) as text
            end try
            if t is "" or t is "missing value" then set t to (name of e) as text
            repeat with want in argv
              if t is (want as text) or t ends with (" " & (want as text)) then
                if rowsFound does not contain {lastRow} then set end of rowsFound to lastRow
              end if
            end repeat
          end if
          if r is "AXButton" then
            set {ex, ey} to position of e
            if ey > byy or (ey = byy and ex > bx) then
              set best to e
              set bx to ex
              set byy to ey
            end if
          end if
        end try
      end repeat
      -- „#n“: n-te Zeile (bei Mehrfachauswahl hat die Liste nur Kästchen, keine lesbaren Texte)
      set allRows to {}
      repeat with i from 1 to count of es
        try
          if role of (item i of es) is "AXRow" then set end of allRows to (item i of es)
        end try
      end repeat
      repeat with want in argv
        set wt to want as text
        if wt starts with "#" then
          set k to (text 2 thru -1 of wt) as integer
          if k ≤ (count of allRows) then
            set rw to item k of allRows
            set pressed to false
            try
              perform action "AXPress" of (checkbox 1 of UI element 1 of rw)
              set pressed to true
            end try
            if pressed then
              set end of rowsFound to missing value
            else
              set end of rowsFound to rw
            end if
          end if
        end if
      end repeat
      if (count of rowsFound) > 0 then
        repeat with rw in rowsFound
          if contents of rw is missing value then
            delay 0.3
          else
          try
            set value of attribute "AXSelected" of rw to true
          on error m
            return "Auswahl ging nicht: " & m
          end try
          delay 0.4
          end if
        end repeat
        delay 0.5
        if best is not missing value then perform action "AXPress" of best
        return ((count of rowsFound) as text) & " Zeile(n) gewählt, Done gedrückt"
      end if
    end repeat
  end tell
  return ""
end run
AS
}

# show_error <Bezeichnung>: bei „Please choose a value …“ auf „Show“ drücken → die Kurzbefehle-App zeigt die
# fehlerhafte Aktion; Bildschirmfoto und Texte des Editors festhalten
show_error() {
  local label="$1"
  r=$(osascript <<'AS' 2>&1
tell application "System Events"
  repeat with p in (every process)
    try
      repeat with w in (every window of p)
        set es to entire contents of w
        set hit to false
        repeat with e in es
          try
            if role of e is "AXStaticText" and ((value of e) as text) contains "choose a value" then set hit to true
          end try
        end repeat
        if hit then
          set best to missing value
          set bx to -1
          repeat with e in es
            try
              if role of e is "AXButton" then
                set {ex, ey} to position of e
                if ex > bx then
                  set best to e
                  set bx to ex
                end if
              end if
            end try
          end repeat
          perform action "AXPress" of best
          return "Show gedrückt (" & (name of p) & ")"
        end if
      end repeat
    end try
  end repeat
end tell
return "kein Fehlerfenster"
AS
)
  log "  Fehlerstelle: $r"
  sleep 6; snap "$label-fehlerstelle"
  osascript -e 'tell application "System Events" to tell process "Shortcuts" to set frontmost to true' >/dev/null 2>&1; sleep 2
  snap "$label-fehlerstelle-editor"
  dialogs > "$OUT/editor-$label.txt"
}

# run_steps <Name> <Bezeichnung> <Schritt>…: Kurzbefehl starten und nacheinander wählen (Kartenname, „A|B“ mehrere, „#2“ = 2. Zeile)
run_steps() {
  local name="$1" label="$2"; shift 2
  log "▶ $label ($*)"
  shortcuts run "$name" > "$OUT/run-$label.out" 2> "$OUT/run-$label.err" &
  local pid=$!
  local k=0
  for step in "$@"; do
    k=$((k+1))
    local r="" args
    IFS='|' read -r -a args <<< "$step"
    for i in $(seq 1 10); do
      sleep 2
      a=$(allow_network 1 "$OUT/fenster-$label-schritt$k.txt"); [ -n "$a" ] && log "  $a"
      r=$(choose_menu "${args[@]}"); [ -n "$r" ] && break
    done
    snap "$label-schritt$k"
    log "  Schritt $k („${step}“): ${r:-nicht gefunden}"
  done
  watch_run $pid "$label"
  wait $pid; local st=$?
  log "  Status $st | Ausgabe: $(head -c 300 "$OUT/run-$label.out" | tr '\n' ' ') | Fehler: $(head -c 300 "$OUT/run-$label.err" | tr '\n' ' ')"
}

# Fenster aller Prozesse (für das Protokoll, wenn etwas hängt)
windows_all() {
  osascript -e 'set o to ""
tell application "System Events"
repeat with p in (every process)
try
set c to count of windows of p
if c > 0 then set o to o & (name of p) & " (Hintergrund: " & (background only of p as text) & "): " & c & " Fenster" & linefeed
end try
end repeat
end tell
return o' 2>&1
}

# Dialoge beobachten, solange ein Kurzbefehl läuft (Bildschirmfotos, Texte, Netzwerk-Erlaubnis bestätigen)
watch_run() {
  local pid="$1" label="$2"
  for i in $(seq 1 12); do
    sleep 3
    kill -0 "$pid" 2>/dev/null || return 0
    snap "$label-$i"
    # Datenschutzabfrage erlauben; ein Ergebnis (Bildschirmfoto oben) mit „Done“ schließen
    r=$(allow_network $i "$OUT/fenster-$label-$i.txt"); [ -n "$r" ] && log "  $r"
    [ $i = 3 ] && windows_all > "$OUT/fenster-$label.txt"
  done
  log "  hängt, Bildschirm siehe $label"; kill "$pid" 2>/dev/null
}

# run_cli <Name> <Bezeichnung> [Eingabedatei]
run_cli() {
  local name="$1" label="$2" input="${3:-}"
  log "▶ $label"
  if [ -n "$input" ]; then shortcuts run "$name" -i "$input" > "$OUT/run-$label.out" 2> "$OUT/run-$label.err" & else shortcuts run "$name" > "$OUT/run-$label.out" 2> "$OUT/run-$label.err" & fi
  local pid=$!
  watch_run $pid "$label"
  wait $pid; local st=$?
  log "  Status $st | Ausgabe: $(head -c 300 "$OUT/run-$label.out" | tr '\n' ' ') | Fehler: $(head -c 400 "$OUT/run-$label.err" | tr '\n' ' ')"
  return $st
}

# run_text <Name> <Bezeichnung> <Text>: wie Teilen von Text (URL-Schema der Kurzbefehle-App)
run_text() {
  local name="$1" label="$2" text="$3"
  log "▶ $label"
  local url; url=$(node -e 'console.log("shortcuts://run-shortcut?name="+encodeURIComponent(process.argv[1])+"&input=text&text="+encodeURIComponent(process.argv[2]))' "$name" "$text")
  open "$url"
  for i in $(seq 1 8); do
    sleep 3; snap "$label-$i"
    r=$(allow_network $i "$OUT/fenster-$label-$i.txt"); [ -n "$r" ] && log "  $r"
    [ $i = 3 ] && windows_all > "$OUT/fenster-$label.txt"
  done
  # offenes Karten-Menü nach dem Teilen (z. B. „Rezept gespeichert“) schließen
  r=$(choose_menu "Fertig"); [ -n "$r" ] && log "  Menü geschlossen: $r"
}

api() { curl -s -H "authorization: Bearer $TOKEN" "$BASE/api/shortcut/$1"; }
FAILS=0
expect() { # expect <Beschreibung> <Befehl…>: Befehl muss gelingen
  local what="$1"; shift
  if "$@" >/dev/null 2>&1; then log "  ✅ $what"; else log "  ❌ $what"; FAILS=$((FAILS+1)); fi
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

# ---------- 2. Versuche (scripts/shortcuts/macos/experiment.sh) ----------
open -a Shortcuts; sleep 6
if [ -f scripts/shortcuts/macos/nur-versuch ]; then
  source scripts/shortcuts/macos/experiment.sh
  log "Nur Versuch (nur-versuch vorhanden) – fertig"; exit 0
fi

# ---------- 3. Import mit Einrichtungsfrage ----------
while IFS= read -r name; do
  install_shortcut "public/kurzbefehle/$name.shortcut" "$name" "$CODE"
done < <(node -pe 'require("./public/kurzbefehle/manifest.json").shortcuts.map(s=>s.name).join("\n")')
shortcuts list > "$OUT/list.txt" 2>&1; log "Bibliothek: $(tr '\n' '|' < "$OUT/list.txt")"

# ---------- 4. Ausführen und auf dem Server nachsehen ----------
printf 'Butter und Käse' > /tmp/einkauf.txt
run_cli "Auf die Einkaufsliste" "einkaufsliste" /tmp/einkauf.txt
expect "Butter steht auf der Liste" sh -c "curl -s -H 'authorization: Bearer $TOKEN' '$BASE/api/shortcut/list' | grep -q Butter"

run_cli "Was gibt es heute" "heute"
expect "„Was gibt es heute“ endet ohne Fehler" test ! -s "$OUT/run-heute.err"

run_cli "Ich gehe einkaufen" "einkaufen"
expect "„Ich gehe einkaufen“ endet ohne Fehler" test ! -s "$OUT/run-einkaufen.err"

run_text "Kiepe" "teilen-text" "Zucker, Mehl"
expect "Teilen an Kiepe: Zucker steht auf der Liste" sh -c "curl -s -H 'authorization: Bearer $TOKEN' '$BASE/api/shortcut/list' | grep -q Zucker"

printf 'Linsensuppe\n\nZutaten\n200 g rote Linsen\n1 Zwiebel\n2 Karotten\n\nZubereitung\n1. Zwiebel und Karotten klein schneiden und in Öl andünsten.\n2. Linsen und Brühe dazugeben und 20 Minuten köcheln lassen.\n' > /tmp/rezept.txt
run_text "Rezept an Kiepe" "rezept" "$(cat /tmp/rezept.txt)"
expect "Rezept „Linsensuppe“ ist in Kiepe" sh -c "curl -s -H 'authorization: Bearer $TOKEN' '$BASE/api/shortcut/recipes?q=Linsen' | grep -q Linsensuppe"

printf 'LIDL\nBananen 1,99 A\nMilch 1,19 A\nSUMME 3,18\n05.12.2026\n' > /tmp/bon.txt
cupsfilter /tmp/bon.txt > /tmp/bon.pdf 2>/dev/null
run_cli "Bon an Kiepe" "bon" /tmp/bon.pdf
expect "„Bon an Kiepe“ endet ohne Fehler" test ! -s "$OUT/run-bon.err"

run_steps "Kiepe" "menue-heute" "Heute" "Ok"
run_steps "Kiepe" "menue-essensplan" "Essensplan"
run_steps "Kiepe" "menue-verbindung" "Verbindung" "Passt"
OPEN_VORHER=$(curl -s -H "authorization: Bearer $TOKEN" "$BASE/api/shortcut/list" | node -pe 'JSON.parse(require("fs").readFileSync(0)).count')
run_steps "Kiepe" "menue-einkaufsliste" "Einkaufsliste" "#1|#2"
OPEN_NACHHER=$(curl -s -H "authorization: Bearer $TOKEN" "$BASE/api/shortcut/list" | node -pe 'JSON.parse(require("fs").readFileSync(0)).count')
expect "Einkaufsliste: zwei Karten abgehakt ($OPEN_VORHER → $OPEN_NACHHER offen)" test "$OPEN_NACHHER" -eq $((OPEN_VORHER-2))
run_steps "Kiepe" "menue-melden" "Einkauf melden" "Fehlt noch was?"
snap ende
# Was die Kurzbefehle angezeigt haben (Fenstertexte aller Schritte)
expect "„Was gibt es heute“ sagt, was geplant ist" sh -c "cat '$OUT'/fenster-heute-*.txt | grep -q 'heute Abend'"
expect "Menü → Heute zeigt den Tag" sh -c "cat '$OUT'/fenster-menue-heute-*.txt | grep -q 'heute Abend'"
expect "Menü → Essensplan zeigt die Woche" sh -c "cat '$OUT'/fenster-menue-essensplan-*.txt | grep -Eq '(Mo|Di|Mi|Do|Fr|Sa|So) [0-9]+\\.'"
expect "Hauptmenü zeigt Karten mit Live-Infos" sh -c "grep -q 'offen' '$OUT'/fenster-menue-heute-schritt1.txt && grep -q 'Verbunden als' '$OUT'/fenster-menue-heute-schritt1.txt"
expect "Menü → Verbindung meldet „Verbunden“" sh -c "cat '$OUT'/fenster-menue-verbindung-*.txt | grep -q 'Verbunden'"
expect "nirgends „Wähle einen Wert…“ oder ein Fehler (Fenster und Fehlerausgabe)" sh -c "! cat '$OUT'/fenster-*-*.txt '$OUT'/run-*.err | grep -Eiq 'choose a value|Wähle einen Wert|parameter|nicht wie erwartet|location doesn|error|Fehler'"
log "Fertig: $FAILS Prüfungen fehlgeschlagen"
exit $FAILS
