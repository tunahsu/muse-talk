import type { ReactNode } from "react";

function icon(children: ReactNode, solid = false) {
  return (
    <svg className={solid ? "solid" : ""} viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  );
}

export const ICONS = {
  log: icon(<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5ZM9 10h7M9 13.5h4.5" />),
  memory: icon(<path d="M12 20s-7.5-4.5-7.5-10.2A4.3 4.3 0 0 1 12 7.1a4.3 4.3 0 0 1 7.5 2.7C19.5 15.5 12 20 12 20Z" />),
  settings: icon(<path d="M4 8h9M17 8h3M4 16h3M11 16h9M15 5.8v4.4M9 13.8v4.4" />),
  close: icon(<path d="M7 7l10 10M17 7 7 17" />),
  plus: icon(<path d="M12 5v14M5 12h14" />),
  pencil: icon(<path d="M16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4Z" />),
  calendar: icon(<path d="M5 6.5h14v13H5zM5 10.5h14M8.5 4v4M15.5 4v4M8.5 14h.01M12 14h.01M15.5 14h.01M8.5 17h.01M12 17h.01" />),
  window: icon(<path d="M6 4h12v16H6zM12 4v16M6 12h12" />),
  clock: icon(<path d="M12 20.5a8.5 8.5 0 1 1 0-17 8.5 8.5 0 0 1 0 17ZM12 8v4.5l3 2" />),
  book: icon(<path d="M6 4.5h4v15H6zM10 4.5h4v15h-4zM15.2 5.4l3.6 1-3.9 14.4-3.6-1z" />),
  bed: icon(<path d="M4 18v-8M4 14h16v4M4 16.5h16M7 14v-1.8a1.7 1.7 0 0 1 1.7-1.7h3.6A1.7 1.7 0 0 1 14 12.2V14" />),
  lamp: icon(<path d="M9 4h6l2.5 6h-11zM12 10v7M8 20h8M12 17v3" />),
  mic: icon(<path d="M12 4a2.8 2.8 0 0 1 2.8 2.8v4.4a2.8 2.8 0 0 1-5.6 0V6.8A2.8 2.8 0 0 1 12 4ZM6 11.5a6 6 0 0 0 12 0M12 17.5V20" />),
  send: icon(<path d="M12 19V6M6.5 11 12 5.5 17.5 11" />),
  stop: icon(<rect x="5.5" y="5.5" width="13" height="13" rx="3" />, true),
  play: icon(<path d="M8 6.2v11.6a.8.8 0 0 0 1.2.7l9.2-5.8a.8.8 0 0 0 0-1.4L9.2 5.5a.8.8 0 0 0-1.2.7Z" />, true),
  // Her paw glove, as a stamp: one big pad, four toes.
  paw: icon(
    <>
      <ellipse cx="12" cy="15.6" rx="4.7" ry="3.7" />
      <ellipse cx="5.2" cy="11" rx="1.9" ry="2.4" transform="rotate(-18 5.2 11)" />
      <ellipse cx="9" cy="7.6" rx="2" ry="2.6" transform="rotate(-6 9 7.6)" />
      <ellipse cx="13.6" cy="7.3" rx="2" ry="2.6" transform="rotate(6 13.6 7.3)" />
      <ellipse cx="18.2" cy="10.4" rx="1.9" ry="2.4" transform="rotate(18 18.2 10.4)" />
    </>,
    true,
  ),
  // A four-point sparkle, the room's "you can touch this" glint.
  sparkle: icon(<path d="M12 1.5c.9 5.6 4.9 9.6 10.5 10.5C16.9 12.9 12.9 16.9 12 22.5 11.1 16.9 7.1 12.9 1.5 12 7.1 11.1 11.1 7.1 12 1.5Z" />, true),
  heart: icon(<path d="M12 20.4S4.6 15.7 4.6 10.1A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.4 2.8c0 5.6-7.4 10.3-7.4 10.3Z" />, true),
  // The bow on her dress.
  bow: icon(
    <>
      <path d="M11 12 3.6 7.2a1.6 1.6 0 0 0-2.4 1.4v6.8a1.6 1.6 0 0 0 2.4 1.4L11 12Z" />
      <path d="m13 12 7.4-4.8a1.6 1.6 0 0 1 2.4 1.4v6.8a1.6 1.6 0 0 1-2.4 1.4L13 12Z" />
      <circle cx="12" cy="12" r="2.1" />
    </>,
    true,
  ),
};
