/**
 * The tasks' currency is called Credits everywhere a person reads it: the
 * wall, the phone, Settings and the server's answers. (Its code and tables keep
 * the older id `koin`; the family file's `coinName` is no longer shown.)
 */
export const CREDITS = 'Credits';

/** "1 credit", "5 credits", "−2 credits": a number of credits in words. */
export function creditWords(n: number): string {
  return `${n} ${Math.abs(n) === 1 ? 'credit' : 'credits'}`;
}

/** "credit" or "credits" for a number, when the number is drawn on its own. */
export function creditUnit(n: number): string {
  return Math.abs(n) === 1 ? 'credit' : 'credits';
}
