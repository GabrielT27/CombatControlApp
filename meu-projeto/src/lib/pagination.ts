const PAGE_SIZE = 500

export async function fetchAllPages<T>(
  loadPage: (from: number, to: number) => PromiseLike<{
    data: T[] | null
    error: unknown | null
  }>,
): Promise<{ data: T[]; error: unknown | null }> {
  const rows: T[] = []

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await loadPage(from, from + PAGE_SIZE - 1)
    if (error) return { data: [], error }
    if (!data) return { data: [], error: new Error('A consulta paginada não retornou dados.') }

    rows.push(...data)
    if (data.length < PAGE_SIZE) return { data: rows, error: null }
  }
}
