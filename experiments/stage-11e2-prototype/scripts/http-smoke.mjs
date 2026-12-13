import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const origin =
  process.env.TA_DA_STAGE11E2_API_ORIGIN ?? "http://127.0.0.1:4193";

async function signIn(identity) {
  const response = await fetch(`${origin}/api/dev/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity }),
  });
  assert.equal(response.status, 200, `sign-in for ${identity}`);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, "HttpOnly synthetic session cookie returned");
  return cookie;
}

async function run() {
  const health = await fetch(`${origin}/api/health`);
  assert.equal(health.status, 200, "loopback API starts");

  const userA = await signIn("synthetic-a");
  const create = await fetch(`${origin}/api/tasks`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: userA },
    body: JSON.stringify({
      operationId: randomUUID(),
      title: "HTTP smoke test task",
      description: "Fictional verification record",
      priority: "normal",
    }),
  });
  assert.equal(create.status, 201, "User A creates a synthetic task");
  const { task } = await create.json();

  const userB = await signIn("synthetic-b");
  const denied = await fetch(`${origin}/api/tasks/${task.id}`, {
    headers: { Cookie: userB },
  });
  assert.equal(denied.status, 404, "User B cannot discover User A task");

  const userAList = await fetch(`${origin}/api/tasks`, {
    headers: { Cookie: userA },
  });
  assert.equal(userAList.status, 200);
  const tasks = await userAList.json();
  assert.equal(
    tasks.some((item) => item.id === task.id),
    true,
  );

  await fetch(`${origin}/api/session`, {
    method: "DELETE",
    headers: { Cookie: userA },
  });
  const afterLogout = await fetch(`${origin}/api/tasks`, {
    headers: { Cookie: userA },
  });
  assert.equal(afterLogout.status, 401, "logout invalidates User A session");

  console.log(
    "HTTP smoke passed: startup, synthetic sign-in, create, isolation, list, logout.",
  );
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : "HTTP smoke failed.");
  process.exitCode = 1;
});
