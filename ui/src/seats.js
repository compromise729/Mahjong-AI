// Dealer is East. Each subsequent player in draw order takes the next wind.
export const SEATS = ['self', 'right', 'top', 'left'];

export function windAt(seat, dealer) {
  return dealer ? '东南西北'[(SEATS.indexOf(seat) - SEATS.indexOf(dealer) + 4) % 4] : '—';
}
