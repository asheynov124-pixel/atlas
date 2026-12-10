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
      { id: "s1983-right", text: "Defendant's conduct deprived plaintiff of a right secured by the Constitution or laws of the United States.", authority: "West v. Atkins, 487 U.S. 42, 48 (1988)", checked: V2 },
      { id: "s1983-color", text: "The deprivation was committed by a person acting under color of state law.", authority: "West v. Atkins, 487 U.S. 42, 48 (1988)", checked: V2 },
    ],
    defenses: [
      { id: "s1983-qi", text: "The individual defendant is entitled to qualified immunity: the right was not clearly established at the time of the conduct.", authority: "Pearson v. Callahan, 555 U.S. 223 (2009)", checked: V2 },
      { id: "s1983-monell", text: "The public entity is liable only for its own policy or custom, not for its employees' acts on a respondeat superior theory.", authority: "Monell v. Department of Social Services, 436 U.S. 658, 691, 694 (1978)", checked: V2 },
      { id: "s1983-sol", text: "The claim was filed more than two years after it accrued: a section 1983 claim arising in New Jersey borrows the two-year personal-injury period.", authority: "Dique v. New Jersey State Police, 603 F.3d 181 (3d Cir. 2010); N.J.S.A. 2A:14-2", checked: V2 },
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
  {
    id: "monell",
    name: "42 U.S.C. § 1983: municipal liability (Monell)",
    elements: [
      { id: "mon-violation", text: "An employee or agent of the entity deprived plaintiff of a federal right.", authority: "Monell v. Department of Social Services, 436 U.S. 658, 691, 694 (1978)", checked: V2 },
      { id: "mon-policy", text: "The injury was inflicted by execution of the entity's policy or custom, whether made by its lawmakers or by those whose edicts or acts may fairly be said to represent official policy; a failure to train counts only where it amounts to deliberate indifference to the rights of the people the employees deal with.", authority: "Monell, 436 U.S. at 694; City of Canton v. Harris, 489 U.S. 378, 388-89 (1989)", checked: V2 },
      { id: "mon-cause", text: "Through its deliberate conduct the entity was the moving force behind the injury: a direct causal link between the municipal action and the deprivation.", authority: "Board of County Commissioners of Bryan County v. Brown, 520 U.S. 397, 404 (1997)", checked: V2 },
    ],
    defenses: [
      { id: "mon-respondeat", text: "The complaint pleads only that the entity employed the wrongdoer: there is no respondeat superior liability under section 1983.", authority: "Monell v. Department of Social Services, 436 U.S. 658, 691 (1978)", checked: V2 },
      { id: "s1983-sol", text: "The claim was filed more than two years after it accrued.", authority: "Dique v. New Jersey State Police, 603 F.3d 181 (3d Cir. 2010); N.J.S.A. 2A:14-2", checked: V2 },
    ],
  },
  {
    id: "fraud",
    name: "Common-law fraud",
    elements: [
      { id: "fr-misrep", text: "Defendant made a material misrepresentation of a presently existing or past fact.", authority: "Gennari v. Weichert Co. Realtors, 148 N.J. 582, 610 (1997)", checked: V2 },
      { id: "fr-scienter", text: "Defendant knew or believed it was false.", authority: "Gennari v. Weichert Co. Realtors, 148 N.J. 582, 610 (1997)", checked: V2 },
      { id: "fr-intent", text: "Defendant intended that the other person rely on it.", authority: "Gennari v. Weichert Co. Realtors, 148 N.J. 582, 610 (1997)", checked: V2 },
      { id: "fr-reliance", text: "The other person reasonably relied on it.", authority: "Gennari v. Weichert Co. Realtors, 148 N.J. 582, 610 (1997)", checked: V2 },
      { id: "fr-damages", text: "Damages resulted.", authority: "Gennari v. Weichert Co. Realtors, 148 N.J. 582, 610 (1997)", checked: V2 },
    ],
    defenses: [
      { id: "fr-particularity", text: "The complaint does not plead the fraud with particularity: the particulars of the wrong, with dates and items where necessary.", authority: "R. 4:5-8(a); Fed. R. Civ. P. 9(b)", checked: V2 },
      { id: "biz-sol", text: "The action was filed more than six years after the cause of action accrued.", authority: "N.J.S.A. 2A:14-1(a)", checked: V2 },
    ],
  },
  {
    id: "tortious-interference",
    name: "Tortious interference with a contract or prospective economic advantage",
    elements: [
      { id: "ti-right", text: "Plaintiff had a protectable right: a prospective economic or contractual relationship giving rise to a reasonable expectation of economic advantage.", authority: "Printing Mart-Morristown v. Sharp Electronics Corp., 116 N.J. 739, 751 (1989)", checked: V2 },
      { id: "ti-malice", text: "The interference was done intentionally and with malice, meaning without justification or excuse.", authority: "Printing Mart-Morristown v. Sharp Electronics Corp., 116 N.J. 739, 751 (1989)", checked: V2 },
      { id: "ti-cause", text: "The interference caused the loss of the prospective gain: but for it, there was a reasonable probability plaintiff would have received the anticipated benefit.", authority: "Printing Mart-Morristown v. Sharp Electronics Corp., 116 N.J. 739, 751 (1989)", checked: V2 },
      { id: "ti-damage", text: "The injury caused damage.", authority: "Printing Mart-Morristown v. Sharp Electronics Corp., 116 N.J. 739, 752 (1989)", checked: V2 },
    ],
    defenses: [
      { id: "biz-sol", text: "The action was filed more than six years after the cause of action accrued.", authority: "N.J.S.A. 2A:14-1(a)", checked: V2 },
    ],
  },
  {
    id: "unjust-enrichment",
    name: "Unjust enrichment (quantum meruit)",
    elements: [
      { id: "ue-benefit", text: "Defendant received a benefit.", authority: "VRG Corp. v. GKN Realty Corp., 135 N.J. 539, 554 (1994)", checked: V2 },
      { id: "ue-unjust", text: "Retention of that benefit without payment would be unjust.", authority: "VRG Corp. v. GKN Realty Corp., 135 N.J. 539, 554 (1994)", checked: V2 },
      { id: "ue-expected", text: "Plaintiff expected remuneration from defendant when it conferred the benefit, and the failure of remuneration enriched defendant beyond its contractual rights.", authority: "VRG Corp. v. GKN Realty Corp., 135 N.J. 539, 554 (1994)", checked: V2 },
    ],
    defenses: [
      { id: "biz-sol", text: "The action was filed more than six years after the cause of action accrued.", authority: "N.J.S.A. 2A:14-1(a)", checked: V2 },
    ],
  },
  {
    id: "fiduciary-duty",
    name: "Breach of fiduciary duty",
    elements: [
      { id: "fd-relationship", text: "A fiduciary relationship existed: defendant was under a duty to act for, or give advice for the benefit of, plaintiff on matters within the scope of their relationship, and plaintiff placed trust and confidence in defendant's dominant or superior position.", authority: "F.G. v. MacDonell, 150 N.J. 550, 563 (1997); McKelvey v. Pierce, 173 N.J. 26, 57 (2002)", checked: V2 },
      { id: "fd-breach", text: "Defendant breached a duty the relationship imposed: the duty of loyalty or the duty to exercise reasonable skill and care.", authority: "F.G. v. MacDonell, 150 N.J. 550, 564 (1997)", checked: V2 },
      { id: "fd-harm", text: "Harm resulted from the breach.", authority: "F.G. v. MacDonell, 150 N.J. 550, 564 (1997)", checked: V2 },
    ],
    defenses: [
      { id: "biz-sol", text: "The action was filed more than six years after the cause of action accrued.", authority: "N.J.S.A. 2A:14-1(a)", checked: V2 },
    ],
  },
  {
    id: "prerogative-writs",
    name: "Action in lieu of prerogative writs (R. 4:69): review of municipal action",
    elements: [
      { id: "pw-action", text: "A municipal board, body or officer took the action challenged (an approval, denial, resolution or ordinance).", authority: "R. 4:69-1; Price v. Himeji, LLC, 214 N.J. 263, 278 (2013)", checked: V2 },
      { id: "pw-arbitrary", text: "The action was arbitrary, capricious or unreasonable. The board's decision is presumed valid, the challenger carries the burden, and the court may not substitute its judgment absent a clear abuse of discretion.", authority: "Price v. Himeji, LLC, 214 N.J. 263, 284 (2013)", checked: V2 },
    ],
    defenses: [
      { id: "pw-45days", text: "The complaint was filed more than 45 days after the right to review accrued (for a land-use board, after publication of notice of the decision), and the interest of justice does not manifestly require enlargement.", authority: "R. 4:69-6(a), (b)(3), (c); Hopewell Valley Citizens' Group, Inc. v. Berwind Property Group Development Co., 204 N.J. 569, 571, 577 (2011)", checked: V2 },
      { id: "pw-exhaust", text: "Plaintiff did not exhaust an available right of review before an administrative agency, and the interest of justice does not manifestly require otherwise.", authority: "R. 4:69-5; Griepenburg v. Township of Ocean, 220 N.J. 239 (2015)", checked: V2 },
    ],
  },
  {
    id: "title-vii",
    name: "Title VII: discrimination (42 U.S.C. § 2000e-2(a))",
    elements: [
      { id: "t7-class", text: "Plaintiff is a member of a protected class.", authority: "Makky v. Chertoff, 541 F.3d 205, 214 (3d Cir. 2008)", checked: V2 },
      { id: "t7-qualified", text: "Plaintiff was qualified for the position sought or held.", authority: "Makky v. Chertoff, 541 F.3d 205, 214 (3d Cir. 2008)", checked: V2 },
      { id: "t7-adverse", text: "Plaintiff suffered an adverse employment action.", authority: "Makky v. Chertoff, 541 F.3d 205, 214 (3d Cir. 2008)", checked: V2 },
      { id: "t7-inference", text: "The action occurred under circumstances that could give rise to an inference of intentional discrimination.", authority: "Makky v. Chertoff, 541 F.3d 205, 214 (3d Cir. 2008)", checked: V2 },
    ],
    defenses: [
      { id: "fed-reason", text: "The employer had a legitimate, non-discriminatory reason for the action, and plaintiff cannot show it was a pretext.", authority: "McDonnell Douglas Corp. v. Green, 411 U.S. 792, 802-04 (1973); Makky v. Chertoff, 541 F.3d 205, 214 (3d Cir. 2008)", checked: V2 },
      { id: "fed-charge", text: "Plaintiff did not file a charge with the EEOC within 300 days of the unlawful practice, or did not sue within 90 days of receiving the right-to-sue letter.", authority: "42 U.S.C. § 2000e-5(e)(1), (f)(1); Burgh v. Borough Council of Montrose, 251 F.3d 465, 467, 470 (3d Cir. 2001)", checked: V2 },
    ],
  },
  {
    id: "title-vii-retaliation",
    name: "Title VII: retaliation (42 U.S.C. § 2000e-3(a))",
    elements: [
      { id: "t7r-protected", text: "Plaintiff engaged in activity protected by Title VII.", authority: "Moore v. City of Philadelphia, 461 F.3d 331 (3d Cir. 2006)", checked: V2 },
      { id: "t7r-adverse", text: "The employer took an adverse employment action against plaintiff.", authority: "Moore v. City of Philadelphia, 461 F.3d 331 (3d Cir. 2006)", checked: V2 },
      { id: "t7r-causal", text: "There was a causal connection between the protected activity and the adverse action.", authority: "Moore v. City of Philadelphia, 461 F.3d 331 (3d Cir. 2006)", checked: V2 },
    ],
    defenses: [
      { id: "fed-reason", text: "The employer had a legitimate, non-discriminatory reason for the action, and plaintiff cannot show it was a pretext.", authority: "McDonnell Douglas Corp. v. Green, 411 U.S. 792, 802-04 (1973); Makky v. Chertoff, 541 F.3d 205, 214 (3d Cir. 2008)", checked: V2 },
      { id: "fed-charge", text: "Plaintiff did not file a charge with the EEOC within 300 days of the unlawful practice, or did not sue within 90 days of receiving the right-to-sue letter.", authority: "42 U.S.C. § 2000e-5(e)(1), (f)(1); Burgh v. Borough Council of Montrose, 251 F.3d 465, 467, 470 (3d Cir. 2001)", checked: V2 },
    ],
  },
  {
    id: "ada",
    name: "Americans with Disabilities Act: discrimination",
    elements: [
      { id: "ada-disabled", text: "Plaintiff is a disabled person within the meaning of the ADA.", authority: "Taylor v. Phoenixville School District, 184 F.3d 296, 306 (3d Cir. 1999)", checked: V2 },
      { id: "ada-qualified", text: "Plaintiff is otherwise qualified to perform the essential functions of the job, with or without reasonable accommodation.", authority: "Taylor v. Phoenixville School District, 184 F.3d 296, 306 (3d Cir. 1999)", checked: V2 },
      { id: "ada-adverse", text: "Plaintiff suffered an adverse employment decision as a result of discrimination.", authority: "Taylor v. Phoenixville School District, 184 F.3d 296, 306 (3d Cir. 1999)", checked: V2 },
    ],
    defenses: [
      { id: "fed-reason", text: "The employer had a legitimate, non-discriminatory reason for the action, and plaintiff cannot show it was a pretext.", authority: "McDonnell Douglas Corp. v. Green, 411 U.S. 792, 802-04 (1973); Makky v. Chertoff, 541 F.3d 205, 214 (3d Cir. 2008)", checked: V2 },
      { id: "fed-charge", text: "Plaintiff did not file a charge with the EEOC within 300 days of the unlawful practice, or did not sue within 90 days of receiving the right-to-sue letter.", authority: "42 U.S.C. § 2000e-5(e)(1), (f)(1); Burgh v. Borough Council of Montrose, 251 F.3d 465, 467, 470 (3d Cir. 2001)", checked: V2 },
    ],
  },
  {
    id: "adea",
    name: "Age Discrimination in Employment Act",
    elements: [
      { id: "adea-age", text: "Plaintiff is forty years of age or older.", authority: "Smith v. City of Allentown, 589 F.3d 684, 689 (3d Cir. 2009)", checked: V2 },
      { id: "adea-adverse", text: "Defendant took an adverse employment action against plaintiff.", authority: "Smith v. City of Allentown, 589 F.3d 684, 689 (3d Cir. 2009)", checked: V2 },
      { id: "adea-qualified", text: "Plaintiff was qualified for the position.", authority: "Smith v. City of Allentown, 589 F.3d 684, 689 (3d Cir. 2009)", checked: V2 },
      { id: "adea-replaced", text: "Plaintiff was replaced by an employee sufficiently younger to support an inference of discriminatory animus.", authority: "Smith v. City of Allentown, 589 F.3d 684, 689 (3d Cir. 2009)", checked: V2 },
    ],
    defenses: [
      { id: "fed-reason", text: "The employer had a legitimate, non-discriminatory reason for the action, and plaintiff cannot show it was a pretext.", authority: "McDonnell Douglas Corp. v. Green, 411 U.S. 792, 802-04 (1973); Makky v. Chertoff, 541 F.3d 205, 214 (3d Cir. 2008)", checked: V2 },
      { id: "fed-charge", text: "Plaintiff did not file a charge with the EEOC within 300 days of the unlawful practice, or did not sue within 90 days of receiving the right-to-sue letter.", authority: "42 U.S.C. § 2000e-5(e)(1), (f)(1); Burgh v. Borough Council of Montrose, 251 F.3d 465, 467, 470 (3d Cir. 2001)", checked: V2 },
    ],
  },
  {
    id: "fmla-interference",
    name: "Family and Medical Leave Act: interference",
    elements: [
      { id: "fmla-eligible", text: "Plaintiff was an eligible employee under the FMLA.", authority: "Ross v. Gilhuly, 755 F.3d 185 (3d Cir. 2014)", checked: V2 },
      { id: "fmla-employer", text: "Defendant was an employer subject to the FMLA's requirements.", authority: "Ross v. Gilhuly, 755 F.3d 185 (3d Cir. 2014)", checked: V2 },
      { id: "fmla-entitled", text: "Plaintiff was entitled to FMLA leave.", authority: "Ross v. Gilhuly, 755 F.3d 185 (3d Cir. 2014)", checked: V2 },
      { id: "fmla-notice", text: "Plaintiff gave notice to defendant of the intention to take FMLA leave.", authority: "Ross v. Gilhuly, 755 F.3d 185 (3d Cir. 2014)", checked: V2 },
      { id: "fmla-denied", text: "Plaintiff was denied benefits to which he or she was entitled under the FMLA.", authority: "Ross v. Gilhuly, 755 F.3d 185 (3d Cir. 2014)", checked: V2 },
    ],
    defenses: [
    ],
  },
  {
    id: "fmla-retaliation",
    name: "Family and Medical Leave Act: retaliation",
    elements: [
      { id: "fmlar-invoked", text: "Plaintiff invoked the right to FMLA-qualifying leave.", authority: "Lichtenstein v. University of Pittsburgh Medical Center, 691 F.3d 294 (3d Cir. 2012)", checked: V2 },
      { id: "fmlar-adverse", text: "Plaintiff suffered an adverse employment decision.", authority: "Lichtenstein v. University of Pittsburgh Medical Center, 691 F.3d 294 (3d Cir. 2012)", checked: V2 },
      { id: "fmlar-causal", text: "The adverse action was causally related to the invocation of rights.", authority: "Lichtenstein v. University of Pittsburgh Medical Center, 691 F.3d 294 (3d Cir. 2012)", checked: V2 },
    ],
    defenses: [
    ],
  },
  {
    id: "section-1981",
    name: "42 U.S.C. § 1981",
    elements: [
      { id: "s1981-minority", text: "Plaintiff is a member of a racial minority.", authority: "Brown v. Philip Morris Inc., 250 F.3d 789 (3d Cir. 2001)", checked: V2 },
      { id: "s1981-intent", text: "Defendant intended to discriminate on the basis of race.", authority: "Brown v. Philip Morris Inc., 250 F.3d 789 (3d Cir. 2001)", checked: V2 },
      { id: "s1981-activity", text: "The discrimination concerned an activity the statute enumerates, including the right to make and enforce contracts.", authority: "Brown v. Philip Morris Inc., 250 F.3d 789 (3d Cir. 2001)", checked: V2 },
    ],
    defenses: [
    ],
  },
  {
    id: "nuisance",
    name: "Private nuisance",
    elements: [
      { id: "nu-interference", text: "Defendant unreasonably interfered with the use and enjoyment of plaintiff's property.", authority: "Ross v. Lowitz, 222 N.J. 494, 505 (2015)", checked: V2 },
      { id: "nu-fault", text: "The interference came from defendant's tortious conduct: an intentional and unreasonable invasion, or negligent or reckless conduct (an accidental or reasonable invasion is not enough), unless the activity was abnormally dangerous.", authority: "Ross v. Lowitz, 222 N.J. 494, 505 (2015)", checked: V2 },
    ],
    defenses: [
    ],
  },
  {
    id: "trespass",
    name: "Trespass to land",
    elements: [
      { id: "tr-entry", text: "Defendant, or a thing defendant set in motion, entered land in plaintiff's possession, or stayed there after the right to be there ended.", authority: "Ross v. Lowitz, 222 N.J. 494 (2015)", checked: V2 },
      { id: "tr-fault", text: "The entry was intentional (liability follows without proof of harm), or it was reckless, negligent or the result of an abnormally dangerous activity and caused harm; an unintended, non-negligent entry is not a trespass.", authority: "Ross v. Lowitz, 222 N.J. 494 (2015) (following Restatement (Second) of Torts § 166)", checked: V2 },
    ],
    defenses: [
    ],
  },
  {
    id: "abnormally-dangerous",
    name: "Strict liability: abnormally dangerous activity",
    elements: [
      { id: "ad-activity", text: "Defendant carried on an abnormally dangerous activity, judged by the six Restatement factors (degree of risk, gravity of harm, whether care can eliminate the risk, common usage, the place, and value to the community).", authority: "T & E Industries, Inc. v. Safety Light Corp., 123 N.J. 371, 390 (1991)", checked: V2 },
      { id: "ad-harm", text: "Harm to plaintiff's person, land or chattels resulted from the activity, whatever care defendant took.", authority: "T & E Industries, Inc. v. Safety Light Corp., 123 N.J. 371, 390 (1991)", checked: V2 },
    ],
    defenses: [
    ],
  },
];

export const claimById = (id: string) => CLAIMS.find((c) => c.id === id);
export const isVerified = (e: Element) => !!e.checked;
