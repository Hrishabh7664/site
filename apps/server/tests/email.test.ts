import test from "node:test";
import assert from "node:assert/strict";
import { parseCollegeEmail } from "../src/email.js";
const email = "arjun.sharma_it_2023@tsdcem.ac.in";
const parse = (s: string, date = "2026-06-01") =>
  parseCollegeEmail(s, new Date(date));
test("June rollover in India", () => {
  assert.equal(parse(email, "2026-05-31T18:29Z")?.yearLabel, "Third");
  assert.deepEqual(parse(email, "2026-05-31T18:30Z"), {
    firstName: "Arjun",
    lastName: "Sharma",
    branchCode: "IT",
    branchName: "Information Technology",
    admissionYear: 2023,
    yearNumber: 4,
    yearLabel: "Final",
    displayName: "Arjun Sharma",
    username: "arjun.sharma",
  });
  assert.equal(parse(email.replace("it", "aix"))?.branchName, "AIX");
  assert.equal(parse(email.replace("2023", "2022"))?.yearLabel, "Alumni");
});
test("strict address and enrollment bounds", () => {
  for (const s of [
    email.toUpperCase(),
    email + "\n",
    email.replace("tsdcem.ac.in", "gmail.com"),
    email.replace("it", "i"),
    email.replace("2023", "2021"),
    email.replace("2023", "2027"),
  ])
    assert.equal(parse(s), null);
  assert.equal(parse(email, "2023-05-01"), null);
});
