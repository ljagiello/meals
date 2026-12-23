import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Meals", template: "%s, Meals" },
  description: "What we eat, what to buy and what is at home.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  themeColor: "#f2f6ea",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
