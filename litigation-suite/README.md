# Litigation Suite

A litigation workbench for a small New Jersey defense practice: a Word task pane, a companion PDF workspace, and a
command line. One rule runs through all of it: **every sentence it produces must point at its proof**, a page and
line of the record or the quoted words of an opinion, and a quotation that cannot be found where it is said to be is
thrown out before a lawyer sees it.

## What it does (v0.2)

| Area | Works with no AI and nothing leaving the computer | Adds when a model in the firm's cloud is configured |
|---|---|---|
| **Summary judgment** | Verify every record cite in a statement of facts or brief; draft a responding statement shell; check a responding statement; element maps for Title 59, LAD and Civil Rights Act claims | Read each statement against its cited passage (supports / partly / contradicts / silent); draft the statement of facts from the record, element by element, with gaps reported |
| **Authorities** | Find every case, statute, rule and unpublished opinion; citation-form screen; table of authorities (real page numbers from the filed PDF; Word's own TA/TOA fields from the pane) | With a case-law source: does the case exist, is the name right, is each quotation in the opinion, and how have later courts treated it, shown with the sentence that proves it. The model then weeds out signals aimed at a neighbouring case |
| **Research** | | Memo written only from opinions actually retrieved, adverse authority first, every quotation verified, each authority run through the citator |
| **Discovery** | Response deadlines with their rules; screen written responses and draft the deficiency letter; privilege-log screen; Bates stamping with a production index; transcript index and search | Deposition digest by page and line, written into the PDF as bookmarks and highlights; impeachment finder (testimony against documents, both sides quoted); deposition outline |
| **Trial** | Chronology read off the record with cites; exhibit list | Proof chart: evidence, sponsoring witness and candid assessment for each element |
| **PDF workspace** | Browse and search the record, click a line to copy its cite, save highlights with notes into a working copy that Acrobat shows as ordinary comments | |

## Data handling

- The local service listens on this computer only, refuses requests from other sites, and reads one matter folder.
- AI is **off by default**. `LS_MODEL_PROVIDER=foundry` (Microsoft Foundry) or `bedrock` (Amazon Bedrock) points it at a
  deployment in the firm's own cloud account; there is no consumer-endpoint option. Each AI command says which deployment it used.
- The case-law source (CourtListener, `COURTLISTENER_TOKEN`) receives citations and search terms only, never client documents.
- Highlights and bookmarks go to `marked/` in the matter folder. Original exhibits are never altered.

## Try it

```
npm install && npm test
npm run sample                                  # fictional matter in sample-matter/
npx tsx src/cli.ts --help
npx tsx src/cli.ts check "sample-matter/Plaintiff SUMF.docx" --matter sample-matter
npx tsx src/cli.ts authorities brief.pdf -o toa.docx
npx tsx src/cli.ts deadline --event 2026-12-04
npx tsx src/cli.ts bates a.pdf b.pdf --prefix TWP -o production
npm run build:addin && MATTER_DIR=sample-matter PORT=3443 npm run serve   # then open http://localhost:3443/workspace.html
```

Word: sideload `addin/manifest.xml`. Word only loads add-ins over HTTPS, so also set `TLS_CERT` and `TLS_KEY` to a locally trusted certificate.

## What has and has not been proven

Tested here (35 automated tests, plus a browser run of the workspace and pane): every deterministic feature, on a
fictional matter; and every AI feature's guard rails, using a stand-in model that returns good answers, invented
quotations and non-existent cites to confirm the bad ones are rejected.

Not yet proven, in order of importance:

1. **No live model run.** The AI features have never been run against a real model, so the quality of their answers is unmeasured. That needs the firm's cloud deployment.
2. **No live case-law run.** The CourtListener client is tested against recorded response shapes, not the live service (no token here).
3. **Not run inside Word.** The pane was driven in a browser against a stand-in for Word. The table-of-authorities button writes Word field codes and is the part most likely to need adjustment in real Word.
4. **No real matter.** Transcript formats vary; scanned PDFs without a text layer are not read (OCR first).
5. **The citator has no benchmark.** Without the model review, treatment words near a citation can belong to a neighbouring case (a test documents this). Until it is measured against known-overruled cases, treat it as a second look, not a substitute for Shepard's or KeyCite.
6. **Not built:** SharePoint / OneDrive connection (it reads a synced folder), expert-report tools, in limine motions, jury charges, statute history, sign-in and multi-user use for the firm.

Rule and statute references were checked against primary or verbatim sources on 2026-12-04 (the njcourts.gov rules page
would not load, so court-rule text came from verbatim reproductions cross-checked with the 2026 omnibus rule order).
Element-map entries that were not checked are labelled "from memory" in `src/elements.ts` and print as "(unverified)".
