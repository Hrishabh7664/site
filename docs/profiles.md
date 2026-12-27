# Student profiles

`0004_profiles.sql` adds division, biography, interests, skills, privacy, role, and a real-name discovery opt-in to `users`. `0005_academic_year.sql` adds a nullable academic year with a range constraint. Existing account IDs, emails, passwords, and sessions are unchanged. Academic year is now calculated from admission year with a July 1 UTC rollover for community membership. Division is student-entered and is not college-verified.

The database default for `privacy_profile` is `college`, and signup also writes that value explicitly for new accounts. This setting makes a verified student's visible name and public profile searchable to other authenticated, verified students. It does not opt the student into recommendation matching or real-name search. Existing privacy choices are not changed.

New registrations receive a technology-and-animal visible name generated with cryptographic randomness. Migration `0017_visible_name_uniqueness.sql` rejects any new or changed visible name that matches another account, ignoring case. It leaves historical duplicate names unchanged. The profile editor lets students choose a different available visible name and returns `VISIBLE_NAME_TAKEN` for a collision.

All profile routes require the existing active session. `GET /api/profile/me` returns the owner's email, real name, role, verification and legacy-approval flags, and profile fields. `PATCH /api/profile/me` accepts only `visibleName`, `division`, `bio`, `interests`, `skills`, `latestSgpa`, `latestSgpaSemester`, `privacyProfile`, and `discoverByName`. Real name, email, branch, admission year, academic year, and role cannot be edited by the student.

Migration `0019_profile_sgpa.sql` adds optional, self-reported latest semester SGPA. The score and semester must be set or cleared together. SGPA accepts 0 through 10 with at most two decimal places; semester accepts 1 through 16. The profile labels this value as self-reported. It is separate from official academic records and leaderboards.

`GET /api/profile/:userId` returns public fields without email, real name, role, or auth data. Friends-only profiles are visible to accepted friends; private profiles remain owner-only. Blocked users cannot view each other's profiles. `GET /api/profile/search?q=` returns at most 20 minimal results; friends-only profiles appear only to friends, while private and blocked profiles are excluded. Search matches a real name only if `discoverByName` is true, and the real name is never returned in search results.

Only verified or explicitly legacy-approved accounts appear as public profile targets or search results. An unverified account cannot obtain a session or call these routes. The profile editor loads its selector from the stored `privacyProfile` value.

Biography is limited to 500 characters. Interests and skills are limited to 20 items of 1–40 characters each. Database constraints enforce privacy and role values, biography and division limits, and array counts; the API validates item lengths and permitted edit fields.

The current avatar URL is read-only. The post attachment storage service does not change avatars; no avatar upload endpoint is exposed.
