'use server'

import { getActionUserId, unauthorizedAction } from '@/lib/action-auth'

import * as searchService from '@/lib/services/search'

export type SearchResult = searchService.SearchResult

export async function searchGlobal(query: string, currentUserId: string) {
  if (!(await getActionUserId(currentUserId))) return unauthorizedAction
  return searchService.searchGlobal(query, currentUserId)
}
