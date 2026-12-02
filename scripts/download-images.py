# Download all product images from their CDN imageUrl into images/
# Usage: python3 scripts/download-images.py
# Reads data/foger/catalog.json, fetches each imageUrl, saves to imageFile.
# No image is invented: products with no imageUrl are skipped and noted.

import json, os, urllib.request
cat=json.load(open("data/foger/catalog.json"))
prods=cat["products"] if isinstance(cat, dict) else cat
for r in prods:
    url=r.get("imageUrl"); f=r.get("imageFile")
    if not url or not f:
        print("SKIP no image:", r.get("flavorName"), r.get("series")); continue
    os.makedirs(os.path.dirname(f), exist_ok=True)
    if os.path.exists(f): continue
    req=urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0"})
    data=urllib.request.urlopen(req, timeout=30).read()
    open(f,"wb").write(data)
    print("saved", f, len(data))
