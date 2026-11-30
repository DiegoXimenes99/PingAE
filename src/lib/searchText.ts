export const normalizeSearchText = (text: string) => text
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .replace(/[^\p{L}\p{N}\s]/gu, ' ')
  .trim()
  .replace(/\s+/g, ' ')

export const matchesSearchTerms = (text: string, query: string) => {
  const normalizedText = normalizeSearchText(text)
  const terms = normalizeSearchText(query).split(/\s+/).filter(Boolean)
  return terms.every((term) => normalizedText.includes(term))
}
