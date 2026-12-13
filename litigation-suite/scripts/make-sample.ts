// Builds a wholly fictional matter (Rivera v. Township of Eastfield) for testing and demos.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Document, LevelFormat, Packer, Paragraph } from "docx";
import { PDFDocument, StandardFonts } from "pdf-lib";

const TRANSCRIPT: string[][] = [
  [ // printed page 44
    "Q. Ms. Rivera, where were you walking on the", "morning of March 3, 2023?", "A. On the sidewalk along Maple Avenue, in front", "of the municipal library.",
    "Q. What time was it?", "A. About 7:15 in the morning. It was still", "fairly dark out.", "Q. Had you walked that route before?",
    "A. Almost every day for two years.", "Q. Had you seen the raised slab before that", "morning?", "A. Yes. I had noticed it a few weeks earlier.",
    "Q. Did you report it to anyone at the Township?", "A. No, I did not.", "Q. Why not?", "A. I assumed they already knew about it.",
    "Q. What were you looking at when you fell?", "A. I was looking at my phone.", "Q. Were you reading something?", "A. A text message from my daughter.",
    "Q. What happened next?", "A. My right foot caught the edge and I went", "down on my left wrist.", "Q. Did anyone see you fall?", "A. Not that I know of.",
  ],
  [ // printed page 45
    "Q. How high was the raised edge?", "A. I would say about an inch and a half.", "Q. Did you measure it?", "A. No. That is my estimate.",
    "Q. Did you take photographs that day?", "A. My husband took some two days later.", "Q. Where did you go for treatment?", "A. Eastfield General, the emergency room.",
    "Q. What was the diagnosis?", "A. A fractured left wrist.", "Q. Did you have surgery?", "A. No. I wore a cast for six weeks.",
    "Q. Have you returned to work?", "A. Yes, I went back on April 24, 2023.", "Q. Do you have any restrictions now?", "A. I cannot lift more than ten pounds with",
    "that hand.", "Q. Has any doctor told you that is permanent?", "A. Dr. Lin said it might improve.", "Q. Did you file a notice of claim?",
    "A. My lawyer did.", "Q. Do you know when?", "A. I believe it was in July.", "Q. July of 2023?", "A. Yes.",
  ],
];

const CERT = `CERTIFICATION OF DANIEL OKAFOR

1. I am the Superintendent of the Department of Public Works of the Township of Eastfield and have held that position since 2016.
2. The Department inspects Township sidewalks on a rotating schedule. Maple Avenue was last inspected before the incident on October 12, 2022.
3. The October 12, 2022 inspection recorded no defect on the sidewalk in front of the municipal library.
4. The Department keeps a log of resident complaints. I searched the log for January 1, 2020 through March 3, 2023 and found no complaint about the Maple Avenue sidewalk.
5. The Township received the notice of claim in this matter on July 14, 2023.
`;

const REPORT = [
  ["TOWNSHIP OF EASTFIELD POLICE DEPARTMENT", "INCIDENT REPORT 23-01877", "Date of incident: March 3, 2023", "Reporting officer: Ptl. S. Brandt", "Location: Maple Avenue at municipal library", "Complainant: Elena Rivera"],
  ["NARRATIVE", "Complainant states she tripped on an uneven sidewalk slab at about 0715 hours.", "Complainant declined an ambulance and was driven to the hospital by her husband.", "Officer observed one sidewalk slab raised above the adjoining slab. No measurement was taken.", "Weather was clear and dry."],
];

// Plaintiff's statement of material facts, with errors planted for the checker to catch.
export const SUMF = [
  "On March 3, 2023, plaintiff was walking on the sidewalk along Maple Avenue in front of the municipal library. Ex. A at 44:1-4.", // sound
  "Plaintiff fell at about 7:15 in the morning on March 13, 2023. Ex. A at 44:5-7; Ex. C at 1.", // wrong date
  "The raised edge of the sidewalk slab measured three inches.", // no cite
  "The Township had received prior complaints about the sidewalk. Okafor Cert. ¶ 4.", // record says the opposite: caught only as overlap passes, kept as an honest limit
  "Plaintiff underwent surgery to repair her wrist. Ex. A at 45:11-12.", // record says no surgery
  "Photographs of the sidewalk show its condition. Ex. F at 2.", // no such exhibit
  "Plaintiff returned to work on April 24, 2023. Rivera Dep. 45:13-14.", // sound, alias cite
  "The Township's engineer approved the sidewalk design in 1998. Ex. A at 47:3-9.", // page not in record
  "The Township conducts a rigorous pothole remediation program funded by state grants. Ex. A at 45:7-8.", // unsupported
];

export async function makeSample(dir: string) {
  await mkdir(dir, { recursive: true });
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Courier);
  TRANSCRIPT.forEach((lines, i) => {
    const page = pdf.addPage([612, 792]);
    page.drawText(String(44 + i), { x: 520, y: 750, size: 10, font });
    lines.forEach((t, l) => page.drawText(`${String(l + 1).padStart(2)}    ${t}`, { x: 72, y: 720 - l * 26, size: 10, font }));
  });
  await writeFile(join(dir, "Ex. A - Rivera Dep.pdf"), await pdf.save());

  await writeFile(join(dir, "Ex. B - Okafor Cert.txt"), CERT);

  const rep = await PDFDocument.create();
  const helv = await rep.embedFont(StandardFonts.Helvetica);
  for (const lines of REPORT) {
    const page = rep.addPage([612, 792]);
    lines.forEach((t, l) => page.drawText(t, { x: 72, y: 720 - l * 24, size: 11, font: helv }));
  }
  await writeFile(join(dir, "Ex. C - Incident Report.pdf"), await rep.save());

  const doc = new Document({
    numbering: { config: [{ reference: "facts", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: "left" }] }] },
    sections: [{ children: [
      new Paragraph("PLAINTIFF'S STATEMENT OF MATERIAL FACTS"),
      ...SUMF.map((t) => new Paragraph({ text: t, numbering: { reference: "facts", level: 0 } })), // Word auto-numbering: numbers are not in the text
      new Paragraph("See Diaz v. Borough of Hillcrest, No. A-1234-21 (App. Div. May 2, 2023)."),
    ] }],
  });
  await writeFile(join(dir, "Plaintiff SUMF.docx"), await Packer.toBuffer(doc));
  // Something to try the Discovery menu on: document responses with the usual vices, and a privilege log with thin entries.
  const responses = [
    "PLAINTIFF'S RESPONSES TO DEFENDANT'S FIRST REQUEST FOR PRODUCTION OF DOCUMENTS",
    "GENERAL OBJECTIONS",
    "Plaintiff objects to each request to the extent it is overly broad.",
    "REQUEST NO. 1: All photographs of the scene.",
    "RESPONSE TO REQUEST NO. 1: Plaintiff objects to this request as overly broad, unduly burdensome and vague. Subject to and without waiving these objections, Plaintiff will produce responsive documents.",
    "REQUEST NO. 2: All medical records for treatment after March 3, 2023.",
    "RESPONSE TO REQUEST NO. 2: See documents produced herewith at RIV000001-RIV000212. No documents are being withheld.",
    "REQUEST NO. 3: All communications with the Township.",
    "RESPONSE TO REQUEST NO. 3: Plaintiff objects on the basis of attorney-client privilege.",
  ];
  await writeFile(join(dir, "Plaintiff Responses to Document Requests (practice).docx"), await Packer.toBuffer(new Document({ sections: [{ children: responses.map((t) => new Paragraph(t)) }] })));
  await writeFile(join(dir, "Privilege Log (practice).csv"), `Bates,Date,Author,Recipients,Privilege,Description
RIV-P001,2024-03-01,m.rivera@mail.example,counsel@lawfirm.example,Attorney-Client,"E-mail to counsel requesting legal advice on the notice of claim, with draft response"
RIV-P002,2024-03-02,m.rivera@mail.example,d.rivera@mail.example,Attorney-Client,Legal advice
RIV-P003,,m.rivera@mail.example,"counsel@lawfirm.example; adjuster@insurer.example",Work Product,"Memo on the fall, prepared at counsel's request"
RIV-P004,2024-03-05,counsel@lawfirm.example,m.rivera@mail.example,,Letter
`);
}

if (process.argv[1]?.endsWith("make-sample.ts")) {
  const dir = process.argv[2] ?? "sample-matter";
  await makeSample(dir);
  console.log(`Sample matter written to ${dir}`);
}
