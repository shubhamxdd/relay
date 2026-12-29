import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allowed,
  fingerprint,
  parseReply,
  metrics,
  sensitive,
  localConnect,
  findTargets,
} from "../src/assistant.ts";

const host = {
  id: "1",
  name: "xyz",
  address: "192.0.2.1",
  port: "22",
  user: "example",
  auth: "key",
  key: "example.key",
  jump: "",
};
const command = (command) =>
  parseReply(JSON.stringify({ answer: "review", action: "command", command }));
test("approval matches an exact command, saved identity, and connection profile", () => {
  const rules = [{ host: fingerprint(host), command: "uptime" }];
  assert.ok(allowed(rules, host, command("uptime")));
  for (const key of Object.keys(host).filter((k) => k !== "name")) {
    assert.ok(
      !allowed(rules, { ...host, [key]: "changed" }, command("uptime")),
    );
  }
  assert.ok(!allowed(rules, host, command("uptime -p")));
  assert.ok(!allowed([], host, command("uptime")));
  assert.ok(!allowed(rules, host, { action: "connect", command: "uptime" }));
});
test("unknown actions, multiline commands and invalid JSON are conversation only", () => {
  for (const commandText of ["", "whoami\nls", "a\x1b[1m", "x".repeat(2049)])
    assert.equal(command(commandText).action, "chat");
  for (const raw of ["uptime", "{}", '{"action":"constructor","answer":"a"}'])
    assert.equal(parseReply(raw).action, "chat");
});
test("metrics ignore model-supplied shell text", () => {
  for (const [action, expected] of Object.entries(metrics))
    assert.equal(
      parseReply(
        JSON.stringify({ answer: "review", action, command: "echo ignore" }),
      ).command,
      expected,
    );
});
test("credential hints stay out of prompts", () => {
  for (const input of [
    "password: foo",
    "password is foo",
    "ssh alice:secret@host",
    "sk-or-example",
    "-----BEGIN PRIVATE KEY-----",
  ])
    assert.ok(sensitive(input));
  assert.equal(sensitive("What is the CPU usage of xyz?"), false);
});
test("targets resolve locally and retain ambiguous matches", () => {
  assert.deepEqual(localConnect("connect user@192.0.2.1:2222").slice(1), [
    "user",
    "192.0.2.1",
    "2222",
  ]);
  assert.deepEqual(findTargets("CPU on XYZ?", [host]), [host]);
  assert.equal(
    findTargets("disk on xyz", [host, { ...host, id: "2" }]).length,
    2,
  );
});

import { hostTag, mentionAt, resolveMention } from "../src/assistant.ts";
test("explicit machine tags are exact and do not capture SSH usernames", () => {
  const aws = { ...host, name: "aws-micro" };
  const other = { ...aws, name: "aws--micro", id: "2" };
  const list = [aws, other];
  assert.equal(
    resolveMention("hey in @aws--micro, run uptime", list, "1").host,
    other,
  );
  assert.equal(resolveMention("check @AWS-MICRO.", list, "").host, aws);
  assert.deepEqual(resolveMention("connect alice@aws-micro", list, ""), {});
  assert.ok(resolveMention("run on @aws", list, "1").error);
  assert.ok(
    resolveMention("run on @aws-micro and @aws--micro", list, "").error,
  );
  assert.ok(
    resolveMention("run on @aws-micro", [aws, { ...aws, id: "3" }], "").error,
  );
});
test("tag completion handles cursor edits and names with spaces", () => {
  const h = { ...host, name: "Dev DB" };
  assert.equal(
    resolveMention("in " + hostTag(h) + " run uptime", [h], "").host,
    h,
  );
  assert.deepEqual(mentionAt("on @xyz do", 5), {
    start: 3,
    end: 7,
    query: "x",
  });
  assert.equal(mentionAt("me@xyz", 6), null);
});

import { capture, idlePrompt, shellLine } from "../src/shell.ts";
test("shell completion uses matching command boundaries and split UTF-8", () => {
  const read = capture("456");
  const bytes = new TextEncoder().encode(
    "login banner\x1b]777;456;begin\x07\x1b[32m✓ ready\x1b[0m\r\n\x1b]777;456;23\x07$ ",
  );
  let result;
  for (const byte of bytes) result ??= read(new Uint8Array([byte]));
  assert.deepEqual(result, { code: 23, output: "✓ ready" });
  assert.throws(() => shellLine("echo hi\rexit", "1"));
  assert.throws(() => shellLine("pwd", "invalid;token"));
});
test("unrelated markers, login prompts, editors and partial lines cannot trigger a command", () => {
  const read = capture("1");
  assert.equal(
    read(new TextEncoder().encode("\x1b]777;2;begin\x07hello\x1b]777;2;0\x07")),
    undefined,
  );
  const mock = (line, paste = true, type = "normal") => ({
    buffer: {
      active: {
        type,
        cursorY: 0,
        baseY: 0,
        cursorX: line.length,
        getLine: () => ({ translateToString: (_, start) => line.slice(start) }),
      },
    },
    modes: { bracketedPasteMode: paste },
  });
  assert.equal(idlePrompt(mock("me@host:~$ ")), true);
  for (const term of [
    mock("me@host:~$ ", false),
    mock("password: "),
    mock("me@host:~$ ls"),
    mock("me@host:~$ ", true, "alternate"),
    mock(">>> "),
  ])
    assert.equal(idlePrompt(term), false);
});

import { retryDelay } from "../src/connection.ts";
test("retry only temporary transport failures with bounded backoff", () => {
  const timeout =
    "ssh: connect to host example.test port 22: Connection timed out\r\n";
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => retryDelay(255, timeout, n)),
    [5, 10, 20, 0],
  );
  assert.equal(retryDelay(0, timeout, 0), 0);
  assert.equal(
    retryDelay(255, "client_loop: send disconnect: Broken pipe", 0),
    5,
  );
  for (const reason of [
    "Permission denied (publickey).",
    "Host key verification failed.",
    "Connection closed by UNKNOWN port 65535",
    "",
    timeout + "Permission denied",
  ]) {
    assert.equal(retryDelay(255, reason, 0), 0);
  }
});
