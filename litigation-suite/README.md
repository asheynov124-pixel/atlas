# Litigation Suite

A litigation workbench for a small New Jersey defense practice: a Word task pane, a companion PDF workspace, and a
command line. One rule runs through all of it: **every sentence it produces must point at its proof**, a page and
line of the record or the quoted words of an opinion, and a quotation that cannot be found where it is said to be is
thrown out before a lawyer sees it.

## What it does (v0.3)

| Area | Works with no AI and nothing leaving the computer | Adds when a model in the firm's cloud is configured |
|---|---|---|
| **Summary judgment** | Verify every record cite in a statement of facts or brief; draft a responding statement shell; check a responding statement; element maps for Title 59, LAD and Civil Rights Act claims | Read each statement against its cited passage (supports / partly / contradicts / silent); draft the statement of facts from the record, element by element, with gaps reported |
| **Authorities** | Find every case, statute, rule and unpublished opinion; citation-form screen; table of authorities (real page numbers from the filed PDF; Word's own TA/TOA fields from the pane) | With a case-law source: does the case exist, is the name right, is each quotation in the opinion, and how have later courts treated it, shown with the sentence that proves it. The model then weeds out signals aimed at a neighbouring case |
| **Research and statutes** | Statute map (subsections, defined terms, cross-references, shall/may, exceptions); amendment comparison, subsection by subsection; amendment history read from the source note, with a warning when a change postdates the claim | Memo written only from opinions actually retrieved, adverse authority first, every quotation verified, each authority run through the citator; text-first statute reading against the facts |
| **Brief writing** | Structure, length, facts without record cites, points without authority, label headings, conclusion without relief | Argument drafted only from verified facts and verified authorities; any paragraph citing outside them is struck |
| **Case strategy** | Tort Claims Act notice and limitations timeline; LAD two-year screen | Candid case assessment built on the proof chart: both sides' theories, element-by-element standing, motions, risks, next steps |
| **Discovery** | Response deadlines with their rules; screen written responses and draft the deficiency letter; privilege-log screen; Bates stamping with a production index; transcript index and search; expert-report screen (net opinion, Rule 26(a)(2)(B) contents) and expert deposition topics; SharePoint / OneDrive sync | Expert's assumed facts tested against the record; deposition digest by page and line, written into the PDF as bookmarks and highlights; impeachment finder (testimony against documents, both sides quoted); deposition outline |
| **Trial** | Chronology read off the record with cites; exhibit list; in limine issue spotter with cites; requests to charge and verdict-sheet questions from the element map | Proof chart: evidence, sponsoring witness and candid assessment for each element |
| **PDF workspace** | Browse and search the record, click a line to copy its cite, save highlights with notes into a working copy that Acrobat shows as ordinary comments | |

## Data handling

- The local service listens on this computer only, refuses requests from other sites, and reads one matter folder.
- AI is **off by default**. `LS_MODEL_PROVIDER=foundry` (Microsoft Foundry) or `bedrock` (Amazon Bedrock) points it at a
  deployment in the firm's own cloud account. `anthropic` uses a personal Claude API key for testing on the practice matter and public filings; it is not a firm-controlled cloud, says so wherever its name appears, and should not see client documents. Each AI command says which it used.
- The case-law source (CourtListener, `COURTLISTENER_TOKEN`) receives citations and search terms only, never client documents.
- Sign-in is off by default (one lawyer, one computer). With `LS_TENANT` and `LS_CLIENT_ID` set, every request needs the lawyer's own firm account and is logged; document text is never written to the log.
- Highlights and bookmarks go to `marked/` in the matter folder. Original exhibits are never altered.

## Install it (Mac)

1. Download **Litigation Suite** (`.dmg`) from the repository's Releases page, or from the latest "Litigation Suite (Mac app)" run under the Actions tab.
2. Open the `.dmg` and drag **Litigation Suite** into Applications.
3. Open it. The first time, macOS will say it cannot verify the developer: go to System Settings > Privacy & Security and click **Open Anyway**. (That step disappears once the app is signed with an Apple Developer ID.)
4. macOS asks for your password once, to trust the app's private certificate for this computer's own address. Word requires it.

The app opens on a fictional practice matter. **File > Open Matter Folder** points it at your own. **File > Settings** holds the Claude API key and the CourtListener token, encrypted with your keychain. **Help > Set Up the Word Panel** registers the panel; then in Word: Insert > Add-ins > My Add-ins > Developer Add-ins > Litigation Suite. Keep the app open while you use Word.

Without the app: double-click `Litigation Suite.command` in this folder (needs Node.js), or use the command line, `npx tsx src/cli.ts --help`. Developers: `npm install && npm test`, `npm run app`.

## What has and has not been proven

Tested here (58 automated tests, plus a browser run of the workspace and pane):

- every deterministic feature, on a fictional matter;
- every AI feature's guard rails, using a stand-in model that returns good answers, invented quotations and non-existent cites, to confirm the bad ones are rejected;
- **one recorded run of a real model** on the sample matter (`test/recorded.test.ts`). The suite's actual requests were answered by a real model and replayed through the guards. It caught the paragraph whose cited passage says the opposite (which the word screen passes), called a second contradiction and a silent cite correctly, and drafted 14 statement-of-facts paragraphs of which all 14 survived cite-and-quotation verification, with two elements honestly reported as unsupported. One clean fictional matter is an anecdote, not a measurement.

Not yet proven, in order of importance:

1. **No run through the firm's cloud.** The recorded run above went around the Foundry / Bedrock connection, which has never been exercised, and covered four of the AI features on one small matter. Quality on a real record is unmeasured.
2. **The suite's own case-law client has run live once, and it exposed a gap.** On 2026-12-04, with a real token, it resolved *Pena-Flores* and *Brill*, read five citing opinions each, and reported a fabricated citation as not found. But it read only the five newest citing opinions, so it missed *Witt* (2015) overruling *Pena-Flores* and called the case merely "cited". The client now asks first for citing opinions that use overruling language and name the case, then fills with recent ones. That fix is untested against the live service: the free tier's daily limit (about 125 requests) ran out. At roughly a dozen requests per authority, the free tier covers about ten authorities a day; a real brief needs a paid or donated higher limit.
3. **The Mac app builds and starts on a Mac; nobody has used it yet, and the Word panel has never run inside Word.** An automated build on a real Mac runs the tests, packages the installer, verifies its (ad hoc) signature and starts the app once, confirming the window loads the practice matter's record. Not covered there: the password prompt that trusts the certificate, the keychain-backed settings, and registering the panel with Word. The pane itself was driven in a browser against a stand-in for Word; the table-of-authorities button writes Word field codes and is the part most likely to need adjustment.
4. **Two real filings, no matter of the firm's own.** The files are public court filings and are not kept in this repository.
   - *Alasaad v. McAleenan*, No. 1:17-cv-11730 (D. Mass.): the plaintiffs' 189-paragraph statement of undisputed facts and five of its exhibits, including both Rule 30(b)(6) deposition transcripts. First run: 0 cites located. The statement writes "Exh. 13 (CBP 30(b)(6) depo.) at 85:3–12", "Id. at 47:5 – 15" and "Exhs. 15 & 16", and none of those forms was understood; numbered sub-headings also scrambled the paragraph count. After fixes: **175 record cites located in the real transcripts and exhibits, no false "cites nothing" or "page not found" errors**, 42 errors that are all exhibits not downloaded, and 13 paragraphs flagged for a lawyer's eye. Seven cites checked by hand land on the right testimony. Those 13 flags come from the word-overlap screen, which is blunt on question-and-answer testimony.
     A real model then read 89 of those paragraphs against their cited passages (the suite's exact requests, answered outside the suite and replayed through its guards, `scripts/ai-compare-capture.ts`): 51 supported, 38 only partly, none contradicted, and all 89 quotations it relied on were found verbatim in the record. The "partly" findings are the useful kind: a witness's "it seems to be indefinite" offered as "no limit", "could potentially be stored" offered as "will copy", counsel's question standing in for testimony. About nine are partly only because an exhibit the paragraph also cites was not downloaded. No lawyer has reviewed the 38.
   - *Ortiz v. Township of Woodbridge*, No. 2:19-cv-14139 (D.N.J.): the Township's brief, both moving Rule 56.1 statements and the plaintiff's response. It showed that `check` could not read a filed PDF, that scanned cites such as "895 F. 2d. 1469" were misread, and that 394 errors were really 14 missing exhibits. All fixed. Its transcripts are behind the PACER paywall.

   Still true: every fix above was made after seeing the failure, so the next real matter will find the next unhandled form. Scanned PDFs without a text layer are not read (OCR first).
5. **The citator is measured, and it is not Shepard's.** Two measurements, both without a model:
   - *Excerpts* (`npm run benchmark`): 30 passages from real opinions with known treatment (Brown on Plessy, Loper Bright on Chevron, Witt on Pena-Flores), eight of them traps where a harsh word sits beside the case but is aimed elsewhere. 26 of 30 labels right; 9 of 10 overrulings caught; no good case called bad; no trap fooled it. The rules were tuned on 15 of these (15 of 15). On the 15 held back it first scored 10, catching 3 of 5 negative treatments; a later general fix (pronouns such as "this famous observation") brought that to 11 and 4 of 5.
   - *Whole opinions from the live service* (`npx tsx scripts/citator-live.ts --proof`): 20 full opinions citing Pena-Flores, Brill, Conley and Lehmann, pulled from CourtListener on 2026-12-04. It located the target in all 20, flagged Witt ("the exigent-circumstances test in Cooke and Pena-Flores no longer applies") and Twombly, and flagged none of the 16 ordinary citations. It also flagged two opinions I had labelled ordinary; on reading them, it was right and I was wrong (a 2025 Third Circuit opinion: "The Supreme Court has overruled this standard"). Two rules were adjusted after the first pass over this set (a party *arguing* a case should be overturned is not a holding), so it is not a clean held-out score either.

   What this does not show: recall across a whole jurisdiction. Thirty passages and twenty opinions are a smoke test. It sees only the citing opinions CourtListener holds, reads no subsequent appellate history, and its misses fall toward silence. Use it as a second look before filing, never as the only one.
6. **Firm sign-in and SharePoint are built but have never met a real tenant.** `LS_TENANT` and `LS_CLIENT_ID` (an app registration in the firm's Microsoft Entra ID; no secret is stored) turn on two things: `sync` signs in by device code and pulls the matter folder, and the service refuses any request without a token from the firm's tenant and writes who-did-what to `audit.log` in the matter folder. Tested with locally signed tokens and recorded Microsoft responses. The Word pane asks Office for the token, which also needs the app's ID added to the manifest; that step is untested.
7. **One matter, one folder, one service.** Several lawyers can use a shared service and are identified, but there are no per-matter permissions or ethical walls yet: whoever can sign in can see the matter it serves.
8. **Not built:** fetching statute text from an official source (the lawyer pastes the text and source note); matching requests to charge to the Model Civil Jury Charges by number.

Rule and statute references were checked against primary or verbatim sources on 2026-12-04 (the njcourts.gov rules page
would not load, so court-rule text came from verbatim reproductions cross-checked with the 2026 omnibus rule order).
Element-map entries that were not checked are labelled "from memory" in `src/elements.ts` and print as "(unverified)".
