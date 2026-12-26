// The price scale of the stand-in chart (chart.tsx): 4 pixels per point below 200.
export const yOf = (price: number) => (200 - price) * 4;
export const priceAtY = (y: number) => 200 - y / 4;
