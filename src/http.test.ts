import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRobots, robotsAllows } from "./http.ts";

test("parseRobots reads only the wildcard group", () => {
  const robots = parseRobots([
    "User-agent: Googlebot",
    "Disallow: /private",
    "User-agent: *",
    "Disallow: /admin",
    "Allow: /admin/public",
  ].join("\n"));
  assert.deepEqual(robots, { disallow: ["/admin"], allow: ["/admin/public"] });
});

test("robotsAllows honours longest match and Allow ties", () => {
  const robots = { disallow: ["/admin"], allow: ["/admin/public"] };
  assert.equal(robotsAllows(robots, "/admin/secret"), false);
  assert.equal(robotsAllows(robots, "/admin/public/x"), true);
  assert.equal(robotsAllows(robots, "/events"), true);
  assert.equal(robotsAllows(null, "/anything"), true);
});