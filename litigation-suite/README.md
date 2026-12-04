# Litigation Suite

An AI litigation workbench for a small New Jersey defense practice, built into Word and a companion PDF workspace.
The rule the whole product follows: every sentence it writes must point at its proof, either a page and line in
the record or a quoted passage of an authority.

## What works today (v0.1): Record Check

The first slice of the summary judgment package. It needs no AI model and no cloud account, so client
documents never leave the computer.

- **Index a matter folder.** Exhibits named `Ex. A - Rivera Dep.pdf`, `Ex. B - Okafor Cert.txt` and so on are read
  down to page and line. Deposition transcripts are recognised and indexed by their printed page numbers.
- **Check a statement of material facts or a brief.** For each record cite (`Ex. A at 44:1-4`, `Exhibit C at 2`,
  `Okafor Cert. ¶ 4`, `Rivera Dep. 44:24-45:2`) it reports:
  - a numbered fact with no record cite (R. 4:46-2(a) / L. Civ. R. 56.1(a));
  - an exhibit that is not in the record, or a page, line or paragraph that does not exist;
  - a date or amount in the statement that is not in the cited passage;
  - a cited passage that shares almost no words with the statement;
  - an unpublished opinion (R. 1:36-3 reminder in state court).
- **Draft a responding statement shell.** Each of the movant's paragraphs restated, a response slot, and a drafting
  note quoting what the cited record actually says.
- **Check a responding statement.** Every movant paragraph answered; every dispute backed by a record cite.
- **Word task pane.** Runs the check on the open document, jumps to the paragraph, and inserts the findings as comments.

### Known limits

- The support check is a word-overlap screen. A cite whose passage says the *opposite* of the statement can pass
  (there is a test that documents this). Catching it is the job of the AI comparison layer, which is not built yet.
- Scanned PDFs without a text layer are not read; they need OCR first.
- The Word task pane has been exercised in a browser against a stand-in for Word, not inside Word itself.
- Rule references were written from memory and have not been checked against the current rules.

## Try it

```
npm install
npm run sample                      # writes a fictional matter to sample-matter/
npx tsx src/cli.ts index --matter sample-matter
npx tsx src/cli.ts check "sample-matter/Plaintiff SUMF.docx" --matter sample-matter
npx tsx src/cli.ts respond "sample-matter/Plaintiff SUMF.docx" --matter sample-matter -o response.docx --forum dnj
npm test
```

Word task pane: `npm run build:addin`, then `MATTER_DIR=<folder> TLS_CERT=<cert> TLS_KEY=<key> npm run serve`
and sideload `addin/manifest.xml`. Word only loads add-ins over HTTPS, so a locally trusted certificate is required.

## Roadmap

| Phase | Scope |
|---|---|
| 1. Summary judgment | Record Check (done). Next: AI comparison of statement against passage, statement of facts built from the record, element map for Title 59 / LAD / Civil Rights Act claims, exhibit set with counsel's certification. |
| 2. Cite-check and citator | Existence and quotation check for every authority; treatment classification with the quoted language as proof; table of authorities; a published accuracy benchmark. |
| 3. Research | Cited memos on NJ and Third Circuit law with adverse authority first; closest-case search; statute history. |
| 4. Discovery | Written discovery and objections, privilege log, Bates stamping, deposition outlines and digests written into the PDF, impeachment finder, expert critique. |
| 5. Strategy and trial | Case theory, chronology, proof chart, in limine motions, jury charges, cross outlines. |

Decisions already made: first user is one lawyer, then the firm; NJ state courts, D.N.J. and the Third Circuit;
files live in SharePoint / OneDrive; AI models must run inside a cloud account the firm controls; the PDF side is a
companion workspace that writes standard annotations Acrobat displays.
