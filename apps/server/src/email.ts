export const ACADEMIC_YEAR_START_MONTH = 6;
const branches: Record<string, string> = {
  it: "Information Technology",
  comp: "Computer Engineering",
  extc: "Electronics & Telecommunication",
  mech: "Mechanical Engineering",
  civil: "Civil Engineering",
};
export function parseCollegeEmail(email: string, date = new Date()) {
  const match =
    /^([a-z]{2,30})\.([a-z]{2,30})_([a-z]{2,6})_(\d{4})@tsdcem\.ac\.in$/.exec(
      email,
    );
  if (!match || match[0] !== email) return null;
  const local = new Date(date.getTime() + 330 * 60000);
  const year = local.getUTCFullYear(),
    admissionYear = Number(match[4]);
  const yearNumber =
    year -
    Number(local.getUTCMonth() + 1 < ACADEMIC_YEAR_START_MONTH) -
    admissionYear +
    1;
  if (
    admissionYear < year - 6 ||
    admissionYear > year ||
    yearNumber < 1 ||
    yearNumber > 5
  )
    return null;
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  const firstName = cap(match[1]!),
    lastName = cap(match[2]!),
    branchCode = match[3]!.toUpperCase();
  return {
    firstName,
    lastName,
    branchCode,
    branchName: branches[match[3]!] ?? branchCode,
    admissionYear,
    yearNumber,
    yearLabel:
      ["First", "Second", "Third", "Final"][yearNumber - 1] ?? "Alumni",
    displayName: firstName + " " + lastName,
    username: match[1] + "." + match[2],
  };
}
