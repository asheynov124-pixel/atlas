// Element maps for the claims this practice sees most. Each element carries its authority so the lawyer can
// check it. `checked` is the date the citation and wording were last compared with a primary source; an entry
// without one came from memory and is labelled "unverified" wherever it is shown.

export interface Element { id: string; text: string; authority: string; checked?: string }
export interface Claim { id: string; name: string; elements: Element[]; defenses: Element[] }

const V = "2026-12-04";

export const CLAIMS: Claim[] = [
  {
    id: "tca-dangerous-condition",
    name: "Tort Claims Act: dangerous condition of public property (N.J.S.A. 59:4-2)",
    elements: [
      { id: "dc-condition", text: "The property was in a dangerous condition at the time of the injury: a condition that creates a substantial risk of injury when the property is used with due care in a reasonably foreseeable manner.", authority: "N.J.S.A. 59:4-2; N.J.S.A. 59:4-1(a)", checked: V },
      { id: "dc-cause", text: "The dangerous condition proximately caused the injury.", authority: "N.J.S.A. 59:4-2", checked: V },
      { id: "dc-foreseeable", text: "The dangerous condition created a reasonably foreseeable risk of the kind of injury that was incurred.", authority: "N.J.S.A. 59:4-2", checked: V },
      { id: "dc-notice", text: "Either a public employee's negligent or wrongful act or omission within the scope of employment created the condition, or the entity had actual or constructive notice of it a sufficient time before the injury to have taken measures to protect against it.", authority: "N.J.S.A. 59:4-2(a), (b); N.J.S.A. 59:4-3", checked: V },
      { id: "dc-palpable", text: "The action the entity took to protect against the condition, or its failure to act, was palpably unreasonable.", authority: "N.J.S.A. 59:4-2", checked: V },
    ],
    defenses: [
      { id: "tca-notice-of-claim", text: "Plaintiff did not present a notice of claim within 90 days of accrual and obtained no leave to file late.", authority: "N.J.S.A. 59:8-8; N.J.S.A. 59:8-9", checked: V },
      { id: "tca-threshold", text: "Plaintiff cannot recover for pain and suffering: no permanent loss of a bodily function, permanent disfigurement or dismemberment with medical treatment expenses over $3,600.", authority: "N.J.S.A. 59:9-2(d)(2)(a) (as restructured by P.L.2025, c.29); Brooks v. Odom, 150 N.J. 395 (1997) (the loss must be substantial)", checked: V },
      { id: "tca-discretion", text: "The injury resulted from the exercise of judgment or discretion vested in the entity.", authority: "N.J.S.A. 59:2-3", checked: V },
    ],
  },
  {
    id: "lad-discrimination",
    name: "LAD: discriminatory discharge or other adverse action (N.J.S.A. 10:5-12(a))",
    elements: [
      { id: "lad-class", text: "Plaintiff belongs to a protected class.", authority: "from memory: N.J.S.A. 10:5-12(a); Zive v. Stanley Roberts, Inc., 182 N.J. 436 (2005)" },
      { id: "lad-qualified", text: "Plaintiff was performing the job before the adverse action (objectively qualified for the position).", authority: "Zive v. Stanley Roberts, Inc., 182 N.J. 436 (2005)", checked: V },
      { id: "lad-adverse", text: "Plaintiff suffered an adverse employment action.", authority: "from memory: Zive v. Stanley Roberts, Inc., 182 N.J. 436 (2005)" },
      { id: "lad-inference", text: "The employer sought someone else to do the same work, or the circumstances otherwise give rise to an inference of discrimination.", authority: "from memory: Zive v. Stanley Roberts, Inc., 182 N.J. 436 (2005)" },
    ],
    defenses: [
      { id: "lad-reason", text: "The employer had a legitimate, non-discriminatory reason for the action, and the record does not show the reason was a pretext.", authority: "from memory: Zive v. Stanley Roberts, Inc., 182 N.J. 436 (2005)" },
      { id: "lad-sol", text: "The claim was filed more than two years after it accrued.", authority: "Montells v. Haynes, 133 N.J. 282 (1993)", checked: V },
    ],
  },
  {
    id: "lad-hostile-environment",
    name: "LAD: hostile work environment",
    elements: [
      { id: "hwe-butfor", text: "The conduct would not have occurred but for the employee's protected characteristic.", authority: "Lehmann v. Toys 'R' Us, Inc., 132 N.J. 587 (1993)", checked: V },
      { id: "hwe-severe", text: "The conduct was severe or pervasive enough", authority: "Lehmann v. Toys 'R' Us, Inc., 132 N.J. 587 (1993)", checked: V },
      { id: "hwe-reasonable", text: "to make a reasonable person of the same protected class believe (the Court wrote \"reasonable woman\" in a sex-harassment case)", authority: "Lehmann v. Toys 'R' Us, Inc., 132 N.J. 587 (1993)", checked: V },
      { id: "hwe-altered", text: "that the conditions of employment were altered and the working environment was hostile or abusive.", authority: "Lehmann v. Toys 'R' Us, Inc., 132 N.J. 587 (1993)", checked: V },
    ],
    defenses: [],
  },
  {
    id: "lad-retaliation",
    name: "LAD: retaliation (N.J.S.A. 10:5-12(d))",
    elements: [
      { id: "ret-protected", text: "Plaintiff engaged in protected activity known to the employer.", authority: "from memory: Craig v. Suburban Cablevision, Inc., 140 N.J. 623 (1995); see N.J.S.A. 10:5-12(d)" },
      { id: "ret-adverse", text: "Plaintiff was then subjected to an adverse employment decision.", authority: "from memory: Craig v. Suburban Cablevision, Inc., 140 N.J. 623 (1995)" },
      { id: "ret-causal", text: "There is a causal link between the protected activity and the adverse decision.", authority: "from memory: Craig v. Suburban Cablevision, Inc., 140 N.J. 623 (1995)" },
    ],
    defenses: [],
  },
  {
    id: "njcra",
    name: "New Jersey Civil Rights Act (N.J.S.A. 10:6-2(c))",
    elements: [
      { id: "cra-right", text: "The Constitution or laws of the United States or of New Jersey conferred a substantive right on the plaintiff.", authority: "N.J.S.A. 10:6-2(c); Tumpson v. Farina, 218 N.J. 450 (2014)", checked: V },
      { id: "cra-deprived", text: "The defendant deprived the plaintiff of that right, or interfered or attempted to interfere with it by threats, intimidation or coercion.", authority: "N.J.S.A. 10:6-2(c)", checked: V },
      { id: "cra-color", text: "The defendant was acting under color of law.", authority: "N.J.S.A. 10:6-2(c)", checked: V },
    ],
    defenses: [],
  },
];

export const claimById = (id: string) => CLAIMS.find((c) => c.id === id);
export const isVerified = (e: Element) => !!e.checked;
