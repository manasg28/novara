#!/usr/bin/env bash
# D185 — LIVE SEARCH RANKING SWEEP (the owner's "there could be many more
# bugs lying" ask): 18 diverse queries — English, Punjabi, Hindi, remix,
# cover, live, loose spellings — against the running server. For each:
# the top-3 rows with title/artist/source, so exact matches and artist
# relevance can be judged against title-spam.
PORT="${1:-3000}"
QUERIES=(
  "Rap Killa"                      # the owner's exact repro (Punjabi)
  "karan aujla rap killa"          # artist + title
  "Brown Munde"                    # Punjabi exact
  "Excuses AP Dhillon"             # artist-qualified
  "Kesariya"                       # Bollywood exact (the rescue-killer title)
  "Kesariya Brahmastra"            # parenthetical-free intent
  "Tum Hi Ho"                      # Hindi exact
  "Tum Hi Ho Aashiqui 2"           # movie-qualified
  "Rap Killa Remix"                # derivative intent
  "Rap Killa lofi"                 # derivative intent (lofi)
  "Rap Killa cover"                # derivative intent (cover)
  "Rap Killa live"                 # live version
  "Supreme"                        # single-word Punjabi (spam-prone)
  "Supreme Shubh"                  # artist-qualified single word
  "After Hours"                    # English (the Weeknd)
  "After Hours the weeknd"         # artist-qualified
  "Sahiba"                         # single-word Punjabi
  "Sahiba Aditya Rikhari"          # artist-qualified
)
for q in "${QUERIES[@]}"; do
  enc=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$q" 2>/dev/null || node -e "console.log(encodeURIComponent(process.argv[1]))" "$q")
  echo "=== Q: $q"
  curl -s --max-time 25 "http://localhost:${PORT}/api/v1/catalog/search?q=${enc}&limit=6" \
    | python3 -c "
import json,sys
try:
    d=json.load(sys.stdin)
    ts=d.get('tracks') or []
    for i,t in enumerate(ts[:3]):
        print(f\"  {i+1}. [{t.get('sourceId','?')}] {t.get('title','?')} — {t.get('artistName','?')} ({t.get('durationMs',0)//1000}s)\")
    if not ts: print('  (no rows)')
except Exception as e:
    print('  PARSE FAIL:', e)
"
done
