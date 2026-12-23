"use client";

/** The first load of a page failed. Later failures keep the last content on the screen. */
export function NotLoaded({ retry }: { retry: () => void }) {
  return (
    <div className="pt-11 pl-axis">
      <h1>No connection</h1>
      <button type="button" className="main mt-[18px]" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
