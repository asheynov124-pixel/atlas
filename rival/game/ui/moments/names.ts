// One door to the names of places, so the whole interface says the same ones.
import type { Game } from '../../../core/solo.ts'
const A = ['Lamplight', 'Cooper’s', 'St Anne’s', 'Halfmoon', 'Orchard', 'Gilder’s', 'Wharf', 'Bellfounder’s', 'Lantern', 'Quayside', 'Miller’s', 'Falcon', 'Ropewalk', 'Silver', 'Chandler’s', 'Swan']
const B = ['Kiosk', 'Buildings', 'Café', 'Works', 'Market', 'Theatre', 'Depot', 'Hotel', 'Tower']
export function nameOf(g: Game, p: number): string { const k = g.s.ty[p]; return A[(p * 7 + ((p / 12) | 0) * 3) % A.length] + ' ' + (k < 0 ? 'Yard' : B[k]) }
