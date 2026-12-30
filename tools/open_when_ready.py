"""Oeffnet den Browser, sobald der lokale Server antwortet (Starthilfe von START.bat und start.sh)."""
import time
import urllib.request
import webbrowser

URL = "http://127.0.0.1:8000/"
for _ in range(120):
    try:
        urllib.request.urlopen(URL, timeout=1)
        webbrowser.open(URL)
        break
    except Exception:
        time.sleep(0.5)
