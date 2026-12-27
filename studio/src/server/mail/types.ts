/** Email and calendar. Reading changes nothing in the mailbox, and nothing leaves it without a tap on Send. */

export type Provider = 'icloud' | 'gmail';

export interface MailAccount {
  provider: Provider;
  email: string;
  /** How they sign their emails. */
  name: string;
}

export interface CalendarChoice {
  id: string;
  name: string;
}

export interface MailStatus {
  account: MailAccount | null;
  /** The AI that would read an email, e.g. "Claude". */
  ai: string;
  /** Null when this provider's calendar can't be used with an app password. Dates can still be saved as a file. */
  calendar: { calendars: CalendarChoice[]; chosen: string | null; problem: string | null } | null;
}

export interface MailItem {
  /** The mailbox's own number for it, with the mailbox's edition, so it can never point at a different email. */
  id: string;
  from: string;
  fromAddress: string;
  subject: string;
  at: number;
  unread: boolean;
  answered: boolean;
  attachments: boolean;
}

export interface MailList {
  items: MailItem[];
  /** Pass back as `before` for older ones. */
  more: number | null;
}

export interface MailMessage extends MailItem {
  to: string[];
  cc: string[];
  /** Words only: no pictures or trackers are ever loaded. */
  text: string;
  /** Only the first part was read, because it is very long. */
  cut: boolean;
  files: { name: string; size: number }[];
  /** Who a reply goes to. */
  replyTo: string;
}

export interface Outgoing {
  /** The email being answered. */
  replyId: string | null;
  to: string;
  cc: string;
  subject: string;
  text: string;
}

export interface FoundDate {
  key: string;
  emailId: string;
  /** The email's subject. */
  from: string;
  title: string;
  /** 2027-01-15 */
  date: string;
  /** 09:30, or null for all day. */
  time: string | null;
  end: string | null;
  place: string | null;
  /** Checked: these words really are in the email. */
  quote: string;
  /** The email gives the day itself. Otherwise ("next Friday") the AI worked it out. */
  stated: boolean;
  /** Things to check before relying on it, in words. */
  notes: string[];
}

export interface DatesResponse {
  dates: FoundDate[];
  /** Left out because the words they were said to come from aren't in the email. */
  dropped: number;
  /** Emails that had been moved or deleted by the time they were read. */
  gone?: number;
}

export interface NewEvent {
  title: string;
  date: string;
  time: string | null;
  end: string | null;
  place: string | null;
  notes: string | null;
  /** Days before, or null for no reminder. */
  remind: number | null;
  /** The browser's time zone, e.g. America/New_York. */
  tz: string;
}

export interface AgendaItem {
  title: string;
  date: string;
  time: string | null;
  end: string | null;
  place: string | null;
  calendar: string;
}

export interface Agenda {
  items: AgendaItem[];
  /** Entries that couldn't be read. */
  skipped: number;
}

export interface SendResponse {
  /** A copy is in their Sent folder. */
  filed: boolean;
  /** Addresses the mail server turned down. Everyone else got it. */
  refused: string[];
}

/** Said when an email may or may not have gone. The page offers to send again only after this, and only when asked. */
export const UNSURE = 'The connection dropped while sending, so it may or may not have gone. Look in your Sent folder before you send it again.';

export const MAIL = { page: 25, chars: 40_000, scan: 15, scanChars: 6000, recipients: 20, bytes: 3_000_000 } as const;
