#!/usr/bin/env python3
"""Bon-PDFs aus einem Ordner in die Kiepe-Bon-Ablage laden (z. B. die Ausgabe von kaufland-bons oder ein Sync-Ordner).

Aufruf:  KIEPE_URL=https://kiepe.example KIEPE_TOKEN=kp_... python3 bons-import.py /pfad/zu/bons [--merchant Kaufland] [--kind groceries]

- Liest den Text des PDFs mit `pdftotext` (Paket poppler-utils), Kiepe erkennt daraus Positionen, Summe, Datum, Händler.
- Jede Datei bekommt eine feste externalId (Dateiname bzw. Kaufland-Bon-ID): mehrfaches Ausführen legt nichts doppelt an.
- Bereits gesendete Dateien merkt sich das Skript in .kiepe-sent im Ordner (spart Upload); täglich per cron/systemd starten.
Nur Python-Standardbibliothek.
"""
import argparse, base64, hashlib, json, os, pathlib, re, subprocess, sys, urllib.request

def text_of(pdf: pathlib.Path) -> str:
    try:
        return subprocess.run(['pdftotext', '-layout', str(pdf), '-'], capture_output=True, text=True, timeout=60).stdout
    except FileNotFoundError:
        sys.exit('pdftotext fehlt: apt install poppler-utils (bzw. brew install poppler)')

def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('folder'); ap.add_argument('--merchant'); ap.add_argument('--kind', choices=['groceries', 'other'])
    ap.add_argument('--max-mb', type=float, default=1.2, help='Original nur bis zu dieser Größe mitsenden (ohne R2: 1.2, mit R2: 10)')
    a = ap.parse_args()
    url, token = os.environ.get('KIEPE_URL', '').rstrip('/'), os.environ.get('KIEPE_TOKEN', '')
    if not url or not token: sys.exit('KIEPE_URL und KIEPE_TOKEN setzen')
    root = pathlib.Path(a.folder)
    state = root / '.kiepe-sent'
    sent = set(state.read_text().split()) if state.exists() else set()
    new = 0
    for pdf in sorted(root.rglob('*.pdf')):
        data = pdf.read_bytes()
        h = hashlib.sha256(data).hexdigest()[:24]
        if h in sent: continue
        m = re.match(r'(\d{4}-\d{2}-\d{2})_(.+)$', pdf.stem)  # kaufland-bons: 2026-12-04_<id>.pdf
        body = {'text': text_of(pdf), 'externalId': f'kaufland:{m.group(2)}' if m else f'file:{h}', 'source': 'import'}
        if m: body['date'] = m.group(1); body.setdefault('merchant', 'Kaufland')
        if a.merchant: body['merchant'] = a.merchant
        if a.kind: body['kind'] = a.kind
        if len(data) <= a.max_mb * 1e6: body['file'] = 'data:application/pdf;base64,' + base64.b64encode(data).decode()
        req = urllib.request.Request(f'{url}/api/receipts', data=json.dumps(body).encode(), method='POST',
                                     headers={'authorization': f'Bearer {token}', 'content-type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=60) as r: res = json.load(r)
        except urllib.error.HTTPError as e:
            print(f'{pdf.name}: Fehler {e.code} {e.read().decode()[:200]}', file=sys.stderr); continue
        print(f"{pdf.name}: {'schon da' if res.get('duplicate') else 'neu'} – {res.get('merchant')} {res.get('date')} {res.get('totalCents', 0) / 100:.2f} € ({res.get('lines')} Positionen)")
        sent.add(h); new += 1
        state.write_text('\n'.join(sorted(sent)))
    print(f'{new} Datei(en) gesendet')

if __name__ == '__main__':
    main()
