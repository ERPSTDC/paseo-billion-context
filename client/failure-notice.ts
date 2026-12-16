import { z } from "zod";

const ref = z.string().regex(/^m(?!00000$)(?:\d{5}|[1-9]\d{5,6})$/);

export const failureNoticeSchema = z.object({
  raw: z.string(),
  startRef: ref,
  endRef: ref,
  deadRefs: z.array(ref).min(1),
  cause: z.string().regex(/^[a-z]+(?:-[a-z]+)*$/),
  rangeCount: z.int().nonnegative(),
});

export type FailureNotice = z.infer<typeof failureNoticeSchema>;

const marker = /^(?:[ \t]*\r?\n)*(?:---(?:[ \t]*\r?\n)+)?❌ \[ACP\] Compression FAILED:(?=[ \t]|\r?\n)/;

// Match the entire DEAD explanation and diagnostics. Other failures can share
// both the marker and the recovery advice.
const failure = new RegExp([
  String.raw`^Requested range\(s\) cannot be anchored \(e\.g\. (m\d{5,7})\.\.(m\d{5,7})\): refs (m\d{5,7}(?:, m\d{5,7})*)`,
  String.raw`are known to this session but no longer back any visible or folded message — the client rewrote or dropped those messages`,
  String.raw`\(an edit reissues a new ref; host-native compaction or a bulk history rewrite drops them outright\), and no active block covers them\.`,
  String.raw`These refs are now recorded as DEAD: no range that includes them can compress now or later, whatever the neighbors\.`,
  String.raw`Do not retry this range in any form — run acp_status and target only the live refs it reports\.`,
  String.raw`\[diagnostics: session highest allocated ref=(m\d{5,7}) \(the ref space is sparse — numbers at or below it are NOT necessarily allocated,`,
  String.raw`so probing numbers will not find a valid one; use only refs acp_status lists\), unknown ranges in request=\d{1,16}/[1-9]\d{0,15},`,
  String.raw`session history=\d{1,16} compression\(s\), \d{1,16} block\(s\)\] `,
].join(" "));

const causes = [
  ["content-changed", "the messages behind those refs changed and carry new refs now"],
  ["substrate-destruction", "host-native compaction or bulk client-side history rewrite landed outside bili's knowledge (#1729/#2193); structural, report it"],
];

const snapshot = new RegExp([
  String.raw`^\[Context snapshot at the moment of THIS receipt — point-in-time only: refs are minted continuously,`,
  String.raw`so every earlier copy of this line in the transcript is stale, and the newest copy is the current frontier\.`,
  String.raw`Refs minted so far: (m\d{5,7})–(m\d{5,7}); the newest message is \2 — refs are minted in order and never pre-allocated,`,
  String.raw`so NOTHING numbered above \2 exists\. Currently visible: \d{1,16} message\(s\)`
    + String.raw`(?: and [1-9]\d{0,15} active block\(s\) \(their folded refs sit inside the same range\))?`,
  String.raw`— every visible ref is a SUBSET of \1–\2, not a tail beyond it\. Refs restart at m00001 after a session-generation change`,
  String.raw`— request only refs inside the newest such snapshot, or call acp_status for exact compressible ranges\.\] `,
].join(" "));

const noRanges = [
  "No eligible message ranges are available now; continue the task without compressing. Recheck acp_status after the context changes.",
  "No eligible raw-message ranges remain. A block-distillation nudge is active; call acp_status to inspect its target blocks before requesting a block merge. Do not repeat the rejected message range.",
];
const list = /^Current compressible ranges \(use these refs exactly as listed\): Compressible ranges \(([1-9]\d{0,15}), oldest first\): /;
const advice = "Do not repeat the rejected call unchanged; use only the eligible ranges listed here.";

function currentRangeCount(body: string): number | undefined {
  if (noRanges.includes(body)) return 0;
  const header = list.exec(body);
  if (!header || !body.endsWith(advice)) return;

  // Consume every row up to the advice. A stale list from the last compression
  // check, extra prose or a missing row cannot establish the count at failure.
  const row = /m(\d{5,7})–m(\d{5,7}) +([1-9]\d{0,15}) msgs +(?:[1-9]\d{0,2}|[1-9]\d{0,12}\.\dK) \[tool (100|[1-9]?\d)% \| text (100|[1-9]?\d)%\](?: · ([1-9]\d{0,15}) user msg(s?))?(?: +⚠️ NOT recommended unless you are certain\.)? /y;
  row.lastIndex = header[0].length;
  const end = body.length - advice.length;
  let count = 0;
  while (row.lastIndex < end) {
    const entry = row.exec(body);
    if (!entry) return;
    const [, lo, hi, messages, tool, text, users, plural] = entry;
    if (!Number(lo) || Number(lo) > Number(hi) || Number(tool) + Number(text) !== 100) return;
    if (users && (Number(users) > Number(messages) || plural !== (users === "1" ? "" : "s"))) return;
    count++;
  }
  if (row.lastIndex === end && count === Number(header[1])) return count;
}

export function parseFailureNotice(text: string): FailureNotice | undefined {
  const prefix = marker.exec(text);
  if (!prefix) return;
  const body = text.slice(prefix[0].length).split(/\r?\n/).map(line => line.trim()).filter(Boolean).join(" ");
  const error = failure.exec(body);
  if (!error) return;
  const [, startRef, endRef, refs, highest] = error;
  if (Number(startRef.slice(1)) > Number(endRef.slice(1))) return;

  // bili 0.1.219 echoes the first 200 characters after FAILED: and a single
  // ellipsis. The echo is required, even though it ends mid-sentence.
  const tail = ` Errors: ${body.slice(0, 200)}…`;
  if (!body.endsWith(tail)) return;
  let rest = body.slice(error[0].length, -tail.length);
  let cause = "unknown";
  for (const [code, detail] of causes) {
    const tag = `[cause: ${code} — ${detail}] `;
    if (rest.startsWith(tag)) {
      cause = code;
      rest = rest.slice(tag.length);
      break;
    }
  }

  const context = snapshot.exec(rest);
  if (!context || context[2] !== highest) return;
  const rangeCount = currentRangeCount(rest.slice(context[0].length));
  if (rangeCount === undefined) return;
  return failureNoticeSchema.safeParse({
    raw: text, startRef, endRef, deadRefs: refs.split(", "), cause, rangeCount,
  }).data;
}
