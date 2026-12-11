const paths = {
  search: "M16 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Zm-1.4 5.1 5.8 5.8",
  shop: "m3 10 2-6h14l2 6m-18 0q2 4 4.5 0 2.2 4 4.5 0 2.2 4 4.5 0 2.5 4 4.5 0M5 13v7h14v-7m-9 7v-5h4v5",
  bag: "M4.5 7.5h15l1 13h-17l1-13ZM9 9V6a3 3 0 0 1 6 0v3",
  account: "M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM4.5 20c0-7.6 15-7.6 15 0",
  offers: "M3.5 4.5h9l8 8-8 8-9-9v-7Zm5 4h.01",
  orders: "m3.5 7 8.5-4 8.5 4v10L12 21l-8.5-4V7Zm0 0 8.5 4 8.5-4M12 11v10m-4-16 8.5 4",
  dashboard: "M3.5 4h7v8h-7zM14 4h6.5v5H14zM3.5 15.5h7V20h-7zM14 12.5h6.5V20H14z",
  catalog: "M4 4h13v4H4zM4 8h13v12H4zm4 4h5M20 7v12",
  inventory: "M3 5h18v4H3zM5 9h14v11H5zm4 4h6",
  analytics: "M4 3.5V20h17M8 15v-3m5 3V8m5 7V5",
  assistant: "M3 4.5h18v12H9l-5 4v-4H3zM7 9h10m-10 4h6",
  settings: "M3 7h6m4 0h8M3 17h11m4 0h3M13 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm5 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  team: "M13 7.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM3 20v-2c0-6 14-6 14 0v2m-.8-15q5 1 2.2 6M19 14q3 1 2.5 5",
  mail: "M3 5h18v14H3zM3.5 6l8.5 6.5L20.5 6",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  eye: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  eyeOff: "m3 3 18 18M10 6.2a12 12 0 0 1 12 5.8l-2.5 3M6.2 7.5 2 12s4 6 10 6q2.5 0 4.5-1",
  signOut: "M10 4H4v16h6m-1-8h12m-4-4 4 4-4 4",
  menu: "M3 6h18M3 12h13M3 18h18",
  close: "m5 5 14 14M19 5 5 19",
  arrow: "M3 12h17m-6-6 6 6-6 6",
  voice: "M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V6Zm-3 6a6 6 0 0 0 12 0m-6 6v3m-3 0h6",
  image: "M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16.5 8.5h.01",
  check: "m4 12 5 5L20 6",
  filters: "M3 6h18M6 12h12m-9 6h6",
  details: "M5 3h11l3 3v15H5zM9 9h6m-6 4h6m-6 4h4",
  pin: "M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 0 1 14 0ZM14 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  payment: "M3 5h18v14H3zM3 10h18M7 15h4",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg className="sahulat-icon" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false"><path d={paths[name]} /></svg>;
}
