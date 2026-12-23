# Student profiles

`0004_profiles.sql` adds division, biography, interests, skills, privacy, role, and a real-name discovery opt-in to `users`. `0005_academic_year.sql` adds a nullable academic year with a range constraint. Existing account IDs, emails, passwords, and sessions are unchanged. An academic year is left pending until an authorized process supplies it; the server does not infer verified academic identity from the calendar.

All profile routes require the existing active session. `GET /api/profile/me` returns the owner's email, real name, role, verification and legacy-approval flags, and profile fields. `PATCH /api/profile/me` accepts only `visibleName`, `division`, `bio`, `interests`, `skills`, `privacyProfile`, and `discoverByName`. Real name, email, branch, admission year, academic year, and role cannot be edited by the student.

`GET /api/profile/:userId` returns public fields without email, real name, role, or auth data. When the viewer is not the owner, `friends` and `private` return 403 until friendships exist. `GET /api/profile/search?q=` returns at most 20 minimal results; other students' private and friends-only profiles are excluded. Search matches a real name only if `discoverByName` is true, and the real name is never returned in search results.

Biography is limited to 500 characters. Interests and skills are limited to 20 items of 1–40 characters each. Database constraints enforce privacy and role values, biography and division limits, and array counts; the API validates item lengths and permitted edit fields.

The current avatar URL is read-only. Upload and storage integration are deferred until a safe upload design with file validation, private object storage, and signed access is implemented. No upload endpoint is exposed.
