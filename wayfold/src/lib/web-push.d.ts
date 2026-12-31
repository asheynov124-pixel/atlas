// The parts of web-push that lib/alerts.ts uses. It comes without types of its own.
declare module "web-push" {
  export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
  type Options = { vapidDetails: { subject: string; publicKey: string; privateKey: string }; TTL?: number; urgency?: "very-low" | "low" | "normal" | "high"; topic?: string; timeout?: number };
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function generateRequestDetails(to: Sub, payload: string, options: Options): { endpoint: string; method: string; headers: Record<string, string | number>; body: Buffer };
  export function sendNotification(to: Sub, payload: string, options: Options): Promise<{ statusCode: number }>;
}
