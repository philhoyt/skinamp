import { createContext, useContext } from 'react'

export type Route =
  | { name: 'library'; artistId?: string; albumId?: string }
  | { name: 'search'; query: string }
  | { name: 'albums'; list: 'newest' | 'recent' | 'frequent' | 'highest' | 'random' }
  | { name: 'genres' }
  | { name: 'favorites' }
  | { name: 'random' }
  | { name: 'playlist'; id: string }
  | { name: 'downloads' }
  | { name: 'skins' }
  | { name: 'prefs' }

export const NavContext = createContext<(r: Route) => void>(() => {})

export function useNavigate(): (r: Route) => void {
  return useContext(NavContext)
}
