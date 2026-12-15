import { z } from "zod";

export const signatureNoticeSchema = z.object({
  raw: z.string(),
  tool: z.string().regex(/^[A-Za-z_][\w.-]*:[A-Za-z_][\w.-]*$/),
  position: z.int().nonnegative(),
});

export type SignatureNotice = z.infer<typeof signatureNoticeSchema>;

const prefix = "⚠ INVALID_ARGUMENT (code 400): Function call is missing a thought_signature in functionCall parts. "
  + "This is required for tools to work correctly, and missing thought_signature may lead to degraded model performance. "
  + "Additional data, function call ";
const suffix = " Please refer to https://aistudio.google.com/docs/thought-signatures for more details.";
const call = /^`([^`\s]+)` , position (0|[1-9]\d{0,15})\.$/;

export function parseSignatureNotice(text: string): SignatureNotice | undefined {
  const line = text.trim();
  if (!line.startsWith(prefix) || !line.endsWith(suffix)) return;
  const match = call.exec(line.slice(prefix.length, -suffix.length));
  if (!match) return;
  return signatureNoticeSchema.safeParse({ raw: text, tool: match[1], position: Number(match[2]) }).data;
}
