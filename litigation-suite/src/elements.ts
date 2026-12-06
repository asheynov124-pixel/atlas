// Element maps for the claims this practice sees most. Each element carries its authority so the lawyer can
// check it. `checked` is the date the citation and wording were last compared with a primary source; an entry
// without one came from memory and is labelled "unverified" wherever it is shown.

export interface Element { id: string; text: string; authority: string; checked?: string }
export interface Claim { id: string; name: string; elements: Element[]; defenses: Element[] }

const V = "2026-12-04";
// Compared with the words of the cited opinion on this date: the element sentence was read in the decision itself.
const V2 = "2026-12-06";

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
      { id: "lad-class", text: "Plaintiff belongs to a protected class.", authority: "Zive v. Stanley Roberts, Inc., 182 N.J. 436, 457-58 (2005); see N.J.S.A. 10:5-12(a)", checked: V2 },
      { id: "lad-qualified", text: "Plaintiff was performing the job before the adverse action (objectively qualified for the position).", authority: "Zive v. Stanley Roberts, Inc., 182 N.J. 436 (2005)", checked: V },
      { id: "lad-adverse", text: "Plaintiff nevertheless was fired (the adverse employment action).", authority: "Zive v. Stanley Roberts, Inc., 182 N.J. 436, 457-58 (2005)", checked: V2 },
      { id: "lad-inference", text: "The employer sought someone to perform the same work after plaintiff left.", authority: "Zive v. Stanley Roberts, Inc., 182 N.J. 436, 457-58 (2005)", checked: V2 },
    ],
    defenses: [
      { id: "lad-reason", text: "The employer articulated a legitimate, non-discriminatory reason for the termination, and plaintiff cannot show the reason was a pretext for discrimination (falsity alone is not enough; discriminatory intent must be shown).", authority: "Zive v. Stanley Roberts, Inc., 182 N.J. 436, 449, 458 (2005)", checked: V2 },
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
      { id: "ret-protected", text: "Plaintiff engaged in a protected activity known by the employer.", authority: "Craig v. Suburban Cablevision, Inc., 140 N.J. 623, 629-30 (1995); see N.J.S.A. 10:5-12(d)", checked: V2 },
      { id: "ret-adverse", text: "Thereafter the employer unlawfully retaliated against plaintiff.", authority: "Craig v. Suburban Cablevision, Inc., 140 N.J. 623, 629-30 (1995)", checked: V2 },
      { id: "ret-causal", text: "Plaintiff's participation in the protected activity caused the retaliation.", authority: "Craig v. Suburban Cablevision, Inc., 140 N.J. 623, 629-30 (1995)", checked: V2 },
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
  {
    id: "cepa",
    name: "Conscientious Employee Protection Act (N.J.S.A. 34:19-3)",
    elements: [
      { id: "cepa-belief", text: "Plaintiff reasonably believed the employer's conduct violated a law, a rule or regulation, or a clear mandate of public policy.", authority: "Dzwonar v. McDevitt, 177 N.J. 451 (2003)", checked: V2 },
      { id: "cepa-activity", text: "Plaintiff performed a whistle-blowing activity described in N.J.S.A. 34:19-3.", authority: "Dzwonar v. McDevitt, 177 N.J. 451 (2003)", checked: V2 },
      { id: "cepa-adverse", text: "An adverse employment action was taken against plaintiff.", authority: "Dzwonar v. McDevitt, 177 N.J. 451 (2003)", checked: V2 },
      { id: "cepa-causal", text: "A causal connection exists between the whistle-blowing activity and the adverse employment action.", authority: "Dzwonar v. McDevitt, 177 N.J. 451 (2003)", checked: V2 },
    ],
    defenses: [
      { id: "cepa-sol", text: "The action was filed more than one year after the retaliatory act.", authority: "N.J.S.A. 34:19-5", checked: V2 },
      { id: "cepa-waiver", text: "Filing the CEPA action waived the rights and remedies available under any other contract, collective bargaining agreement, State law, rule or regulation, or the common law.", authority: "N.J.S.A. 34:19-8", checked: V2 },
    ],
  },
  {
    id: "negligence",
    name: "Negligence",
    elements: [
      { id: "neg-duty", text: "Defendant owed plaintiff a duty of care.", authority: "Townsend v. Pierre, 221 N.J. 36 (2015)", checked: V2 },
      { id: "neg-breach", text: "Defendant breached that duty.", authority: "Townsend v. Pierre, 221 N.J. 36 (2015)", checked: V2 },
      { id: "neg-cause", text: "The breach proximately caused the injury.", authority: "Townsend v. Pierre, 221 N.J. 36 (2015)", checked: V2 },
      { id: "neg-damages", text: "Plaintiff suffered actual damages.", authority: "Townsend v. Pierre, 221 N.J. 36 (2015)", checked: V2 },
    ],
    defenses: [
      { id: "neg-comparative", text: "Plaintiff's own negligence was greater than the defendant's, which bars recovery, or reduces it in proportion.", authority: "N.J.S.A. 2A:15-5.1", checked: V2 },
      { id: "neg-sol", text: "The action was filed more than two years after the claim accrued.", authority: "N.J.S.A. 2A:14-2(a)", checked: V2 },
    ],
  },
  {
    id: "breach-of-contract",
    name: "Breach of contract",
    elements: [
      { id: "con-contract", text: "The parties entered into a contract containing certain terms.", authority: "Globe Motor Co. v. Igdalev, 225 N.J. 469 (2016)", checked: V2 },
      { id: "con-performed", text: "Plaintiff did what the contract required plaintiff to do.", authority: "Globe Motor Co. v. Igdalev, 225 N.J. 469 (2016)", checked: V2 },
      { id: "con-breach", text: "Defendant did not do what the contract required defendant to do.", authority: "Globe Motor Co. v. Igdalev, 225 N.J. 469 (2016)", checked: V2 },
      { id: "con-loss", text: "Defendant's breach caused a loss to plaintiff.", authority: "Globe Motor Co. v. Igdalev, 225 N.J. 469 (2016)", checked: V2 },
    ],
    defenses: [
      { id: "con-sol", text: "The action was filed more than six years after the cause of action accrued (a contract for the sale of goods is governed by N.J.S.A. 12A:2-725 instead).", authority: "N.J.S.A. 2A:14-1(a), (b)", checked: V2 },
    ],
  },
  {
    id: "cfa",
    name: "Consumer Fraud Act (N.J.S.A. 56:8-2, 56:8-19)",
    elements: [
      { id: "cfa-unlawful", text: "Defendant engaged in unlawful conduct.", authority: "Bosland v. Warnock Dodge, Inc., 197 N.J. 543 (2009)", checked: V2 },
      { id: "cfa-loss", text: "Plaintiff suffered an ascertainable loss of money or property.", authority: "Bosland v. Warnock Dodge, Inc., 197 N.J. 543 (2009)", checked: V2 },
      { id: "cfa-causal", text: "There is a causal relationship between the unlawful conduct and the ascertainable loss.", authority: "Bosland v. Warnock Dodge, Inc., 197 N.J. 543 (2009)", checked: V2 },
    ],
    defenses: [],
  },
  {
    id: "section-1983",
    name: "42 U.S.C. § 1983",
    elements: [
      { id: "s1983-right", text: "Defendant's conduct deprived plaintiff of a right secured by the Constitution or laws of the United States.", authority: "West v. Atkins, 487 U.S. 42 (1988)", checked: V2 },
      { id: "s1983-color", text: "The deprivation was committed by a person acting under color of state law.", authority: "West v. Atkins, 487 U.S. 42 (1988)", checked: V2 },
    ],
    defenses: [
      { id: "s1983-qi", text: "The individual defendant is entitled to qualified immunity: the right was not clearly established at the time of the conduct.", authority: "Pearson v. Callahan, 555 U.S. 223 (2009)", checked: V2 },
      { id: "s1983-monell", text: "The public entity is liable only for its own policy or custom, not for its employees' acts on a respondeat superior theory.", authority: "Monell v. Department of Social Services, 436 U.S. 658 (1978)", checked: V2 },
    ],
  },
  {
    id: "good-faith",
    name: "Breach of the implied covenant of good faith and fair dealing",
    elements: [
      { id: "gf-contract", text: "The parties made a bargain: a contract whose benefit plaintiff claims.", authority: "Brunswick Hills Racquet Club, Inc. v. Route 18 Shopping Center Associates, 182 N.J. 210 (2005)", checked: V2 },
      { id: "gf-conduct", text: "Defendant engaged in conduct that denied plaintiff the benefit of the bargain originally intended by the parties.", authority: "Brunswick Hills Racquet Club, Inc. v. Route 18 Shopping Center Associates, 182 N.J. 210 (2005)", checked: V2 },
      { id: "gf-motive", text: "Defendant acted with bad motive or intention.", authority: "Brunswick Hills Racquet Club, Inc. v. Route 18 Shopping Center Associates, 182 N.J. 210 (2005) (citing Wilson v. Amerada Hess Corp., 168 N.J. 236, 251 (2001))", checked: V2 },
    ],
    defenses: [],
  },
  {
    id: "pierce",
    name: "Wrongful discharge contrary to public policy (Pierce)",
    elements: [
      { id: "pierce-discharge", text: "Plaintiff, an employee, was discharged.", authority: "Pierce v. Ortho Pharmaceutical Corp., 84 N.J. 58, 72 (1980)", checked: V2 },
      { id: "pierce-policy", text: "Plaintiff identifies a specific expression of a clear mandate of public policy, found in legislation, in administrative rules, regulations or decisions, in judicial decisions or, in certain instances, in a professional code of ethics.", authority: "Pierce v. Ortho Pharmaceutical Corp., 84 N.J. 58, 72 (1980)", checked: V2 },
      { id: "pierce-contrary", text: "The discharge was contrary to that mandate.", authority: "Pierce v. Ortho Pharmaceutical Corp., 84 N.J. 58, 72 (1980)", checked: V2 },
    ],
    defenses: [],
  },
  {
    id: "defamation",
    name: "Defamation (libel or slander)",
    elements: [
      { id: "def-statement", text: "Defendant asserted a false and defamatory statement concerning plaintiff.", authority: "DeAngelis v. Hill, 180 N.J. 1, 12-13 (2004)", checked: V2 },
      { id: "def-publication", text: "The statement was published, without privilege, to a third party.", authority: "DeAngelis v. Hill, 180 N.J. 1, 12-13 (2004)", checked: V2 },
      { id: "def-fault", text: "The publisher was at fault, at least negligent (a public official must show knowing or reckless falsity).", authority: "DeAngelis v. Hill, 180 N.J. 1, 12-13 (2004)", checked: V2 },
      { id: "def-damages", text: "Plaintiff was damaged.", authority: "DeAngelis v. Hill, 180 N.J. 1, 12-13 (2004)", checked: V2 },
    ],
    defenses: [
      { id: "def-sol", text: "The action was filed more than one year after the publication.", authority: "N.J.S.A. 2A:14-3", checked: V2 },
    ],
  },
];

export const claimById = (id: string) => CLAIMS.find((c) => c.id === id);
export const isVerified = (e: Element) => !!e.checked;
