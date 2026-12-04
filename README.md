# Causal Memory for LLM Agents

Mian Wu (Princeton University) · Yujia Zheng (University of Illinois Urbana-Champaign)

Interactive project page. Two agents price the same order from the same ledger. The Evaluation section compares memory use across 384 recorded decisions, and reports source attribution precision and recall across 378 audited decisions.

## Run locally

The page loads its data with `fetch`, so serve this folder with any static web server instead of opening `index.html` directly:

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Then open http://127.0.0.1:8000/.

## Offline edition

To build a single-file copy that opens without a server (Node.js 18 or later):

```sh
node build-offline.mjs "Causal Memory.html"
```

Newsreader and Schibsted Grotesk are distributed under the SIL Open Font License.
