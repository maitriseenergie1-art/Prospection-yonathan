import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jordan — Prospection automatisée d'emails",
  description: "CRM privé pour vos campagnes Gmail, contacts, conversations et statistiques.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr">
      <body className="antialiased">{children}</body>
    </html>
  );
}
