import { company } from "@/lib/company";
import type { Metadata } from "next";
import "./globals.css";
import { headers } from "next/headers";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${company.systemName} | ${company.name}`,
  description: company.description,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml", sizes: "any" }],
  },
  robots: { index: false, follow: false },
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={company.locale} suppressHydrationWarning>
      <body>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `try{document.documentElement.dataset.theme=localStorage.getItem('lavilli-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch{}`,
          }}
        />
        {children}
      </body>
    </html>
  );
}
