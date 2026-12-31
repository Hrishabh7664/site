# Guild academic rankings

Students submit the latest semester SGPA through their profile. Each submission is pending until Guild Master reviews it against an authorized supporting record. The review stores a private record reference and an administrative audit entry. Editing the submitted grade reopens review and clears publication consent for that semester.

The rankings use records that are both verified and explicitly opted in by the student. Profiles must be visible to the college. Withdrawn consent and changed profile visibility take effect on the next request. Blocks are applied in either direction. The list shows at most 50 students, with branch, academic-year and semester filters. When no semester is selected, the highest semester with verification and consent is used per student. Ranks sort by SGPA, then semester and a stable account identifier.

The college-wide Top 50 receive the Campus Elite flair while eligible. Profiles and the academic leaderboard show that distinction alongside existing identity flairs. Public profiles expose the distinction without publishing the underlying SGPA. Academic ranking entries contain visible names, branch, year, semester and SGPA. Emails, real names and review references stay within Guild Master review.

## Authorized CSV imports

Guild Master can paste an approved CSV into **Academic records → Import CSV**. The exact header is:

```csv
student_email,semester,sgpa,record_reference
```

An import accepts up to 500 rows. Student college email must belong to a verified academic account. Semester must be an integer from 1 to 16, and SGPA must be from 0 to 10 with at most two decimal places. Quoted references can contain commas. Duplicate students within the same semester, ineligible accounts and invalid fields reject the entire import. Imported grades are verified. They need each student's opt-in before publication. Importing a changed grade clears existing consent.

The import tool requires college authorization and a trusted source file. No official records or permission to obtain them were provided during this milestone. Existing self-reported grades are carried forward as pending, and the production migration supplies no grades.

## API

| Endpoint | Authorization and purpose |
| --- | --- |
| `GET /api/academic/me` | The signed-in student's academic records and review status |
| `PATCH /api/academic/me/:semester/consent` | A verified student's own publication consent |
| `GET /api/leaderboards/academic?branch=&year=&semester=` | Eligible, consented Top 50 for the signed-in viewer |
| `GET /api/admin/academic` | Guild Master review queue with status and pagination filters |
| `PATCH /api/admin/academic/:userId/:semester` | Guild Master review with a reason, supporting reference and the expected submitted grade |
| `POST /api/admin/academic/import` | Guild Master CSV import with a documented reason |
