/** Completed days stay readable, including work saved before sequential unlocking. */
export function canOpenDesignDay(day: number, completed: number[], adminMode: boolean) {
  if (adminMode || completed.includes(day)) return true;
  for (let earlier = 1; earlier < day; earlier += 1) {
    if (!completed.includes(earlier)) return false;
  }
  return true;
}
