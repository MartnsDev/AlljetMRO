import "server-only";
type PageResult<T> = {
  data: T[] | null;
  count: number | null;
  error: { code?: string } | null;
};
// A section may have fewer rows than another section on the same report page.
// Recount only an unsatisfied range; never turn unrelated database errors into empty data.
export async function reportPageRows<T>(
  request: PromiseLike<PageResult<T>>,
  start: number,
  recount: () => PromiseLike<{ count: number | null; error: unknown }>,
): Promise<PageResult<T>> {
  const result = await request;
  if (result.error?.code !== "PGRST103") return result;
  const current = await recount();
  if (current.error) throw current.error;
  if (current.count === null || current.count > start) throw result.error;
  return { data: [], count: current.count, error: null };
}
