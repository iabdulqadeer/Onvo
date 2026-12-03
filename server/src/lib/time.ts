const MIN = 60_000;
export const minutes = (n: number) => n * MIN;
export const hours = (n: number) => n * 60 * MIN;
export const days = (n: number) => n * 24 * 60 * MIN;
export const ago = (ms: number) => new Date(Date.now() - ms);
export const fromNow = (ms: number) => new Date(Date.now() + ms);

export function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}
