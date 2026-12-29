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
