# Campus Head accounts

The college email parser accepts existing student addresses in the form
`firstname.lastname_branch_year@tsdcem.ac.in`. It also accepts
`name@tsdcem.ac.in` and `firstname.lastname@tsdcem.ac.in` as Campus Head
addresses when `tsdcem.ac.in` is an allowed college domain. All three forms
use the same email ownership challenge and login flow. Gmail and other
non-college addresses cannot register through the student form.

Campus Head is a cosmetic identity flair, not proof of employment or a staff
authorization role. These accounts retain the `student` role. Registration
derives their real name from the email and generates a unique visible name.
They have no branch, admission year, academic year, division, or SGPA.
They join the public campus community but have no automatic eligibility for
private branch, year, or division communities. The profile editor rejects
academic fields for these accounts. Public views show the purple flair but
continue to omit private email and real name according to existing privacy
rules.

The additive migration enforces the Campus Head email, flair, role, and null
academic fields together. Existing student records and Guild Master access
are unchanged. A verified staff classification would require an approved
roster and a separate authorization decision.
