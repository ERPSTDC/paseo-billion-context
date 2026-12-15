import assert from "node:assert/strict";
import test from "node:test";
import { parseSignatureNotice, signatureNoticeSchema, type SignatureNotice } from "../client/signature-notice.ts";

const message = "⚠ INVALID_ARGUMENT (code 400): Function call is missing a thought_signature in functionCall parts. "
  + "This is required for tools to work correctly, and missing thought_signature may lead to degraded model performance. "
  + "Additional data, function call `default_api:read_file` , position 2. "
  + "Please refer to https://aistudio.google.com/docs/thought-signatures for more details.";

test("recognizes the complete standalone signature error and preserves the qualified tool and raw text", () => {
  for (const raw of [message, `\n${message}\n`, `\r\n  ${message}\t\r\n`]) {
    const expected: SignatureNotice = { raw, tool: "default_api:read_file", position: 2 };
    assert.deepEqual(parseSignatureNotice(raw), expected);
    assert.deepEqual(signatureNoticeSchema.parse(expected), expected);
  }
  const raw = message.replace("read_file", "list_files").replace("position 2", "position 0");
  assert.deepEqual(parseSignatureNotice(raw), { raw, tool: "default_api:list_files", position: 0 });
});

test("ignores examples, quotes, partial errors and changes to the error template", () => {
  for (const raw of [
    "", "thought_signature", "Example: " + message, "> " + message, "---\n" + message,
    "```\n" + message + "\n```", message + " trailing", message + "\nmore", message + "\n" + message,
    message.slice(0, -1), message.slice(2), message.replace("400", "403"),
    message.replace("INVALID_ARGUMENT", "UNKNOWN"), message.replace("functionCall", "functionResponse"),
    message.replace("may lead", "will lead"), message.replace("` ,", "`,"),
    message.replace("Additional data", "\nAdditional data"), message.replaceAll("`", '"'),
    message.replace("aistudio.google.com", "example.org"), message.replace("https:", "http:"),
  ]) assert.equal(parseSignatureNotice(raw), undefined, raw);
});

test("rejects invalid tool names and unsafe or malformed positions", () => {
  for (const tool of ["", "read_file", ":read_file", "default_api:", "a:b:c", "a:b c", "a:b\nc", "a:b`c", "a:b()"]) {
    assert.equal(parseSignatureNotice(message.replace("default_api:read_file", tool)), undefined);
  }
  const withPosition = (n: string) => message.replace("position 2", "position " + n);
  const max = Number.MAX_SAFE_INTEGER;
  assert.equal(parseSignatureNotice(withPosition(String(max)))?.position, max);
  for (const n of ["", "-1", "+1", "01", "1.5", "1e2", String(max + 1), "9".repeat(10000)]) {
    assert.equal(parseSignatureNotice(withPosition(n)), undefined);
  }
});
