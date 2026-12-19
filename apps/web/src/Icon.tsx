const icons = {
  automation: 'M13 2 4 14h7l-1 8 10-13h-8z',
  bank: 'M3 9h18L12 3z M6 12v6 M12 12v6 M18 12v6 M3 21h18',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  checklist: 'M3 6l2 2 4-4 M12 6h9 M3 13l2 2 4-4 M12 13h9 M4 20h17',
  queue: 'M3 5h18v14H3z M3 10h18 M9 10v9',
  history: 'M3 11a9 9 0 1 1 2 7 M3 4v7h7 M12 7v5l3 2',
  Pending: 'M12 3a9 9 0 1 0 .01 0 M12 7v5l3 2',
  'In review': 'M4 20l4-1L21 6l-3-3L5 16z M14 7l3 3',
  Escalated: 'M5 21V4h9l1 3h6l-2 4 2 4h-8l-1-3H5',
  Reviewed: 'M12 3a9 9 0 1 0 .01 0 M8 12l3 3 5-6',
  search: 'M10 3a7 7 0 1 0 .01 0 M15 15l6 6',
  next: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  close: 'M6 6l12 12M6 18L18 6',
  file: 'M5 3h10l4 4v14H5z M14 3v6h5 M9 13h6 M9 17h4',
};
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
