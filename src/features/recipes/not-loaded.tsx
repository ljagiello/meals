"use client";

/** The first load of a page failed. Later failures keep the last content on the screen. */
export function NotLoaded({ retry }: { retry: () => void }) {
  return (
    <div className="pl-axis">
      <p>No connection.</p>
      <button type="button" className="link" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
